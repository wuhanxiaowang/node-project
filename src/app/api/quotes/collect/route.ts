import { NextResponse } from 'next/server';
import { collectQuotesOnce } from '@/lib/scheduler';

export const runtime = 'nodejs';

/**
 * 手动采集入口。
 * 正常运行由 src/instrumentation.ts 注册的进程内定时器触发；
 * 保留此接口用于手动补采、调试或外部 cron。
 */
export async function GET() {
  const result = await collectQuotesOnce();
  return NextResponse.json(result, {
    status: result.ok ? 200 : 500,
    headers: { 'Cache-Control': 'no-store' },
  });
}
