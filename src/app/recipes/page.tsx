'use client';

import { Plus, Search, Settings2, X } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import CategoryManager from '@/components/CategoryManager';
import RecipeCard from '@/components/RecipeCard';
import Select from '@/components/ui/Select';

interface Recipe {
  id: number;
  title: string;
  description: string | null;
  imagePath: string | null;
  prepTime: number | null;
  cookTime: number | null;
  servings: number | null;
  difficulty: string | null;
  category: string | null;
}

export default function RecipesPage() {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryOptions, setCategoryOptions] = useState<{ label: string; value: string }[]>([]);
  const [managerOpen, setManagerOpen] = useState(false);

  const loadCategories = useCallback(() => {
    fetch('/api/categories', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data: any[]) => {
        const names = Array.isArray(data) ? data.map((c: any) => c.name) : [];
        setCategoryOptions([
          { label: '全部分类', value: '' },
          ...names.map((name: string) => ({ label: name, value: name })),
        ]);
        // 当前筛选的分类被删除/重命名后回退到「全部分类」，避免列表永远空
        setCategory((prev) => (prev && !names.includes(prev) ? '' : prev));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchRecipes = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (category) params.set('category', category);
      const res = await fetch(`/api/recipes?${params.toString()}`);
      const data = await res.json();
      setRecipes(data);
    } catch (err) {
      console.error('Failed to fetch recipes:', err);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, category]);

  useEffect(() => {
    fetchRecipes();
  }, [fetchRecipes]);

  return (
    <div className="recipe-scope max-w-7xl mx-auto px-6 py-10">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
        <div>
          <h1 className="font-serif text-3xl font-bold">菜谱列表</h1>
          <p className="text-muted text-sm mt-1">探索美食的无限可能</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setManagerOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-surface border border-border text-sm font-medium hover:bg-surface-hover transition-colors"
          >
            <Settings2 className="w-4 h-4" />
            管理分类
          </button>
          <Link
            href="/recipes/new"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-white font-semibold text-sm hover:bg-primary-light transition-colors"
          >
            <Plus className="w-4 h-4" />
            添加菜谱
          </Link>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-8">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
          <input
            type="text"
            placeholder="搜索菜谱..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-surface border border-border text-foreground placeholder:text-muted/50 focus:outline-none focus:border-primary/40 transition-colors text-sm"
          />
          {search && (
            <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2">
              <X className="w-4 h-4 text-muted hover:text-foreground" />
            </button>
          )}
        </div>
        <Select
          value={category}
          onChange={setCategory}
          options={categoryOptions}
          className="min-w-[160px]"
        />
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="glass rounded-2xl overflow-hidden animate-pulse">
              <div className="aspect-[4/3] bg-surface" />
              <div className="p-5 space-y-3">
                <div className="h-5 bg-surface-hover rounded w-3/4" />
                <div className="h-4 bg-surface-hover rounded w-full" />
                <div className="h-3 bg-surface-hover rounded w-1/3" />
              </div>
            </div>
          ))}
        </div>
      ) : recipes.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {recipes.map((recipe) => (
            <RecipeCard key={recipe.id} {...recipe} />
          ))}
        </div>
      ) : (
        <div className="glass p-16 text-center rounded-2xl">
          <div className="text-6xl mb-4">🔍</div>
          <h3 className="font-serif text-xl font-bold mb-2">没有找到菜谱</h3>
          <p className="text-muted">
            {debouncedSearch || category
              ? '尝试更换搜索词或筛选条件'
              : '还没有任何菜谱，快来添加吧'}
          </p>
        </div>
      )}
      {managerOpen && (
        <CategoryManager
          onClose={() => setManagerOpen(false)}
          onChanged={loadCategories}
        />
      )}
    </div>
  );
}
