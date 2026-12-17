import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * 沪深300 指数历史日线（收盘价）：本地快照优先 + 失败回退。
 * API 路由与服务启动预热共用本模块，避免两套逻辑分叉。
 *
 * 数据源：新浪财经 sh000300 日K线（东财 push2his 在部分网络环境不可达）。
 *
 * - 快照新鲜（6 小时内）：直接返回，不打上游，规避限流
 * - 快照过期：拉新成功则覆盖，失败则回退旧快照（历史仍可见）
 * - 无快照且失败：返回空序列，前端自动隐藏指数线
 */

/** 新浪日K线返回项 */
interface SinaKline {
  day: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
}

export interface IndexHistory {
  /** 日期与收盘价一一对应，均为升序 */
  dates: string[];
  close: number[];
  name: string;
  /** 获取失败时的提示，正常为空字符串 */
  error?: string;
  /** 数据来源：fresh=刚拉取，snapshot=命中新鲜快照，stale=回退旧快照，empty=无数据 */
  source?: 'fresh' | 'snapshot' | 'stale' | 'empty';
  /** 快照写入时间戳（毫秒） */
  savedAt?: number;
}

interface Snapshot extends IndexHistory {
  savedAt: number;
  /** 最近一次尝试拉新的时间（无论成败），用于失败后的重试冷却 */
  lastAttemptAt: number;
}

const SNAPSHOT_FILE = path.join(process.cwd(), 'data', 'index-history.json');
const FRESH_MS = 6 * 60 * 60 * 1000;
const RETRY_COOLDOWN_MS = 10 * 60 * 1000;
/** 拉取足够多的日K，再按 BEG 过滤，确保覆盖 2020 至今 */
const DATALEN = 4000;
const BEG = '2020-01-01';

/** 并发请求合并：同一时刻只拉一次上游 */
let inflight: Promise<IndexHistory> | null = null;

/**
 * 新浪财经日K线接口（沪深300：sh000300）。
 * 东财 push2his 域名在部分网络环境（尤其境外/受限出口）不可达，
 * 新浪接口实测可稳定返回 2020 至今的完整日线，改为主数据源。
 */
function buildUpstreamUrl(): string {
  const params = new URLSearchParams({
    symbol: 'sh000300',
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

async function fetchKlines(): Promise<SinaKline[]> {
  let lastErr = '上游未返回K线数据';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(buildUpstreamUrl(), {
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
    // 按 BEG 截断，避免返回过多历史（新浪默认从 2010 年起）
    if (!date || date < BEG || !Number.isFinite(price)) continue;
    dates.push(date);
    close.push(price);
  }
  return { dates, close };
}

async function readSnapshot(): Promise<Snapshot | null> {
  try {
    const text = await readFile(SNAPSHOT_FILE, 'utf8');
    const parsed = JSON.parse(text) as Snapshot;
    if (!Array.isArray(parsed.dates) || !Array.isArray(parsed.close)) return null;
    if (parsed.dates.length === 0 || parsed.dates.length !== parsed.close.length) return null;
    if (typeof parsed.savedAt !== 'number' || typeof parsed.lastAttemptAt !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

async function writeSnapshot(snapshot: Snapshot): Promise<void> {
  try {
    await mkdir(path.dirname(SNAPSHOT_FILE), { recursive: true });
    const tmp = `${SNAPSHOT_FILE}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(snapshot), 'utf8');
    await rename(tmp, SNAPSHOT_FILE);
  } catch (err) {
    console.error('[index-history] 写快照失败：', err instanceof Error ? err.message : err);
  }
}

function toPayload(snapshot: Snapshot, source: IndexHistory['source'], error?: string): IndexHistory {
  return {
    dates: snapshot.dates,
    close: snapshot.close,
    name: snapshot.name || '沪深300',
    source,
    savedAt: snapshot.savedAt,
    ...(error ? { error } : {}),
  };
}

async function resolve(): Promise<IndexHistory> {
  const snapshot = await readSnapshot();
  const now = Date.now();

  if (snapshot && now - snapshot.savedAt < FRESH_MS) {
    return toPayload(snapshot, 'snapshot');
  }
  if (snapshot && now - snapshot.lastAttemptAt < RETRY_COOLDOWN_MS) {
    return toPayload(snapshot, 'stale', '上游限流中，使用最近一次成功的快照');
  }

  const attemptAt = Date.now();
  try {
    const klines = await fetchKlines();
    const { dates, close } = parseKlines(klines);
    if (dates.length === 0) throw new Error('K线解析后无有效数据');
    const fresh: Snapshot = {
      dates,
      close,
      name: '沪深300',
      savedAt: Date.now(),
      lastAttemptAt: attemptAt,
    };
    await writeSnapshot(fresh);
    return toPayload(fresh, 'fresh');
  } catch (err) {
    const message = err instanceof Error ? err.message : '获取指数历史失败';
    if (snapshot) {
      const stale: Snapshot = { ...snapshot, lastAttemptAt: attemptAt };
      await writeSnapshot(stale);
      return toPayload(stale, 'stale', `上游拉取失败（${message}），使用历史快照`);
    }
    return { dates: [], close: [], name: '沪深300', source: 'empty', error: message };
  }
}

/** 获取沪深300历史：供 API 路由调用，并发自动合并 */
export async function getIndexHistory(): Promise<IndexHistory> {
  if (!inflight) {
    inflight = resolve().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}

/**
 * 服务启动预热：尽早拉一次快照写入本地文件，
 * 避免首次用户访问时因上游限流而没有指数线。失败时静默，不影响服务启动。
 */
export async function warmupIndexHistory(): Promise<void> {
  try {
    const result = await getIndexHistory();
    if (result.dates?.length) {
      console.log(`[index-history] 预热完成：${result.dates.length} 个交易日，来源 ${result.source ?? 'unknown'}`);
    } else {
      console.warn(`[index-history] 预热未取到数据：${result.error ?? '未知原因'}`);
    }
  } catch (err) {
    console.warn('[index-history] 预热失败：', err instanceof Error ? err.message : err);
  }
}
