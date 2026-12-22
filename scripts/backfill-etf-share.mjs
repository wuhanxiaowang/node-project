/**
 * 回补沪市 ETF 历史份额（从上交所官方接口）
 *
 * 背景：
 * - 上交所 query.sse.com.cn 可按任意历史交易日查询 ETF 份额
 * - 深市 ETF 历史回补见 scripts/backfill-etf-share-szse.mjs
 *
 * 用法：
 *   node --env-file=.env.local scripts/backfill-etf-share.mjs [天数]
 *   node --env-file=.env.local scripts/backfill-etf-share.mjs --start 2015-01-01 --end 2019-12-31 [--sector]
 * 例：回补近 3 个月（约 90 个自然日）
 *   node --env-file=.env.local scripts/backfill-etf-share.mjs 90
 * 例：从 2020-01-01 至今（约 2542 个自然日）
 *   node --env-file=.env.local scripts/backfill-etf-share.mjs 2542
 * 例：回补 2015-2019 年区间，含行业主题 6 只
 *   node --env-file=.env.local scripts/backfill-etf-share.mjs --start 2015-01-01 --end 2019-12-31 --sector
 */
import { createClient } from '@supabase/supabase-js';

const IS_SECTOR = process.argv.includes('--sector');
const argValue = (flag) => {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
};
const START_DATE = argValue('--start');
const END_DATE = argValue('--end');
const DAYS = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 90);
if (!START_DATE && (!Number.isFinite(DAYS) || DAYS <= 0)) {
  console.error('天数参数无效，应为正整数，如 90');
  process.exit(1);
}

/** 宽基沪市 ETF（secid 前缀 1 = 上交所） */
const BROAD_ETFS = [
  { code: '510300', name: '沪深300ETF华泰柏瑞', category: '沪深300' },
  { code: '510310', name: '沪深300ETF易方达', category: '沪深300' },
  { code: '510050', name: '上证50ETF华夏', category: '上证50' },
  { code: '510500', name: '中证500ETF南方', category: '中证500' },
  { code: '512100', name: '中证1000ETF南方', category: '中证1000' },
  { code: '588000', name: '科创50ETF华夏', category: '科创50' },
  { code: '588080', name: '科创50ETF易方达', category: '科创50' },
];

/** 行业主题 6 只（每个方向一只，category 存方向名） */
const SECTOR_ETFS = [
  { code: '512480', name: '半导体ETF（国联安）', category: '半导体' },
  { code: '512690', name: '酒ETF（鹏华）', category: '白酒' },
  { code: '512660', name: '军工ETF（国泰）', category: '军工' },
  { code: '515880', name: '通信ETF（国泰）', category: '通信5G' },
  { code: '512170', name: '医疗ETF（华宝）', category: '医药医疗' },
  { code: '515790', name: '光伏ETF（华泰柏瑞）', category: '光伏新能源' },
];

const SSE_ETFS = IS_SECTOR ? SECTOR_ETFS : BROAD_ETFS;
const CODE_SET = new Set(SSE_ETFS.map((e) => e.code));

/** 并发度与请求间隔：3 并发 + 250ms 间隔，避免长周期回补耗时过久或触发限流 */
const CONCURRENCY = 3;
const REQUEST_DELAY_MS = 250;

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

/** 取 [start, end] 闭区间内的工作日列表（YYYY-MM-DD），跳过周末 */
function dateRange(start, end) {
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  const last = Date.UTC(ey, em - 1, ed);
  const list = [];
  for (let ts = Date.UTC(sy, sm - 1, sd); ts <= last; ts += 86400000) {
    const d = new Date(ts);
    const day = d.getUTCDay();
    if (day === 0 || day === 6) continue;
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

const dates = START_DATE && END_DATE ? dateRange(START_DATE, END_DATE) : recentDates(DAYS);
console.log(
  `准备回补 ${dates.length} 个交易日（${START_DATE && END_DATE ? `${START_DATE} ~ ${END_DATE}` : `近 ${DAYS} 天`}），${IS_SECTOR ? '行业主题' : '宽基'} ${SSE_ETFS.length} 只 ETF，并发 ${CONCURRENCY}`,
);

let totalRecords = 0;
let successDays = 0;
let completed = 0;
let nextIndex = 0;
const failedDates = [];

async function flushBatch(batch) {
  if (batch.length === 0) return;
  const { error } = await supabase.from('etf_share').upsert(batch, { onConflict: 'code,trade_date' });
  if (error) {
    console.error(`\n写入 Supabase 失败：${error.message}`);
    process.exit(1);
  }
  totalRecords += batch.length;
  batch.length = 0;
}

async function worker() {
  let batch = [];
  while (true) {
    const index = nextIndex++;
    if (index >= dates.length) break;

    const date = dates[index];
    try {
      const shares = await fetchSseSharesWithRetry(date);
      if (shares.size > 0) {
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
        if (batch.length >= 20 * SSE_ETFS.length) await flushBatch(batch);
      }
    } catch (error) {
      failedDates.push(date);
      console.error(`✗ ${date}: ${error.message}（重试 3 次仍失败）`);
    }

    completed++;
    if (completed % 50 === 0 || completed === dates.length) {
      console.log(`进度 ${completed}/${dates.length}：已记录 ${successDays} 个交易日，最近 ${date}`);
    }
    await new Promise((resolve) => setTimeout(resolve, REQUEST_DELAY_MS));
  }
  // 每个 worker 写入自己最后不足一批的数据
  await flushBatch(batch);
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

console.log(`\n完成：${successDays} 个交易日，写入 ${totalRecords} 条记录`);
if (failedDates.length > 0) {
  failedDates.sort();
  console.log(`失败日期 ${failedDates.length} 个：${failedDates.join(', ')}`);
}
const { count } = await supabase.from('etf_share').select('*', { count: 'exact', head: true });
console.log(`Supabase 当前总记录数：${count}`);
