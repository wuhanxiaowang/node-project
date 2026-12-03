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
}

const REFRESH_MS = 20 * 1000;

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
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date());

  useEffect(() => {
    let active = true;

    const refresh = async () => {
      try {
        const response = await fetch('/api/quotes', { cache: 'no-store' });
        if (!response.ok) return;
        const next = (await response.json()) as DashboardData;
        if (!active) return;
        setData(next);
        setLastRefresh(new Date());
      } catch {
        // 刷新失败时保留现有数据，下次继续尝试
      }
    };

    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const { indices, gold, news } = data;

  return (
    <main>
      <section className="dashboard-section" aria-labelledby="indices-heading">
        <div className="dashboard-heading">
          <h1 id="indices-heading">市场概览</h1>
          <span className="dashboard-refresh" title="数据每 20 秒自动更新">
            <span className="status-dot" aria-hidden="true" />
            自动刷新 {formatClock(lastRefresh.toISOString()).slice(-5)}
          </span>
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
                  href="/indices"
                  className={`home-index-card ${rising ? 'up' : 'down'}`}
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
                  <span className="home-index-time">{formatClock(quote.updatedAt)}</span>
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
