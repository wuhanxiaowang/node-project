import { NextResponse } from 'next/server';
import { getEtfPriceHistory } from '@/lib/etf-price';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** 快照过期时需回源新浪（最多 3 次重试），Vercel Hobby 上限 60 秒 */
export const maxDuration = 60;

/** 行业 ETF 历史收盘价，支持 ?code=512480 等 6 个已配置代码 */
export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get('code') ?? '';
  const payload = await getEtfPriceHistory(code);
  const maxAge = payload.source === 'fresh' ? 600 : 300;
  return NextResponse.json(payload, {
    headers: { 'Cache-Control': `public, max-age=${maxAge}` },
  });
}
