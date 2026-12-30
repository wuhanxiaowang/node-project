import { NextResponse } from 'next/server';
import { isCollectAuthorized } from '@/lib/cron-auth';
import { collectEtfOnce } from '@/lib/scheduler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** 需并发抓取 15 只 ETF 份额 + 写库，Vercel Hobby 上限 60 秒 */
export const maxDuration = 60;

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * ETF 份额采集入口。
 * - 自有服务器 / Docker：由进程内定时器每天 16:05 触发
 * - Vercel：由 Supabase pg_cron 每天北京时间 16:05 调用，需带 x-cron-secret
 * - 页面「立即采集」按钮为浏览器同源请求，直接放行（见 lib/cron-auth）
 */
export async function GET(request: Request) {
  if (!isCollectAuthorized(request)) {
    return NextResponse.json({ ok: false, error: '未授权：缺少或错误的 x-cron-secret' }, { status: 401, headers: NO_STORE });
  }
  const result = await collectEtfOnce();
  return NextResponse.json(result, {
    status: result.ok ? 200 : 500,
    headers: NO_STORE,
  });
}
