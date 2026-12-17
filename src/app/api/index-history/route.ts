import { NextResponse } from 'next/server';
import { getIndexHistory } from '@/lib/index-history';

export const runtime = 'nodejs';

/**
 * 沪深300 指数历史日线（收盘价）查询入口。
 * 具体策略（本地快照优先 + 失败回退 + 并发合并）在 lib/index-history 中，
 * 服务启动预热也复用该模块，保证两处逻辑一致。
 */
export async function GET() {
  const payload = await getIndexHistory();
  const maxAge = payload.source === 'fresh' ? 600 : 300;
  return NextResponse.json(payload, {
    headers: { 'Cache-Control': `public, max-age=${maxAge}` },
  });
}
