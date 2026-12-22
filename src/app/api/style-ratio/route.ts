import { NextResponse } from 'next/server';
import { getStyleRatioData } from '@/lib/style-ratio';

export const runtime = 'nodejs';

/** 风格比值温度计数据：创业板指 ÷ 中证红利，2010 年至今（创业板指发布首日起）日线 + 分位 + 历史回溯 */
export async function GET() {
  const payload = await getStyleRatioData();
  const maxAge = payload.source === 'fresh' ? 600 : 300;
  return NextResponse.json(payload, {
    headers: { 'Cache-Control': `public, max-age=${maxAge}` },
  });
}
