import { createHash } from 'node:crypto';
import { NEWS_SOURCES } from './sources';
import type { NewsItem, NewsSource, RawNewsItem } from './types';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

interface NewsNowResponse {
  status?: string;
  items?: Array<{
    title?: string;
    url?: string;
    extra?: { summary?: string; detail?: string };
  }>;
}

function decodeEntities(input: string): string {
  return input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function stripHtml(input: string): string {
  if (!input) return '';
  return decodeEntities(input)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanText(input: string, maxLength: number): string {
  return stripHtml(input).slice(0, maxLength);
}

function extractTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  if (!match) return '';
  const raw = match[1].trim().replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1');
  return stripHtml(raw);
}

function extractLink(block: string): string {
  const text = extractTag(block, 'link');
  if (text) return text;
  const match = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  return match ? match[1] : '';
}

function parseDate(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function makeId(title: string): string {
  return createHash('sha1').update(title).digest('hex').slice(0, 12);
}

function parseRss(xml: string, sourceName: string, limit: number): RawNewsItem[] {
  const blocks = [
    ...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi),
    ...xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi),
  ];

  const result: RawNewsItem[] = [];
  for (const block of blocks.slice(0, limit)) {
    const title = cleanText(extractTag(block[1], 'title'), 500);
    if (!title) continue;

    const summarySource =
      extractTag(block[1], 'description') ||
      extractTag(block[1], 'summary') ||
      extractTag(block[1], 'content');

    result.push({
      title,
      summary: cleanText(summarySource, 1000),
      source: sourceName,
      url: extractLink(block[1]),
      publishedAt: parseDate(
        extractTag(block[1], 'pubDate') ||
          extractTag(block[1], 'published') ||
          extractTag(block[1], 'updated'),
      ),
      platform: sourceName,
    });
  }

  return result;
}

async function fetchNewsNow(source: NewsSource, limit: number): Promise<RawNewsItem[]> {
  const url = `https://newsnow.busiyi.world/api/s?id=${encodeURIComponent(source.id)}&latest`;
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    next: { revalidate: 3600 },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`${source.name} 返回 HTTP ${response.status}`);
  }

  const data = (await response.json()) as NewsNowResponse;
  if (data.status !== 'success' && data.status !== 'cache') {
    return [];
  }

  const now = new Date().toISOString();
  const result: RawNewsItem[] = [];

  for (const item of (data.items ?? []).slice(0, limit)) {
    const title = cleanText(item.title ?? '', 500);
    if (!title) continue;

    result.push({
      title,
      summary: cleanText(item.extra?.summary ?? item.extra?.detail ?? title, 1000),
      source: source.name,
      url: item.url ?? '',
      publishedAt: now,
      platform: source.name,
    });
  }

  return result;
}

async function fetchRss(source: NewsSource, limit: number): Promise<RawNewsItem[]> {
  if (!source.url) return [];

  const response = await fetch(source.url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/rss+xml, application/xml, text/xml, */*',
    },
    next: { revalidate: 3600 },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`${source.name} 返回 HTTP ${response.status}`);
  }

  return parseRss(await response.text(), source.name, limit);
}

export async function getNews(limit = 30): Promise<NewsItem[]> {
  const perSource = Math.max(5, Math.ceil(limit / NEWS_SOURCES.length) + 5);

  const results = await Promise.allSettled(
    NEWS_SOURCES.map((source) =>
      source.type === 'rss' ? fetchRss(source, perSource) : fetchNewsNow(source, perSource),
    ),
  );

  const seen = new Set<string>();
  const items: NewsItem[] = [];

  for (const result of results) {
    if (result.status !== 'fulfilled') continue;
    for (const raw of result.value) {
      if (seen.has(raw.title)) continue;
      seen.add(raw.title);
      items.push({ ...raw, id: makeId(raw.title) });
    }
  }

  items.sort((a, b) => {
    const aTime = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
    const bTime = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
    return bTime - aTime;
  });

  return items.slice(0, limit);
}

export async function getNewsById(id: string): Promise<NewsItem | null> {
  const items = await getNews(100);
  return items.find((item) => item.id === id) ?? null;
}
