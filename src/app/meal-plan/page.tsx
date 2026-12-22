'use client';

import { ChevronLeft, ChevronRight, Dices, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import SafeImage from '@/components/SafeImage';
import SpinningWheel from '@/components/SpinningWheel';
import Select from '@/components/ui/Select';

interface Recipe {
  id: number;
  title: string;
  imagePath: string | null;
  category: string | null;
}

interface MealPlanItem {
  id: number;
  planDate: string;
  mealType: string;
  recipeId: number;
  recipe: Recipe;
}

const mealLabels: Record<string, string> = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐' };
const mealEmojis: Record<string, string> = { breakfast: '🌅', lunch: '🌞', dinner: '🌙' };
const mealDefaultCategory: Record<string, string> = { breakfast: '烘焙', lunch: '中式', dinner: '中式' };

function formatDateCN(date: Date): string {
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const week = ['日', '一', '二', '三', '四', '五', '六'];
  return `${m}月${d}日 周${week[date.getDay()]}`;
}
function toDateStr(date: Date): string { return date.toISOString().slice(0, 10); }

export default function MealPlanPage() {
  const today = new Date();
  const [selectedDate, setSelectedDate] = useState<Date>(today);
  const [plans, setPlans] = useState<MealPlanItem[]>([]);
  const [allRecipes, setAllRecipes] = useState<Recipe[]>([]);
  const [categories, setCategories] = useState<{ label: string; value: string }[]>([]);
  const [mealCategories, setMealCategories] = useState<Record<string, string>>(mealDefaultCategory);
  const [wheelOpen, setWheelOpen] = useState(false);
  const [selectedMealType, setSelectedMealType] = useState<string>('breakfast');

  const dateStr = toDateStr(selectedDate);

  const fetchPlans = useCallback(async () => {
    const res = await fetch(`/api/meal-plans?date=${dateStr}`);
    setPlans(await res.json());
  }, [dateStr]);

  useEffect(() => { fetchPlans(); }, [fetchPlans]);
  useEffect(() => {
    fetch('/api/categories').then((r) => r.json()).then((d: any[]) =>
      setCategories(d.map((c: any) => ({ label: c.name, value: c.name })))
    );
  }, []);
  useEffect(() => { fetch('/api/recipes?limit=100').then((r) => r.json()).then(setAllRecipes); }, []);

  const addToMeal = async (recipeId: number, mealType: string) => {
    await fetch('/api/meal-plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planDate: dateStr, mealType, recipeId }),
    });
    fetchPlans();
  };

  const removeFromMeal = async (id: number) => { await fetch(`/api/meal-plans/${id}`, { method: 'DELETE' }); fetchPlans(); };
  const changeDate = (days: number) => { const d = new Date(selectedDate); d.setDate(d.getDate() + days); setSelectedDate(d); };

  const quickDates = [
    { label: '今天', date: today },
    { label: '明天', date: new Date(today.getTime() + 86400000) },
    { label: '后天', date: new Date(today.getTime() + 172800000) },
  ];

  const getFilteredRecipes = (mealType: string) => {
    const cat = mealCategories[mealType];
    return cat ? allRecipes.filter((r) => r.category === cat) : allRecipes;
  };

  return (
    <div className="recipe-scope max-w-4xl mx-auto px-6 py-10">
      <h1 className="font-serif text-3xl font-bold mb-2">📅 每日餐饮规划</h1>
      <p className="text-muted text-sm mb-8">每个餐段独立分类，转盘精准出菜</p>

      {/* Date Selector */}
      <div className="glass p-4 mb-8 flex flex-wrap items-center gap-4">
        <button onClick={() => changeDate(-1)} className="p-2 rounded-lg hover:bg-surface-hover transition-colors">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <span className="font-serif text-xl font-bold min-w-[140px] text-center">{formatDateCN(selectedDate)}</span>
        <button onClick={() => changeDate(1)} className="p-2 rounded-lg hover:bg-surface-hover transition-colors">
          <ChevronRight className="w-5 h-5" />
        </button>
        <div className="flex gap-2 ml-auto">
          {quickDates.map((qd) => (
            <button
              key={qd.label}
              onClick={() => setSelectedDate(qd.date)}
              className={`px-3 py-1.5 rounded-lg text-sm transition-colors ${
                toDateStr(qd.date) === dateStr ? 'bg-primary text-white' : 'bg-surface hover:bg-surface-hover border border-border'
              }`}
            >
              {qd.label}
            </button>
          ))}
        </div>
      </div>

      {/* Meal Slots */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {(['breakfast', 'lunch', 'dinner'] as const).map((mealType) => {
          const mealItems = plans.filter((p) => p.mealType === mealType);
          const filteredRecipes = getFilteredRecipes(mealType);

          return (
            <div key={mealType} className="glass p-5 flex flex-col">
              <div className="flex items-center gap-2 mb-3">
                <span className="text-2xl">{mealEmojis[mealType]}</span>
                <h3 className="font-serif text-lg font-bold">{mealLabels[mealType]}</h3>
              </div>

              {/* Per-meal category filter */}
              <div className="mb-4">
                <Select
                  value={mealCategories[mealType] || ''}
                  onChange={(v) => setMealCategories((prev) => ({ ...prev, [mealType]: v }))}
                  options={categories}
                  placeholder="选择分类"
                />
              </div>

              {/* Recipe list */}
              {mealItems.length > 0 ? (
                <ul className="space-y-2 flex-1">
                  {mealItems.map((item) => (
                    <li key={item.id} className="flex items-center justify-between py-2 px-3 rounded-lg bg-surface">
                      <div className="flex items-center gap-2 min-w-0">
                        {item.recipe.imagePath ? (
                          <SafeImage src={item.recipe.imagePath} className="w-8 h-8 rounded-lg object-cover flex-shrink-0" alt="" />
                        ) : (
                          <div className="w-8 h-8 rounded-lg bg-primary/15 flex items-center justify-center flex-shrink-0">
                            <span className="text-xs">{mealEmojis[mealType]}</span>
                          </div>
                        )}
                        <Link href={`/recipes/${item.recipe.id}`} className="text-sm font-medium truncate hover:text-primary transition-colors">
                          {item.recipe.title}
                        </Link>
                      </div>
                      <button onClick={() => removeFromMeal(item.id)} className="p-1.5 text-muted hover:text-red-400 flex-shrink-0">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted text-sm flex-1">还没有安排</p>
              )}

              <button
                onClick={() => { setSelectedMealType(mealType); setWheelOpen(true); }}
                className="mt-4 w-full py-2.5 rounded-xl bg-primary/15 text-primary font-medium text-sm hover:bg-primary/25 transition-colors flex items-center justify-center gap-2"
              >
                <Dices className="w-4 h-4" />
                大转盘选菜 ({filteredRecipes.length}道)
              </button>
            </div>
          );
        })}
      </div>

      <SpinningWheel
        items={getFilteredRecipes(selectedMealType)}
        open={wheelOpen}
        onClose={() => setWheelOpen(false)}
        onResult={(item) => { addToMeal(item.id, selectedMealType); setWheelOpen(false); }}
      />
    </div>
  );
}
