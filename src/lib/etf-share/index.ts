import { getSupabase } from '@/lib/supabase';
import { SECTOR_ETF_CONFIG } from '@/lib/sector-share/config';

/** 当前追踪的 9 只宽基 ETF：7 只沪市 + 2 只创业板，均可回补历史份额 */
export const ETF_CONFIG = [
  { secid: '1.510300', code: '510300', name: '沪深300ETF华泰柏瑞', category: '沪深300' },
  { secid: '1.510310', code: '510310', name: '沪深300ETF易方达', category: '沪深300' },
  { secid: '1.510050', code: '510050', name: '上证50ETF华夏', category: '上证50' },
  { secid: '1.510500', code: '510500', name: '中证500ETF南方', category: '中证500' },
  { secid: '1.512100', code: '512100', name: '中证1000ETF南方', category: '中证1000' },
  { secid: '1.588000', code: '588000', name: '科创50ETF华夏', category: '科创50' },
  { secid: '1.588080', code: '588080', name: '科创50ETF易方达', category: '科创50' },
  { secid: '0.159915', code: '159915', name: '创业板ETF易方达', category: '创业板' },
  { secid: '0.159977', code: '159977', name: '创业板ETF天弘', category: '创业板' },
] as const;

/** 宽基 9 只 + 行业主题 6 只：每日定时采集一次，统一写 etf_share 表 */
export const ALL_ETF_CONFIG = [...ETF_CONFIG, ...SECTOR_ETF_CONFIG] as const;

export interface EtfShareRecord {
  code: string;
  name: string;
  category: string;
  /** 份额（亿份） */
  share: number;
  collectedAt: string;
  tradeDate: string;
}

/** 数据库表名（在 Supabase SQL Editor 里创建，建表语句见 DEPLOY.md） */
const TABLE = 'etf_share';

/** 上交所 ETF 份额全量快照（行业 ETF 用它，东财实时接口在部分网络环境不可达） */
async function fetchSseSectorShares(): Promise<Map<string, { share: number; tradeDate: string }>> {
  const params = new URLSearchParams({
    isPagination: 'true',
    'pageHelp.pageSize': '10000',
    'pageHelp.pageNo': '1',
    'pageHelp.beginPage': '1',
    'pageHelp.cacheSize': '1',
    'pageHelp.endPage': '1',
    sqlId: 'COMMON_SSE_ZQPZ_ETFZL_XXPL_ETFGM_SEARCH_L',
  });
  const response = await fetch(`https://query.sse.com.cn/commonQuery.do?${params}`, {
    headers: {
      Referer: 'https://www.sse.com.cn/',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/88.0 Safari/537.36',
    },
    signal: AbortSignal.timeout(15000),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`上交所接口返回 ${response.status}`);
  const json = (await response.json()) as {
    result?: { SEC_CODE: string; TOT_VOL: string; STAT_DATE: string }[];
  };
  const wanted = new Set(SECTOR_ETF_CONFIG.map((etf) => etf.code));
  const map = new Map<string, { share: number; tradeDate: string }>();
  for (const row of json.result ?? []) {
    if (!wanted.has(row.SEC_CODE)) continue;
    const vol = Number(row.TOT_VOL);
    if (!Number.isFinite(vol) || vol <= 0) continue;
    map.set(row.SEC_CODE, { share: vol / 1e4, tradeDate: row.STAT_DATE });
  }
  return map;
}

/** 抓取全部 ETF 当日份额，upsert 到 Supabase（同一天重复采集会覆盖） */
export async function collectEtfShares(): Promise<{
  count: number;
  tradeDate: string;
  records: EtfShareRecord[];
}> {
  const now = new Date();
  const nowTradeDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

  const [broadResults, sectorMap] = await Promise.all([
    Promise.all(
      ETF_CONFIG.map(async (etf): Promise<EtfShareRecord | null> => {
        try {
          const url = `https://push2.eastmoney.com/api/qt/stock/get?secid=${etf.secid}&fields=f57,f58,f84,f85&_t=${Date.now()}`;
          const response = await fetch(url, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(10000),
            cache: 'no-store',
          });
          if (!response.ok) return null;
          const json = (await response.json()) as {
            data?: { f57: string; f58: string; f84: number };
          };
          const share = json.data?.f84;
          if (!share || share <= 0) return null;
          return {
            code: etf.code,
            name: json.data?.f58 || etf.name,
            category: etf.category,
            share: share / 1e8,
            collectedAt: now.toISOString(),
            tradeDate: nowTradeDate,
          } satisfies EtfShareRecord;
        } catch {
          return null;
        }
      }),
    ),
    fetchSseSectorShares().catch(() => new Map<string, { share: number; tradeDate: string }>()),
  ]);

  const sectorRecords: EtfShareRecord[] = SECTOR_ETF_CONFIG.flatMap((etf) => {
    const item = sectorMap.get(etf.code);
    if (!item) return [];
    return [{
      code: etf.code,
      name: etf.name,
      category: etf.category,
      share: item.share,
      collectedAt: now.toISOString(),
      tradeDate: item.tradeDate || nowTradeDate,
    } satisfies EtfShareRecord];
  });

  const records = [
    ...broadResults.filter((r): r is EtfShareRecord => r !== null),
    ...sectorRecords,
  ];
  if (records.length === 0) throw new Error('未能获取任何 ETF 份额数据');

  const { error } = await getSupabase()
    .from(TABLE)
    .upsert(
      records.map((r) => ({
        code: r.code,
        name: r.name,
        category: r.category,
        share: r.share,
        trade_date: r.tradeDate,
        collected_at: r.collectedAt,
      })),
      { onConflict: 'code,trade_date' },
    );
  if (error) throw new Error(`写入 Supabase 失败：${error.message}`);

  return { count: records.length, tradeDate: records[0].tradeDate, records };
}

