import { loadQuoteSnapshot } from '@/lib/quotes-store';

export interface IndexQuote {
  code: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  decimals: number;
  updatedAt: string;
  /** 是否显示在首页看板；false 表示只在大金融页面展示 */
  showOnHome: boolean;
}

// 东方财富 secid：1=上交所，0=深交所，100=全球指数
const INDEX_CONFIG = [
  { secid: '1.000001', name: '上证指数', decimals: 2, showOnHome: true },
  { secid: '1.000688', name: '科创50', decimals: 2, showOnHome: true },
  { secid: '0.399006', name: '创业板指', decimals: 2, showOnHome: true },
  { secid: '100.KS11', name: '韩国KOSPI', decimals: 2, showOnHome: true },
  { secid: '1.588000', name: '科创50ETF华夏', decimals: 3, showOnHome: true },
  { secid: '1.588710', name: '科创半导体ETF', decimals: 3, showOnHome: true },
  { secid: '0.159583', name: '通信ETF', decimals: 3, showOnHome: true },
  { secid: '1.600584', name: '长电科技', decimals: 2, showOnHome: true },
  { secid: '1.603986', name: '兆易创新', decimals: 2, showOnHome: false },
  { secid: '0.300502', name: '新易盛', decimals: 2, showOnHome: false },
] as const;

const TRADING_REVALIDATE = 10;
const CLOSED_REVALIDATE = 3600;

/**
 * 批量接口只有一套缓存，取所有标的交易时段的并集（北京时间）：
 * A 股 9:30-15:00；韩国 KOSPI 8:00-14:30 → 合并为 8:00-15:00。
 */
function getRevalidate(now = new Date()): number {
  const formatted = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  const [hour, minute] = formatted.split(':').map(Number);
  const minutes = hour * 60 + minute;

  return minutes >= 8 * 60 && minutes < 15 * 60 ? TRADING_REVALIDATE : CLOSED_REVALIDATE;
}

interface EastMoneyBatchResponse {
  data: {
    diff: Array<{
      f2: number; // 最新价，fltt=2 时已换算好
      f3: number; // 涨跌幅（%）
      f4: number; // 涨跌额
      f12: string; // 代码
      f13: number; // 市场，拼成 secid
      f14: string; // 名称
      f124: number; // 更新时间戳（秒）
    }>;
  } | null;
}

/**
 * 唯一采集入口：从东方财富批量接口拉取实时行情。
 * 不读库、不写库——由 /api/quotes/collect 决定落库。
 * 拉取失败返回空数组，由调用方决定是否保留库里的旧数据。
 */
export async function fetchIndicesFromEastMoney(): Promise<IndexQuote[]> {
  const revalidate = getRevalidate();
  const secids = INDEX_CONFIG.map((config) => config.secid).join(',');
  // fltt=2 直接返回换算好的价格/涨跌幅，不再按指数、ETF 分别缩放
  const url = `https://push2.eastmoney.com/api/qt/ulist.np/get?secids=${secids}&fields=f12,f13,f14,f2,f3,f4,f124&invt=2&fltt=2&_cache=${revalidate}`;

  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://quote.eastmoney.com/' },
      next: { revalidate },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return [];

    const json = (await response.json()) as EastMoneyBatchResponse;
    const diff = json.data?.diff;
    if (!Array.isArray(diff)) return [];

    const bySecid = new Map(diff.map((item) => [`${item.f13}.${item.f12}`, item]));
    const results: IndexQuote[] = [];

    for (const config of INDEX_CONFIG) {
      const item = bySecid.get(config.secid);
      if (!item) continue;

      const { f2: priceRaw, f3: changePercentRaw, f4: changeRaw, f14: name, f124: timestampRaw } = item;
      // 东方财富偶尔把数值返回成字符串或 "-"，统一转成数字再校验
      const price = Number(priceRaw);
      const changePercent = Number(changePercentRaw);
      const change = Number(changeRaw);
      const timestamp = Number(timestampRaw);
      if (![price, changePercent, change].every(Number.isFinite)) continue;
      if (!Number.isFinite(timestamp) || timestamp <= 0) continue;

      results.push({
        code: config.secid,
        name: name || config.name,
        price,
        change,
        changePercent,
        decimals: config.decimals,
        updatedAt: new Date(timestamp * 1000).toISOString(),
        showOnHome: config.showOnHome,
      });
    }

    return results;
  } catch {
    return [];
  }
}

/**
 * 展示入口：从 Supabase 快照表读行情。
 * 采集与展示彻底解耦——前端只读库，不再直接触发东财请求。
 */
export async function getIndices(): Promise<IndexQuote[]> {
  return loadQuoteSnapshot();
}
