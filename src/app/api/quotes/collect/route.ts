import { NextResponse } from 'next/server';
import { isCollectAuthorized } from '@/lib/cron-auth';
import { collectQuotesOnce } from '@/lib/scheduler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** 抓取上游 + 写库，留足时间（Vercel Hobby 上限 60 秒） */
export const maxDuration = 60;

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * 采集入口（幂等：同一时间窗内重复调用复用结果）。
 * - 自有服务器 / Docker：由 src/instrumentation.ts 注册的进程内定时器每 60 秒触发
 * - Vercel：由 Supabase pg_cron + pg_net 每分钟调用，需带 x-cron-secret
 * - 页面上的手动触发为浏览器同源请求，直接放行（见 lib/cron-auth）
 */
export async function GET(request: Request) {
  if (!isCollectAuthorized(request)) {
    return NextResponse.json({ ok: false, error: '未授权：缺少或错误的 x-cron-secret' }, { status: 401, headers: NO_STORE });
  }
  const result = await collectQuotesOnce();
  return NextResponse.json(result, {
    status: result.ok ? 200 : 500,
    headers: NO_STORE,
  });
}
