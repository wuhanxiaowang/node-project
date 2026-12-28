import { notFound } from 'next/navigation';
import RecipeForm from '@/components/RecipeForm';
import { getRecipeById } from '@/lib/recipes';

export default async function EditRecipePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const recipe = await getRecipeById(Number.parseInt(id, 10));

  if (!recipe) notFound();

  const formData = {
    id: recipe.id,
    title: recipe.title,
    description: recipe.description,
    imagePath: recipe.imagePath,
    prepTime: recipe.prepTime,
    cookTime: recipe.cookTime,
    servings: recipe.servings,
    difficulty: recipe.difficulty,
    category: recipe.category,
    sortOrder: recipe.sortOrder,
    ingredients: recipe.ingredients,
    steps: recipe.steps,
  };

  return <RecipeForm initialData={formData} />;
}
