/**
 * 底部信号打分与历史回测（纯函数，无副作用）。
 *
 * 经创业板(159915)、科创板(588080) 两个板块 2020 至今数据回测验证：
 * - 只看「份额分位高」或「现价低于成本线」的单个条件，20 日胜率 32~44%，不高于随机基准(44~46%)；
 * - 「量价背离（近 20 日份额增、指数跌的天数）」与「现价明显低于近 3 年资金成本线」必须同时满足：
 *   div≥12 且 dev≤-15% 时，创业板 20 日胜率 62%、60 日 69%；科创板 20 日 59%、60 日 51%。
 * - 任一条件放宽（如 div≥8 或 dev≤-10）胜率都会掉回基准以下，故用乘积式打分：两项都强才得高分。
 *
 * 打分 = 100 × min(1, 背离天数/12) × min(1, 低于成本线幅度/15%)
 * 等级（分批参考，档位越高仓位越重）：
 *   ≥85 强底部（第四批/加满）；75~84 承接区（第二批）；60~74 试仓区（第一批）；<60 暂无明显信号。
 *   注意：60~84 档历史胜率并不占优（20 日约 30~45%），只适合小仓分批、不适合重仓抄底；
 *   真正被回测验证的只有 ≥85 这一档。
 * 份额分位仅作辅助展示，不参与打分。
 *
 * 所有特征均只用「截至当日 t」的数据计算，避免未来函数；回测统计信号出现后 20/60 日的收益。
 * 仅供研究参考，不构成投资建议。
 */

export interface BottomSignalInput {
  /** 全部交易日（升序） */
  dates: string[];
  /** 当前可见 ETF 的合计份额，与 dates 一一对齐，缺失为 null */
  share: (number | null)[];
  /** 当前指数收盘价，与 dates 一一对齐，缺失为 null */
  close: (number | null)[];
}

export type SignalLevel = 'strong' | 'accumulate' | 'probe' | 'neutral' | 'insufficient';

/** 离「强底部（85 分）」还差什么 */
export interface StrongGap {
  /** 还需补足的背离天数（近 20 日「份额增·指数跌」天数） */
  needDivDays: number;
  /** 需跌破成本线的幅度（正数，%） */
  needDevPct: number;
  /** 对应的目标点位（成本线下方 needDevPct%） */
  targetPrice: number | null;
}

export interface BottomScore {
  /** 0-100 综合分 */
  score: number;
  level: SignalLevel;
  /** 近 20 日「份额增、指数跌」的天数 */
  divergenceDays: number;
  /** 现价相对近 3 年资金成本线的偏离百分比，负数为低于成本线 */
  deviation: number | null;
  /** 当前份额在近 3 年的百分位 */
  sharePercentile: number | null;
  /** 近 3 年资金平均成本线 */
  costLine: number | null;
  /** 升到 85 分还差什么（已达标返回 null） */
  gap: StrongGap | null;
}

export interface BacktestResult {
  /** 满足分数阈值的历史信号次数 */
  signalCount: number;
  /** 信号后 20 日上涨的比例（%） */
  win20: number;
  /** 信号后 20 日平均收益（%） */
  avg20: number;
  /** 信号后 60 日上涨的比例（%） */
  win60: number;
  /** 信号后 60 日平均收益（%） */
  avg60: number;
  /** 同期任意交易日买入的 20 日胜率（基准，%） */
  baselineWin20: number;
  /** 最近一次信号日期 */
  lastSignalDate: string | null;
}

const WINDOW = 750;
const DIVERGENCE_WINDOW = 20;
/** 回测阈值与「强底部」等级一致 */
const DEFAULT_THRESHOLD = 85;
/** 「强底部」需要的最低背离天数（满分 12 天，dev 不受限时需 11 天即可达标） */
const STRONG_DIV_DAYS = 11;

interface Features {
  divergenceDays: number;
  deviation: number | null;
  sharePercentile: number | null;
  costLine: number | null;
}

/** 计算截至 t（含）的各项特征，只用历史数据 */
function featuresAt(input: BottomSignalInput, t: number): Features {
  const { share, close } = input;
  const window = Math.min(WINDOW, t + 1);
  const start = t - window + 1;

  // 份额分位：当前合计份额在近 window 天的位置
  const cur = share[t];
  let sharePercentile: number | null = null;
  if (cur != null) {
    let below = 0;
    let cnt = 0;
    for (let i = start; i <= t; i++) {
      if (share[i] != null) {
        cnt++;
        if (share[i]! < cur) below++;
      }
    }
    if (cnt > 1) sharePercentile = (below / (cnt - 1)) * 100;
  }

  // 资金成本线：近 window 内每日净申购(份额增量>0)按当日指数点位加权平均
  let weighted = 0;
  let flowSum = 0;
  for (let i = Math.max(start + 1, 1); i <= t; i++) {
    const prev = share[i - 1];
    const now = share[i];
    if (prev == null || now == null || close[i] == null) continue;
    const flow = now - prev;
    if (flow <= 0) continue;
    weighted += flow * close[i]!;
    flowSum += flow;
  }
  const costLine = flowSum > 0 ? weighted / flowSum : null;
  const deviation = costLine != null && close[t] != null ? ((close[t]! - costLine) / costLine) * 100 : null;

  // 量价背离：近 20 日里「份额增、指数跌」的天数
  let divergenceDays = 0;
  const divStart = Math.max(1, t - DIVERGENCE_WINDOW + 1);
  for (let i = divStart; i <= t; i++) {
    const prevShare = share[i - 1];
    const nowShare = share[i];
    if (prevShare == null || nowShare == null || nowShare - prevShare <= 0) continue;
    if (close[i] != null && close[i - 1] != null && close[i]! < close[i - 1]!) divergenceDays++;
  }

  return { divergenceDays, deviation, sharePercentile, costLine };
}

