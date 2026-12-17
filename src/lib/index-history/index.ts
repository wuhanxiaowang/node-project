import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { INDEX_CONFIG, getIndexConfig, isIndexKey, DEFAULT_INDEX_KEY, type IndexConfig } from './config';

/**
 * 宽基指数历史日线（收盘价）：本地快照优先 + 失败回退，支持多指数切换。
 * API 路由与服务启动预热共用本模块，避免两套逻辑分叉。
 *
 * 数据源：新浪财经日K线（东财 push2his 在部分网络环境不可达）。
 * - 快照新鲜（6 小时内）：直接返回，不打上游，规避限流
 * - 快照过期：拉新成功则覆盖，失败则回退旧快照（历史仍可见）
 * - 无快照且失败：返回空序列，前端自动隐藏指数线
 * - 每个指数独立快照文件、独立并发合并，互不干扰
 */

interface SinaKline {
  day: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
}

export interface IndexHistory {
  dates: string[];
  close: number[];
  name: string;
  /** 当前指数 key */
  key?: string;
  error?: string;
  source?: 'fresh' | 'snapshot' | 'stale' | 'empty';
  savedAt?: number;
}

interface Snapshot extends IndexHistory {
  savedAt: number;
  lastAttemptAt: number;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const FRESH_MS = 6 * 60 * 60 * 1000;
const RETRY_COOLDOWN_MS = 10 * 60 * 1000;
const DATALEN = 4000;
const BEG = '2020-01-01';

/** 每个指数独立的并发合并器 */
const inflightByKey = new Map<string, Promise<IndexHistory>>();

function snapshotPath(key: string): string {
  return path.join(DATA_DIR, `index-history-${key}.json`);
}

function buildUpstreamUrl(config: IndexConfig): string {
  const params = new URLSearchParams({
    symbol: config.symbol,
    scale: '240',
    ma: 'no',
    datalen: String(DATALEN),
  });
  return `https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?${params.toString()}`;
}

const UA_POOL = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
];

async function fetchKlines(config: IndexConfig): Promise<SinaKline[]> {
  let lastErr = '上游未返回K线数据';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(buildUpstreamUrl(config), {
        headers: {
          'User-Agent': UA_POOL[attempt % UA_POOL.length],
          Referer: 'https://finance.sina.com.cn/',
          Accept: 'application/json, text/plain, */*',
        },
        signal: AbortSignal.timeout(10000),
        cache: 'no-store',
      });
      if (!response.ok) {
        lastErr = `上游返回 ${response.status}`;
      } else {
        const text = await response.text();
        if (text.trim()) {
          const json = JSON.parse(text) as SinaKline[];
          if (Array.isArray(json) && json.length > 0) return json;
          lastErr = '上游未返回K线数据';
        }
      }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : '请求指数历史失败';
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
  }
  throw new Error(lastErr);
}

function parseKlines(klines: SinaKline[]): { dates: string[]; close: number[] } {
  const dates: string[] = [];
  const close: number[] = [];
  for (const item of klines) {
    const date = item.day;
    const price = Number(item.close);
    if (!date || date < BEG || !Number.isFinite(price)) continue;
    dates.push(date);
    close.push(price);
  }
  return { dates, close };
}

async function readSnapshot(key: string): Promise<Snapshot | null> {
  try {
    const text = await readFile(snapshotPath(key), 'utf8');
    const parsed = JSON.parse(text) as Snapshot;
    if (!Array.isArray(parsed.dates) || !Array.isArray(parsed.close)) return null;
    if (parsed.dates.length === 0 || parsed.dates.length !== parsed.close.length) return null;
    if (typeof parsed.savedAt !== 'number' || typeof parsed.lastAttemptAt !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

async function writeSnapshot(key: string, snapshot: Snapshot): Promise<void> {
  try {
    await mkdir(DATA_DIR, { recursive: true });
    const target = snapshotPath(key);
    const tmp = `${target}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(snapshot), 'utf8');
    await rename(tmp, target);
  } catch (err) {
    console.error(`[index-history:${key}] 写快照失败：`, err instanceof Error ? err.message : err);
  }
}

function toPayload(key: string, snapshot: Snapshot, source: IndexHistory['source'], error?: string): IndexHistory {
  return {
    dates: snapshot.dates,
    close: snapshot.close,
    name: snapshot.name,
    key,
    source,
    savedAt: snapshot.savedAt,
    ...(error ? { error } : {}),
  };
}

async function resolve(key: string): Promise<IndexHistory> {
  const config = getIndexConfig(key);
  const snapshot = await readSnapshot(key);
  const now = Date.now();

  if (snapshot && now - snapshot.savedAt < FRESH_MS) {
    return toPayload(key, snapshot, 'snapshot');
  }
  if (snapshot && now - snapshot.lastAttemptAt < RETRY_COOLDOWN_MS) {
    return toPayload(key, snapshot, 'stale', '上游限流中，使用最近一次成功的快照');
  }

  const attemptAt = Date.now();
  try {
    const klines = await fetchKlines(config);
    const { dates, close } = parseKlines(klines);
    if (dates.length === 0) throw new Error('K线解析后无有效数据');
    const fresh: Snapshot = {
      dates,
      close,
      name: config.name,
      key,
      savedAt: Date.now(),
      lastAttemptAt: attemptAt,
    };
    await writeSnapshot(key, fresh);
    return toPayload(key, fresh, 'fresh');
  } catch (err) {
    const message = err instanceof Error ? err.message : '获取指数历史失败';
    if (snapshot) {
      const stale: Snapshot = { ...snapshot, lastAttemptAt: attemptAt };
      await writeSnapshot(key, stale);
      return toPayload(key, stale, 'stale', `上游拉取失败（${message}），使用历史快照`);
    }
    return { dates: [], close: [], name: config.name, key, source: 'empty', error: message };
  }
}

/** 获取指数历史；key 非法时回退到默认指数。并发请求按 key 合并 */
export async function getIndexHistory(key?: string | null): Promise<IndexHistory> {
  const validKey = key && isIndexKey(key) ? key : DEFAULT_INDEX_KEY;
  let task = inflightByKey.get(validKey);
  if (!task) {
    task = resolve(validKey).finally(() => {
      inflightByKey.delete(validKey);
    });
    inflightByKey.set(validKey, task);
  }
  return task;
}

/**
 * 服务启动预热：依次拉全部指数快照，指数之间错开 1.5 秒降低限流概率。
 * 不 await：预热可能重试到数十秒，不能阻塞服务启动。
 */
export async function warmupIndexHistory(): Promise<void> {
  for (let i = 0; i < INDEX_CONFIG.length; i++) {
    const config = INDEX_CONFIG[i];
    try {
      const result = await getIndexHistory(config.key);
      if (result.dates?.length) {
        console.log(`[index-history:${config.key}] 预热完成：${result.dates.length} 个交易日，来源 ${result.source ?? 'unknown'}`);
      } else {
        console.warn(`[index-history:${config.key}] 预热未取到数据：${result.error ?? '未知原因'}`);
      }
    } catch (err) {
      console.warn(`[index-history:${config.key}] 预热失败：`, err instanceof Error ? err.message : err);
    }
    if (i < INDEX_CONFIG.length - 1) {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}
