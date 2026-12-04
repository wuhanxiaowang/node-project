'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { IndexQuote } from '@/lib/indices';
import type { GoldQuote } from '@/lib/gold';
import type { NewsItem } from '@/lib/news/types';
import { formatNewsTime } from '@/lib/news/format';

interface DashboardData {
  indices: IndexQuote[];
  gold: GoldQuote | null;
  news: NewsItem[];
  /** 服务端生成数据的时间戳，保证首屏 SSR 与客户端 hydration 一致 */
  refreshedAt: number;
}

const REFRESH_MS = 10 * 1000;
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

function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--';
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}

/** 只取时分秒，用于「自动刷新」标识（精确到秒） */
function formatSecondClock(timestamp: number): string {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(timestamp));
}

/** SVG 环形倒计时：进度随剩余时间连续变化，最后 3 秒加速闪烁提示 */
function RefreshCountdown({ refreshedAt, intervalMs }: { refreshedAt: number; intervalMs: number }) {
  const [remainingMs, setRemainingMs] = useState(intervalMs);

  useEffect(() => {
    const deadline = refreshedAt + intervalMs;
    let frame = 0;

    const tick = () => {
      setRemainingMs(Math.max(0, deadline - Date.now()));
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);

    return () => window.cancelAnimationFrame(frame);
  }, [refreshedAt, intervalMs]);

  const radius = 8;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.min(1, Math.max(0, remainingMs / intervalMs));
  const seconds = Math.ceil(remainingMs / 1000);

  return (
    <span className="dashboard-refresh" title={`数据每 ${intervalMs / 1000} 秒自动更新`}>
      <span className={`refresh-ring ${seconds <= 3 ? 'is-urgent' : ''}`} aria-hidden="true">
        <svg viewBox="0 0 20 20">
          <circle className="refresh-ring-track" cx="10" cy="10" r={radius} />
          <circle
            className="refresh-ring-arc"
            cx="10"
            cy="10"
            r={radius}
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress)}
          />
        </svg>
      </span>
      <span className="refresh-seconds">{seconds}s</span>
      <span className="refresh-timestamp">自动刷新 {formatSecondClock(refreshedAt)}</span>
    </span>
  );
}

function formatDateTime(iso: string): string {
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

function GoldCard({ gold }: { gold: GoldQuote | null }) {
  if (!gold) {
    return (
      <div className="home-gold-card">
        <span className="home-index-name">黄金价格</span>
        <span className="home-gold-unavailable">暂不可用</span>
      </div>
    );
  }

  const rising = gold.change >= 0;

  return (
    <article className={`home-gold-card ${rising ? 'up' : 'down'}`}>
      <span className="home-index-name">黄金价格 · {gold.source}</span>
      <span className="home-index-price">
        ¥{formatNumber(gold.price)}<small>/克</small>
      </span>
      <span className="home-index-change-row">
        <span className="home-index-change">
          {rising ? '+' : ''}
          {formatNumber(gold.change)}
        </span>
        <span className="home-index-change-percent">
          {rising ? '+' : ''}
          {formatNumber(gold.changePercent)}%
        </span>
      </span>
      <span className="home-index-time">{formatDateTime(gold.updatedAt)}</span>
      <span className="home-index-arrow" aria-hidden="true">
        {rising ? '↑' : '↓'}
      </span>
    </article>
  );
}

export function Dashboard({ initialData }: { initialData: DashboardData }) {
  const [data, setData] = useState<DashboardData>(initialData);
  const [lastRefreshAt, setLastRefreshAt] = useState<number>(initialData.refreshedAt);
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
      // 每次发起请求就重置倒计时，失败时也不会卡在 0
      setLastRefreshAt(Date.now());
      try {
        const response = await fetch('/api/quotes', { cache: 'no-store' });
        if (!response.ok) return;
        const next = (await response.json()) as DashboardData;
        if (!active) return;
        // 接口抖动返回空时保留现有数据，避免把 SSR 的正常数据冲掉
        setData((current) => ({
          ...next,
          indices: next.indices.length > 0 ? next.indices : current.indices,
          gold: next.gold ?? current.gold,
          news: next.news.length > 0 ? next.news : current.news,
        }));
      } catch {
        // 刷新失败时保留现有数据，下次继续尝试
      }
    };

    // 挂载后立即拉一次，避免首屏命中构建/ISR 缓存的空数据时要干等一个周期
    void refresh();

    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const { gold, news } = data;
  // 只在首页展示标记为 showOnHome 的标的，其余（如个股）只在大金融页面出现
  const indices = data.indices.filter((item) => item.showOnHome);

  return (
    <main>
      <section className="dashboard-section" aria-labelledby="indices-heading">
        <div className="dashboard-heading">
          <h1 id="indices-heading">市场概览</h1>
          <RefreshCountdown refreshedAt={lastRefreshAt} intervalMs={REFRESH_MS} />
        </div>

        {indices.length === 0 ? (
          <div className="empty-state">指数数据暂不可用</div>
        ) : (
          <div className="home-index-grid">
            {indices.map((quote) => {
              const rising = quote.change >= 0;
              return (
                <Link
                  key={quote.code}
                  href="/finance"
                  className={`home-index-card ${rising ? 'up' : 'down'} ${
                    isQuoteStale(quote.updatedAt, now) ? 'is-stale' : ''
                  }`}
                  aria-label={`${quote.name} ${rising ? '上涨' : '下跌'}`}
                >
                  <span className="home-index-name">{quote.name}</span>
                  <span className="home-index-price">
                    {formatNumber(quote.price, quote.decimals)}
                  </span>
                  <span className="home-index-change-row">
                    <span className="home-index-change">
                      {rising ? '+' : ''}
                      {formatNumber(quote.change, quote.decimals)}
                    </span>
                    <span className="home-index-change-percent">
                      {rising ? '+' : ''}
                      {formatNumber(quote.changePercent)}%
                    </span>
                  </span>
                  <span className="home-index-time">
                    {isQuoteStale(quote.updatedAt, now)
                      ? `延迟 · ${formatClock(quote.updatedAt)}`
                      : formatClock(quote.updatedAt)}
                  </span>
                  <span className="home-index-arrow" aria-hidden="true">
                    {rising ? '↑' : '↓'}
                  </span>
                </Link>
              );
            })}
          </div>
        )}

        <div className="home-gold-row">
          <GoldCard gold={gold} />
        </div>
      </section>

      <section className="dashboard-section" aria-labelledby="news-heading">
        <div className="dashboard-heading">
          <h2 id="news-heading">最新新闻</h2>
          <Link href="/news" className="dashboard-more">
            更多新闻 →
          </Link>
        </div>

        {news.length === 0 ? (
          <div className="empty-state">新闻数据暂不可用</div>
        ) : (
          <div className="home-news-list">
            {news.map((item) => (
              <Link key={item.id} href={`/news/${item.id}`} className="home-news-item">
                <span className="home-news-title">{item.title}</span>
                <span className="home-news-meta">
                  <span className="source-badge">{item.source}</span>
                  <span>{formatNewsTime(item.publishedAt)}</span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
