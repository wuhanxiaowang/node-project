import { ArrowLeft, ArrowUpDown, ChefHat, Clock, Pencil, Users, UtensilsCrossed } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import DeleteButton from '@/components/DeleteButton';
import SafeImage from '@/components/SafeImage';
import { getRecipeById } from '@/lib/recipes';
import { formatDate } from '@/lib/utils';

const difficultyLabel: Record<string, string> = {
  easy: '简单',
  medium: '中等',
  hard: '困难',
};

const difficultyColor: Record<string, string> = {
  easy: 'bg-green-400/15 text-green-400 border-green-400/20',
  medium: 'bg-amber-400/15 text-amber-400 border-amber-400/20',
  hard: 'bg-red-400/15 text-red-400 border-red-400/20',
};

export default async function RecipeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const recipe = await getRecipeById(Number.parseInt(id, 10));

  if (!recipe) notFound();

  const ingredients = recipe.ingredients;
  const steps = recipe.steps;
  const totalTime = (recipe.prepTime ?? 0) + (recipe.cookTime ?? 0);

  return (
    <div className="recipe-scope max-w-4xl mx-auto px-6 py-10">
      <Link href="/recipes" className="inline-flex items-center gap-1.5 text-muted hover:text-foreground text-sm mb-8 transition-colors">
        <ArrowLeft className="w-4 h-4" />返回列表
      </Link>

      {/* Hero Image */}
      <div className="relative aspect-[16/7] rounded-2xl overflow-hidden mb-8 bg-surface">
        {recipe.imagePath ? (
          <SafeImage
            src={recipe.imagePath}
            alt={recipe.title}
            className="w-full h-full object-cover"
            fallback={
              <div className="w-full h-full flex items-center justify-center">
                <ChefHat className="w-20 h-20 text-muted/20" />
              </div>
            }
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <ChefHat className="w-20 h-20 text-muted/20" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
        <div className="absolute bottom-6 left-6 right-6">
          <div className="flex items-center gap-3 mb-2">
            {recipe.category && (
              <span className="px-3 py-1 text-xs font-medium rounded-full bg-primary/20 text-primary border border-primary/20">{recipe.category}</span>
            )}
            {recipe.difficulty && (
              <span className={`px-3 py-1 text-xs font-medium rounded-full border ${difficultyColor[recipe.difficulty] || difficultyColor.medium}`}>
                {difficultyLabel[recipe.difficulty] || recipe.difficulty}
              </span>
            )}
          </div>
          <h1 className="font-serif text-3xl md:text-4xl font-bold text-white">{recipe.title}</h1>
        </div>
      </div>

      {/* Time Info */}
      <div className="glass p-5 mb-8 flex flex-wrap items-center gap-6">
        <div className="flex items-center gap-2 text-sm">
          <Clock className="w-4 h-4 text-primary" />
          <span className="text-muted">准备</span>
          <span className="font-semibold">{recipe.prepTime ?? 0}分钟</span>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <UtensilsCrossed className="w-4 h-4 text-primary" />
          <span className="text-muted">烹饪</span>
          <span className="font-semibold">{recipe.cookTime ?? 0}分钟</span>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Clock className="w-4 h-4 text-primary" />
          <span className="text-muted">总计</span>
          <span className="font-semibold">{totalTime}分钟</span>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Users className="w-4 h-4 text-primary" />
          <span className="text-muted">份量</span>
          <span className="font-semibold">{recipe.servings ?? 0}人份</span>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <ArrowUpDown className="w-4 h-4 text-primary" />
          <span className="text-muted">排序分值</span>
          <span className="font-semibold">{recipe.sortOrder ?? 0}</span>
        </div>
      </div>

      {/* Description */}
      {recipe.description && (
        <div className="mb-8">
          <p className="text-foreground/80 leading-relaxed text-lg font-serif">{recipe.description}</p>
        </div>
      )}

      {/* Ingredients + Steps */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-8 mb-8">
        <div className="lg:col-span-2 glass p-6">
          <h2 className="font-serif text-xl font-bold mb-4 flex items-center gap-2">
            <span className="w-1 h-6 bg-primary rounded-full" />食材清单
          </h2>
          <ul className="space-y-2.5">
            {ingredients.length === 0 && <li className="text-muted text-sm py-2">暂未填写食材</li>}
            {ingredients.map((item, i) => (
              <li key={i} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                <span className="font-medium">{item.name}</span>
                <span className="text-muted text-sm">{item.amount} {item.unit}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-3 glass p-6">
          <h2 className="font-serif text-xl font-bold mb-4 flex items-center gap-2">
            <span className="w-1 h-6 bg-primary rounded-full" />烹饪步骤
          </h2>
          <ol className="space-y-6">
            {steps.length === 0 && <li className="text-muted text-sm">暂未填写烹饪步骤</li>}
            {steps.map((step, i) => (
              <li key={i} className="flex gap-4">
                <span className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/15 text-primary flex items-center justify-center text-sm font-bold mt-1">
                  {step.order || i + 1}
                </span>
                <div className="flex-1 space-y-3">
                  <p className="text-foreground/80 leading-relaxed pt-1">{step.content}</p>
                  {step.imagePath && (
                    <SafeImage
                      src={step.imagePath}
                      alt={`步骤 ${step.order || i + 1}`}
                      className="w-full max-w-md rounded-xl object-cover border border-border"
                    />
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between text-xs text-muted">
        <span>创建于 {formatDate(recipe.createdAt)}</span>
        <div className="flex items-center gap-3">
          <Link href={`/recipes/${recipe.id}/edit`} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-surface hover:bg-surface-hover border border-border transition-colors text-sm">
            <Pencil className="w-3.5 h-3.5" />编辑
          </Link>
          <DeleteButton recipeId={recipe.id} />
        </div>
      </div>
    </div>
  );
}
