import { getSupabase } from '@/lib/supabase';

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
  type Row = { code: string; name: string; category: string; share: number; trade_date: string };
  const rows: Row[] = [];
  try {
    const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    // Supabase PostgREST 单次最多返回 1000 条，完整两年数据需要分页读取
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const result = await getSupabase()
        .from(TABLE)
        .select('code,name,category,share,trade_date')
        .gte('trade_date', since)
        .order('trade_date', { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (result.error) throw new Error(result.error.message);
      const page = (result.data ?? []) as Row[];
      rows.push(...page);
      if (page.length < pageSize) break;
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
