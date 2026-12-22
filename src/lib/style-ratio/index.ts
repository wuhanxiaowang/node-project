import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * 风格比值温度计：创业板指 ÷ 中证红利。
 *
 * 数据源：东方财富 push2his 日线（前复权因子 fqt=0，原始收盘价）。
 * 新浪 sh000922 / sz399922 的中证红利日线只更新到 2019-01；
 * 且创业板指 2010-06-01 才发布，因此两条指数统一走东财，保证日期严格对齐。
 * 可回溯起点为 2010-06-01（创业板指首个交易日）。
 *
 * 回测口径：
 * - 信号只用截至当日可见的比值与滚动分位，不含未来函数；
 * - 未来收益仅用于展示「信号之后真实发生了什么」：
 *   excessN = (创业板指[t+N] / 创业板指[t] - 1) - (中证红利[t+N] / 中证红利[t] - 1)
 * - 超额为正表示创业板相对红利跑赢，为负表示红利相对占优。
 */

export type Zone = 'golden' | 'balanced' | 'top';
export type Scheme = 'fixed' | 'rolling250';

export const RATIO_NAME = '创业板指 / 中证红利';
export const FIXED_GOLDEN = 0.3;
export const FIXED_TOP = 0.7;
export const ROLLING_WINDOW = 250;
export const ROLLING_LOW_PCT = 10;
export const ROLLING_HIGH_PCT = 90;
export const FORWARD_WINDOWS = [20, 60] as const;

const BEG = '20100101';
const DATA_DIR = path.join(process.cwd(), 'data');
const SNAPSHOT_FILE = 'style-ratio-snapshot-v2.json';
const FRESH_MS = 6 * 60 * 60 * 1000;
const RETRY_COOLDOWN_MS = 10 * 60 * 1000;

export interface StyleRatioPoint {
  date: string;
  gem: number;
  div: number;
  ratio: number;
  gemChg: number | null;
  divChg: number | null;
  ratioChg: number | null;
  /** 截至当日（不含当日）的滚动窗口内分位 0~100 */
  percentile: number | null;
  q10: number | null;
  q90: number | null;
  fixedZone: Zone;
  rollingZone: Zone;
  excess20: number | null;
  excess60: number | null;
}

export interface Distribution {
  min: number;
  max: number;
  p5: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  p95: number;
}

export interface BacktestRow {
  scheme: Scheme;
  zone: Exclude<Zone, 'balanced'>;
  count: number;
  avgExcess20: number | null;
  win20: number | null;
  avgExcess60: number | null;
  win60: number | null;
  lastDate: string | null;
}

export interface YearBreakdown {
  year: number;
  count: number;
  avgExcess60: number | null;
}

export interface BacktestResult {
  baseline20: number | null;
  baseline60: number | null;
  rows: BacktestRow[];
  fixedGoldenByYear: YearBreakdown[];
  goldenByYear: YearBreakdown[];
  topByYear: YearBreakdown[];
  fixedGoldenEver: boolean;
  minRatio: number;
  maxRatio: number;
}

export interface StyleRatioPayload {
  name: string;
  updatedAt: string;
  source: 'fresh' | 'snapshot' | 'stale' | 'empty';
  error?: string;
  points: StyleRatioPoint[];
  distribution: Distribution;
  backtest: BacktestResult;
  fixedThresholds: { golden: number; top: number };
  rollingConfig: { window: number; lowPct: number; highPct: number };
}

interface Series {
  dates: string[];
  close: number[];
}

interface Snapshot {
  savedAt: number;
  lastAttemptAt: number;
  gem: Series;
  div: Series;
}

const SECID = {
  gem: '0.399006', // 创业板指
  div: '1.000922', // 中证红利
} as const;

const UA_POOL = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
];

function buildUrl(secid: string): string {
  const params = new URLSearchParams({
    secid,
    fields1: 'f1,f2,f3',
    fields2: 'f51,f53',
    klt: '101',
    fqt: '0',
    beg: BEG,
    end: '20500101',
    lmt: '10000',
  });
  return `https://push2his.eastmoney.com/api/qt/stock/kline/get?${params.toString()}`;
}

