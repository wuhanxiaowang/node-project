import { NextResponse } from 'next/server';
import { getIndices } from '@/lib/indices';
import { getGoldPrice } from '@/lib/gold';
import { getNews } from '@/lib/news';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** 并发拉取指数、金价、新闻三个上游，Vercel Hobby 上限 60 秒 */
export const maxDuration = 60;

// 客户端每 60 秒轮询；各数据源内部已有自己的缓存判断
export async function GET() {
  const [indices, gold, news] = await Promise.all([getIndices(), getGoldPrice(), getNews(8)]);

  return NextResponse.json(
    { indices, gold, news, refreshedAt: Date.now() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
