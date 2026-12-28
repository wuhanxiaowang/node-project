import { NextResponse } from 'next/server';
import { deleteRecipe, getRecipeById, parseSortOrder, updateRecipe } from '@/lib/recipes';
import { deleteStoredImage } from '@/lib/upload';

export const runtime = 'nodejs';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const recipe = await getRecipeById(Number.parseInt(id, 10));
    if (!recipe) {
      return NextResponse.json({ error: '菜谱不存在' }, { status: 404 });
    }
    return NextResponse.json(recipe, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('GET /api/recipes/[id] error:', error);
    return NextResponse.json({ error: '获取菜谱失败' }, { status: 500 });
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const recipeId = Number.parseInt(id, 10);
    const body = await request.json();
    const existing = await getRecipeById(recipeId);

    await updateRecipe(recipeId, {
      title: body.title,
      description: body.description || null,
      ingredients: body.ingredients,
      steps: body.steps,
      imagePath: body.imagePath !== undefined ? body.imagePath : existing?.imagePath ?? null,
      prepTime: body.prepTime || 0,
      cookTime: body.cookTime || 0,
      servings: body.servings || 1,
      difficulty: body.difficulty || 'medium',
      category: body.category || null,
      sortOrder: body.sortOrder === undefined ? existing?.sortOrder ?? 0 : parseSortOrder(body.sortOrder),
    });

    // 换了封面图就删掉旧图
    if (body.imagePath && existing?.imagePath && existing.imagePath !== body.imagePath) {
      await deleteStoredImage(existing.imagePath);
    }

    return NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('PUT /api/recipes/[id] error:', error);
    return NextResponse.json({ error: '更新菜谱失败' }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const recipeId = Number.parseInt(id, 10);
    const recipe = await getRecipeById(recipeId);
    if (!recipe) {
      return NextResponse.json({ error: '菜谱不存在' }, { status: 404 });
    }

    await deleteRecipe(recipeId);
    if (recipe.imagePath) {
      await deleteStoredImage(recipe.imagePath);
    }

    return NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('DELETE /api/recipes/[id] error:', error);
    return NextResponse.json({ error: '删除菜谱失败' }, { status: 500 });
  }
}
