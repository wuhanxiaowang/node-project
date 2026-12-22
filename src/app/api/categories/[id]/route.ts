import { NextResponse } from 'next/server';
import { CategoryExistsError, deleteCategory, updateCategory } from '@/lib/categories';

export const runtime = 'nodejs';

/** 重命名分类 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = await request.json();
    await updateCategory(Number.parseInt(id, 10), String(body.name ?? ''));
    return NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof CategoryExistsError) {
      return NextResponse.json({ error: '分类已存在' }, { status: 409 });
    }
    const message = error instanceof Error ? error.message : '更新分类失败';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

/** 删除分类（菜谱保留，分类置空） */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await deleteCategory(Number.parseInt(id, 10));
    return NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : '删除分类失败';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
