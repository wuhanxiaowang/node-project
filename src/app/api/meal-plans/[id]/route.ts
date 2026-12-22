import { NextResponse } from 'next/server';
import { deleteMealPlan } from '@/lib/meal-plans';

export const runtime = 'nodejs';

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await deleteMealPlan(Number.parseInt(id, 10));
    return NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('DELETE /api/meal-plans/[id] error:', error);
    return NextResponse.json({ error: '删除失败' }, { status: 500 });
  }
}
