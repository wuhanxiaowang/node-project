'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { IndexQuote } from '@/lib/indices';
import type { GoldQuote } from '@/lib/gold';
import type { NewsItem } from '@/lib/news/types';
import { formatNewsTime } from '@/lib/news/format';
import { QuoteStatus } from '@/components/QuoteStatus';

interface DashboardData {
  indices: IndexQuote[];
  gold: GoldQuote | null;
  news: NewsItem[];
  /** 服务端生成数据的时间戳，保证首屏 SSR 与客户端 hydration 一致 */
  refreshedAt: number;
}

const REFRESH_MS = 60 * 1000;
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
  // 挂载后才计算延迟，首屏保持 0 以匹配 SSR
  const [now, setNow] = useState(0);

  useEffect(() => {
    setNow(Date.now());
    // now 只用于判断行情是否延迟（阈值 5 分钟），30 秒检查一次足够
    const clock = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(clock);
  }, []);

  // 读库函数：只从 /api/quotes 取展示数据，不触发任何第三方请求。
  // 采集由服务端定时器完成，前端只按固定周期读取最新快照。
  const readFromStore = useCallback(async () => {
    try {
      const response = await fetch('/api/quotes', { cache: 'no-store' });
      if (!response.ok) return;
      const next = (await response.json()) as DashboardData;
      // 库里暂时为空时保留现有数据，避免把 SSR 的正常数据冲掉
      setData((current) => ({
        ...next,
        indices: next.indices.length > 0 ? next.indices : current.indices,
        gold: next.gold ?? current.gold,
        news: next.news.length > 0 ? next.news : current.news,
      }));
    } catch {
      // 读库失败时保留现有数据，下一周期继续尝试
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => void readFromStore(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [readFromStore]);

  const { gold, news } = data;
  // 只在首页展示标记为 showOnHome 的标的，其余（如个股）只在大金融页面出现
  const indices = data.indices.filter((item) => item.showOnHome);

  return (
    <main>
      <section className="dashboard-section" aria-labelledby="indices-heading">
        <div className="dashboard-heading">
          <h1 id="indices-heading">市场概览</h1>
          <QuoteStatus intervalMs={REFRESH_MS} label="行情采集" />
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
