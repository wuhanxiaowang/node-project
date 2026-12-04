'use client';

import { useEffect, useState } from 'react';
import type { IndexQuote } from '@/lib/indices';
import type { GoldQuote } from '@/lib/gold';

interface FinanceData {
  indices: IndexQuote[];
  gold: GoldQuote | null;
  /** 服务端生成，保证 SSR 与客户端 hydration 一致 */
  refreshedAt: number;
}

const REFRESH_MS = 10 * 1000;
const MAX_BAR_PERCENT = 5;
const STALE_THRESHOLD_MS = 5 * 60 * 1000;

/** 行情时间距当前超过阈值即视为延迟；now=0 表示未挂载，不做判断（避免 hydration 不一致） */
function isQuoteStale(updatedAt: string, now: number): boolean {
  if (!now) return false;
  const time = new Date(updatedAt).getTime();
  return Number.isFinite(time) && now - time > STALE_THRESHOLD_MS;
}

function formatNumber(value: number, decimals = 2): string {
  return value.toLocaleString('zh-CN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatClock(timestamp: number, withSeconds = false): string {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}),
    hour12: false,
  }).format(new Date(timestamp));
}

function formatQuoteTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function groupOf(code: string): 'a-share' | 'global' | 'etf' | 'stock' {
  const number = code.split('.')[1] ?? '';
  if (number.startsWith('588') || number.startsWith('159')) return 'etf';
  if (code.startsWith('100.')) return 'global';
  // 个股：沪市 6 开头、深市 000/002/300/301 开头；创业板指 399 不属于个股
  if (
    code.startsWith('1.6') ||
    code.startsWith('0.000') ||
    code.startsWith('0.002') ||
    code.startsWith('0.300') ||
    code.startsWith('0.301')
  ) {
    return 'stock';
  }
  return 'a-share';
}

const GROUPS = [
  { key: 'a-share', label: 'A 股指数', hint: '上海 · 深圳' },
  { key: 'global', label: '海外指数', hint: '亚洲市场' },
  { key: 'etf', label: '交易型基金', hint: 'ETF' },
  { key: 'stock', label: '个股', hint: '沪深个股' },
] as const;

const RING_RADIUS = 52;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function QuoteGauge({ quote, stale }: { quote: IndexQuote; stale: boolean }) {
  const rising = quote.change >= 0;
  // 涨跌幅映射到圆环填充比例，5% 封顶
  const ratio = Math.min(1, Math.abs(quote.changePercent) / MAX_BAR_PERCENT);
  const filled = RING_CIRCUMFERENCE * ratio;

  return (
    <article className={`fin-gauge ${rising ? 'up' : 'down'} ${stale ? 'is-stale' : ''}`}>
      <div className="fin-gauge-ring">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle className="fin-ring-track" cx="60" cy="60" r={RING_RADIUS} />
          <circle
            className="fin-ring-glow"
            cx="60"
            cy="60"
            r={RING_RADIUS}
            strokeDasharray={`${filled} ${RING_CIRCUMFERENCE}`}
          />
          <circle
            className="fin-ring-value"
            cx="60"
            cy="60"
            r={RING_RADIUS}
            strokeDasharray={`${filled} ${RING_CIRCUMFERENCE}`}
          />
        </svg>
        <div className="fin-gauge-center">
          <span className="fin-gauge-arrow" aria-hidden="true">
            {rising ? '▲' : '▼'}
          </span>
          <strong className="fin-gauge-price">{formatNumber(quote.price, quote.decimals)}</strong>
          <span className="fin-gauge-percent">
            {rising ? '+' : ''}
            {formatNumber(quote.changePercent)}%
          </span>
        </div>
      </div>
      <div className="fin-gauge-meta">
        <span className="fin-gauge-name">{quote.name}</span>
        <span className="fin-gauge-change">
          {rising ? '+' : ''}
          {formatNumber(quote.change, quote.decimals)}
        </span>
        <span className={`fin-gauge-time ${stale ? 'is-stale' : ''}`}>
          {stale ? `行情延迟 · ${formatQuoteTime(quote.updatedAt)}` : formatQuoteTime(quote.updatedAt)}
        </span>
      </div>
    </article>
  );
}

