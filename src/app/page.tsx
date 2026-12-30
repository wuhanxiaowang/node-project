import { getIndices } from '@/lib/indices';
import { getGoldPrice } from '@/lib/gold';
import { getNews } from '@/lib/news';
import { Dashboard } from '@/components/Dashboard';

export const revalidate = 10;
/** 首屏服务端拉取指数/金价/新闻上游；Vercel Hobby 上限 60 秒 */
export const maxDuration = 60;

export default async function Home() {
  const [indices, gold, news] = await Promise.all([getIndices(), getGoldPrice(), getNews(8)]);

  return <Dashboard initialData={{ indices, gold, news, refreshedAt: Date.now() }} />;
}
