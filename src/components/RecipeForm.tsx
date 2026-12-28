'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, GripVertical, ImagePlus, Loader2, Plus, Save, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useForm, useFieldArray } from 'react-hook-form';
import { z } from 'zod';
import SafeImage from '@/components/SafeImage';
import ImageUpload from '@/components/ImageUpload';
import Select from '@/components/ui/Select';
import Toast from '@/components/ui/Toast';
import { compressImageFile } from '@/lib/image-compress';

const ingredientSchema = z.object({
  name: z.string().optional(),
  amount: z.string().optional(),
  unit: z.string().optional(),
});
const stepSchema = z.object({
  order: z.number(),
  content: z.string().optional(),
  imagePath: z.string().nullable().optional(),
});
const recipeSchema = z.object({
  title: z.string().min(1, '菜谱名称必填'),
  description: z.string().optional(),
  category: z.string().optional(),
  difficulty: z.string(),
  prepTime: z.number().min(0),
  cookTime: z.number().min(0),
  servings: z.number().min(1),
  sortOrder: z.number().int('排序分值需为整数'),
  // 食材与步骤均非必填，空行在提交时自动过滤
  ingredients: z.array(ingredientSchema),
  steps: z.array(stepSchema),
});

type RecipeFormData = z.infer<typeof recipeSchema>;

const difficultyOptions = [
  { label: '⭐ 简单', value: 'easy' },
  { label: '⭐⭐ 中等', value: 'medium' },
  { label: '⭐⭐⭐ 困难', value: 'hard' },
];

