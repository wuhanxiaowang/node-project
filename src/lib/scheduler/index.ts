import { fetchIndicesFromEastMoney } from '@/lib/indices';
import { saveQuoteSnapshot } from '@/lib/quotes-store';
import { collectEtfShares, invalidateEtfShareHistoryCache } from '@/lib/etf-share';
import type { EtfShareRecord } from '@/lib/etf-share';

/**
 * 服务端统一采集任务。
 * Next.js standalone 启动时注册定时器，前端不再触发采集，只读取数据库展示。
 */

/** 行情采集周期：60 秒 */
export const QUOTE_INTERVAL_MS = 60 * 1000;
/** 短时间重复触发（手动按钮 / 页面刷新）时复用成功采集 */
const MIN_QUOTE_INTERVAL_MS = 10 * 1000;
/** ETF 份额每日采集时间（北京时间 16:05） */
const ETF_COLLECT_HOUR = 16;
const ETF_COLLECT_MINUTE = 5;

export interface QuoteCollectResult {
  ok: boolean;
  count?: number;
  syncedAt?: number;
  skipped?: boolean;
  error?: string;
}

export interface EtfCollectResult {
  ok: boolean;
  count?: number;
  tradeDate?: string;
  records?: EtfShareRecord[];
  error?: string;
}

export type TaskRunStatus = 'idle' | 'running' | 'success' | 'failed';

export interface SchedulerTaskStatus {
  key: string;
  name: string;
  target: string;
  scheduleLabel: string;
  status: TaskRunStatus;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastError: string | null;
  successCount: number;
  failureCount: number;
  consecutiveFailures: number;
  lastCount: number | null;
  lastTradeDate: string | null;
  nextRunAt: string | null;
  note: string;
}

export interface SchedulerStatus {
  serverNow: number;
  schedulerStarted: boolean;
  tasks: SchedulerTaskStatus[];
}

interface TaskState {
  lastSuccessAt: number;
  lastFailureAt: number;
  lastError: string | null;
  successCount: number;
  failureCount: number;
  consecutiveFailures: number;
  lastCount: number | null;
  lastTradeDate: string | null;
  running: boolean;
}

interface SchedulerRuntime {
  started: boolean;
  quote: TaskState;
  etf: TaskState;
  lastQuoteSuccessAt: number;
  quotesInFlight: Promise<QuoteCollectResult> | null;
  etfInFlight: Promise<EtfCollectResult> | null;
  quoteNextRunAt: number | null;
  etfNextRunAt: number | null;
}

function createTaskState(): TaskState {
  return {
    lastSuccessAt: 0,
    lastFailureAt: 0,
    lastError: null,
    successCount: 0,
    failureCount: 0,
    consecutiveFailures: 0,
    lastCount: null,
    lastTradeDate: null,
    running: false,
  };
}

/**
 * Next.js 会把 instrumentation 与 API 路由打包成不同模块实例。
 * 状态挂到 globalThis，确保定时器写入的状态和状态接口读取的是同一份。
 */
const RUNTIME_KEY = '__nodeProjectSchedulerRuntime__';

function getRuntime(): SchedulerRuntime {
  const scope = globalThis as unknown as Record<string, SchedulerRuntime | undefined>;
  if (!scope[RUNTIME_KEY]) {
    scope[RUNTIME_KEY] = {
      started: false,
      quote: createTaskState(),
      etf: createTaskState(),
      lastQuoteSuccessAt: 0,
      quotesInFlight: null,
      etfInFlight: null,
      quoteNextRunAt: null,
      etfNextRunAt: null,
    };
  }
  return scope[RUNTIME_KEY]!;
}

const isoOrNull = (value: number) => (value > 0 ? new Date(value).toISOString() : null);
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

function taskStatus(state: TaskState): TaskRunStatus {
  if (state.running) return 'running';
  if (state.consecutiveFailures > 0) return 'failed';
  if (state.successCount > 0) return 'success';
  return 'idle';
}

