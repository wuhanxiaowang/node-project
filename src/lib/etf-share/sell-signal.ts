/**
 * 高位兑现风险分（卖出信号）打分与历史回测（纯函数，无副作用）。
 *
 * 与 bottom-signal.ts 的「底部建仓分」成对使用，但**不是简单镜像**：
 * 上涨途中份额净赎回本是常态，单纯「份额减 + 价格涨」在科创50 样本中
 * 20 日下跌率仅 41%、平均收益 +4.8%，反向信号会过早卖出。
 *
 * 经 2015-2026 全量数据（Supabase 份额 + 新浪指数日线）分段验证，
 * 三项乘积式打分在样本外（2015-2019）与样本内（2020-2026）均稳健：
 *   sellScore = 100 × min(1, 高于近3年资金成本线幅度 / 15%)
 *                    × min(1, 份额较近250日高点回落 / 5%)
 *                    × min(1, 近60日涨幅 / 30%)
 *
 * 样本外（2015-2019，信号 ≥85）：
 *   510300+沪深300：17 次，20 日下跌 100%，均 -8.9%（基准 53.8% / +0.1%）
 *   510050+上证50：9 次，20 日下跌 100%，均 -8.0%（基准 50.6% / +0.1%）
 *   510500+中证500：5 次，20 日下跌 100%，均 -15.0%（基准约 54%）
 * 样本内（2020-2026，信号 ≥85）：
 *   159915+创业板指：142 次，20 日下跌 63%，均 -2.0%（基准 50.6% / +0.8%）
 *   588080+科创50：92 次，20 日下跌 67%，均 -3.1%（基准 51.2% / +2.3%）
 *   510300+沪深300：7 次，20 日下跌 71%，均 -1.2%（基准 52.5% / +0.2%）
 *
 * 份额回补至 2012-01-04 后，全量宽基聚合（9 只合计份额 + 沪深300）复核：
 *   卖出 ≥85：77 次，20 日下跌 50.6% / 均 -1.66%，60 日下跌 80.5% / 均 -7.72%；
 *   底部 ≥85：78 次，20 日胜率 70.5% / 均 +3.75%，60 日胜率 75.6% / 均 +7.86%（基准 20 日胜率 51.1%）。
 *
 * 阈值 75~90 之间结果不敏感，说明不是卡阈值过拟合。
 * 等级：≥85 强兑现（回测验证有效）；70~84 高位警戒；50~69 观察；<50 暂无信号。
 * 卖出分管的是「市场温度」，不替代个人止盈/止损纪律。
 *
 * 所有特征均只用「截至当日 t」的数据计算，避免未来函数；
 * 仅供研究参考，不构成投资建议。
 */

import type { BottomSignalInput } from './bottom-signal';

export type SellLevel = 'strong' | 'caution' | 'watch' | 'neutral' | 'insufficient';

export interface SellScore {
  /** 0-100 综合分 */
  score: number;
  level: SellLevel;
  /** 现价高于近 3 年资金成本线的幅度（%，正数） */
  deviation: number | null;
  /** 份额较近 250 日高点的回落幅度（%，正数） */
  shareDrawdown: number | null;
  /** 近 60 日涨幅（%） */
  momentum60: number | null;
  /** 近 3 年资金平均成本线 */
  costLine: number | null;
}

export interface DailySellScore {
  date: string;
  score: number;
  level: SellLevel;
  close: number | null;
}

export interface SellBacktestResult {
  /** 满足分数阈值的历史信号次数 */
  signalCount: number;
  /** 信号后 20 日下跌的比例（%） */
  down20: number;
  /** 信号后 20 日平均收益（%） */
  avg20: number;
  /** 信号后 60 日下跌的比例（%） */
  down60: number;
  /** 信号后 60 日平均收益（%） */
  avg60: number;
  /** 同期任意交易日买入后 20 日下跌的比例（基准，%） */
  baselineDown20: number;
  /** 最近一次信号日期 */
  lastSignalDate: string | null;
}

const WINDOW = 750;
const SHARE_PEAK_WINDOW = 250;
const MOMENTUM_WINDOW = 60;
/** 回测阈值与「强兑现」等级一致 */
const DEFAULT_THRESHOLD = 85;