export interface EtfShareHistory {
  dates: string[];
  series: { code: string; name: string; category: string; data: (number | null)[] }[];
  /** 未配置凭证或查询失败时的提示，正常为空字符串 */
  error?: string;
}

/** 份额每天只采集一次，8 小时内重复访问直接复用结果；手动采集会主动清缓存 */
const HISTORY_CACHE_MS = 8 * 60 * 60 * 1000;
/** broad = 宽基 9 只，sector = 行业主题 6 只；两页数据隔离，互不覆盖 */
export type EtfShareScope = 'broad' | 'sector';
const historyCache = new Map<string, { value: EtfShareHistory; expiresAt: number }>();
const historyInflight = new Map<string, Promise<EtfShareHistory>>();

/** 采集成功后调用，让下一次读取立即拿到最新份额 */
export function invalidateEtfShareHistoryCache() {
  historyCache.clear();
}

/** 读取历史份额，按日期升序（异步，走 Supabase） */
export async function getEtfShareHistory(
  days = 365,
  scope: EtfShareScope = 'broad',
): Promise<EtfShareHistory> {
  const key = `${scope}:${days}`;
  const cached = historyCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const inflight = historyInflight.get(key);
  if (inflight) return inflight;

  const task = loadEtfShareHistory(days, scope);
  historyInflight.set(key, task);
  try {
    const value = await task;
    if (!value.error) {
      historyCache.set(key, { value, expiresAt: Date.now() + HISTORY_CACHE_MS });
    }
    return value;
  } finally {
    historyInflight.delete(key);
  }
}

/** 行业主题看板专用入口，只返回 6 只行业 ETF 的份额序列 */
export function getSectorShareHistory(days = 4500): Promise<EtfShareHistory> {
  return getEtfShareHistory(days, 'sector');
}

async function loadEtfShareHistory(days: number, scope: EtfShareScope): Promise<EtfShareHistory> {
  type Row = { code: string; name: string; category: string; share: number; trade_date: string };
  const rows: Row[] = [];
  try {
    const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const supabase = getSupabase();

    // 优先走 Supabase RPC：数据库内部一条 SQL 查完，一次 HTTP 响应返回全部数据。
    // 如果还没有在 SQL Editor 创建这个函数，自动回退到下面的分页方式，页面不会报错。
    const rpc = await supabase.rpc('get_etf_share_history', { since_date: since });
    if (!rpc.error && Array.isArray(rpc.data)) {
      rows.push(...(rpc.data as Row[]));
    } else {
      // Supabase PostgREST 单次最多返回 1000 条。
      // 先取总数，再并行拉取各页，避免 4 页串行等待拖慢页面。
      const pageSize = 1000;
      const countResult = await supabase
        .from(TABLE)
        .select('*', { count: 'exact', head: true })
        .gte('trade_date', since);
      if (countResult.error) throw new Error(countResult.error.message);

      const total = countResult.count ?? 0;
      const pageCount = Math.ceil(total / pageSize);
      if (pageCount > 0) {
        const pages = await Promise.all(
          Array.from({ length: pageCount }, (_, page) =>
            supabase
              .from(TABLE)
              .select('code,name,category,share,trade_date')
              .gte('trade_date', since)
              .order('trade_date', { ascending: true })
              .order('code', { ascending: true })
              .range(page * pageSize, (page + 1) * pageSize - 1)),
        );
        for (const result of pages) {
          if (result.error) throw new Error(result.error.message);
          rows.push(...((result.data ?? []) as Row[]));
        }
      }
    }
  } catch (err) {
    // 优雅降级：未配置 Supabase 时页面仍可打开，只是显示空状态
    return {
      dates: [],
      series: [],
      error: err instanceof Error ? err.message : '读取 Supabase 失败',
    };
  }

  const dates = [...new Set(rows.map((r) => r.trade_date))].sort();
  const byCode = new Map<string, Row[]>();
  for (const row of rows) {
    const list = byCode.get(row.code);
    if (list) list.push(row);
    else byCode.set(row.code, [row]);
  }

  const config = scope === 'sector' ? SECTOR_ETF_CONFIG : ETF_CONFIG;
  const series = config.filter((etf) => byCode.has(etf.code)).map((etf) => {
    const items = byCode.get(etf.code)!;
    const map = new Map(items.map((r) => [r.trade_date, r.share]));
    return {
      code: etf.code,
      name: etf.name,
      category: etf.category,
      data: dates.map((d) => map.get(d) ?? null),
    };
  });

  return { dates, series };
}
