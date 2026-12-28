import { getSupabase } from '@/lib/supabase';

const TABLE = 'recipes';

export interface RecipeIngredient {
  name: string;
  amount: string | number;
  unit: string;
}

export interface RecipeStep {
  order: number;
  content: string;
  imagePath?: string | null;
}

export interface Recipe {
  id: number;
  title: string;
  description: string | null;
  ingredients: RecipeIngredient[];
  steps: RecipeStep[];
  imagePath: string | null;
  prepTime: number | null;
  cookTime: number | null;
  servings: number | null;
  difficulty: string | null;
  category: string | null;
  /** 排序分值，越大越靠前 */
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

interface RecipeRow {
  id: number;
  title: string;
  description: string | null;
  ingredients: unknown;
  steps: unknown;
  image_path: string | null;
  prep_time: number | null;
  cook_time: number | null;
  servings: number | null;
  difficulty: string | null;
  category: string | null;
  sort_order: number | null;
  created_at: string;
  updated_at: string;
}

function fromRow(row: RecipeRow): Recipe {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    ingredients: Array.isArray(row.ingredients) ? (row.ingredients as RecipeIngredient[]) : [],
    steps: Array.isArray(row.steps) ? (row.steps as RecipeStep[]) : [],
    imagePath: row.image_path,
    prepTime: row.prep_time,
    cookTime: row.cook_time,
    servings: row.servings,
    difficulty: row.difficulty,
    category: row.category,
    sortOrder: row.sort_order ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface RecipeInput {
  title: string;
  description?: string | null;
  ingredients: RecipeIngredient[];
  steps: RecipeStep[];
  imagePath?: string | null;
  prepTime?: number;
  cookTime?: number;
  servings?: number;
  difficulty?: string;
  category?: string | null;
  sortOrder?: number;
}

/** 将任意入参规整为整数排序分值，非法值回退 0 */
export function parseSortOrder(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function toRow(input: RecipeInput) {
  return {
    title: input.title,
    description: input.description ?? null,
    ingredients: input.ingredients,
    steps: input.steps,
    image_path: input.imagePath ?? null,
    prep_time: input.prepTime ?? 0,
    cook_time: input.cookTime ?? 0,
    servings: input.servings ?? 1,
    difficulty: input.difficulty ?? 'medium',
    category: input.category ?? null,
    sort_order: parseSortOrder(input.sortOrder),
  };
}

export interface ListRecipesOptions {
  search?: string;
  category?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedRecipes {
  items: Recipe[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

function buildRecipeQuery(options: ListRecipesOptions) {
  const search = options.search ?? '';
  const category = options.category ?? '';
  let query = getSupabase().from(TABLE).select('*', { count: 'exact' });
  if (search) query = query.ilike('title', `%${search}%`);
  if (category) query = query.eq('category', category);
  return query
    .order('sort_order', { ascending: false })
    .order('created_at', { ascending: false });
}

export async function listRecipes(options: ListRecipesOptions = {}): Promise<Recipe[]> {
  const page = options.page && options.page > 0 ? Math.floor(options.page) : 1;
  const limit = options.limit && options.limit > 0 ? Math.floor(options.limit) : 12;
  const from = (page - 1) * limit;

  const { data, error } = await buildRecipeQuery(options)
    .range(from, from + limit - 1);
  if (error) {
    console.error('查询菜谱失败：', error.message);
    return [];
  }
  return ((data ?? []) as RecipeRow[]).map(fromRow);
}

/** 带总数的分页查询，供菜谱列表页使用 */
export async function listRecipesPaged(options: ListRecipesOptions = {}): Promise<PaginatedRecipes> {
  const page = options.page && options.page > 0 ? Math.floor(options.page) : 1;
  const limit = options.limit && options.limit > 0 ? Math.floor(options.limit) : 12;
  const from = (page - 1) * limit;

  const { data, error, count } = await buildRecipeQuery(options)
    .range(from, from + limit - 1);
  if (error) {
    console.error('查询菜谱失败：', error.message);
    return { items: [], total: 0, page, limit, totalPages: 0 };
  }
  const total = count ?? 0;
  return {
    items: ((data ?? []) as RecipeRow[]).map(fromRow),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

export async function getRecipeById(id: number): Promise<Recipe | null> {
  const { data, error } = await getSupabase().from(TABLE).select('*').eq('id', id).maybeSingle();
  if (error) {
    console.error('查询菜谱失败：', error.message);
    return null;
  }
  return data ? fromRow(data as RecipeRow) : null;
}

export async function createRecipe(input: RecipeInput): Promise<number> {
  const { data, error } = await getSupabase()
    .from(TABLE)
    .insert(toRow(input))
    .select('id')
    .single();
  if (error) throw new Error(`创建菜谱失败：${error.message}`);
  return (data as { id: number }).id;
}

export async function updateRecipe(id: number, input: RecipeInput): Promise<void> {
  // updated_at 由应用层维护（替代 MySQL 的 onUpdateNow）
  const { error } = await getSupabase()
    .from(TABLE)
    .update({ ...toRow(input), updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw new Error(`更新菜谱失败：${error.message}`);
}

export async function deleteRecipe(id: number): Promise<void> {
  const { error } = await getSupabase().from(TABLE).delete().eq('id', id);
  if (error) throw new Error(`删除菜谱失败：${error.message}`);
}
