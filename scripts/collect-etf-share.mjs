/**
 * ETF 份额定时采集脚本（独立运行，无需启动 Next.js 服务）
 * 用法：
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/collect-etf-share.mjs
 * 建议：每个交易日 16:00 后执行一次
 *
 * 数据写入 Supabase 的 etf_share 表（建表语句见 DEPLOY.md）。
 */
import { createClient } from '@supabase/supabase-js';

const ETF_CONFIG = [
  { secid: '1.510300', code: '510300', name: '沪深300ETF华泰柏瑞', category: '沪深300' },
  { secid: '1.510310', code: '510310', name: '沪深300ETF易方达', category: '沪深300' },
  { secid: '1.510050', code: '510050', name: '上证50ETF华夏', category: '上证50' },
  { secid: '1.510500', code: '510500', name: '中证500ETF南方', category: '中证500' },
  { secid: '1.512100', code: '512100', name: '中证1000ETF南方', category: '中证1000' },
  { secid: '1.588000', code: '588000', name: '科创50ETF华夏', category: '科创50' },
  { secid: '1.588080', code: '588080', name: '科创50ETF易方达', category: '科创50' },
  { secid: '0.159915', code: '159915', name: '创业板ETF易方达', category: '创业板' },
  { secid: '0.159977', code: '159977', name: '创业板ETF天弘', category: '创业板' },
  { secid: '1.512480', code: '512480', name: '半导体ETF（国联安）', category: '半导体' },
  { secid: '1.512690', code: '512690', name: '酒ETF（鹏华）', category: '白酒' },
  { secid: '1.512660', code: '512660', name: '军工ETF（国泰）', category: '军工' },
  { secid: '1.515880', code: '515880', name: '通信ETF（国泰）', category: '通信5G' },
  { secid: '1.512170', code: '512170', name: '医疗ETF（华宝）', category: '医药医疗' },
  { secid: '1.515790', code: '515790', name: '光伏ETF（华泰柏瑞）', category: '光伏新能源' },
];

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('缺少环境变量：请设置 SUPABASE_URL 与 SUPABASE_SECRET_KEY（或旧版 SUPABASE_SERVICE_ROLE_KEY）');
  process.exit(1);
}
const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const now = new Date();
const tradeDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(now);

const records = [];
for (const etf of ETF_CONFIG) {
  try {
    const api = `https://push2.eastmoney.com/api/qt/stock/get?secid=${etf.secid}&fields=f57,f58,f84,f85&_t=${Date.now()}`;
    const response = await fetch(api, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(10000),
      cache: 'no-store',
    });
    if (!response.ok) continue;
    const json = await response.json();
    const share = json.data?.f84;
    if (!share || share <= 0) continue;

    records.push({
      code: etf.code,
      name: json.data?.f58 || etf.name,
      category: etf.category,
      share: share / 1e8,
      trade_date: tradeDate,
      collected_at: now.toISOString(),
    });
    console.log(`✓ ${etf.code} ${etf.name}: ${(share / 1e8).toFixed(2)} 亿份`);
  } catch (error) {
    console.error(`✗ ${etf.code} ${etf.name}: ${error.message}`);
  }
}

if (records.length === 0) {
  console.error('未能获取任何 ETF 份额数据，未写入数据库');
  process.exit(1);
}

const { error } = await supabase
  .from('etf_share')
  .upsert(records, { onConflict: 'code,trade_date' });
if (error) {
  console.error(`写入 Supabase 失败：${error.message}`);
  process.exit(1);
}

console.log(`\n完成：${records.length}/${ETF_CONFIG.length} 只，交易日 ${tradeDate}`);
