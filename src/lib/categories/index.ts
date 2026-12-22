import { getSupabase } from '@/lib/supabase';

const TABLE = 'categories';

export class CategoryExistsError extends Error {
  constructor() {
    super('分类已存在');
    this.name = 'CategoryExistsError';
  }
}

export interface Category {
  id: number;
  name: string;
  sortOrder: number;
  createdAt: string;
}

interface CategoryRow {
  id: number;
  name: string;
  sort_order: number | null;
  created_at: string;
}

function fromRow(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    sortOrder: row.sort_order ?? 0,
    createdAt: row.created_at,
  };
}

export async function listCategories(): Promise<Category[]> {
  const { data, error } = await getSupabase()
    .from(TABLE)
    .select('*')
    .order('sort_order', { ascending: true });
  if (error) {
    console.error('查询分类失败：', error.message);
    return [];
  }
  return ((data ?? []) as CategoryRow[]).map(fromRow);
}

export async function createCategory(name: string, sortOrder = 0): Promise<number> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('分类名称不能为空');
  const { data, error } = await getSupabase()
    .from(TABLE)
    .insert({ name: trimmed, sort_order: sortOrder })
    .select('id')
    .single();
  if (error) {
    // 23505 = unique_violation
    if (error.code === '23505') throw new CategoryExistsError();
    throw new Error(`创建分类失败：${error.message}`);
  }
  return (data as { id: number }).id;
}

/** 重命名分类：同步更新该分类下菜谱的 category 字段，保证筛选与展示一致 */
export async function updateCategory(id: number, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('分类名称不能为空');
  const supabase = getSupabase();
  const { data: existing, error: findError } = await supabase
    .from(TABLE)
    .select('id,name')
    .eq('id', id)
    .maybeSingle();
  if (findError) throw new Error(`查询分类失败：${findError.message}`);
  if (!existing) throw new Error('分类不存在');

  const oldName = (existing as { name: string }).name;
  if (oldName === trimmed) return;

  const { error } = await supabase.from(TABLE).update({ name: trimmed }).eq('id', id);
  if (error) {
    if (error.code === '23505') throw new CategoryExistsError();
    throw new Error(`更新分类失败：${error.message}`);
  }
  const { error: recipeError } = await supabase
    .from('recipes')
    .update({ category: trimmed })
    .eq('category', oldName);
  if (recipeError) throw new Error(`同步菜谱分类失败：${recipeError.message}`);
}

/** 删除分类：菜谱本身保留，只把引用该分类的菜谱 category 置空 */
export async function deleteCategory(id: number): Promise<void> {
  const supabase = getSupabase();
  const { data: existing, error: findError } = await supabase
    .from(TABLE)
    .select('name')
    .eq('id', id)
    .maybeSingle();
  if (findError) throw new Error(`查询分类失败：${findError.message}`);
  if (!existing) throw new Error('分类不存在');

  const { error: recipeError } = await supabase
    .from('recipes')
    .update({ category: null })
    .eq('category', (existing as { name: string }).name);
  if (recipeError) throw new Error(`清理菜谱分类失败：${recipeError.message}`);

  const { error } = await supabase.from(TABLE).delete().eq('id', id);
  if (error) throw new Error(`删除分类失败：${error.message}`);
}
