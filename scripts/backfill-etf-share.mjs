/**
 * 回补沪市 ETF 历史份额（从上交所官方接口）
 *
 * 背景：
 * - 上交所 query.sse.com.cn 可按任意历史交易日查询 ETF 份额，能回补历史
 * - 深交所只有当日快照，159 开头的 ETF 无法回补，只能每日采集累积
 *
 * 用法：
 *   node --env-file=.env.local scripts/backfill-etf-share.mjs [天数]
 * 例：回补近 3 个月（约 90 个自然日）
 *   node --env-file=.env.local scripts/backfill-etf-share.mjs 90
 */
import { createClient } from '@supabase/supabase-js';

const DAYS = Number(process.argv[2] ?? 90);
if (!Number.isFinite(DAYS) || DAYS <= 0) {
  console.error('天数参数无效，应为正整数，如 90');
  process.exit(1);
}

/** 需要回补的沪市 ETF（secid 前缀 1 = 上交所，交易所代码 510/588 开头） */
const SSE_ETFS = [
  { code: '510300', name: '沪深300ETF华泰柏瑞', category: '沪深300' },
  { code: '510310', name: '沪深300ETF易方达', category: '沪深300' },
  { code: '510050', name: '上证50ETF华夏', category: '上证50' },
  { code: '510500', name: '中证500ETF南方', category: '中证500' },
  { code: '512100', name: '中证1000ETF南方', category: '中证1000' },
  { code: '588000', name: '科创50ETF华夏', category: '科创50' },
];
const CODE_SET = new Set(SSE_ETFS.map((e) => e.code));

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('缺少环境变量：请设置 SUPABASE_URL 与 SUPABASE_SECRET_KEY（或 SUPABASE_SERVICE_ROLE_KEY）');
  process.exit(1);
}
const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** 取近 DAYS 天的北京时间日期列表（YYYY-MM-DD），跳过周末 */
function recentDates(days) {
  const list = [];
  const now = new Date();
  for (let i = days; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000);
    const day = d.getUTCDay();
    if (day === 0 || day === 6) continue; // 跳过周末
    list.push(d.toISOString().slice(0, 10));
  }
  return list;
}

/** 查询上交所某交易日的 ETF 份额，返回 code -> 份额（亿份） */
async function fetchSseShares(date) {
  const params = new URLSearchParams({
    isPagination: 'true',
    'pageHelp.pageSize': '10000',
    'pageHelp.pageNo': '1',
    'pageHelp.beginPage': '1',
    'pageHelp.cacheSize': '1',
    'pageHelp.endPage': '1',
    sqlId: 'COMMON_SSE_ZQPZ_ETFZL_XXPL_ETFGM_SEARCH_L',
    STAT_DATE: date,
  });
  const response = await fetch(`https://query.sse.com.cn/commonQuery.do?${params}`, {
    headers: {
      Referer: 'https://www.sse.com.cn/',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/88.0 Safari/537.36',
    },
    signal: AbortSignal.timeout(15000),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const json = await response.json();
  const rows = json.result || [];
  const map = new Map();
  for (const r of rows) {
    const code = r.SEC_CODE;
    if (!CODE_SET.has(code)) continue;
    const vol = Number(r.TOT_VOL);
    // 上交所 TOT_VOL 单位是万份，乘 10000 转份，再除 1e8 转亿份 => 直接 /1e4
    if (Number.isFinite(vol) && vol > 0) map.set(code, vol / 1e4);
  }
  return map;
}

/** 网络抖动重试：最多 3 次，间隔递增，避免长周期回补因单次失败缺数据 */
async function fetchSseSharesWithRetry(date) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await fetchSseShares(date);
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
  throw lastError;
}

const dates = recentDates(DAYS);
console.log(`准备回补 ${dates.length} 个交易日（近 ${DAYS} 天），沪市 ${SSE_ETFS.length} 只 ETF`);

let totalRecords = 0;
let successDays = 0;
let batch = [];
const failedDates = [];

/** 批量 upsert 并清空缓冲区 */
async function flush() {
  if (batch.length === 0) return;
  const { error } = await supabase.from('etf_share').upsert(batch, { onConflict: 'code,trade_date' });
  if (error) {
    console.error(`\n写入 Supabase 失败：${error.message}`);
    process.exit(1);
  }
  totalRecords += batch.length;
  batch = [];
}

for (let i = 0; i < dates.length; i++) {
  const date = dates[i];
  try {
    const shares = await fetchSseSharesWithRetry(date);
    if (shares.size === 0) {
      // 非交易日（节假日）或当日数据尚未发布，跳过
      continue;
    }
    for (const etf of SSE_ETFS) {
      const share = shares.get(etf.code);
      if (share == null) continue;
      batch.push({
        code: etf.code,
        name: etf.name,
        category: etf.category,
        share,
        trade_date: date,
        collected_at: new Date().toISOString(),
      });
    }
    successDays++;
    // 每处理 20 个日期输出一次，避免长周期回补日志爆炸
    if ((i + 1) % 20 === 0 || i === dates.length - 1) {
      console.log(`进度 ${i + 1}/${dates.length}：已记录 ${successDays} 个交易日，当前 ${date}`);
    }
  } catch (error) {
    failedDates.push(date);
    console.error(`✗ ${date}: ${error.message}（重试 3 次仍失败）`);
  }
  // 每 20 天批量 upsert 一次，减少接口调用
  if (batch.length >= 20 * SSE_ETFS.length) await flush();
  // 延迟 500ms，降低被上交所限流的概率
  await new Promise((resolve) => setTimeout(resolve, 500));
}

// 兜底：写入最后不足一批的数据
await flush();

console.log(`\n完成：${successDays} 个交易日，写入 ${totalRecords} 条记录`);
if (failedDates.length > 0) {
  console.log(`失败日期 ${failedDates.length} 个：${failedDates.join(', ')}`);
}
const { count } = await supabase.from('etf_share').select('*', { count: 'exact', head: true });
console.log(`Supabase 当前总记录数：${count}`);
