import { NextResponse } from 'next/server';
import { getLastQuoteCollectedAt } from '@/lib/quotes-store';

export const runtime = 'nodejs';

/** 行情采集状态：前端只读取，不触发任何第三方请求 */
export async function GET() {
  const lastCollectedAt = await getLastQuoteCollectedAt();
  return NextResponse.json(
    { ok: true, lastCollectedAt, serverNow: Date.now() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
