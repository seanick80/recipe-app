import type { Ingredient, Recipe } from '../types/recipe';

/**
 * Pure display helpers for the read-only Recipes UI, matching how the SwiftUI
 * `RecipeListView` / `RecipeDetailView` render each field. (The SwiftUI
 * unit-conversion toggle is intentionally deferred — v1 shows the server's
 * stored quantity/unit verbatim.)
 */

/** Total time shown as a single "N min" figure (prep + cook), like the list row. */
export function totalTimeMinutes(
  recipe: Pick<Recipe, 'prep_time_minutes' | 'cook_time_minutes'>,
): number {
  return recipe.prep_time_minutes + recipe.cook_time_minutes;
}

/**
 * Ingredients as the detail view shows them — ascending `display_order`, stable.
 * Generic over the id-bearing wire {@link Ingredient} and the id-less local
 * shape alike (only `display_order` is read).
 */
export function sortedIngredients<T extends { display_order: number }>(ingredients: T[]): T[] {
  return ingredients
    .map((ing, index) => ({ ing, index }))
    .sort((a, b) => a.ing.display_order - b.ing.display_order || a.index - b.index)
    .map(({ ing }) => ing);
}

/** Compact duration for stat tiles: 15 → "15m", 60 → "1h", 75 → "1h 15m". */
export function formatMinutesShort(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** Trim trailing zeros so quantities read as "2" and "1.5", not "2.0" / "1.50". */
export function formatQuantity(quantity: number): string {
  if (Number.isInteger(quantity)) return String(quantity);
  return parseFloat(quantity.toFixed(2)).toString();
}

/**
 * A single ingredient line: "<qty> <unit> <name> (<notes>)", omitting any empty
 * part — mirrors the SwiftUI detail row (quantity+unit, name, notes in parens).
 */
export function formatIngredient(
  ing: Pick<Ingredient, 'quantity' | 'unit' | 'name' | 'notes'>,
): string {
  const { amount, label } = ingredientParts(ing);
  return [amount, label].filter((s) => s.length > 0).join(' ');
}

export interface IngredientParts {
  /** "2 tbsp", "1", or "" when there is no quantity or unit. */
  amount: string;
  /** "olive oil (extra virgin)" — name plus notes in parens. */
  label: string;
}

/** An ingredient split into its amount and the rest, for a two-column row. */
export function ingredientParts(
  ing: Pick<Ingredient, 'quantity' | 'unit' | 'name' | 'notes'>,
): IngredientParts {
  const qty = ing.quantity > 0 ? formatQuantity(ing.quantity) : '';
  const amount = [qty, ing.unit.trim()].filter((s) => s.length > 0).join(' ');
  const name = ing.name.trim();
  const notes = ing.notes.trim();
  const label = notes.length > 0 ? [name, `(${notes})`].filter((s) => s.length > 0).join(' ') : name;
  return { amount, label };
}

// "1.", "1)", "Step 1", "Step 1:" at the start of a step. A bare number needs
// "." or ")" so a step like "2 eggs, beaten" keeps its quantity.
const STEP_PREFIX = /^\s*(?:step\s*\d+\s*[.):-]?|\d+\s*[.)])\s+/i;

/**
 * Instructions text -> individual steps for a numbered list. Steps are separated
 * by blank lines (how imports store them: "1. …\n\n2. …"); a single block with
 * line breaks is split per line instead (typical of hand-typed recipes).
 * Existing "1." / "Step 1:" prefixes are stripped so the UI can number them.
 */
export function parseInstructionSteps(instructions: string): string[] {
  const text = instructions.replace(/\r\n?/g, '\n').trim();
  if (text.length === 0) return [];
  let parts = text.split(/\n\s*\n/);
  if (parts.length === 1) parts = text.split('\n');
  return parts
    .map((p) => p.replace(STEP_PREFIX, '').replace(/\s*\n\s*/g, ' ').trim())
    .filter((p) => p.length > 0);
}

/** Split the comma-separated `tags` string into trimmed, non-empty chips. */
export function parseTags(tags: string): string[] {
  return tags
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

/** True when `source_url` should be rendered as a tappable link (else plain text). */
export function isHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url.trim());
}
