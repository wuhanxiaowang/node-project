import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** 采集的宽基 ETF（含创业板），secid 前缀 1=上交所 0=深交所 */
export const ETF_CONFIG = [
  { secid: '1.510300', code: '510300', name: '沪深300ETF华泰柏瑞', category: '沪深300' },
  { secid: '1.510310', code: '510310', name: '沪深300ETF易方达', category: '沪深300' },
  { secid: '0.159919', code: '159919', name: '沪深300ETF嘉实', category: '沪深300' },
  { secid: '1.510050', code: '510050', name: '上证50ETF华夏', category: '上证50' },
  { secid: '1.510500', code: '510500', name: '中证500ETF南方', category: '中证500' },
  { secid: '1.512100', code: '512100', name: '中证1000ETF南方', category: '中证1000' },
  { secid: '1.588000', code: '588000', name: '科创50ETF华夏', category: '科创50' },
  { secid: '0.159915', code: '159915', name: '创业板ETF易方达', category: '创业板' },
  { secid: '0.159977', code: '159977', name: '创业板ETF天弘', category: '创业板' },
] as const;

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

let client: SupabaseClient | null = null;

/**
 * 懒加载 Supabase 客户端。
 * 只在真正读写数据时才要求环境变量，避免构建阶段因缺凭证直接失败。
 */
function getSupabase(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  // 新推荐 sb_secret_...（SUPABASE_SECRET_KEY），兼容旧版 JWT service_role（SUPABASE_SERVICE_ROLE_KEY）
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      '未配置 Supabase 环境变量，请在 .env.local（本地）或运行环境（线上）设置 SUPABASE_URL 与 SUPABASE_SECRET_KEY（或旧版 SUPABASE_SERVICE_ROLE_KEY）',
    );
  }
  if (!client) {
    client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      // 份额追踪需要每次拿到最新数据，禁用 Next 的服务端 fetch 缓存
      global: {
        fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
      },
    });
  }
  return client;
}

/** 抓取全部 ETF 当日份额，upsert 到 Supabase（同一天重复采集会覆盖） */
export async function collectEtfShares(): Promise<{
  count: number;
  tradeDate: string;
  records: EtfShareRecord[];
}> {
  const results: (EtfShareRecord | null)[] = await Promise.all(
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

        const now = new Date();
        const tradeDate = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Shanghai',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(now);

        return {
          code: etf.code,
          name: json.data?.f58 || etf.name,
          category: etf.category,
          share: share / 1e8,
          collectedAt: now.toISOString(),
          tradeDate,
        } satisfies EtfShareRecord;
      } catch {
        return null;
      }
    }),
  );

  const records = results.filter((r): r is EtfShareRecord => r !== null);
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

/** 读取历史份额，按日期升序（异步，走 Supabase） */
export async function getEtfShareHistory(days = 365): Promise<{
  dates: string[];
  series: { code: string; name: string; category: string; data: (number | null)[] }[];
  /** 未配置凭证或查询失败时的提示，正常为空字符串 */
  error?: string;
}> {
  let data: unknown[];
  try {
    const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const result = await getSupabase()
      .from(TABLE)
      .select('code,name,category,share,trade_date')
      .gte('trade_date', since)
      .order('trade_date', { ascending: true });
    if (result.error) throw new Error(result.error.message);
    data = result.data ?? [];
  } catch (err) {
    // 优雅降级：未配置 Supabase 时页面仍可打开，只是显示空状态
    return {
      dates: [],
      series: [],
      error: err instanceof Error ? err.message : '读取 Supabase 失败',
    };
  }

  type Row = { code: string; name: string; category: string; share: number; trade_date: string };
  const rows = data as Row[];
  const dates = [...new Set(rows.map((r) => r.trade_date))].sort();
  const byCode = new Map<string, Row[]>();
  for (const row of rows) {
    const list = byCode.get(row.code);
    if (list) list.push(row);
    else byCode.set(row.code, [row]);
  }

  const series = ETF_CONFIG.filter((etf) => byCode.has(etf.code)).map((etf) => {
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
