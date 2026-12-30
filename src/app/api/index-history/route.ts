import { NextResponse } from 'next/server';
import { getIndexHistory } from '@/lib/index-history';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** 快照过期时需回源新浪（最多 3 次重试），Vercel Hobby 上限 60 秒 */
export const maxDuration = 60;

/**
 * 指数历史日线（收盘价）查询入口。
 * 支持 ?key=hs300|sz50|csi500|csi1000|gem|star50，缺省为沪深300。
 * 具体策略（本地快照优先 + 失败回退 + 并发合并）在 lib/index-history 中，
 * 服务启动预热也复用该模块，保证两处逻辑一致。
 */
export async function GET(request: Request) {
  const key = new URL(request.url).searchParams.get('key');
  const payload = await getIndexHistory(key);
  const maxAge = payload.source === 'fresh' ? 600 : 300;
  return NextResponse.json(payload, {
    headers: { 'Cache-Control': `public, max-age=${maxAge}` },
  });
}
