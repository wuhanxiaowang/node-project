import { getSupabase } from '@/lib/supabase';

const TABLE = 'meal_plans';

export interface MealPlanRecipeBrief {
  id: number;
  title: string;
  imagePath: string | null;
  category: string | null;
}

export interface MealPlan {
  id: number;
  planDate: string;
  mealType: string;
  recipeId: number;
  recipe: MealPlanRecipeBrief | null;
}

interface RawRecipeBrief {
  id: number;
  title: string;
  image_path: string | null;
  category: string | null;
}

interface MealPlanRow {
  id: number;
  plan_date: string;
  meal_type: string;
  recipe_id: number;
  // PostgREST 对多对一外键通常返回单个对象，但不生成 Database 类型时推断为数组；两者都兼容
  recipe: RawRecipeBrief | RawRecipeBrief[] | null;
}

function fromRow(row: MealPlanRow): MealPlan {
  const raw = Array.isArray(row.recipe) ? row.recipe[0] : row.recipe;
  return {
    id: row.id,
    planDate: row.plan_date,
    mealType: row.meal_type,
    recipeId: row.recipe_id,
    recipe: raw
      ? {
          id: raw.id,
          title: raw.title,
          imagePath: raw.image_path,
          category: raw.category,
        }
      : null,
  };
}

export async function listMealPlansByDate(date: string): Promise<MealPlan[]> {
  const { data, error } = await getSupabase()
    .from(TABLE)
    .select('id,plan_date,meal_type,recipe_id,recipe:recipes(id,title,image_path,category)')
    .eq('plan_date', date)
    .order('id', { ascending: true });
  if (error) {
    console.error('查询餐单失败：', error.message);
    return [];
  }
  return ((data ?? []) as unknown as MealPlanRow[]).map(fromRow);
}

export async function createMealPlan(planDate: string, mealType: string, recipeId: number): Promise<number> {
  const { data, error } = await getSupabase()
    .from(TABLE)
    .insert({ plan_date: planDate, meal_type: mealType, recipe_id: recipeId })
    .select('id')
    .single();
  if (error) throw new Error(`添加餐单失败：${error.message}`);
  return (data as { id: number }).id;
}

export async function deleteMealPlan(id: number): Promise<void> {
  const { error } = await getSupabase().from(TABLE).delete().eq('id', id);
  if (error) throw new Error(`删除餐单失败：${error.message}`);
}
