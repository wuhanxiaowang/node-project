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

const quoteState = createTaskState();
const etfState = createTaskState();
let lastQuoteSuccessAt = 0;
let quotesInFlight: Promise<QuoteCollectResult> | null = null;
let etfInFlight: Promise<EtfCollectResult> | null = null;
let schedulerStarted = false;
let quoteNextRunAt: number | null = null;
let etfNextRunAt: number | null = null;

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
  return {
    serverNow: Date.now(),
    schedulerStarted,
    tasks: [
      {
        key: 'quotes',
        name: '行情采集',
        target: '东方财富 → quote_snapshot',
        scheduleLabel: `每 ${QUOTE_INTERVAL_MS / 1000} 秒`,
        status: taskStatus(quoteState),
        lastSuccessAt: isoOrNull(quoteState.lastSuccessAt),
        lastFailureAt: isoOrNull(quoteState.lastFailureAt),
        lastError: quoteState.lastError,
        successCount: quoteState.successCount,
        failureCount: quoteState.failureCount,
        consecutiveFailures: quoteState.consecutiveFailures,
        lastCount: quoteState.lastCount,
        lastTradeDate: null,
        nextRunAt: isoOrNull(quoteNextRunAt ?? 0),
        note: '服务启动时立即执行一次；短时间内的重复请求会复用成功结果，不计入次数',
      },
      {
        key: 'etf-share',
        name: 'ETF 份额采集',
        target: '东方财富 → etf_share',
        scheduleLabel: `每天北京时间 ${ETF_COLLECT_HOUR}:${String(ETF_COLLECT_MINUTE).padStart(2, '0')}`,
        status: taskStatus(etfState),
        lastSuccessAt: isoOrNull(etfState.lastSuccessAt),
        lastFailureAt: isoOrNull(etfState.lastFailureAt),
        lastError: etfState.lastError,
        successCount: etfState.successCount,
        failureCount: etfState.failureCount,
        consecutiveFailures: etfState.consecutiveFailures,
        lastCount: etfState.lastCount,
        lastTradeDate: etfState.lastTradeDate,
        nextRunAt: isoOrNull(etfNextRunAt ?? 0),
        note: '深市 ETF 历史无法回补，每天采集后会逐步累积曲线',
      },
    ],
  };
}

/** 采集一次行情并落库；并发请求合并，短时间内成功结果复用 */
export async function collectQuotesOnce(): Promise<QuoteCollectResult> {
  if (quotesInFlight) return quotesInFlight;

  const now = Date.now();
  if (lastQuoteSuccessAt > 0 && now - lastQuoteSuccessAt < MIN_QUOTE_INTERVAL_MS) {
    return { ok: true, skipped: true, syncedAt: lastQuoteSuccessAt };
  }

  quotesInFlight = (async () => {
    quoteState.running = true;
    try {
      const quotes = await fetchIndicesFromEastMoney();
      if (quotes.length === 0) {
        const error = '未能从东方财富获取到行情数据';
        quoteState.lastFailureAt = Date.now();
        quoteState.lastError = error;
        quoteState.failureCount += 1;
        quoteState.consecutiveFailures += 1;
        return { ok: false, error };
      }

      const count = await saveQuoteSnapshot(quotes);
      lastQuoteSuccessAt = Date.now();
      quoteState.lastSuccessAt = lastQuoteSuccessAt;
      quoteState.lastError = null;
      quoteState.successCount += 1;
      quoteState.consecutiveFailures = 0;
      quoteState.lastCount = count;
      return { ok: true, count, syncedAt: lastQuoteSuccessAt };
    } catch (error) {
      const message = errorMessage(error);
      quoteState.lastFailureAt = Date.now();
      quoteState.lastError = message;
      quoteState.failureCount += 1;
      quoteState.consecutiveFailures += 1;
      return { ok: false, error: message };
    } finally {
      quoteState.running = false;
      quotesInFlight = null;
    }
  })();

  return quotesInFlight;
}

/** 采集一次 ETF 份额并落库，同时清掉历史查询缓存 */
export async function collectEtfOnce(): Promise<EtfCollectResult> {
  if (etfInFlight) return etfInFlight;

  etfInFlight = (async () => {
    etfState.running = true;
    try {
      const result = await collectEtfShares();
      invalidateEtfShareHistoryCache();
      etfState.lastSuccessAt = Date.now();
      etfState.lastError = null;
      etfState.successCount += 1;
      etfState.consecutiveFailures = 0;
      etfState.lastCount = result.count;
      etfState.lastTradeDate = result.tradeDate;
      return {
        ok: true,
        count: result.count,
        tradeDate: result.tradeDate,
        records: result.records,
      };
    } catch (error) {
      const message = errorMessage(error);
      etfState.lastFailureAt = Date.now();
      etfState.lastError = message;
      etfState.failureCount += 1;
      etfState.consecutiveFailures += 1;
      return { ok: false, error: message };
    } finally {
      etfState.running = false;
      etfInFlight = null;
    }
  })();

  return etfInFlight;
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

const SCHEDULER_STARTED = '__nodeProjectSchedulerStarted__';

/** 由 instrumentation.ts 在服务启动时调用；全局标记避免开发模式重复注册 */
export function startScheduler() {
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  if (scope[SCHEDULER_STARTED]) return;
  scope[SCHEDULER_STARTED] = true;
  schedulerStarted = true;

  console.log(
    `[scheduler] 已启动：行情每 ${QUOTE_INTERVAL_MS / 1000} 秒采集一次，ETF 份额每天北京时间 ${ETF_COLLECT_HOUR}:${String(ETF_COLLECT_MINUTE).padStart(2, '0')} 采集一次`,
  );

  const reportError = (task: string, error: unknown) => {
    console.error(`[scheduler] ${task} 失败：`, error instanceof Error ? error.message : error);
  };

  // 启动时立即采集一次行情，避免刚部署时库里为空
  quoteNextRunAt = Date.now() + QUOTE_INTERVAL_MS;
  void collectQuotesOnce().catch((error) => reportError('行情采集', error));
  const quoteTimer = setInterval(() => {
    quoteNextRunAt = Date.now() + QUOTE_INTERVAL_MS;
    void collectQuotesOnce().catch((error) => reportError('行情采集', error));
  }, QUOTE_INTERVAL_MS);

  const scheduleNextEtf = () => {
    const delay = Math.max(1000, nextShanghaiDailyTimestamp(ETF_COLLECT_HOUR, ETF_COLLECT_MINUTE) - Date.now());
    etfNextRunAt = Date.now() + delay;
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
