import { NextResponse } from 'next/server';
import { fetchIndicesFromEastMoney } from '@/lib/indices';
import { saveQuoteSnapshot } from '@/lib/quotes-store';

export const runtime = 'nodejs';

/**
 * 行情采集接口：拉东方财富 → 写入 Supabase 快照表。
 * 与展示接口 /api/quotes 解耦：前端倒计时框每 30 秒触发一次本接口，
 * /api/quotes 则只读库返回，不再直接请求第三方。
 */
export async function GET() {
  try {
    const quotes = await fetchIndicesFromEastMoney();
    if (quotes.length === 0) {
      return NextResponse.json(
        { ok: false, error: '未能从东方财富获取到行情数据' },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const count = await saveQuoteSnapshot(quotes);
    return NextResponse.json(
      { ok: true, count, syncedAt: Date.now() },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : '采集失败' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
