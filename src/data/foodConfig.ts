import type { FoodConfig } from '../sim/food/types';
import { BOUNDARY_SNAP_EPSILON } from './numericConfig';

/**
 * Food values. SSOT: `docs/spec/foodLogistics.md` (overhaul R3 FOOD-50~56) over `docs/spec/food.md` §6.
 *
 * [F] fixed by SSOT v1.0.1 Q2-2 / Q2-3 (director message AF 2026-12-16):
 * - crops: rice 3.0 days / 3 per harvest, weatherAnomaly (heatwave · cold snap) −0.5 (reverse growth);
 *   sweet potato 2.0 days / 2, weatherAnomaly 0 (stops); mushroom 4.0 days / 5, unpowered −0.5 (weather ignored)
 * - sow / harvest work 100 each (every crop)
 * - binary spoilage: short 72 h / long 480 h / none, 0× only on a cooled freezer rack (FOOD-53)
 * - recipes: simple 120 (any 1) · fine 180 (2 different) · luxury 240 (3 different, mushroom required, kitchen only) ·
 *   preserved 260 (2 different); the 4 raw foods (berries included) count for every recipe
 * - dedicated kitchen work speed +30%
 * - wild berries: forage -> wildBerry (freshness 1.0), the bush stays and can be foraged again after 72 h
 *
 * [T] tunable (Claude, R3 interpretation): forage 4 berries (director 2026-12-03 scale); 1 product per cook;
 * 4-row target defaults luxury 0 · fine 6 · simple 3 · preserved 0, max 30.
 * Legacy (R3 stage 2 deletes): stoves.maxBills, cooking.dirtyFailChance / dirtyTerrains.
 */
const RAW_FOODS = ['rice', 'sweetPotato', 'wildBerry', 'mushroom'] as const;

export const FOOD_CONFIG: FoodConfig = {
  boundarySnapEpsilon: BOUNDARY_SNAP_EPSILON,
  crops: {
    rice: {
      item: 'rice',
      growDays: 3,
      harvestYield: 3,
      factorByCondition: { normal: 1, weatherAnomaly: -0.5, unpowered: 1 },
    },
    sweetPotato: {
      item: 'sweetPotato',
      growDays: 2,
      harvestYield: 2,
      factorByCondition: { normal: 1, weatherAnomaly: 0, unpowered: 1 },
    },
    mushroom: {
      item: 'mushroom',
      growDays: 4,
      harvestYield: 5,
      factorByCondition: { normal: 1, weatherAnomaly: 1, unpowered: -0.5 },
    },
  },
  farming: {
    sowWorkTicks: 100,
    harvestWorkTicks: 100,
    anomalyWeathers: ['heatwave', 'coldSnap'],
  },
  forage: {
    item: 'wildBerry',
    amount: 4,
    regrowHours: 72,
  },
  spoilage: {
    shelfLifeHours: { none: null, long: 480, short: 72 },
  },
  recipes: {
    luxuryMeal: {
      product: 'luxuryMeal',
      productAmount: 1,
      ingredients: { count: 3, distinctKinds: true, allowed: RAW_FOODS, required: ['mushroom'] },
      workTicks: 240,
      requiresKitchen: true,
    },
    fineMeal: {
      product: 'fineMeal',
      productAmount: 1,
      ingredients: { count: 2, distinctKinds: true, allowed: RAW_FOODS, required: [] },
      workTicks: 180,
      requiresKitchen: false,
    },
    simpleMeal: {
      product: 'simpleMeal',
      productAmount: 1,
      ingredients: { count: 1, distinctKinds: false, allowed: RAW_FOODS, required: [] },
      workTicks: 120,
      requiresKitchen: false,
    },
    preservedMeal: {
      product: 'preservedMeal',
      productAmount: 1,
      ingredients: { count: 2, distinctKinds: true, allowed: RAW_FOODS, required: [] },
      workTicks: 260,
      requiresKitchen: false,
    },
  },
  stoves: {
    electricStove: { recipes: ['luxuryMeal', 'fineMeal', 'simpleMeal', 'preservedMeal'], maxBills: 10 },
  },
  cooking: {
    kitchenSpeedBonus: 0.3,
    maxTarget: 30,
    defaultTargets: { luxuryMeal: 0, fineMeal: 6, simpleMeal: 3, preservedMeal: 0 },
    dirtyFailChance: 0.2,
    dirtyTerrains: ['soil'],
  },
};
