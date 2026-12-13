/**
 * Auto-populated staples: pure scoring + reconcile logic (no React, DB, or
 * global clock/id), so every rule is unit-testable and every device computes
 * the same top items from the same synced purchase events.
 *
 * Purchase signal: "Remove Checked" records one {@link PurchaseEvent} per
 * checked item. Events are scored as a time-decayed frequency histogram (each
 * adds `0.5^(age / half-life)`), so old tastes fade out gradually. The top
 * {@link TOP_N} qualifying names become `auto` template items; `manual` items
 * are never auto-removed. Design: BACKLOG.md "Auto-populated staples".
 */
import { categorizeGroceryItem } from '../lib/groceryCategorizer';
import { cleanItemName, parseListLine } from '../lib/listLineParser';
import { stripPrepNotes } from '../lib/prepNoteStripper';
import type { ShoppingTemplate, TemplateItem } from './types';

export const TOP_N = 12;
export const HALF_LIFE_DAYS = 42;
/** Purchases needed inside the retention window before an item can qualify. */
export const MIN_PURCHASES = 3;
/** Matches the server's PURCHASE_RETENTION; older events are ignored and pruned. */
export const RETENTION_DAYS = 183;

const DAY_MS = 24 * 60 * 60 * 1000;

/** One item bought: checked off, then cleared with "Remove Checked". */
export type PurchaseEvent = {
  id: string;
  nameKey: string;
  displayName: string;
  /** ISO-8601 UTC. */
  purchasedAt: string;
  /** True once the server has stored it. */
  synced: boolean;
};

export type RankedPurchase = {
  key: string;
  /** The most recent spelling the user bought it under. */
  displayName: string;
  score: number;
  count: number;
};

/** Plurals whose singular ends in "ie", not "y" ("cookies" → "cookie"). */
const IE_SINGULARS = new Set(['cookie', 'brownie', 'smoothie', 'veggie', 'pie', 'hoagie', 'pierogie']);
/** Words ending in "s" that are not plurals. */
const NOT_PLURAL = /(ss|us|is|ous)$/;

function singularize(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies')) {
    const ie = word.slice(0, -1);
    return IE_SINGULARS.has(ie) ? ie : `${word.slice(0, -3)}y`;
  }
  if (word.endsWith('oes')) return word.slice(0, -2);
  if (/(ches|shes|xes|zes|sses)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !NOT_PLURAL.test(word)) return word.slice(0, -1);
  return word;
}

/**
 * The identity used to count purchases of "the same thing": lowercase,
 * whitespace collapsed, quantity/unit and prep notes dropped, last word
 * naively singularized ("2 lb Bananas, ripe" → "banana").
 */
export function normalizeKey(name: string): string {
  const parsed = parseListLine(name)?.name ?? name;
  const stripped = stripPrepNotes(parsed).name || parsed;
  const words = cleanItemName(stripped).toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  words[words.length - 1] = singularize(words[words.length - 1]);
  return words.join(' ');
}

/**
 * Rank qualifying items by time-decayed purchase frequency, highest first
 * (ties broken by key, so the order is deterministic). Events outside the
 * retention window are ignored; items with fewer than {@link MIN_PURCHASES}
 * purchases don't qualify.
 */
export function scorePurchases(events: PurchaseEvent[], now: Date): RankedPurchase[] {
  const nowMs = now.getTime();
  const oldest = nowMs - RETENTION_DAYS * DAY_MS;
  const byKey = new Map<string, RankedPurchase & { latest: number }>();
  for (const e of events) {
    const at = Date.parse(e.purchasedAt);
    if (!e.nameKey || Number.isNaN(at) || at < oldest) continue;
    const ageDays = Math.max(0, nowMs - at) / DAY_MS;
    const weight = 0.5 ** (ageDays / HALF_LIFE_DAYS);
    const entry = byKey.get(e.nameKey);
    if (!entry) {
      byKey.set(e.nameKey, { key: e.nameKey, displayName: e.displayName, score: weight, count: 1, latest: at });
      continue;
    }
    entry.score += weight;
    entry.count += 1;
    if (at >= entry.latest) {
      entry.latest = at;
      entry.displayName = e.displayName;
    }
  }
  return [...byKey.values()]
    .filter((r) => r.count >= MIN_PURCHASES)
    .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key))
    .map(({ key, displayName, score, count }) => ({ key, displayName, score, count }));
}

/** The top {@link TOP_N} items from purchase history. */
export function topPurchases(events: PurchaseEvent[], now: Date): RankedPurchase[] {
  return scorePurchases(events, now).slice(0, TOP_N);
}

type AutoFields = Pick<ShoppingTemplate, 'items' | 'dismissedKeys'>;

/**
 * Bring a template's `auto` items in line with the current top items:
 * - a top item not in the template and not dismissed is added as `auto`;
 * - an `auto` item that left the top items (or was dismissed) is removed;
 * - `manual` items are never touched; one that matches a top item keeps its
 *   slot, with no `auto` duplicate.
 * Existing auto items keep their id and fields. Manual items come first, then
 * auto items in rank order; `sortOrder` is reindexed.
 */
export function reconcileAutoStaples(
  template: AutoFields,
  top: RankedPurchase[],
  newId: () => string,
): TemplateItem[] {
  const manual = template.items.filter((i) => i.origin !== 'auto');
  const manualKeys = new Set(manual.map((i) => normalizeKey(i.name)));
  const dismissed = new Set(template.dismissedKeys);
  const existingAuto = new Map(
    template.items.filter((i) => i.origin === 'auto').map((i) => [normalizeKey(i.name), i]),
  );
  const auto = top
    .filter((r) => !manualKeys.has(r.key) && !dismissed.has(r.key))
    .map(
      (r): TemplateItem =>
        existingAuto.get(r.key) ?? {
          id: newId(),
          name: r.displayName,
          quantity: 1,
          unit: '',
          category: categorizeGroceryItem(r.displayName),
          sortOrder: 0,
          origin: 'auto',
        },
    );
  return [...manual, ...auto].map((item, index) => ({ ...item, sortOrder: index }));
}

/** Whether two item lists hold the same items in the same order and origins. */
export function sameItems(a: TemplateItem[], b: TemplateItem[]): boolean {
  return a.length === b.length && a.every((item, i) => item.id === b[i].id && item.origin === b[i].origin);
}

/**
 * Drop `auto` items a manual item or a dismissal now covers. Used on save in
 * Manual mode, where a full reconcile would also pull in new top items.
 */
export function dropShadowedAutoItems(template: AutoFields): TemplateItem[] {
  const manualKeys = new Set(template.items.filter((i) => i.origin !== 'auto').map((i) => normalizeKey(i.name)));
  const dismissed = new Set(template.dismissedKeys);
  return template.items.filter((i) => {
    if (i.origin !== 'auto') return true;
    const k = normalizeKey(i.name);
    return !manualKeys.has(k) && !dismissed.has(k);
  });
}

/**
 * Purchase events for the items cleared by one "Remove Checked": one per
 * distinct normalized name, so "Bananas" and "banana" on one list count once.
 */
export function purchaseEventsFor(
  names: string[],
  now: Date,
  newId: () => string,
): PurchaseEvent[] {
  const purchasedAt = now.toISOString();
  const byKey = new Map<string, string>();
  for (const raw of names) {
    const key = normalizeKey(raw);
    if (key && !byKey.has(key)) byKey.set(key, raw.trim());
  }
  return [...byKey].map(([nameKey, displayName]) => ({
    id: newId(),
    nameKey,
    displayName,
    purchasedAt,
    synced: false,
  }));
}
