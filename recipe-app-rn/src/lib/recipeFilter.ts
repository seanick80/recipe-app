import { parseTags } from './recipeFormat';

/** The fields the recipe list filters on. */
export interface FilterableRecipe {
  name: string;
  summary: string;
  cuisine: string;
  course: string;
  tags: string;
  is_favorite: boolean;
  ingredients: { name: string }[];
}

export const ALL_CHIP = 'All';
export const FAVORITES_CHIP = 'Favorites';

/** Most chips beyond All/Favorites, so the row stays one short swipe wide. */
const MAX_COURSE_CHIPS = 4;

/**
 * Filter chips for the recipe list: All, Favorites, then the most common
 * courses (case-insensitive, most frequent first, ties alphabetical).
 * Favorites only appears when at least one recipe is a favorite.
 */
export function recipeFilterChips(recipes: FilterableRecipe[]): string[] {
  const counts = new Map<string, { label: string; n: number }>();
  for (const r of recipes) {
    const course = r.course.trim();
    if (course.length === 0) continue;
    const key = course.toLowerCase();
    const entry = counts.get(key);
    if (entry) entry.n += 1;
    else counts.set(key, { label: course, n: 1 });
  }
  const courses = [...counts.values()]
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))
    .slice(0, MAX_COURSE_CHIPS)
    .map((c) => c.label);
  const favorites = recipes.some((r) => r.is_favorite) ? [FAVORITES_CHIP] : [];
  return [ALL_CHIP, ...favorites, ...courses];
}

function matchesChip(recipe: FilterableRecipe, chip: string): boolean {
  if (chip === ALL_CHIP) return true;
  if (chip === FAVORITES_CHIP) return recipe.is_favorite;
  return recipe.course.trim().toLowerCase() === chip.toLowerCase();
}

function matchesQuery(recipe: FilterableRecipe, terms: string[]): boolean {
  const haystack = [
    recipe.name,
    recipe.summary,
    recipe.cuisine,
    recipe.course,
    ...parseTags(recipe.tags),
    ...recipe.ingredients.map((i) => i.name),
  ]
    .join('\n')
    .toLowerCase();
  return terms.every((t) => haystack.includes(t));
}

/**
 * Recipes matching the selected chip AND every whitespace-separated search term
 * (case-insensitive) across name, summary, cuisine, course, tags and ingredient
 * names. Order is preserved.
 */
export function filterRecipes<T extends FilterableRecipe>(recipes: T[], query: string, chip: string): T[] {
  const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length > 0);
  return recipes.filter((r) => matchesChip(r, chip) && matchesQuery(r, terms));
}
