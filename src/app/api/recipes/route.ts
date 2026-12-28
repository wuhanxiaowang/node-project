import { NextResponse } from 'next/server';
import { createRecipe, listRecipes, listRecipesPaged, parseSortOrder } from '@/lib/recipes';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const options = {
      search: params.get('search') || '',
      category: params.get('category') || '',
      page: Number.parseInt(params.get('page') ?? '1', 10) || 1,
      limit: Number.parseInt(params.get('limit') ?? '12', 10) || 12,
    };
    // paged=1 返回 { items, total, page, limit, totalPages }；默认保持数组返回，兼容餐饮规划页
    const data =
      params.get('paged') === '1' ? await listRecipesPaged(options) : await listRecipes(options);
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('GET /api/recipes error:', error);
    return NextResponse.json({ error: '获取菜谱失败' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const id = await createRecipe({
      title: body.title,
      description: body.description || null,
      ingredients: body.ingredients,
      steps: body.steps,
      imagePath: body.imagePath || null,
      prepTime: body.prepTime || 0,
      cookTime: body.cookTime || 0,
      servings: body.servings || 1,
      difficulty: body.difficulty || 'medium',
      category: body.category || null,
      sortOrder: parseSortOrder(body.sortOrder),
    });
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    console.error('POST /api/recipes error:', error);
    return NextResponse.json({ error: '创建菜谱失败' }, { status: 500 });
  }
}
