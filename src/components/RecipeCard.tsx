import { ChefHat, Clock, Users } from 'lucide-react';
import Link from 'next/link';
import SafeImage from '@/components/SafeImage';
import { cn } from '@/lib/utils';

interface RecipeCardProps {
  id: number;
  title: string;
  description: string | null;
  imagePath: string | null;
  prepTime: number | null;
  cookTime: number | null;
  servings: number | null;
  difficulty: string | null;
  category: string | null;
  sortOrder: number;
}

const difficultyLabel: Record<string, string> = {
  easy: '简单',
  medium: '中等',
  hard: '困难',
};

const difficultyColor: Record<string, string> = {
  easy: 'text-green-400 bg-green-400/10',
  medium: 'text-amber-400 bg-amber-400/10',
  hard: 'text-red-400 bg-red-400/10',
};

export default function RecipeCard({
  id,
  title,
  description,
  imagePath,
  prepTime,
  cookTime,
  servings,
  difficulty,
  category,
  sortOrder,
}: RecipeCardProps) {
  const totalTime = (prepTime ?? 0) + (cookTime ?? 0);

  return (
    <Link href={`/recipes/${id}`} className="block group">
      <div className="glass glass-hover overflow-hidden h-full flex flex-col">
        <div className="relative aspect-[4/3] overflow-hidden bg-surface">
          {imagePath ? (
            <SafeImage
              src={imagePath}
              alt={title}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              fallback={
                <div className="w-full h-full flex items-center justify-center">
                  <ChefHat className="w-12 h-12 text-muted/30" />
                </div>
              }
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <ChefHat className="w-12 h-12 text-muted/30" />
            </div>
          )}
          <div className="absolute top-3 left-3 flex gap-2">
            {category && (
              <span className="px-2.5 py-1 text-xs font-medium rounded-full bg-black/50 backdrop-blur-sm text-primary-light border border-primary/20">
                {category}
              </span>
            )}
            {difficulty && (
              <span
                className={cn(
                  'px-2.5 py-1 text-xs font-medium rounded-full backdrop-blur-sm',
                  difficultyColor[difficulty] || difficultyColor.medium
                )}
              >
                {difficultyLabel[difficulty] || difficulty}
              </span>
            )}
            <span className="px-2.5 py-1 text-xs font-medium rounded-full bg-primary/90 text-white border border-primary/20">
              排序 {sortOrder}
            </span>
          </div>
        </div>

        <div className="p-5 flex flex-col flex-1">
          <h3 className="font-serif text-lg font-bold text-foreground group-hover:text-primary transition-colors line-clamp-1">
            {title}
          </h3>
          {description && (
            <p className="text-muted text-sm mt-1.5 line-clamp-2">
              {description}
            </p>
          )}
          <div className="flex items-center gap-4 mt-auto pt-4 text-xs text-muted">
            <span className="flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              {totalTime}分钟
            </span>
            <span className="flex items-center gap-1">
              <Users className="w-3.5 h-3.5" />
              {servings ?? 0}人份
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}
