/**
 * MACD（12, 26, 9）纯计算模块。
 *
 * 重要：EMA 必须基于完整历史序列计算，不能先用可视区间切片再算。
 * 否则切换时间区间时 EMA 起点变化，同一天的 DIF/DEA 会漂移，
 * 图上数值看起来“不一致”。本模块先算全序列，再按日期映射。
 *
 * 背驰标记只标客观形态（价格与 DIF 的极值背离），不预测涨跌。
 * 仅供研究参考，不构成投资建议。
 */

export interface MacdPoint {
  date: string;
  dif: number;
  dea: number;
  /** MACD 柱 = (DIF - DEA) × 2，A股软件通用口径 */
  hist: number;
}

export interface DivergenceMark {
  date: string;
  /** 在 points 中的索引 */
  index: number;
  type: 'bottom' | 'top';
}

export interface MacdSeries {
  points: MacdPoint[];
  /** date -> 索引，便于按可视区间快速查找 */
  indexByDate: Map<string, number>;
  /** 底背离/顶背离标记（按日期升序） */
  divergences: DivergenceMark[];
}

/** 标准 EMA：首值用第一个样本，之后按 2/(n+1) 递推 */
function ema(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = values[0] ?? 0;
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[i] : values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

/**
 * 背驰判定：在窗口 [t-lookback, t-1] 内找 DIF 极值点，
 * 若当前价创新低（低于窗口内最低价）但当前 DIF 高于窗口内最低 DIF，
 * 记为底背离；反之顶背离。
 *
 * 参数：
 * - lookback：回看窗口（交易日）
 * - minGap：与上一次极值点的最小间隔，避免连续点重复标记
 */
function detectDivergences(
  dates: string[],
  close: number[],
  dif: number[],
  lookback: number,
  minGap: number,
): DivergenceMark[] {
  const marks: DivergenceMark[] = [];
  const n = close.length;
  for (let t = lookback; t < n; t++) {
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    let minDif = Infinity;
    let maxDif = -Infinity;
    let minPriceIdx = -1;
    let maxPriceIdx = -1;
    for (let i = t - lookback; i < t; i++) {
      if (close[i] < minPrice) { minPrice = close[i]; minPriceIdx = i; }
      if (close[i] > maxPrice) { maxPrice = close[i]; maxPriceIdx = i; }
      minDif = Math.min(minDif, dif[i]);
      maxDif = Math.max(maxDif, dif[i]);
    }

    // 底背离：价创新低，DIF 未创新低
    if (close[t] < minPrice && dif[t] > minDif && t - minPriceIdx >= minGap) {
      marks.push({ date: dates[t], index: t, type: 'bottom' });
      continue;
    }
    // 顶背离：价创新高，DIF 未创新高
    if (close[t] > maxPrice && dif[t] < maxDif && t - maxPriceIdx >= minGap) {
      marks.push({ date: dates[t], index: t, type: 'top' });
    }
  }
  return marks;
}

/**
 * 计算 MACD 序列。dates 与 close 需一一对齐。
 * close 为 null 的交易日跳过（不参与 EMA 递推），保证序列连续。
 */
export function computeMacd(
  dates: string[],
  close: (number | null)[],
  divergenceLookback = 30,
  divergenceMinGap = 5,
): MacdSeries {
  const cleanDates: string[] = [];
  const cleanClose: number[] = [];
  for (let i = 0; i < dates.length; i++) {
    const v = close[i];
    if (v == null || !Number.isFinite(v)) continue;
    cleanDates.push(dates[i]);
    cleanClose.push(v);
  }

  const empty: MacdSeries = { points: [], indexByDate: new Map(), divergences: [] };
  if (cleanClose.length < 26) return empty;

  const ema12 = ema(cleanClose, 12);
  const ema26 = ema(cleanClose, 26);
  const dif = ema12.map((v, i) => v - ema26[i]);
  const dea = ema(dif, 9);

  const points: MacdPoint[] = cleanDates.map((date, i) => ({
    date,
    dif: dif[i],
    dea: dea[i],
    hist: (dif[i] - dea[i]) * 2,
  }));
  const indexByDate = new Map<string, number>();
  points.forEach((p, i) => indexByDate.set(p.date, i));

  const divergences = detectDivergences(
    cleanDates, cleanClose, dif, divergenceLookback, divergenceMinGap,
  );

  return { points, indexByDate, divergences };
}

/** 按日期区间取 MACD 子序列（原样返回已算好的值，不重算 EMA） */
export function sliceMacd(series: MacdSeries, dates: string[]): (MacdPoint | null)[] {
  return dates.map((d) => {
    const i = series.indexByDate.get(d);
    return i == null ? null : series.points[i];
  });
}
