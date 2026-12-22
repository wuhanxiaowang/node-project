import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { SECTOR_ETF_CONFIG, type SectorEtfConfig } from '@/lib/sector-share/config';

/**
 * 行业 ETF 收盘价历史：与宽基指数历史同一套“快照优先 + 失败回退”策略。
 * 数据源用新浪日K（东财 push2his 在部分网络环境不可达）。
 * 每个代码独立快照、独立并发合并，避免一个行业失败影响其他行业。
 */

interface SinaKline {
  day: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
}

export interface EtfPriceHistory {
  dates: string[];
  close: number[];
  /** ETF 展示名 */
  name: string;
  /** 六位代码 */
  code: string;
  error?: string;
  source?: 'fresh' | 'snapshot' | 'stale' | 'empty';
  savedAt?: number;
}

interface Snapshot extends EtfPriceHistory {
  savedAt: number;
  lastAttemptAt: number;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const FRESH_MS = 6 * 60 * 60 * 1000;
const RETRY_COOLDOWN_MS = 10 * 60 * 1000;
const DATALEN = 4000;
const BEG = '2015-01-01';

const inflightByCode = new Map<string, Promise<EtfPriceHistory>>();

const UA_POOL = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
];

function configOf(code: string): SectorEtfConfig {
  return SECTOR_ETF_CONFIG.find((item) => item.code === code) ?? SECTOR_ETF_CONFIG[0];
}

function snapshotPath(code: string): string {
  return path.join(DATA_DIR, `etf-price-${code}.json`);
}

function upstreamUrl(config: SectorEtfConfig): string {
  const params = new URLSearchParams({
    symbol: config.symbol,
    scale: '240',
    ma: 'no',
    datalen: String(DATALEN),
  });
  return `https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?${params.toString()}`;
}

async function fetchKlines(config: SectorEtfConfig): Promise<SinaKline[]> {
  let lastErr = '上游未返回K线数据';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(upstreamUrl(config), {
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
      lastErr = err instanceof Error ? err.message : '请求 ETF 历史失败';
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

async function readSnapshot(code: string): Promise<Snapshot | null> {
  try {
    const parsed = JSON.parse(await readFile(snapshotPath(code), 'utf8')) as Snapshot;
    if (!Array.isArray(parsed.dates) || !Array.isArray(parsed.close)) return null;
    if (parsed.dates.length === 0 || parsed.dates.length !== parsed.close.length) return null;
    if (typeof parsed.savedAt !== 'number' || typeof parsed.lastAttemptAt !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

async function writeSnapshot(code: string, snapshot: Snapshot): Promise<void> {
  try {
    await mkdir(DATA_DIR, { recursive: true });
    const target = snapshotPath(code);
    const tmp = `${target}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(snapshot), 'utf8');
    await rename(tmp, target);
  } catch (err) {
    console.error(`[etf-price:${code}] 写快照失败：`, err instanceof Error ? err.message : err);
  }
}

function toPayload(code: string, snapshot: Snapshot, source: EtfPriceHistory['source'], error?: string): EtfPriceHistory {
  return {
    dates: snapshot.dates,
    close: snapshot.close,
    name: snapshot.name,
    code,
    source,
    savedAt: snapshot.savedAt,
    ...(error ? { error } : {}),
  };
}

async function resolve(code: string): Promise<EtfPriceHistory> {
  const config = configOf(code);
  const snapshot = await readSnapshot(code);
  const now = Date.now();

  if (snapshot && now - snapshot.savedAt < FRESH_MS) return toPayload(code, snapshot, 'snapshot');
  if (snapshot && now - snapshot.lastAttemptAt < RETRY_COOLDOWN_MS) {
    return toPayload(code, snapshot, 'stale', '上游限流中，使用最近一次成功的快照');
  }

  const attemptAt = Date.now();
  try {
    const klines = await fetchKlines(config);
    const { dates, close } = parseKlines(klines);
    if (dates.length === 0) throw new Error('K线解析后无有效数据');
    const fresh: Snapshot = {
      dates,
      close,
      code,
      name: config.name,
      savedAt: Date.now(),
      lastAttemptAt: attemptAt,
    };
    await writeSnapshot(code, fresh);
    return toPayload(code, fresh, 'fresh');
  } catch (err) {
    const message = err instanceof Error ? err.message : '获取 ETF 历史失败';
    if (snapshot) {
      const stale: Snapshot = { ...snapshot, lastAttemptAt: attemptAt };
      await writeSnapshot(code, stale);
      return toPayload(code, stale, 'stale', `上游拉取失败（${message}），使用历史快照`);
    }
    return { dates: [], close: [], name: config.name, code, source: 'empty', error: message };
  }
}

/** 获取单只行业 ETF 的历史价格；并发请求按 code 合并 */
export async function getEtfPriceHistory(code: string): Promise<EtfPriceHistory> {
  const validCode = SECTOR_ETF_CONFIG.some((item) => item.code === code) ? code : SECTOR_ETF_CONFIG[0].code;
  let task = inflightByCode.get(validCode);
  if (!task) {
    task = resolve(validCode).finally(() => {
      inflightByCode.delete(validCode);
    });
    inflightByCode.set(validCode, task);
  }
  return task;
}

/** 服务启动预热：6 只行业 ETF 逐个错开 1 秒，不阻塞启动 */
export async function warmupEtfPriceHistory(): Promise<void> {
  for (let i = 0; i < SECTOR_ETF_CONFIG.length; i++) {
    const config = SECTOR_ETF_CONFIG[i];
    try {
      const result = await getEtfPriceHistory(config.code);
      if (result.dates?.length) {
        console.log(`[etf-price:${config.code}] 预热完成：${result.dates.length} 个交易日，来源 ${result.source ?? 'unknown'}`);
      } else {
        console.warn(`[etf-price:${config.code}] 预热未取到数据：${result.error ?? '未知原因'}`);
      }
    } catch (err) {
      console.warn(`[etf-price:${config.code}] 预热失败：`, err instanceof Error ? err.message : err);
    }
    if (i < SECTOR_ETF_CONFIG.length - 1) {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}