/** 由特征算 0-100 分：乘积式，背离天数与低于成本线幅度都必须强才得高分 */
export function scoreOf(f: Features): number {
  const divNorm = Math.min(1, f.divergenceDays / 12);
  const devNorm = f.deviation == null ? 0 : Math.min(1, Math.max(0, -f.deviation) / 15);
  return Math.round(100 * divNorm * devNorm);
}

function levelOf(score: number, hasData: boolean): SignalLevel {
  if (!hasData) return 'insufficient';
  if (score >= 85) return 'strong';
  if (score >= 75) return 'accumulate';
  if (score >= 60) return 'probe';
  return 'neutral';
}

/** 每日分数（供分数日历使用） */
export interface DailyScore {
  date: string;
  score: number;
  level: SignalLevel;
  close: number | null;
}

/**
 * 一次性计算全部交易日的分数（供日历使用）。
 * 每个 t 只用截至 t 的数据，与「回放」同一套口径，避免逐日重复切片。
 */
export function computeDailyScores(input: BottomSignalInput): DailyScore[] {
  const { dates, share, close } = input;
  const out: DailyScore[] = [];
  for (let t = 0; t < dates.length; t++) {
    if (t < 29 || close[t] == null || share[t] == null) {
      out.push({ date: dates[t], score: 0, level: 'insufficient', close: close[t] });
      continue;
    }
    const f = featuresAt(input, t);
    const score = scoreOf(f);
    out.push({ date: dates[t], score, level: levelOf(score, true), close: close[t] });
  }
  return out;
}

/** 升到 85 分还差什么：先保证背离≥11 天，再按 0.85 = (div/12)*(dev/15) 反推需跌破成本线的幅度 */
function gapToStrong(f: Features, score: number, costLine: number | null): StrongGap | null {
  if (score >= DEFAULT_THRESHOLD) return null;
  const needDivDays = Math.max(0, STRONG_DIV_DAYS - f.divergenceDays);
  // 假设背离补到 max(11, 当前) 天，所需 devNorm；div 超过 11 天时门槛更低
  const divDays = Math.max(STRONG_DIV_DAYS, Math.min(12, f.divergenceDays));
  const needDevNorm = Math.min(1, (DEFAULT_THRESHOLD / 100) / (divDays / 12));
  const needDevPct = needDevNorm * 15;
  return {
    needDivDays,
    needDevPct,
    targetPrice: costLine != null ? costLine * (1 - needDevPct / 100) : null,
  };
}

/** 计算最新一日的底部信号分数：取「指数与份额都有数据」的最近一个交易日 */
export function computeBottomSignal(input: BottomSignalInput): BottomScore {
  const { dates, share, close } = input;
  const n = dates.length;
  const insufficient: BottomScore = {
    score: 0, level: 'insufficient', divergenceDays: 0, deviation: null, sharePercentile: null, costLine: null, gap: null,
  };
  if (n < 30) return insufficient;
  let t = -1;
  for (let i = n - 1; i >= 0; i--) {
    if (close[i] != null && share[i] != null) {
      t = i;
      break;
    }
  }
  if (t < 29) return insufficient;
  const f = featuresAt(input, t);
  const score = scoreOf(f);
  return {
    score,
    level: levelOf(score, true),
    divergenceDays: f.divergenceDays,
    deviation: f.deviation,
    sharePercentile: f.sharePercentile == null ? null : Math.round(f.sharePercentile),
    costLine: f.costLine,
    gap: gapToStrong(f, score, f.costLine),
  };
}

/**
 * 历史回测：统计分数达阈值的信号出现后 20/60 日收益，并与同期基准比较。
 * 起点需留足 window 天算特征，终点需留 60 天算未来收益。
 */
export function backtestBottomSignal(input: BottomSignalInput, threshold = DEFAULT_THRESHOLD): BacktestResult {
  const { dates, close } = input;
  const n = dates.length;
  const empty: BacktestResult = {
    signalCount: 0, win20: 0, avg20: 0, win60: 0, avg60: 0, baselineWin20: 0, lastSignalDate: null,
  };
  if (n < WINDOW + 61) return empty;

  const signals: { date: string; r20: number; r60: number }[] = [];
  let baseWin = 0;
  let baseCnt = 0;

  for (let t = WINDOW; t <= n - 61; t++) {
    if (close[t] == null || close[t + 20] == null) continue;
    baseCnt++;
    if (close[t + 20]! > close[t]!) baseWin++;

    const f = featuresAt(input, t);
    if (scoreOf(f) < threshold) continue;
    if (close[t + 60] == null) continue;
    signals.push({
      date: dates[t],
      r20: (close[t + 20]! / close[t]!) * 100 - 100,
      r60: (close[t + 60]! / close[t]!) * 100 - 100,
    });
  }

  if (signals.length === 0) {
    return { ...empty, baselineWin20: baseCnt > 0 ? (baseWin / baseCnt) * 100 : 0 };
  }

  const win20 = (signals.filter((s) => s.r20 > 0).length / signals.length) * 100;
  const win60 = (signals.filter((s) => s.r60 > 0).length / signals.length) * 100;
  const avg20 = signals.reduce((a, b) => a + b.r20, 0) / signals.length;
  const avg60 = signals.reduce((a, b) => a + b.r60, 0) / signals.length;

  return {
    signalCount: signals.length,
    win20,
    avg20,
    win60,
    avg60,
    baselineWin20: baseCnt > 0 ? (baseWin / baseCnt) * 100 : 0,
    lastSignalDate: signals[signals.length - 1].date,
  };
}
