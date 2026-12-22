import { NextResponse } from 'next/server';
import { createMealPlan, listMealPlansByDate } from '@/lib/meal-plans';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const date = params.get('date') || new Date().toISOString().slice(0, 10);
    const data = await listMealPlansByDate(date);
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('GET /api/meal-plans error:', error);
    return NextResponse.json([], { status: 200 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const id = await createMealPlan(body.planDate, body.mealType, body.recipeId);
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    console.error('POST /api/meal-plans error:', error);
    return NextResponse.json({ error: '添加失败' }, { status: 500 });
  }
}
