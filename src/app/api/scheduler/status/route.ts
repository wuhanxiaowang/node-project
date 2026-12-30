import { NextResponse } from 'next/server';
import { getExternalRunTimes, getSchedulerStatus } from '@/lib/scheduler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 定时任务状态：
 * - inline 模式（自有服务器 / Docker）：周期、下一次执行、最近成功/失败都在服务端进程内维护
 * - external 模式（Vercel）：进程内无定时器，最近成功时间从数据库最近写入时间推导
 */
export async function GET() {
  const external = await getExternalRunTimes();
  return NextResponse.json(getSchedulerStatus(external), {
    headers: { 'Cache-Control': 'no-store' },
  });
}
