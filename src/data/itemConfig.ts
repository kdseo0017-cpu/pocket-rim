import type { ItemConfig } from '../sim/items/types';

/**
 * Item registry (WLD-91, ARCH-18). SSOT: `docs/spec/world.md` §4-10.
 *
 * Confirmed (GDD §3 조각 ④ 부패·신선도, OQ-123):
 * - shelf-life groups: cooked meals = short (3 days), rice / sweet potato / berries = long (20 days),
 *   preserved meal = none (never spoils); materials never spoil (야외 열화 삭제)
 *
 * - maxStack (OQ-126 director 2026-12-02, W2-2): materials 75 · cooked meals 10 · preserved meal 20
 *   (later item groups — ammo, medicine, ... — join this table)
 * - overhaul R3 FOOD-52 (SSOT Q2-2): raw foods rice / sweet potato / berry / mushroom maxStack [F 25];
 *   mushroom = long; luxury meal 호화식 = cooked meal (short, 10)
 */
export const ITEM_CONFIG: ItemConfig = {
  items: {
    wood: { category: 'material', maxStack: 75, spoilageGroup: 'none' },
    stone: { category: 'material', maxStack: 75, spoilageGroup: 'none' },
    steel: { category: 'material', maxStack: 75, spoilageGroup: 'none' },
    parts: { category: 'material', maxStack: 75, spoilageGroup: 'none' },
    // PR-W3-2A (OQ-325): textile = material; emergency personal smoke = equipment [T maxStack 10].
    textile: { category: 'material', maxStack: 75, spoilageGroup: 'none' },
    rice: { category: 'rawFood', maxStack: 25, spoilageGroup: 'long' },
    sweetPotato: { category: 'rawFood', maxStack: 25, spoilageGroup: 'long' },
    wildBerry: { category: 'rawFood', maxStack: 25, spoilageGroup: 'long' },
    mushroom: { category: 'rawFood', maxStack: 25, spoilageGroup: 'long' },
    simpleMeal: { category: 'cookedMeal', maxStack: 10, spoilageGroup: 'short' },
    fineMeal: { category: 'cookedMeal', maxStack: 10, spoilageGroup: 'short' },
    luxuryMeal: { category: 'cookedMeal', maxStack: 10, spoilageGroup: 'short' },
    preservedMeal: { category: 'preservedFood', maxStack: 20, spoilageGroup: 'none' },
    emergencySmoke: { category: 'equipment', maxStack: 10, spoilageGroup: 'none' },
    // 개편 R5 WLD-206 [T 10]: locker-crafted first-aid kit (stack like the smoke).
    firstAidKit: { category: 'equipment', maxStack: 10, spoilageGroup: 'none' },
  },
};
