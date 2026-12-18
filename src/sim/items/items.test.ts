import { describe, expect, it } from 'vitest';
import { ITEM_CONFIG } from '../../data/itemConfig';
import { RESOURCE_IDS } from '../map/types';
import * as itemsModule from './index';
import { initialFreshness, isPerishable, mergeStacks } from './index';
import { FOOD_ITEM_IDS, ITEM_CATEGORIES, ITEM_KIND_IDS, SPOILAGE_GROUPS } from './types';
import type { ItemConfig, ItemsApi, ItemStack } from './types';

const cfg = ITEM_CONFIG;

describe('items module surface', () => {
  it('implements the ItemsApi contract', () => {
    const api: ItemsApi = itemsModule;
    expect(typeof api.mergeStacks).toBe('function');
  });
});

describe('WLD-91 item registry (config spec values)', () => {
  it('WLD-91 covers every id: the 4 week-1 materials (= ResourceId, same order) + 6 week-2 foods', () => {
    expect(Object.keys(cfg.items).sort()).toEqual([...ITEM_KIND_IDS].sort());
    expect(ITEM_KIND_IDS.slice(0, RESOURCE_IDS.length)).toEqual([...RESOURCE_IDS]);
    expect(ITEM_KIND_IDS.filter(id => ['rawFood', 'cookedMeal', 'preservedFood'].includes(cfg.items[id].category))).toEqual(FOOD_ITEM_IDS);
    for (const id of ITEM_KIND_IDS) {
      const spec = cfg.items[id];
      expect(ITEM_CATEGORIES, id).toContain(spec.category);
      expect(SPOILAGE_GROUPS, id).toContain(spec.spoilageGroup);
      expect(Number.isInteger(spec.maxStack) && spec.maxStack >= 1, id).toBe(true);
    }
  });

  it('GDD 조각 ④ / OQ-123: categories and shelf-life groups', () => {
    const by = (key: 'category' | 'spoilageGroup'): Record<string, string> =>
      Object.fromEntries(ITEM_KIND_IDS.map((id) => [id, cfg.items[id][key]]));
    expect(by('category')).toEqual({
      wood: 'material',
      stone: 'material',
      steel: 'material',
      parts: 'material',
      textile: 'material',
      rice: 'rawFood',
      sweetPotato: 'rawFood',
      wildBerry: 'rawFood',
      // Overhaul R3 FOOD-52.
      mushroom: 'rawFood',
      simpleMeal: 'cookedMeal',
      fineMeal: 'cookedMeal',
      luxuryMeal: 'cookedMeal',
      preservedMeal: 'preservedFood',
      // PR-W3-2A (OQ-325): the emergency personal smoke is the first carried-equipment item.
      emergencySmoke: 'equipment',
      // 개편 R5 WLD-206: the locker-crafted first aid kit (no consuming rule yet — R6+).
      firstAidKit: 'equipment',
    });
    // short = 3 days (cooked meals), long = 20 days (crops / berries), none = never (materials, preserved meal).
    expect(by('spoilageGroup')).toEqual({
      wood: 'none',
      stone: 'none',
      steel: 'none',
      parts: 'none',
      textile: 'none',
      rice: 'long',
      sweetPotato: 'long',
      wildBerry: 'long',
      mushroom: 'long',
      simpleMeal: 'short',
      fineMeal: 'short',
      luxuryMeal: 'short',
      preservedMeal: 'none',
      emergencySmoke: 'none',
      firstAidKit: 'none',
    });
  });

  it('[F] maxStack (OQ-126 director 2026-12-02 + R3 FOOD-52): materials 75 · raw foods 25 · cooked 10 · preserved 20', () => {
    const stacks = Object.fromEntries(ITEM_KIND_IDS.map((id) => [id, cfg.items[id].maxStack]));
    expect(stacks).toEqual({
      wood: 75,
      stone: 75,
      steel: 75,
      parts: 75,
      textile: 75,
      // Overhaul R3 FOOD-52 [F 25] (SSOT Q2-2).
      rice: 25,
      sweetPotato: 25,
      wildBerry: 25,
      mushroom: 25,
      simpleMeal: 10,
      fineMeal: 10,
      luxuryMeal: 10,
      preservedMeal: 20,
      // PR-W3-2A [T 10] (OQ-325 kit item).
      emergencySmoke: 10,
      // 개편 R5 [T 10] (same as the other kit item).
      firstAidKit: 10,
    });
    // W2-2 regression: the preserved meal stacks to 20 (was 10 before OQ-126).
    expect(cfg.items.preservedMeal.maxStack).toBe(20);
  });
});

