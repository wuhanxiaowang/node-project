/**
 * 行业 ETF 份额折算/分红复权处理。
 *
 * 新浪日K返回的是未复权价，上交所份额是实际份额。ETF 做份额折算时，
 * 价格按折算比例下降、份额按同比例放大；若直接使用原始数据，折算当天会被
 * 误判成「份额大增 + 价格大跌」的强底部信号。本模块把历史数据统一换算到
 * 最新份额口径：
 * A 股 ETF 有 10% 涨跌停限制，单日跌幅 >15% 基本只可能是份额折算，
 * 因此统一按折算处理：历史价格 ÷ 折算比例，历史份额 × 折算比例。
 */

export interface NormalizedSeries {
  share: (number | null)[];
  close: (number | null)[];
  /** 检出的折算日期与比例，便于前端标注 */
  events: { date: string; ratio: number }[];
}

/** 单日跌幅超过 15% 不可能来自涨跌停限制内的交易，必为折算或分红 */
const JUMP_THRESHOLD = 0.85;
interface RawEvent {
  index: number;
  factor: number;
}

export function normalizeSectorSeries(
  share: (number | null)[],
  close: (number | null)[],
  dates: string[],
): NormalizedSeries {
  const n = Math.min(share.length, close.length);
  const rawEvents: RawEvent[] = [];

  // 第一遍：只用原始数据检出折算日，避免调整过程影响后续判定
  for (let t = 1; t < n; t++) {
    const prevClose = close[t - 1];
    const curClose = close[t];
    if (prevClose == null || curClose == null || prevClose <= 0 || curClose <= 0) continue;
    if (curClose / prevClose >= JUMP_THRESHOLD) continue;
    rawEvents.push({ index: t, factor: prevClose / curClose });
  }

  // 第二遍：后缀累积。某日之前的数据都要按该日之后发生的折算比例换算
  const priceFactor = new Array<number>(n).fill(1);
  const shareFactor = new Array<number>(n).fill(1);
  for (const event of rawEvents) {
    for (let i = 0; i < event.index; i++) {
      priceFactor[i] *= event.factor;
      shareFactor[i] *= event.factor;
    }
  }

  const outShare = share.slice(0, n).map((v, i) => (v != null ? v * shareFactor[i] : null));
  const outClose = close.slice(0, n).map((v, i) => (v != null ? v / priceFactor[i] : null));
  const events = rawEvents.map((event) => ({ date: dates[event.index] ?? '', ratio: event.factor }));

  return { share: outShare, close: outClose, events };
}
