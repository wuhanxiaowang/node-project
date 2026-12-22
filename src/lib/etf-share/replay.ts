/**
 * 历史回放（纯函数）：输入一个历史日期，还原「那天能看到什么」+「后来真实发生了什么」。
 *
 * 严格避免未来函数：
 * - 状态快照只用截至 t 的数据计算（份额分位、成本线、底部信号、MACD）
 * - 后续走势单独从 t 之后取，只用于展示已发生的事实，不参与任何状态计算
 *
 * 这是复盘工具，不是预测工具。不输出任何目标价或未来判断。
 * 仅供研究参考，不构成投资建议。
 */

import { computeBottomSignal, type BottomSignalInput } from './bottom-signal';
import { computeMacd } from '@/lib/indicator/macd';

export interface ReplayInput extends BottomSignalInput {}

export interface ReplayPoint {
  date: string;
  close: number;
}

export interface FutureSegment {
  label: string;
  days: number;
  ret: number | null;
  /** 区间内最大回撤（%，负数） */
  maxDrawdown: number | null;
  /** 区间内最大涨幅（%，正数） */
  maxGain: number | null;
}

export interface ReplayResult {
  /** 实际使用的交易日（输入日为非交易日时取之前最近一个） */
  date: string;
  close: number;
  /** 那天可见的状态 */
  snapshot: {
    sharePercentile: number | null;
    costLine: number | null;
    deviation: number | null;
    divergenceDays: number;
    score: number;
    level: string;
    dif: number | null;
    dea: number | null;
    hist: number | null;
    /** 距近 250 交易日高点的回撤（%，负数） */
    drawdown250: number | null;
  };
  /** 之后各周期的真实走势 */
  future: FutureSegment[];
  /** 目标日前后各 10 个交易日的分数演进（每天只用截至当天数据算） */
  scoreTrack: { date: string; score: number; level: string }[];
  /** 数据是否足够（后续区间超出数据范围时为 null） */
  error?: string;
}

/** 计算目标日前后各 before/after 个交易日的分数演进 */
function buildScoreTrack(
  input: ReplayInput,
  t: number,
  before = 10,
  after = 10,
): { date: string; score: number; level: string }[] {
  const { dates, share, close } = input;
  const out: { date: string; score: number; level: string }[] = [];
  const start = Math.max(29, t - before);
  const end = Math.min(dates.length - 1, t + after);
  for (let i = start; i <= end; i++) {
    const r = computeBottomSignal({
      dates: dates.slice(0, i + 1),
      share: share.slice(0, i + 1),
      close: close.slice(0, i + 1),
    });
    out.push({ date: dates[i], score: r.score, level: r.level });
  }
  return out;
}

const SEGMENTS = [
  { label: '1 个月', days: 20 },
  { label: '2 个月', days: 40 },
  { label: '3 个月', days: 60 },
  { label: '6 个月', days: 120 },
];

/** 在有序日期里找 <= target 的最后一天索引 */
function indexAtOrBefore(dates: string[], target: string): number {
  let lo = 0;
  let hi = dates.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (dates[mid] <= target) { ans = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  return ans;
}

/**
 * 回放指定日期。
 * @param input 全量数据（dates / share / close）
 * @param targetDate 目标日期 YYYY-MM-DD
 */
export function replayAt(input: ReplayInput, targetDate: string): ReplayResult | null {
  const { dates, share, close } = input;
  if (!targetDate || dates.length === 0) return null;
  const t = indexAtOrBefore(dates, targetDate);
  if (t < 0 || close[t] == null) return null;

  // 状态快照：只用 [0, t] 的数据
  const partial: ReplayInput = {
    dates: dates.slice(0, t + 1),
    share: share.slice(0, t + 1),
    close: close.slice(0, t + 1),
  };
  const sig = computeBottomSignal(partial);

  const macd = computeMacd(partial.dates, partial.close);
  const lastMacd = macd.points.length ? macd.points[macd.points.length - 1] : null;

  // 250 日回撤
  let high = 0;
  for (let i = Math.max(0, t - 249); i <= t; i++) {
    if (close[i] != null) high = Math.max(high, close[i]!);
  }
  const drawdown250 = high > 0 ? ((close[t]! - high) / high) * 100 : null;

  // 后续真实走势：只从 t 之后取，不影响上面的状态
  const future = SEGMENTS.map((seg) => {
    const end = t + seg.days;
    if (end >= close.length || close[end] == null) {
      return { label: seg.label, days: seg.days, ret: null, maxDrawdown: null, maxGain: null };
    }
    let mx = close[t]!;
    let mn = close[t]!;
    for (let i = t + 1; i <= end; i++) {
      const v = close[i];
      if (v == null) continue;
      mx = Math.max(mx, v);
      mn = Math.min(mn, v);
    }
    return {
      label: seg.label,
      days: seg.days,
      ret: (close[end]! / close[t]! - 1) * 100,
      maxDrawdown: (mn / close[t]! - 1) * 100,
      maxGain: (mx / close[t]! - 1) * 100,
    };
  });

  return {
    date: dates[t],
    close: close[t]!,
    scoreTrack: buildScoreTrack(input, t),
    snapshot: {
      sharePercentile: sig.sharePercentile,
      costLine: sig.costLine,
      deviation: sig.deviation,
      divergenceDays: sig.divergenceDays,
      score: sig.score,
      level: sig.level,
      dif: lastMacd?.dif ?? null,
      dea: lastMacd?.dea ?? null,
      hist: lastMacd?.hist ?? null,
      drawdown250,
    },
    future,
  };
}
