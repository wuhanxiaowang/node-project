import { NextResponse } from 'next/server';
import { getEtfShareHistory } from '@/lib/etf-share';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** 查询历史份额序列，支持 ?days=365&scope=broad|sector */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const days = Number(params.get('days') ?? 365);
  const scope = params.get('scope') === 'sector' ? 'sector' : 'broad';
  const result = await getEtfShareHistory(Number.isFinite(days) ? days : 365, scope);
  return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