function StepImageUpload({ value, onChange }: { value: string | null; onChange: (path: string | null) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragover, setDragover] = useState(false);

  const handleUpload = async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    setUploading(true);
    try {
      const uploadFile = await compressImageFile(file);
      const formData = new FormData();
      formData.append('file', uploadFile, uploadFile.name);
      const res = await fetch('/api/upload', { method: 'POST', body: formData });
      const data = await res.json();
      if (data.imagePath) onChange(data.imagePath);
    } catch (err) {
      console.error('Step image upload failed:', err);
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragover(false);
    const file = e.dataTransfer.files[0];
    if (file) handleUpload(file);
  };

  return (
    <div
      className="flex-shrink-0"
      onDragOver={(e) => { e.preventDefault(); setDragover(true); }}
      onDragLeave={() => setDragover(false)}
      onDrop={handleDrop}
    >
      {value ? (
        <div className="relative w-16 h-16 rounded-lg overflow-hidden">
          <SafeImage src={value} alt="" className="w-full h-full object-cover" />
          <button
            type="button"
            onClick={() => onChange(null)}
            className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/60 flex items-center justify-center hover:bg-red-500/80 transition-colors"
          >
            <X className="w-3 h-3 text-white" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className={`w-16 h-16 rounded-lg border border-dashed flex items-center justify-center transition-colors ${
            dragover
              ? 'border-primary bg-primary/10 text-primary'
              : 'border-border hover:border-primary/30 text-muted hover:text-primary'
          }`}
        >
          {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleUpload(file);
        }}
      />
    </div>
  );
}

export default function RecipeForm({ initialData }: { initialData?: any }) {
  const router = useRouter();
  const isEdit = !!initialData;
  const [categoryOptions, setCategoryOptions] = useState<{ label: string; value: string }[]>([]);
  const [toast, setToast] = useState<{ message: string; type: 'error' | 'success' } | null>(null);
  const [imagePath, setImagePath] = useState<string | null>(initialData?.imagePath || null);

  useEffect(() => {
    fetch('/api/categories')
      .then((r) => r.json())
      .then((data: any[]) => {
        setCategoryOptions(data.map((c: any) => ({ label: c.name, value: c.name })));
      })
      .catch(() => {});
  }, []);

  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
    setValue,
    watch,
  } = useForm<RecipeFormData>({
    resolver: zodResolver(recipeSchema),
    defaultValues: {
      title: initialData?.title || '',
      description: initialData?.description || '',
      category: initialData?.category || '',
      difficulty: initialData?.difficulty || 'medium',
      prepTime: initialData?.prepTime || 0,
      cookTime: initialData?.cookTime || 0,
      servings: initialData?.servings || 2,
      sortOrder: initialData?.sortOrder ?? 0,
      ingredients: initialData?.ingredients?.map((i: any) => ({
        name: i.name,
        amount: String(i.amount),
        unit: i.unit,
      })) || [{ name: '', amount: '', unit: '' }],
      steps: initialData?.steps?.map((s: any) => ({
        order: s.order,
        content: s.content,
        imagePath: s.imagePath || null,
      })) || [{ order: 1, content: '', imagePath: null }],
    },
  });

  const {
    fields: ingredientFields,
    append: appendIngredient,
    remove: removeIngredient,
  } = useFieldArray({ control, name: 'ingredients' });

  const {
    fields: stepFields,
    append: appendStep,
    remove: removeStep,
  } = useFieldArray({ control, name: 'steps' });

  const stepImages = watch('steps');

  const onSubmit = async (data: RecipeFormData) => {
    const payload = {
      ...data,
      prepTime: Number(data.prepTime) || 0,
      cookTime: Number(data.cookTime) || 0,
      servings: Number(data.servings) || 1,
      imagePath,
      // 去掉完全空白的行；只填了用量/单位或只传了步骤图的行保留
      ingredients: data.ingredients
        .map((i) => ({
          name: (i.name ?? '').trim(),
          amount: (i.amount ?? '').trim(),
          unit: (i.unit ?? '').trim(),
        }))
        .filter((i) => i.name || i.amount || i.unit),
      steps: data.steps
        .filter((s) => (s.content ?? '').trim() || s.imagePath)
        .map((s, i) => ({
          order: i + 1,
          content: (s.content ?? '').trim(),
          imagePath: s.imagePath || null,
        })),
    };
    try {
      const url = isEdit ? `/api/recipes/${initialData?.id}` : '/api/recipes';
      const method = isEdit ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errData = await res.json();
        setToast({ message: errData.error || '未知错误', type: 'error' });
        return;
      }
      router.push('/recipes');
      router.refresh();
    } catch (err) {
      console.error('Submit failed:', err);
      setToast({ message: '网络错误，请重试', type: 'error' });
    }
  };

  const onError = (errors: any) => {
    const firstError = Object.values(errors).find((e: any) => e?.message) as any;
    setToast({ message: firstError?.message || '有必填项未填写', type: 'error' });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit, onError)} className="max-w-3xl mx-auto px-6 pt-10 pb-10">
      <div className="flex items-center gap-4 mb-8">
        <Link href="/recipes" className="text-muted hover:text-foreground transition-colors">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div>
          <h1 className="font-serif text-2xl font-bold">{isEdit ? '编辑菜谱' : '新增菜谱'}</h1>
          <p className="text-muted text-sm mt-0.5">{isEdit ? '修改菜谱信息' : '记录一道新的美食'}</p>
        </div>
      </div>

      <div className="space-y-6">
        {/* Title */}
        <div className="glass p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1.5">菜谱名称 <span className="text-red-400">*</span></label>
            <input
              {...register('title')}
              placeholder="例如：红烧排骨"
              className="w-full px-4 py-2.5 rounded-xl bg-surface border border-border text-foreground focus:outline-none focus:border-primary/40 transition-colors"
            />
            {errors.title && <p className="text-red-400 text-xs mt-1">{errors.title.message}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5">简介</label>
            <textarea
              {...register('description')}
              rows={3}
              placeholder="简单描述这道菜..."
              className="w-full px-4 py-2.5 rounded-xl bg-surface border border-border text-foreground focus:outline-none focus:border-primary/40 transition-colors resize-none"
            />
          </div>
        </div>

        {/* Image + Category + Difficulty */}
        <div className="glass p-6 space-y-4">
          <ImageUpload value={imagePath} onChange={setImagePath} />
          <div className="flex gap-4">
            <div className="flex-1">
              <label className="block text-sm font-medium mb-1.5">分类</label>
              <Select
                value={watch('category') || ''}
                onChange={(v) => setValue('category', v)}
                options={categoryOptions}
                placeholder="选择分类"
              />
              {categoryOptions.length === 0 && (
                <p className="text-[11px] text-muted mt-1">
                  还没有分类，可到 <Link href="/recipes" className="text-primary underline">菜谱列表</Link> 点「管理分类」新增
                </p>
              )}
            </div>
            <div className="flex-1">
              <label className="block text-sm font-medium mb-1.5">难度</label>
              <Select
                value={watch('difficulty')}
                onChange={(v) => setValue('difficulty', v)}
                options={difficultyOptions}
              />
            </div>
          </div>
        </div>

        {/* Time & Sort */}
        <div className="glass p-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1.5">准备 (分钟)</label>
              <input type="number" {...register('prepTime', { valueAsNumber: true })} min={0} className="w-full px-4 py-2.5 rounded-xl bg-surface border border-border text-foreground focus:outline-none focus:border-primary/40 transition-colors" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1.5">烹饪 (分钟)</label>
              <input type="number" {...register('cookTime', { valueAsNumber: true })} min={0} className="w-full px-4 py-2.5 rounded-xl bg-surface border border-border text-foreground focus:outline-none focus:border-primary/40 transition-colors" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1.5">份量 (人)</label>
              <input type="number" {...register('servings', { valueAsNumber: true })} min={1} defaultValue={2} className="w-full px-4 py-2.5 rounded-xl bg-surface border border-border text-foreground focus:outline-none focus:border-primary/40 transition-colors" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1.5">排序分值</label>
              <input
                type="number"
                step={1}
                {...register('sortOrder', {
                  setValueAs: (v) =>
                    v === '' || v === null || v === undefined || Number.isNaN(Number(v))
                      ? 0
                      : Number(v),
                })}
                className="w-full px-4 py-2.5 rounded-xl bg-surface border border-border text-foreground focus:outline-none focus:border-primary/40 transition-colors"
              />
              <p className="text-[11px] text-muted mt-1">分值越大越靠前，默认 0</p>
              {errors.sortOrder && <p className="text-red-400 text-xs mt-1">{errors.sortOrder.message}</p>}
            </div>
          </div>
        </div>

        {/* Ingredients */}
        <div className="glass p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg font-bold flex items-center gap-2">
              <span className="w-1 h-5 bg-primary rounded-full" />食材清单 <span className="text-xs font-normal text-muted">（可选）</span>
            </h2>
            <button
              type="button"
              onClick={() => appendIngredient({ name: '', amount: '', unit: '' })}
              className="flex items-center gap-1.5 text-sm text-primary hover:text-primary-light transition-colors"
            >
              <Plus className="w-4 h-4" /> 添加食材
            </button>
          </div>
          {errors.ingredients && <p className="text-red-400 text-xs">{errors.ingredients.message || errors.ingredients.root?.message}</p>}
          <div className="space-y-2">
            {ingredientFields.map((field, index) => (
              <div key={field.id} className="flex items-center gap-2">
                <GripVertical className="w-4 h-4 text-muted/40 flex-shrink-0" />
                <input {...register(`ingredients.${index}.name`)} placeholder="食材名称" className="flex-1 px-3 py-2 rounded-lg bg-surface border border-border text-sm focus:outline-none focus:border-primary/40 transition-colors" />
                <input {...register(`ingredients.${index}.amount`)} placeholder="用量" className="w-24 px-3 py-2 rounded-lg bg-surface border border-border text-sm focus:outline-none focus:border-primary/40 transition-colors" />
                <input {...register(`ingredients.${index}.unit`)} placeholder="单位" className="w-20 px-3 py-2 rounded-lg bg-surface border border-border text-sm focus:outline-none focus:border-primary/40 transition-colors" />
                <button type="button" onClick={() => removeIngredient(index)} className="p-2 text-muted hover:text-red-400 transition-colors flex-shrink-0" title="删除">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Steps */}
        <div className="glass p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg font-bold flex items-center gap-2">
              <span className="w-1 h-5 bg-primary rounded-full" />烹饪步骤 <span className="text-xs font-normal text-muted">（可选）</span>
            </h2>
            <button type="button" onClick={() => appendStep({ order: stepFields.length + 1, content: '', imagePath: null })} className="flex items-center gap-1.5 text-sm text-primary hover:text-primary-light transition-colors">
              <Plus className="w-4 h-4" /> 添加步骤
            </button>
          </div>
          {errors.steps && <p className="text-red-400 text-xs">{errors.steps.message || errors.steps.root?.message}</p>}
          <div className="space-y-3">
            {stepFields.map((field, index) => (
              <div key={field.id} className="flex items-start gap-3">
                <span className="flex-shrink-0 w-7 h-7 rounded-full bg-primary/15 text-primary flex items-center justify-center text-xs font-bold mt-1.5">{index + 1}</span>
                <StepImageUpload
                  value={stepImages?.[index]?.imagePath || null}
                  onChange={(path) => setValue(`steps.${index}.imagePath`, path)}
                />
                <div className="flex-1">
                  <textarea {...register(`steps.${index}.content`)} rows={2} placeholder={`第 ${index + 1} 步...`} className="w-full px-4 py-2.5 rounded-xl bg-surface border border-border text-sm focus:outline-none focus:border-primary/40 transition-colors resize-none" />
                </div>
                <button type="button" onClick={() => removeStep(index)} className="p-2 text-muted hover:text-red-400 transition-colors mt-1.5" title="删除">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-3 mt-8">
        <Link href="/recipes" className="px-6 py-2.5 rounded-xl bg-surface hover:bg-surface-hover border border-border text-sm transition-colors">取消</Link>
        <button type="submit" disabled={isSubmitting} className="px-8 py-2.5 rounded-xl bg-primary text-white font-semibold text-sm hover:bg-primary-light transition-colors disabled:opacity-50 flex items-center gap-2">
          {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {isEdit ? '保存修改' : '创建菜谱'}
        </button>
      </div>
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </form>
  );
}
