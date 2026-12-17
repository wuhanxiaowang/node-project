import { getSupabase } from '@/lib/supabase';
import type { IndexQuote } from '@/lib/indices';

/** 行情快照表（每个标的 code 一行，重复写入覆盖） */
const TABLE = 'quote_snapshot';

type SnapshotRow = {
  code: string;
  name: string;
  price: number;
  change: number;
  change_percent: number;
  decimals: number;
  show_on_home: boolean;
  updated_at: string;
  synced_at: string;
};

function toRow(q: IndexQuote, syncedAt: string): SnapshotRow {
  return {
    code: q.code,
    name: q.name,
    price: q.price,
    change: q.change,
    change_percent: q.changePercent,
    decimals: q.decimals,
    show_on_home: q.showOnHome,
    updated_at: q.updatedAt,
    synced_at: syncedAt,
  };
}

function fromRow(row: SnapshotRow): IndexQuote {
  return {
    code: row.code,
    name: row.name,
    price: row.price,
    change: row.change,
    changePercent: row.change_percent,
    decimals: row.decimals,
    showOnHome: row.show_on_home,
    updatedAt: row.updated_at,
  };
}

/** 最近采集时间缓存，避免状态接口每次都打 Supabase */
let lastCollectedCache: { value: string | null; at: number } | null = null;
const STATUS_CACHE_MS = 60 * 1000;

/** 写入行情快照（upsert，按 code 覆盖）。返回写入条数。 */
export async function saveQuoteSnapshot(quotes: IndexQuote[]): Promise<number> {
  if (quotes.length === 0) return 0;
  const syncedAt = new Date().toISOString();
  const { error } = await getSupabase()
    .from(TABLE)
    .upsert(quotes.map((q) => toRow(q, syncedAt)), { onConflict: 'code' });
  if (error) throw new Error(`写入行情快照失败：${error.message}`);
  lastCollectedCache = { value: syncedAt, at: Date.now() };
  return quotes.length;
}

/**
 * 读取行情快照。失败时优雅返回空数组，不抛错——
 * 调用方据此决定是否回退到进程内存缓存。
 */
export async function loadQuoteSnapshot(): Promise<IndexQuote[]> {
  try {
    const { data, error } = await getSupabase()
      .from(TABLE)
      .select('code,name,price,change,change_percent,decimals,show_on_home,updated_at,synced_at');
    if (error) return [];
    return ((data ?? []) as SnapshotRow[]).map(fromRow);
  } catch {
    return [];
  }
}

/** 读取最近一次行情采集时间，供前端状态框显示倒计时 */
export async function getLastQuoteCollectedAt(): Promise<string | null> {
  if (lastCollectedCache && Date.now() - lastCollectedCache.at < STATUS_CACHE_MS) {
    return lastCollectedCache.value;
  }
  try {
    const { data, error } = await getSupabase()
      .from(TABLE)
      .select('synced_at')
      .order('synced_at', { ascending: false })
      .limit(1);
    const value = error || !data?.length ? null : (data[0] as { synced_at: string }).synced_at ?? null;
    lastCollectedCache = { value, at: Date.now() };
    return value;
  } catch {
    lastCollectedCache = { value: null, at: Date.now() };
    return null;
  }
}