async function fetchSeries(secid: string): Promise<Series> {
  let lastErr = '东财未返回K线数据';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(buildUrl(secid), {
        headers: {
          'User-Agent': UA_POOL[attempt % UA_POOL.length],
          Referer: 'https://quote.eastmoney.com/',
          Accept: 'application/json, text/plain, */*',
        },
        signal: AbortSignal.timeout(12000),
        cache: 'no-store',
      });
      if (!response.ok) {
        lastErr = `东财返回 ${response.status}`;
      } else {
        const json = (await response.json()) as {
          data?: { klines?: string[] } | null;
        };
        const klines = json.data?.klines;
        if (Array.isArray(klines) && klines.length > 0) {
          const dates: string[] = [];
          const close: number[] = [];
          for (const line of klines) {
            const [date, raw] = line.split(',');
            const price = Number(raw);
            if (!date || !Number.isFinite(price) || price <= 0) continue;
            dates.push(date);
            close.push(price);
          }
          if (dates.length > 0) return { dates, close };
        }
      }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : '请求东财K线失败';
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
  }
  throw new Error(lastErr);
}

function snapshotPath(): string {
  return path.join(DATA_DIR, SNAPSHOT_FILE);
}

async function readSnapshot(): Promise<Snapshot | null> {
  try {
    const parsed = JSON.parse(await readFile(snapshotPath(), 'utf8')) as Snapshot;
    if (
      typeof parsed.savedAt !== 'number' ||
      typeof parsed.lastAttemptAt !== 'number' ||
      !parsed.gem?.dates?.length ||
      !parsed.div?.dates?.length ||
      parsed.gem.dates.length !== parsed.gem.close.length ||
      parsed.div.dates.length !== parsed.div.close.length
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function writeSnapshot(snapshot: Snapshot): Promise<void> {
  try {
    await mkdir(DATA_DIR, { recursive: true });
    const target = snapshotPath();
    const tmp = `${target}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(snapshot), 'utf8');
    await rename(tmp, target);
  } catch (err) {
    console.error('[style-ratio] 写快照失败：', err instanceof Error ? err.message : err);
  }
}

/** 线性插值分位数，输入需已升序排列 */
export function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * Math.max(0, Math.min(1, p));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function fixedZoneOf(ratio: number): Zone {
  if (ratio <= FIXED_GOLDEN) return 'golden';
  if (ratio >= FIXED_TOP) return 'top';
  return 'balanced';
}

function rollingZoneOf(ratio: number, q10: number | null, q90: number | null): Zone {
  if (q10 == null || q90 == null) return 'balanced';
  if (ratio <= q10) return 'golden';
  if (ratio >= q90) return 'top';
  return 'balanced';
}

function alignSeries(gem: Series, div: Series): { dates: string[]; gem: number[]; div: number[] } {
  const divMap = new Map<string, number>();
  div.dates.forEach((d, i) => divMap.set(d, div.close[i]));
  const dates: string[] = [];
  const gemClose: number[] = [];
  const divClose: number[] = [];
  gem.dates.forEach((d, i) => {
    const v = divMap.get(d);
    if (v != null) {
      dates.push(d);
      gemClose.push(gem.close[i]);
      divClose.push(v);
    }
  });
  return { dates, gem: gemClose, div: divClose };
}

function forwardExcess(gem: number[], div: number[], i: number, horizon: number): number | null {
  const j = i + horizon;
  if (j >= gem.length || gem[i] <= 0 || div[i] <= 0) return null;
  return Number((((gem[j] / gem[i] - 1) - (div[j] / div[i] - 1)) * 100).toFixed(2));
}

export function computeDistribution(ratios: number[]): Distribution {
  const sorted = [...ratios].sort((a, b) => a - b);
  return {
    min: sorted[0] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
    p5: quantile(sorted, 0.05),
    p10: quantile(sorted, 0.1),
    p25: quantile(sorted, 0.25),
    p50: quantile(sorted, 0.5),
    p75: quantile(sorted, 0.75),
    p90: quantile(sorted, 0.9),
    p95: quantile(sorted, 0.95),
  };
}

/** 纯函数：由对齐后的两条指数收盘价生成完整点位、分布与回测结果 */
export function computeStyleRatioAnalysis(input: {
  dates: string[];
  gem: number[];
  div: number[];
}): {
  points: StyleRatioPoint[];
  distribution: Distribution;
  backtest: BacktestResult;
} {
  const { dates, gem, div } = input;
  const n = dates.length;
  const points: StyleRatioPoint[] = [];

  for (let i = 0; i < n; i++) {
    const ratio = gem[i] / div[i];
    let q10: number | null = null;
    let q90: number | null = null;
    let percentile: number | null = null;
    if (i >= ROLLING_WINDOW) {
      // 严格只用过去 250 个交易日，不含当日，避免未来函数
      const window = points.slice(i - ROLLING_WINDOW, i).map((p) => p.ratio);
      const sorted = [...window].sort((a, b) => a - b);
      q10 = quantile(sorted, ROLLING_LOW_PCT / 100);
      q90 = quantile(sorted, ROLLING_HIGH_PCT / 100);
      const below = window.filter((v) => v < ratio).length;
      const equal = window.filter((v) => v === ratio).length;
      percentile = ((below + equal * 0.5) / window.length) * 100;
    }
    points.push({
      date: dates[i],
      gem: gem[i],
      div: div[i],
      ratio: Number(ratio.toFixed(4)),
      gemChg: i > 0 ? Number(((gem[i] / gem[i - 1] - 1) * 100).toFixed(2)) : null,
      divChg: i > 0 ? Number(((div[i] / div[i - 1] - 1) * 100).toFixed(2)) : null,
      ratioChg: i > 0 ? Number((ratio - gem[i - 1] / div[i - 1]).toFixed(4)) : null,
      percentile: percentile == null ? null : Number(percentile.toFixed(1)),
      q10: q10 == null ? null : Number(q10.toFixed(4)),
      q90: q90 == null ? null : Number(q90.toFixed(4)),
      fixedZone: fixedZoneOf(ratio),
      rollingZone: rollingZoneOf(ratio, q10, q90),
      excess20: forwardExcess(gem, div, i, FORWARD_WINDOWS[0]),
      excess60: forwardExcess(gem, div, i, FORWARD_WINDOWS[1]),
    });
  }

  const distribution = computeDistribution(points.map((p) => p.ratio));

  const baselineRows = points
    .map((p) => (p.excess20 != null && p.excess60 != null ? p : null))
    .filter((p): p is StyleRatioPoint => p != null);
  const avg = (arr: number[]): number | null =>
    arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : null;
  const winRate = (arr: number[]): number | null =>
    arr.length ? Number(((arr.filter((v) => v > 0).length / arr.length) * 100).toFixed(0)) : null;

  const rows: BacktestRow[] = [];
  for (const scheme of ['fixed', 'rolling250'] as Scheme[]) {
    for (const zone of ['golden', 'top'] as const) {
      const hits = points.filter((p) => (scheme === 'fixed' ? p.fixedZone : p.rollingZone) === zone);
      const e20 = hits.map((p) => p.excess20).filter((v): v is number => v != null);
      const e60 = hits.map((p) => p.excess60).filter((v): v is number => v != null);
      rows.push({
        scheme,
        zone,
        count: hits.length,
        avgExcess20: avg(e20),
        win20: winRate(e20),
        avgExcess60: avg(e60),
        win60: winRate(e60),
        lastDate: hits.length ? hits[hits.length - 1].date : null,
      });
    }
  }

  const byYear = (zoneOf: (p: StyleRatioPoint) => Zone, zone: Exclude<Zone, 'balanced'>): YearBreakdown[] => {
    const map = new Map<number, number[]>();
    for (const p of points) {
      if (zoneOf(p) !== zone || p.excess60 == null) continue;
      const year = Number(p.date.slice(0, 4));
      const arr = map.get(year) ?? [];
      arr.push(p.excess60);
      map.set(year, arr);
    }
    return [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([year, arr]) => ({ year, count: arr.length, avgExcess60: avg(arr) }));
  };

  return {
    points,
    distribution,
    backtest: {
      baseline20: avg(baselineRows.map((p) => p.excess20 as number)),
      baseline60: avg(baselineRows.map((p) => p.excess60 as number)),
      rows,
      fixedGoldenByYear: byYear((p) => p.fixedZone, 'golden'),
      goldenByYear: byYear((p) => p.rollingZone, 'golden'),
      topByYear: byYear((p) => p.fixedZone, 'top'),
      fixedGoldenEver: points.some((p) => p.fixedZone === 'golden'),
      minRatio: distribution.min,
      maxRatio: distribution.max,
    },
  };
}

function buildPayload(snapshot: Snapshot, source: StyleRatioPayload['source'], error?: string): StyleRatioPayload {
  const aligned = alignSeries(snapshot.gem, snapshot.div);
  const analysis = computeStyleRatioAnalysis(aligned);
  return {
    name: RATIO_NAME,
    updatedAt: new Date(snapshot.savedAt).toISOString(),
    source,
    ...(error ? { error } : {}),
    ...analysis,
    fixedThresholds: { golden: FIXED_GOLDEN, top: FIXED_TOP },
    rollingConfig: {
      window: ROLLING_WINDOW,
      lowPct: ROLLING_LOW_PCT,
      highPct: ROLLING_HIGH_PCT,
    },
  };
}

let inflight: Promise<StyleRatioPayload> | null = null;

async function resolve(): Promise<StyleRatioPayload> {
  const snapshot = await readSnapshot();
  const now = Date.now();

  if (snapshot && now - snapshot.savedAt < FRESH_MS) {
    return buildPayload(snapshot, 'snapshot');
  }
  if (snapshot && now - snapshot.lastAttemptAt < RETRY_COOLDOWN_MS) {
    return buildPayload(snapshot, 'stale', '上游限流中，使用最近一次成功的快照');
  }

  const attemptAt = Date.now();
  try {
    const [gem, div] = await Promise.all([fetchSeries(SECID.gem), fetchSeries(SECID.div)]);
    if (!gem.dates.length || !div.dates.length) throw new Error('K线解析后无有效数据');
    const fresh: Snapshot = { savedAt: Date.now(), lastAttemptAt: attemptAt, gem, div };
    await writeSnapshot(fresh);
    return buildPayload(fresh, 'fresh');
  } catch (err) {
    const message = err instanceof Error ? err.message : '获取风格比值数据失败';
    if (snapshot) {
      const stale: Snapshot = { ...snapshot, lastAttemptAt: attemptAt };
      await writeSnapshot(stale);
      return buildPayload(stale, 'stale', `上游拉取失败（${message}），使用历史快照`);
    }
    return {
      name: RATIO_NAME,
      updatedAt: new Date().toISOString(),
      source: 'empty',
      error: message,
      points: [],
      distribution: computeDistribution([]),
      backtest: {
        baseline20: null,
        baseline60: null,
        rows: [],
        fixedGoldenByYear: [],
        goldenByYear: [],
        topByYear: [],
        fixedGoldenEver: false,
        minRatio: 0,
        maxRatio: 0,
      },
      fixedThresholds: { golden: FIXED_GOLDEN, top: FIXED_TOP },
      rollingConfig: {
        window: ROLLING_WINDOW,
        lowPct: ROLLING_LOW_PCT,
        highPct: ROLLING_HIGH_PCT,
      },
    };
  }
}

/** 获取风格比值全量数据（同并发请求合并） */
export function getStyleRatioData(): Promise<StyleRatioPayload> {
  if (!inflight) {
    inflight = resolve().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}

/** 服务启动预热，避免首个页面请求等待上游 */
export async function warmupStyleRatio(): Promise<void> {
  try {
    const result = await getStyleRatioData();
    console.log(
      `[style-ratio] 预热完成：${result.points.length} 个交易日，来源 ${result.source}，最新比值 ${result.points.at(-1)?.ratio ?? '-'}`,
    );
  } catch (err) {
    console.warn('[style-ratio] 预热失败：', err instanceof Error ? err.message : err);
  }
}
