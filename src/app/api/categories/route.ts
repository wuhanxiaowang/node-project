import { NextResponse } from 'next/server';
import { CategoryExistsError, createCategory, listCategories } from '@/lib/categories';

export const runtime = 'nodejs';

export async function GET() {
  const data = await listCategories();
  return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const id = await createCategory(body.name, body.sortOrder || 0);
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    if (error instanceof CategoryExistsError) {
      return NextResponse.json({ error: '分类已存在' }, { status: 409 });
    }
    console.error('POST /api/categories error:', error);
    return NextResponse.json({ error: '创建失败' }, { status: 500 });
  }
}