/** 返回所有定时任务的当前状态，供「定时任务」菜单展示 */
export function getSchedulerStatus(): SchedulerStatus {
  const runtime = getRuntime();
  return {
    serverNow: Date.now(),
    schedulerStarted: runtime.started,
    tasks: [
      {
        key: 'quotes',
        name: '行情采集',
        target: '东方财富 → quote_snapshot',
        scheduleLabel: `每 ${QUOTE_INTERVAL_MS / 1000} 秒`,
        status: taskStatus(runtime.quote),
        lastSuccessAt: isoOrNull(runtime.quote.lastSuccessAt),
        lastFailureAt: isoOrNull(runtime.quote.lastFailureAt),
        lastError: runtime.quote.lastError,
        successCount: runtime.quote.successCount,
        failureCount: runtime.quote.failureCount,
        consecutiveFailures: runtime.quote.consecutiveFailures,
        lastCount: runtime.quote.lastCount,
        lastTradeDate: null,
        nextRunAt: isoOrNull(runtime.quoteNextRunAt ?? 0),
        note: '服务启动时立即执行一次；短时间内的重复请求会复用成功结果，不计入次数',
      },
      {
        key: 'etf-share',
        name: 'ETF 份额采集',
        target: '东方财富 → etf_share',
        scheduleLabel: `每天北京时间 ${ETF_COLLECT_HOUR}:${String(ETF_COLLECT_MINUTE).padStart(2, '0')}`,
        status: taskStatus(runtime.etf),
        lastSuccessAt: isoOrNull(runtime.etf.lastSuccessAt),
        lastFailureAt: isoOrNull(runtime.etf.lastFailureAt),
        lastError: runtime.etf.lastError,
        successCount: runtime.etf.successCount,
        failureCount: runtime.etf.failureCount,
        consecutiveFailures: runtime.etf.consecutiveFailures,
        lastCount: runtime.etf.lastCount,
        lastTradeDate: runtime.etf.lastTradeDate,
        nextRunAt: isoOrNull(runtime.etfNextRunAt ?? 0),
        note: '深市 ETF 历史无法回补，每天采集后会逐步累积曲线',
      },
    ],
  };
}

/** 采集一次行情并落库；并发请求合并，短时间内成功结果复用 */
export async function collectQuotesOnce(): Promise<QuoteCollectResult> {
  const runtime = getRuntime();
  if (runtime.quotesInFlight) return runtime.quotesInFlight;

  const now = Date.now();
  if (runtime.lastQuoteSuccessAt > 0 && now - runtime.lastQuoteSuccessAt < MIN_QUOTE_INTERVAL_MS) {
    return { ok: true, skipped: true, syncedAt: runtime.lastQuoteSuccessAt };
  }

  runtime.quotesInFlight = (async () => {
    runtime.quote.running = true;
    try {
      const quotes = await fetchIndicesFromEastMoney();
      if (quotes.length === 0) {
        const error = '未能从东方财富获取到行情数据';
        runtime.quote.lastFailureAt = Date.now();
        runtime.quote.lastError = error;
        runtime.quote.failureCount += 1;
        runtime.quote.consecutiveFailures += 1;
        return { ok: false, error };
      }

      const count = await saveQuoteSnapshot(quotes);
      runtime.lastQuoteSuccessAt = Date.now();
      runtime.quote.lastSuccessAt = runtime.lastQuoteSuccessAt;
      runtime.quote.lastError = null;
      runtime.quote.successCount += 1;
      runtime.quote.consecutiveFailures = 0;
      runtime.quote.lastCount = count;
      return { ok: true, count, syncedAt: runtime.lastQuoteSuccessAt };
    } catch (error) {
      const message = errorMessage(error);
      runtime.quote.lastFailureAt = Date.now();
      runtime.quote.lastError = message;
      runtime.quote.failureCount += 1;
      runtime.quote.consecutiveFailures += 1;
      return { ok: false, error: message };
    } finally {
      runtime.quote.running = false;
      runtime.quotesInFlight = null;
    }
  })();

  return runtime.quotesInFlight;
}

