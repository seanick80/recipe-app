import {
  dropShadowedAutoItems,
  HALF_LIFE_DAYS,
  normalizeKey,
  purchaseEventsFor,
  reconcileAutoStaples,
  RETENTION_DAYS,
  sameItems,
  scorePurchases,
  TOP_N,
  topPurchases,
  type PurchaseEvent,
  type RankedPurchase,
} from './autoStaples';
import type { TemplateItem } from './types';

const NOW = new Date('2026-12-12T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

function idGen(): () => string {
  let n = 0;
  return () => `id-${(n += 1)}`;
}

function bought(nameKey: string, daysAgo: number, displayName = nameKey): PurchaseEvent {
  return {
    id: `${nameKey}-${daysAgo}-${Math.random()}`,
    nameKey,
    displayName,
    purchasedAt: new Date(NOW.getTime() - daysAgo * DAY_MS).toISOString(),
    synced: true,
  };
}

/** `count` purchases of one item, `everyDays` apart, starting today. */
function boughtEvery(nameKey: string, count: number, everyDays = 7): PurchaseEvent[] {
  return Array.from({ length: count }, (_, i) => bought(nameKey, i * everyDays));
}

function item(name: string, origin: TemplateItem['origin'], id = name): TemplateItem {
  return { id, name, quantity: 1, unit: '', category: 'Other', sortOrder: 0, origin };
}

function ranked(key: string, displayName = key): RankedPurchase {
  return { key, displayName, score: 1, count: 3 };
}

describe('normalizeKey', () => {
  it.each([
    ['Bananas', 'banana'],
    ['  Green   Beans ', 'green bean'],
    ['2 lb Chicken Breasts', 'chicken breast'],
    ['Tomatoes', 'tomato'],
    ['Peaches', 'peach'],
    ['Berries', 'berry'],
    ['Cookies', 'cookie'],
    ['Hummus', 'hummus'],
    ['Asparagus', 'asparagus'],
    ['Onion, finely chopped', 'onion'],
    ['MILK', 'milk'],
    ['Eggs', 'egg'],
  ])('%s → %s', (name, key) => {
    expect(normalizeKey(name)).toBe(key);
  });

  it('maps singular and plural spellings to the same key', () => {
    expect(normalizeKey('banana')).toBe(normalizeKey('Bananas'));
  });

  it('returns an empty key for a blank name', () => {
    expect(normalizeKey('   ')).toBe('');
  });
});

describe('scorePurchases', () => {
  it('requires at least 3 purchases to qualify', () => {
    const events = [...boughtEvery('milk', 3), ...boughtEvery('caviar', 2)];
    expect(scorePurchases(events, NOW).map((r) => r.key)).toEqual(['milk']);
  });

  it('weights recent purchases above old ones (half-life decay)', () => {
    const recent = boughtEvery('milk', 3, 1);
    const old = [0, 1, 2].map((d) => bought('bread', 120 + d));
    const [first, second] = scorePurchases([...old, ...recent], NOW);
    expect(first.key).toBe('milk');
    expect(second.key).toBe('bread');
    // One purchase exactly one half-life ago is worth half of one today.
    const half = scorePurchases(
      [bought('x', HALF_LIFE_DAYS), bought('x', HALF_LIFE_DAYS), bought('x', HALF_LIFE_DAYS)],
      NOW,
    )[0];
    expect(half.score).toBeCloseTo(1.5);
  });

  it('ignores events outside the retention window', () => {
    const events = [bought('milk', 0), bought('milk', 1), bought('milk', RETENTION_DAYS + 1)];
    expect(scorePurchases(events, NOW)).toEqual([]);
  });

  it('uses the most recent spelling as the display name', () => {
    const events = [bought('banana', 9, 'bananas'), bought('banana', 1, 'Bananas'), bought('banana', 5, 'banana')];
    expect(scorePurchases(events, NOW)[0].displayName).toBe('Bananas');
  });

  it('breaks score ties by key, so every device ranks the same way', () => {
    const events = [...boughtEvery('zucchini', 3), ...boughtEvery('apple', 3)];
    expect(scorePurchases(events, NOW).map((r) => r.key)).toEqual(['apple', 'zucchini']);
  });

  it('topPurchases keeps only the top N', () => {
    const events = Array.from({ length: TOP_N + 3 }, (_, i) => boughtEvery(`item${i}`, 3)).flat();
    expect(topPurchases(events, NOW)).toHaveLength(TOP_N);
  });
});

describe('reconcileAutoStaples', () => {
  it('adds top items as auto, after the manual items', () => {
    const items = reconcileAutoStaples({ items: [item('Eggs', 'manual')], dismissedKeys: [] }, [ranked('milk', 'Milk')], idGen());
    expect(items.map((i) => [i.name, i.origin, i.sortOrder])).toEqual([
      ['Eggs', 'manual', 0],
      ['Milk', 'auto', 1],
    ]);
    expect(items[1].category).toBe('Dairy');
  });

  it('removes auto items that left the top items', () => {
    const template = { items: [item('Milk', 'auto'), item('Bread', 'auto')], dismissedKeys: [] };
    const items = reconcileAutoStaples(template, [ranked('bread')], idGen());
    expect(items.map((i) => i.name)).toEqual(['Bread']);
  });

  it('never removes manual items, and adds no duplicate for one in the top items', () => {
    const template = { items: [item('Bananas', 'manual')], dismissedKeys: [] };
    const items = reconcileAutoStaples(template, [ranked('banana'), ranked('milk')], idGen());
    expect(items.map((i) => [i.name, i.origin])).toEqual([
      ['Bananas', 'manual'],
      ['milk', 'auto'],
    ]);
  });

  it('skips dismissed items', () => {
    const items = reconcileAutoStaples({ items: [], dismissedKeys: ['milk'] }, [ranked('milk'), ranked('egg')], idGen());
    expect(items.map((i) => i.name)).toEqual(['egg']);
  });

  it('keeps existing auto items as they are (same id), so nothing churns', () => {
    const existing = item('Milk', 'auto', 'keep-me');
    const items = reconcileAutoStaples({ items: [existing], dismissedKeys: [] }, [ranked('milk')], idGen());
    expect(items[0].id).toBe('keep-me');
    expect(sameItems(items, [existing])).toBe(true);
  });
});

describe('dropShadowedAutoItems', () => {
  it('drops auto items covered by a manual item or a dismissal, adds nothing', () => {
    const template = {
      items: [item('Milk', 'manual'), item('milk', 'auto', 'm2'), item('Kale', 'auto'), item('Eggs', 'auto')],
      dismissedKeys: ['kale'],
    };
    expect(dropShadowedAutoItems(template).map((i) => i.id)).toEqual(['Milk', 'Eggs']);
  });
});

describe('purchaseEventsFor', () => {
  it('records one unsynced event per distinct item', () => {
    const events = purchaseEventsFor(['Bananas', 'banana', 'Milk', '  '], NOW, idGen());
    expect(events.map((e) => [e.nameKey, e.displayName, e.synced])).toEqual([
      ['banana', 'Bananas', false],
      ['milk', 'Milk', false],
    ]);
    expect(events[0].purchasedAt).toBe(NOW.toISOString());
  });
});
