import type { FoodConfig } from '../sim/food/types';
import { BOUNDARY_SNAP_EPSILON } from './numericConfig';

/**
 * Food values (FOOD, W2-2). SSOT: `docs/spec/food.md` §6.
 *
 * [F] fixed by the GDD / director decisions (OQ-107, OQ-123, 2026-12-03 W2-2 kickoff):
 * - crops T / L / Y relative to rice: rice T = [T 3.0] days L 1.0 Y 1.0, sweet potato T 1.5 days L 1.0 Y 0.5
 *   (heat / cold tolerant: slower growth instead of none in the cold band, slower frost)
 * - growth 24 h a day outdoors too (no day / night split); frost = accumulating gauge with gradual recovery,
 *   100% kills the crop
 * - wild berries: forage -> wildBerry (freshness 1.0), the bush stays and can be foraged again after 72 h
 * - recipes: simple meal = 1 rice or sweet potato (no berries), fine meal = rice 1 + sweet potato 1,
 *   preserved meal = 2 different ingredients among rice / sweet potato (no berries, never spoils; GDD pieces 1 and 3)
 * - hygiene: floor-based lite (soil without a floor = dirty -> failure chance), contamination / cleaning week 4
 * - spoilage: short 72 h / long 480 h / none at > 10 °C; 0 < T <= 10 °C [T 0.25]×; <= 0 °C 0×;
 *   outdoors (unroofed) ×1.5; shelter hatch storage ×1.0 at room temperature
 *
 * [T] tunable initial values (Claude proposal, ARCH-14 15-day survival simulator):
 * - base yield 2 per tile (rice 2 per 3 days, sweet potato 1 per 1.5 days; director 2026-12-03 scale), sow / harvest 75 work each
 * - temperature bands of crops, frost speeds (rice dies after 72 h below 0 °C, sweet potato after 144 h below -5 °C)
 * - forage 4 berries (director 2026-12-03 scale); cooking work 300 / 450 / 600; dirty failure 20%; 10 bills per stove, target <= 99
 */
export const FOOD_CONFIG: FoodConfig = {
  boundarySnapEpsilon: BOUNDARY_SNAP_EPSILON,
  crops: {
    rice: {
      item: 'rice',
      growDays: 3,
      laborMultiplier: 1,
      yieldMultiplier: 1,
      growTemp: { min: 10, max: 38 },
      coldGrowthMultiplier: 0,
      frostBelow: 0,
      frostHoursToKill: 72,
      frostRecoveryHours: 48,
    },
    sweetPotato: {
      item: 'sweetPotato',
      growDays: 1.5,
      laborMultiplier: 1,
      yieldMultiplier: 0.5,
      growTemp: { min: 10, max: 42 },
      coldGrowthMultiplier: 0.5,
      frostBelow: -5,
      frostHoursToKill: 144,
      frostRecoveryHours: 48,
    },
  },
  farming: {
    baseYield: 2,
    sowWorkTicks: 75,
    harvestWorkTicks: 75,
  },
  forage: {
    item: 'wildBerry',
    amount: 4,
    regrowHours: 72,
  },
  spoilage: {
    shelfLifeHours: { none: null, long: 480, short: 72 },
    roomAbove: 10,
    chilledAbove: 0,
    bandMultiplier: { room: 1, chilled: 0.25, frozen: 0 },
    exposureMultiplier: { roofed: 1, outdoor: 1.5, shelter: 1 },
    shelterBand: 'room',
  },
  recipes: {
    simpleMeal: {
      product: 'simpleMeal',
      productAmount: 1,
      ingredients: { count: 1, distinctKinds: false, allowed: ['rice', 'sweetPotato'] },
      workTicks: 300,
    },
    fineMeal: {
      product: 'fineMeal',
      productAmount: 1,
      ingredients: { count: 2, distinctKinds: true, allowed: ['rice', 'sweetPotato'] },
      workTicks: 450,
    },
    preservedMeal: {
      product: 'preservedMeal',
      productAmount: 1,
      ingredients: { count: 2, distinctKinds: true, allowed: ['rice', 'sweetPotato'] },
      workTicks: 600,
    },
  },
  stoves: {
    electricStove: { recipes: ['simpleMeal', 'fineMeal', 'preservedMeal'], maxBills: 10 },
  },
  cooking: {
    dirtyFailChance: 0.2,
    dirtyTerrains: ['soil'],
    maxTarget: 99,
  },
};
