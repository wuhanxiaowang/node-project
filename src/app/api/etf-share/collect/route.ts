import { NextResponse } from 'next/server';
import { collectEtfShares } from '@/lib/etf-share';

export const runtime = 'nodejs';

/** 手动触发采集（也可由 cron 定时调用此接口） */
export async function GET() {
  try {
    const result = await collectEtfShares();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : '采集失败' },
      { status: 500 },
    );
  }
}