function GoldPanel({ gold }: { gold: GoldQuote | null }) {
  if (!gold) {
    return (
      <section className="fin-gold-panel is-empty">
        <span className="fin-section-label">贵金属 · 积存金</span>
        <p>黄金价格暂不可用</p>
      </section>
    );
  }

  const rising = gold.change >= 0;

  return (
    <section className={`fin-gold-panel ${rising ? 'up' : 'down'}`}>
      <div className="fin-gold-main">
        <span className="fin-section-label">贵金属 · {gold.source}</span>
        <div className="fin-gold-price">
          <span className="fin-gold-currency">¥</span>
          {formatNumber(gold.price)}
          <span className="fin-gold-unit">/克</span>
        </div>
      </div>
      <div className="fin-gold-side">
        <div className="fin-gold-change">
          <span>
            {rising ? '+' : ''}
            {formatNumber(gold.change)}
          </span>
          <span className="fin-gold-percent">
            {rising ? '+' : ''}
            {formatNumber(gold.changePercent)}%
          </span>
        </div>
        <span className="fin-gold-time">{formatQuoteTime(gold.updatedAt)}</span>
        <span className="fin-gold-arrow" aria-hidden="true">
          {rising ? '↑' : '↓'}
        </span>
      </div>
    </section>
  );
}

export function FinanceBoard({ initialData }: { initialData: FinanceData }) {
  const [data, setData] = useState<FinanceData>(initialData);
  const [refreshedAt, setRefreshedAt] = useState<number>(initialData.refreshedAt);
  // 挂载后才计算延迟，首屏保持 0 以匹配 SSR
  const [now, setNow] = useState(0);

  useEffect(() => {
    setNow(Date.now());
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(clock);
  }, []);

  useEffect(() => {
    let active = true;

    const refresh = async () => {
      try {
        const response = await fetch('/api/quotes', { cache: 'no-store' });
        if (!response.ok) return;
        const next = (await response.json()) as FinanceData;
        if (!active) return;
        // 接口抖动返回空时保留现有数据，避免把 SSR 的正常数据冲掉
        setData((current) => ({
          ...next,
          indices: next.indices.length > 0 ? next.indices : current.indices,
          gold: next.gold ?? current.gold,
        }));
        setRefreshedAt(next.refreshedAt);
      } catch {
        // 保留现有数据，等下一轮重试
      }
    };

    // 挂载即拉一次，避免首屏命中构建缓存的空数据
    void refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const { indices, gold } = data;
  const risingCount = indices.filter((item) => item.change >= 0).length;
  const fallingCount = indices.length - risingCount;

  return (
    <main>
      <div className="fin-heading">
        <div>
          <span className="fin-eyebrow">MARKET WATCH</span>
          <h1 className="fin-title">大金融</h1>
          <p className="fin-subtitle">指数 · 基金 · 贵金属，聚焦核心资产的价格变化</p>
        </div>
        <div className="fin-status" title="数据每 10 秒自动更新">
          <span className="status-dot" aria-hidden="true" />
          <span>更新于 {formatClock(refreshedAt, true)}</span>
        </div>
      </div>

      <div className="fin-summary">
        <span>
          上涨 <strong className="up-text">{risingCount}</strong>
        </span>
        <span className="fin-summary-divider" aria-hidden="true" />
        <span>
          下跌 <strong className="down-text">{fallingCount}</strong>
        </span>
        <span className="fin-summary-divider" aria-hidden="true" />
        <span>共 {indices.length} 个标的</span>
      </div>

      <GoldPanel gold={gold} />

      {GROUPS.map((group) => {
        const items = indices.filter((quote) => groupOf(quote.code) === group.key);
        if (items.length === 0) return null;

        return (
          <section className="fin-section" key={group.key}>
            <div className="fin-section-head">
              <h2>{group.label}</h2>
              <span>{group.hint}</span>
            </div>
            <div className="fin-gauges">
              {items.map((quote) => (
                <QuoteGauge key={quote.code} quote={quote} stale={isQuoteStale(quote.updatedAt, now)} />
              ))}
            </div>
          </section>
        );
      })}

      {indices.length === 0 && <div className="empty-state">行情数据暂不可用，请稍后再试</div>}

      <p className="fin-disclaimer">
        数据来源：东方财富行情接口、京东·浙商银行积存金。涨红跌绿，仅供参考，不构成投资建议。
      </p>
    </main>
  );
}
