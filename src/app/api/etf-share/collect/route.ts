import { NextResponse } from 'next/server';
import { collectEtfOnce } from '@/lib/scheduler';

export const runtime = 'nodejs';

/** 手动采集 ETF 份额；正常运行由进程内定时器每天 16:05 触发 */
export async function GET() {
  const result = await collectEtfOnce();
  return NextResponse.json(result, {
    status: result.ok ? 200 : 500,
    headers: { 'Cache-Control': 'no-store' },
  });
}
