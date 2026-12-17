import { NextResponse } from 'next/server';
import { getSchedulerStatus } from '@/lib/scheduler';

export const runtime = 'nodejs';

/** 定时任务状态：周期、下一次执行、最近成功/失败都在服务端进程内维护 */
export async function GET() {
  return NextResponse.json(getSchedulerStatus(), {
    headers: { 'Cache-Control': 'no-store' },
  });
}
