export interface IndexQuote {
  code: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  decimals: number;
  updatedAt: string;
}

type Market = 'cn' | 'kr';

// 东方财富 secid：1=上交所，0=深交所，100=全球指数
// scale：价格/涨跌额除数是 100（指数）还是 1000（ETF）
const INDEX_CONFIG = [
  { secid: '1.000001', name: '上证指数', market: 'cn' as Market, scale: 100, decimals: 2 },
  { secid: '1.000688', name: '科创50', market: 'cn' as Market, scale: 100, decimals: 2 },
  { secid: '0.399006', name: '创业板指', market: 'cn' as Market, scale: 100, decimals: 2 },
  { secid: '100.KS11', name: '韩国KOSPI', market: 'kr' as Market, scale: 100, decimals: 2 },
  { secid: '1.588710', name: '科创半导体ETF', market: 'cn' as Market, scale: 1000, decimals: 3 },
  { secid: '0.159583', name: '通信ETF', market: 'cn' as Market, scale: 1000, decimals: 3 },
] as const;

const TRADING_REVALIDATE = 20;
const CLOSED_REVALIDATE = 3600;

/**
 * 判断当前是否处于交易时段，返回对应的缓存秒数。
 * 时间统一按北京时间计算：
 * - A 股：9:30 - 15:00
 * - 韩国 KOSPI：首尔 9:00 - 15:30，即北京时间 8:00 - 14:30
 */
function getRevalidate(market: Market, now = new Date()): number {
  const formatted = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  const [hour, minute] = formatted.split(':').map(Number);
  const minutes = hour * 60 + minute;

  const trading =
    market === 'cn'
      ? minutes >= 9 * 60 + 30 && minutes < 15 * 60
      : minutes >= 8 * 60 && minutes < 14 * 60 + 30;

  return trading ? TRADING_REVALIDATE : CLOSED_REVALIDATE;
}

interface EastMoneyResponse {
  data: {
    f43: number;
    f58: string;
    f86: number;
    f169: number;
    f170: number;
  } | null;
}

async function fetchIndex(config: (typeof INDEX_CONFIG)[number]): Promise<IndexQuote | null> {
  const revalidate = getRevalidate(config.market);
  // 用额外参数隔离交易/停盘两套缓存，避免停盘后仍沿用 20 秒缓存
  const url = `https://push2.eastmoney.com/api/qt/stock/get?secid=${config.secid}&fields=f43,f58,f86,f169,f170&_cache=${revalidate}`;

  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://quote.eastmoney.com/' },
      next: { revalidate },
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) return null;

    const json = (await response.json()) as EastMoneyResponse;
    if (!json.data) return null;

    const { f43, f58, f86, f169, f170 } = json.data;

    return {
      code: config.secid,
      name: f58 || config.name,
      price: f43 / config.scale,
      change: f169 / config.scale,
      changePercent: f170 / 100,
      decimals: config.decimals,
      updatedAt: new Date(f86 * 1000).toISOString(),
    };
  } catch {
    return null;
  }
}

export async function getIndices(): Promise<IndexQuote[]> {
  const results = await Promise.all(INDEX_CONFIG.map(fetchIndex));
  return results.filter((item): item is IndexQuote => item !== null);
}