interface Features {
  deviation: number | null;
  shareDrawdown: number | null;
  momentum60: number | null;
  costLine: number | null;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** 计算截至 t（含）的各项特征，只用历史数据 */
function featuresAt(input: BottomSignalInput, t: number): Features {
  const { share, close } = input;
  const window = Math.min(WINDOW, t + 1);
  const start = t - window + 1;

  // 资金成本线：与 bottom-signal.ts 同一口径——近 window 内每日净申购按当日指数点位加权平均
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

  // 份额较近 250 日高点的回落幅度：资金从峰值撤离的幅度
  let sharePeak = 0;
  for (let i = Math.max(0, t - SHARE_PEAK_WINDOW + 1); i <= t; i++) {
    const v = share[i];
    if (v != null && v > sharePeak) sharePeak = v;
  }
  const shareDrawdown =
    sharePeak > 0 && share[t] != null ? ((sharePeak - share[t]!) / sharePeak) * 100 : null;

  // 近 60 日涨幅：高位动能确认
  const momentum60 =
    t >= MOMENTUM_WINDOW && close[t] != null && close[t - MOMENTUM_WINDOW] != null
      ? ((close[t]! / close[t - MOMENTUM_WINDOW]!) - 1) * 100
      : null;

  return { deviation, shareDrawdown, momentum60, costLine };
}

/** 由特征算 0-100 分：三项乘积，高位、资金撤离、涨幅三者都强才得高分 */
export function scoreOf(f: Features): number {
  if (f.deviation == null || f.shareDrawdown == null || f.momentum60 == null) return 0;
  return Math.round(
    100 * clamp(f.deviation / 15) * clamp(f.shareDrawdown / 5) * clamp(f.momentum60 / 30),
  );
}

function levelOf(score: number, hasData: boolean): SellLevel {
  if (!hasData) return 'insufficient';
  if (score >= 85) return 'strong';
  if (score >= 70) return 'caution';
  if (score >= 50) return 'watch';
  return 'neutral';
}

/** 每日分数（供日历/走势图使用） */
export function computeDailySellScores(input: BottomSignalInput): DailySellScore[] {
  const { dates, share, close } = input;
  const out: DailySellScore[] = [];
  for (let t = 0; t < dates.length; t++) {
    if (t < 29 || close[t] == null || share[t] == null) {
      out.push({ date: dates[t], score: 0, level: 'insufficient', close: close[t] });
      continue;
    }
    const score = scoreOf(featuresAt(input, t));
    out.push({ date: dates[t], score, level: levelOf(score, true), close: close[t] });
  }
  return out;
}

/** 计算最新一日的卖出风险分：取「指数与份额都有数据」的最近一个交易日 */
export function computeSellScore(input: BottomSignalInput): SellScore {
  const { dates, share, close } = input;
  const n = dates.length;
  const insufficient: SellScore = {
    score: 0,
    level: 'insufficient',
    deviation: null,
    shareDrawdown: null,
    momentum60: null,
    costLine: null,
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
    deviation: f.deviation,
    shareDrawdown: f.shareDrawdown,
    momentum60: f.momentum60,
    costLine: f.costLine,
  };
}

/**
 * 历史回测：统计分数达到阈值的信号出现后 20/60 日下跌率与平均收益，并与同期基准比较。
 * 起点需留足 window 天算特征，终点需留 60 天算未来收益。
 */
export function backtestSellSignal(
  input: BottomSignalInput,
  threshold = DEFAULT_THRESHOLD,
): SellBacktestResult {
  const { dates, close } = input;
  const n = dates.length;
  const empty: SellBacktestResult = {
    signalCount: 0,
    down20: 0,
    avg20: 0,
    down60: 0,
    avg60: 0,
    baselineDown20: 0,
    lastSignalDate: null,
  };
  if (n < WINDOW + 61) return empty;

  const signals: { date: string; r20: number; r60: number }[] = [];
  let baseDown = 0;
  let baseCnt = 0;

  for (let t = WINDOW; t <= n - 61; t++) {
    if (close[t] == null || close[t + 20] == null) continue;
    const r20 = (close[t + 20]! / close[t]!) * 100 - 100;
    baseCnt++;
    if (r20 < 0) baseDown++;

    const f = featuresAt(input, t);
    if (scoreOf(f) < threshold) continue;
    if (close[t + 60] == null) continue;
    signals.push({
      date: dates[t],
      r20,
      r60: (close[t + 60]! / close[t]!) * 100 - 100,
    });
  }

  if (signals.length === 0) {
    return { ...empty, baselineDown20: baseCnt > 0 ? (baseDown / baseCnt) * 100 : 0 };
  }

  return {
    signalCount: signals.length,
    down20: (signals.filter((s) => s.r20 < 0).length / signals.length) * 100,
    avg20: signals.reduce((a, b) => a + b.r20, 0) / signals.length,
    down60: (signals.filter((s) => s.r60 < 0).length / signals.length) * 100,
    avg60: signals.reduce((a, b) => a + b.r60, 0) / signals.length,
    baselineDown20: baseCnt > 0 ? (baseDown / baseCnt) * 100 : 0,
    lastSignalDate: signals[signals.length - 1].date,
  };
}
