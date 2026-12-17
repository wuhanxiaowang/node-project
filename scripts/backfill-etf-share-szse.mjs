/**
 * 回补深市 ETF 历史份额（从深交所官方 xlsx 导出）
 *
 * 深交所没有「按单日查询」接口，但可以按日期区间导出 ETF 基金规模。
 * 实测窗口过大时导出会漏部分日期，因此按 60 天分段拉取后合并。
 *
 * 用法：
 *   node --env-file=.env.local scripts/backfill-etf-share-szse.mjs [起始日期] [结束日期]
 * 例：
 *   node --env-file=.env.local scripts/backfill-etf-share-szse.mjs 2024-09-24 2026-12-17
 */
import { createClient } from '@supabase/supabase-js';
import * as XLSX from 'xlsx';

const START_DATE = process.argv[2] ?? '2024-09-24';
const END_DATE = process.argv[3] ?? new Date().toISOString().slice(0, 10);
// 窗口过大时深交所导出会漏日期，实测 60 天窗口完整
const CHUNK_DAYS = 60;

const WATCHED = new Map([
  ['159915', { name: '创业板ETF易方达', category: '创业板' }],
  ['159977', { name: '创业板ETF天弘', category: '创业板' }],
]);

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('缺少环境变量：请设置 SUPABASE_URL 与 SUPABASE_SECRET_KEY（或 SUPABASE_SERVICE_ROLE_KEY）');
  process.exit(1);
}
const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function parseDate(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

function chunkRanges(start, end, maxDays) {
  const result = [];
  let cursor = parseDate(start);
  const last = parseDate(end);
  while (cursor <= last) {
    const chunkEnd = new Date(cursor.getTime() + (maxDays - 1) * 86400000);
    result.push([formatDate(cursor), formatDate(chunkEnd > last ? last : chunkEnd)]);
    cursor = new Date(chunkEnd.getTime() + 86400000);
  }
  return result;
}

async function fetchWindow(start, end) {
  const params = new URLSearchParams({
    SHOWTYPE: 'xlsx',
    CATALOGID: 'scsj_fund_jjgm',
    TABKEY: 'tab1',
    txtStart: start,
    txtEnd: end,
    jjlb: 'ETF',
    random: String(Math.random()),
  });
  const target = `https://www.szse.cn/api/report/ShowReport?${params}`;
  const response = await fetch(target, {
    headers: {
      Referer: 'https://www.szse.cn/market/fund/volume/etf/index.html',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/132.0.0.0 Safari/537.36',
    },
    signal: AbortSignal.timeout(60000),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const buffer = await response.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: null });

  const records = [];
  for (const row of rows) {
    const code = String(row['基金代码'] ?? '').trim().padStart(6, '0');
    const watched = WATCHED.get(code);
    if (!watched) continue;

    const tradeDate = String(row['日期'] ?? '').trim();
    const share = Number(String(row['基金规模(份)'] ?? '').replace(/,/g, '').trim());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tradeDate)) continue;
    if (!Number.isFinite(share) || share <= 0) continue;

    records.push({
      code,
      name: watched.name,
      category: watched.category,
      share: share / 1e8,
      trade_date: tradeDate,
      collected_at: new Date().toISOString(),
    });
  }
  return records;
}

async function fetchWindowWithRetry(start, end) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await fetchWindow(start, end);
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
  throw lastError;
}

const ranges = chunkRanges(START_DATE, END_DATE, CHUNK_DAYS);
console.log(`准备回补 ${WATCHED.size} 只深市 ETF，${ranges.length} 个区间（${START_DATE} ~ ${END_DATE}）`);

let batch = [];
let totalRecords = 0;
const failedRanges = [];

async function flush() {
  if (batch.length === 0) return;
  const { error } = await supabase.from('etf_share').upsert(batch, { onConflict: 'code,trade_date' });
  if (error) {
    console.error(`写入 Supabase 失败：${error.message}`);
    process.exit(1);
  }
  totalRecords += batch.length;
  batch = [];
}

for (const [start, end] of ranges) {
  try {
    const records = await fetchWindowWithRetry(start, end);
    batch.push(...records);
    console.log(`${start} ~ ${end}：${records.length} 条`);
    if (batch.length >= 1000) await flush();
  } catch (error) {
    failedRanges.push(`${start}~${end}`);
    console.error(`✗ ${start} ~ ${end}：${error.message}（重试 3 次仍失败）`);
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}

await flush();

console.log(`\n完成：写入 ${totalRecords} 条记录`);
if (failedRanges.length > 0) console.log(`失败区间 ${failedRanges.length} 个：${failedRanges.join(', ')}`);
const { count } = await supabase.from('etf_share').select('*', { count: 'exact', head: true });
console.log(`Supabase 当前总记录数：${count}`);