describe('WLD-91/93 perishability and initial freshness', () => {
  it('WLD-91 perishable iff spoilageGroup !== none; WLD-93 new stacks start at freshness 1 (perishable) or null', () => {
    for (const id of ITEM_KIND_IDS) {
      const perishable = cfg.items[id].spoilageGroup !== 'none';
      expect(isPerishable(id, cfg), id).toBe(perishable);
      expect(initialFreshness(id, cfg), id).toBe(perishable ? 1 : null);
    }
  });

  it('reads the registry, not the id (ARCH-18)', () => {
    const swapped: ItemConfig = { items: { ...cfg.items, wood: { ...cfg.items.wood, spoilageGroup: 'short' } } };
    expect(isPerishable('wood', swapped)).toBe(true);
    expect(initialFreshness('wood', swapped)).toBe(1);
  });
});

describe('WLD-92 stack merge (count-weighted freshness, maxStack overflow)', () => {
  const rice = (amount: number, freshness: number): ItemStack => Object.freeze({ amount, freshness });
  const wood = (amount: number): ItemStack => Object.freeze({ amount, freshness: null });
  const riceMax = cfg.items.rice.maxStack;
  const mealMax = cfg.items.simpleMeal.maxStack;

  it('WLD-92 same kind into a stack: amounts add, freshness = count-weighted average', () => {
    const r = mergeStacks('rice', rice(15, 1), rice(10, 0.6), cfg);
    expect(riceMax).toBeGreaterThanOrEqual(25);
    expect(r.merged.amount).toBe(25);
    expect(r.merged.freshness).toBeCloseTo((15 * 1 + 10 * 0.6) / 25, 12);
    expect(r.overflow).toBeNull();
  });

  it('WLD-92 into an empty slot (null target): the incoming stack as is', () => {
    const r = mergeStacks('rice', null, rice(12, 0.5), cfg);
    expect(r.merged).toEqual({ amount: 12, freshness: 0.5 });
    expect(r.overflow).toBeNull();
  });

  it('WLD-92 non-perishable kinds keep freshness null', () => {
    const r = mergeStacks('wood', wood(20), wood(5), cfg);
    expect(r.merged).toEqual({ amount: 25, freshness: null });
    expect(r.overflow).toBeNull();
  });

  it('WLD-92 only what fits under maxStack moves; the rest overflows with the incoming freshness', () => {
    const r = mergeStacks('rice', rice(riceMax - 5, 0.9), rice(20, 0.3), cfg);
    expect(r.merged.amount).toBe(riceMax);
    expect(r.merged.freshness).toBeCloseTo(((riceMax - 5) * 0.9 + 5 * 0.3) / riceMax, 12);
    expect(r.overflow).toEqual({ amount: 15, freshness: 0.3 });

    const meals = mergeStacks('simpleMeal', null, { amount: mealMax + 3, freshness: 1 }, cfg);
    expect(meals.merged).toEqual({ amount: mealMax, freshness: 1 });
    expect(meals.overflow).toEqual({ amount: 3, freshness: 1 });
  });

  it('WLD-92 a full (or over-full) target moves nothing and returns the same target object', () => {
    const full = rice(riceMax, 0.8);
    const r = mergeStacks('rice', full, rice(7, 0.1), cfg);
    expect(r.merged).toBe(full);
    expect(r.overflow).toEqual({ amount: 7, freshness: 0.1 });
    const over = wood(cfg.items.wood.maxStack + 10);
    expect(mergeStacks('wood', over, wood(1), cfg).merged).toBe(over);
  });

  it('WLD-92 never mutates its inputs and is deterministic', () => {
    const target = rice(10, 0.5);
    const incoming = rice(10, 1);
    const a = mergeStacks('rice', target, incoming, cfg);
    const b = mergeStacks('rice', target, incoming, cfg);
    expect(a).toEqual(b);
    expect(target).toEqual({ amount: 10, freshness: 0.5 });
    expect(incoming).toEqual({ amount: 10, freshness: 1 });
  });

  it('WLD-92 invalid stacks throw RangeError(invalidStack)', () => {
    const bad: Array<[Parameters<typeof mergeStacks>[0], ItemStack | null, ItemStack]> = [
      ['rice', null, { amount: 0, freshness: 1 }],
      ['rice', null, { amount: 1.5, freshness: 1 }],
      ['rice', { amount: 0, freshness: 1 }, { amount: 1, freshness: 1 }],
      ['rice', null, { amount: 1, freshness: null }],
      ['rice', null, { amount: 1, freshness: 1.2 }],
      ['rice', null, { amount: 1, freshness: -0.1 }],
      ['rice', { amount: 2, freshness: null }, { amount: 1, freshness: 1 }],
      ['wood', null, { amount: 1, freshness: 1 }],
      ['wood', { amount: 1, freshness: 0.5 }, { amount: 1, freshness: null }],
    ];
    for (const [kind, target, incoming] of bad) {
      expect(() => mergeStacks(kind, target, incoming, cfg), JSON.stringify([kind, target, incoming])).toThrow(RangeError);
      expect(() => mergeStacks(kind, target, incoming, cfg)).toThrow('invalidStack');
    }
  });
});