/** 采集一次 ETF 份额并落库，同时清掉历史查询缓存 */
export async function collectEtfOnce(): Promise<EtfCollectResult> {
  const runtime = getRuntime();
  if (runtime.etfInFlight) return runtime.etfInFlight;

  runtime.etfInFlight = (async () => {
    runtime.etf.running = true;
    try {
      const result = await collectEtfShares();
      invalidateEtfShareHistoryCache();
      runtime.etf.lastSuccessAt = Date.now();
      runtime.etf.lastError = null;
      runtime.etf.successCount += 1;
      runtime.etf.consecutiveFailures = 0;
      runtime.etf.lastCount = result.count;
      runtime.etf.lastTradeDate = result.tradeDate;
      return {
        ok: true,
        count: result.count,
        tradeDate: result.tradeDate,
        records: result.records,
      };
    } catch (error) {
      const message = errorMessage(error);
      runtime.etf.lastFailureAt = Date.now();
      runtime.etf.lastError = message;
      runtime.etf.failureCount += 1;
      runtime.etf.consecutiveFailures += 1;
      return { ok: false, error: message };
    } finally {
      runtime.etf.running = false;
      runtime.etfInFlight = null;
    }
  })();

  return runtime.etfInFlight;
}

/** 计算下一个北京时间 HH:MM 对应的 UTC 时间戳（中国无夏令时，固定 UTC+8） */
function nextShanghaiDailyTimestamp(hour: number, minute: number, now = Date.now()): number {
  const shifted = new Date(now + 8 * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const day = shifted.getUTCDate();

  const today = Date.UTC(year, month, day, hour - 8, minute, 0);
  if (today > now) return today;
  return Date.UTC(year, month, day + 1, hour - 8, minute, 0);
}

/** 由 instrumentation.ts 在服务启动时调用；全局标记避免开发模式重复注册 */
export function startScheduler() {
  const runtime = getRuntime();
  if (runtime.started) return;
  runtime.started = true;

  console.log(
    `[scheduler] 已启动：行情每 ${QUOTE_INTERVAL_MS / 1000} 秒采集一次，ETF 份额每天北京时间 ${ETF_COLLECT_HOUR}:${String(ETF_COLLECT_MINUTE).padStart(2, '0')} 采集一次`,
  );

  const reportError = (task: string, error: unknown) => {
    console.error(`[scheduler] ${task} 失败：`, error instanceof Error ? error.message : error);
  };

  // 启动时立即采集一次行情，避免刚部署时库里为空
  runtime.quoteNextRunAt = Date.now() + QUOTE_INTERVAL_MS;
  void collectQuotesOnce().catch((error) => reportError('行情采集', error));
  const quoteTimer = setInterval(() => {
    runtime.quoteNextRunAt = Date.now() + QUOTE_INTERVAL_MS;
    void collectQuotesOnce().catch((error) => reportError('行情采集', error));
  }, QUOTE_INTERVAL_MS);

  const scheduleNextEtf = () => {
    const delay = Math.max(1000, nextShanghaiDailyTimestamp(ETF_COLLECT_HOUR, ETF_COLLECT_MINUTE) - Date.now());
    runtime.etfNextRunAt = Date.now() + delay;
    setTimeout(() => {
      void collectEtfOnce()
        .then((result) => {
          if (!result.ok) reportError('ETF 份额采集', result.error);
        })
        .catch((error) => reportError('ETF 份额采集', error))
        .finally(() => scheduleNextEtf());
    }, delay);
  };
  scheduleNextEtf();

  // standalone 服务不会退出，这里仅避免定时器成为进程退出的阻碍
  quoteTimer.unref?.();
}
