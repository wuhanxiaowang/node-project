export interface NewsSource {
  id: string;
  name: string;
  type: 'newsnow' | 'rss';
  url?: string;
}

export interface NewsItem {
  id: string;
  title: string;
  summary: string;
  source: string;
  url: string;
  publishedAt: string | null;
  platform: string;
}

export type RawNewsItem = Omit<NewsItem, 'id'>;
