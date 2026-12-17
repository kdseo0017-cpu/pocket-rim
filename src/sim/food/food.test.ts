/**
 * FOOD domain — overhaul R3 (docs/spec/foodLogistics.md FOOD-50~56). Config spec values (fixed values live only here)
 * and the pure functions: crop condition / growth (reverse growth, no frost), binary spoilage (DAG invariant ①, pure
 * part), recipes with a required kind, the 4-row meal pick (DAG invariant ③, pure part), meal target validation and
 * the kitchen speed bonus. The world-side halves of the invariants live in src/sim/world/foodLogistics.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { FOOD_CONFIG } from '../../data/foodConfig';
import { ITEM_CONFIG } from '../../data/itemConfig';
import { ITEM_KIND_IDS } from '../items/types';
import { GROWING_CROP_IDS } from '../map/types';
import type { WeatherKind } from '../temp/types';
import * as foodModule from './index';
import { CROP_CONDITIONS, RECIPE_IDS } from './types';
import type { CropState, FoodApi, FoodRuntimeConfig, IngredientCandidate, MealPickInput, RecipeId } from './types';

const api = foodModule as unknown as FoodApi;
const cfg = FOOD_CONFIG;
const rt: FoodRuntimeConfig = { food: cfg, item: ITEM_CONFIG };

const FOOD_API_FUNCTIONS: readonly (keyof FoodApi)[] = [
  'cropCondition',
  'cropGrowthFactor',
  'advanceCropHour',
  'getHarvestYield',
  'getSowWork',
  'getHarvestWork',
  'isBerryReady',
  'spoilagePerHour',
  'chooseIngredients',
  'chooseMealToCook',
  'isValidMealTarget',
  'cookWorkMultiplier',
];

const crop = (patch: Partial<CropState> = {}): CropState => ({ crop: 'rice', growth: 0, ...patch });
const perRecipe = <T,>(v: T): Record<RecipeId, T> => ({ luxuryMeal: v, fineMeal: v, simpleMeal: v, preservedMeal: v });

// ---------------------------------------------------------------------------
// Config spec values
// ---------------------------------------------------------------------------

describe('FOOD config spec values (R3, SSOT Q2-2 / Q2-3)', () => {
  it('[F] FOOD-50 crops: rice 3.0 d / 3, sweet potato 2.0 d / 2, mushroom 4.0 d / 5; condition factors', () => {
    expect(GROWING_CROP_IDS).toEqual(['rice', 'sweetPotato', 'mushroom']);
    expect(CROP_CONDITIONS).toEqual(['normal', 'weatherAnomaly', 'unpowered']);
    expect(cfg.crops).toEqual({
      rice: { item: 'rice', growDays: 3, harvestYield: 3, factorByCondition: { normal: 1, weatherAnomaly: -0.5, unpowered: 1 } },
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
    });
  });

  it('[F] FOOD-51 sow / harvest work 100 for every crop; anomaly weathers = heatwave · cold snap', () => {
    expect(cfg.farming).toEqual({ sowWorkTicks: 100, harvestWorkTicks: 100, anomalyWeathers: ['heatwave', 'coldSnap'] });
  });

  it('[F] forage wild berries (4, [T]), the bush regrows after 72 h', () => {
    expect(cfg.forage).toEqual({ item: 'wildBerry', amount: 4, regrowHours: 72 });
  });

  it('[F] FOOD-53 binary spoilage: only shelf lives remain (short 72 h / long 480 h / none) — no temperature bands', () => {
    expect(cfg.spoilage).toEqual({ shelfLifeHours: { none: null, long: 480, short: 72 } });
  });

  it('[F] FOOD-54 recipes in the FOOD-56 fixed order: luxury 240 (3 kinds, mushroom, kitchen) · fine 180 (2) · simple 120 (1) · preserved 260 (2)', () => {
    expect(RECIPE_IDS).toEqual(['luxuryMeal', 'fineMeal', 'simpleMeal', 'preservedMeal']);
    const raw = ['rice', 'sweetPotato', 'wildBerry', 'mushroom'];
    expect(cfg.recipes).toEqual({
      luxuryMeal: {
        product: 'luxuryMeal',
        productAmount: 1,
        ingredients: { count: 3, distinctKinds: true, allowed: raw, required: ['mushroom'] },
        workTicks: 240,
        requiresKitchen: true,
      },
      fineMeal: {
        product: 'fineMeal',
        productAmount: 1,
        ingredients: { count: 2, distinctKinds: true, allowed: raw, required: [] },
        workTicks: 180,
        requiresKitchen: false,
      },
      simpleMeal: {
        product: 'simpleMeal',
        productAmount: 1,
        ingredients: { count: 1, distinctKinds: false, allowed: raw, required: [] },
        workTicks: 120,
        requiresKitchen: false,
      },
      preservedMeal: {
        product: 'preservedMeal',
        productAmount: 1,
        ingredients: { count: 2, distinctKinds: true, allowed: raw, required: [] },
        workTicks: 260,
        requiresKitchen: false,
      },
    });
    // Every product is a registered item kind; the electric stove cooks all four.
    for (const id of RECIPE_IDS) expect(ITEM_KIND_IDS).toContain(cfg.recipes[id].product);
    expect(cfg.stoves.electricStove?.recipes).toEqual(RECIPE_IDS);
  });

  it('[F] FOOD-55 kitchen +30%; [T] FOOD-56 targets luxury 0 · fine 6 · simple 3 · preserved 0, max 30', () => {
    expect(cfg.cooking.kitchenSpeedBonus).toBe(0.3);
    expect(cfg.cooking.maxTarget).toBe(30);
    expect(cfg.cooking.defaultTargets).toEqual({ luxuryMeal: 0, fineMeal: 6, simpleMeal: 3, preservedMeal: 0 });
    for (const id of RECIPE_IDS) expect(api.isValidMealTarget(cfg.cooking.defaultTargets[id], cfg), id).toBe(true);
  });

  it('[F] FOOD-52 items: mushroom = long raw food, luxury meal = short cooked meal; raw foods stack to 25', () => {
    expect(ITEM_CONFIG.items.mushroom).toEqual({ category: 'rawFood', maxStack: 25, spoilageGroup: 'long' });
    expect(ITEM_CONFIG.items.luxuryMeal).toEqual({ category: 'cookedMeal', maxStack: 10, spoilageGroup: 'short' });
    for (const id of ['rice', 'sweetPotato', 'wildBerry', 'mushroom'] as const) expect(ITEM_CONFIG.items[id].maxStack, id).toBe(25);
  });
});

describe('FOOD module', () => {
  it('exports every FoodApi function', () => {
    for (const name of FOOD_API_FUNCTIONS) expect(typeof (foodModule as Record<string, unknown>)[name], name).toBe('function');
  });

  it('R3 deletes the temperature / frost / exposure API (spoilageBand) from the FoodApi', () => {
    expect('spoilageBand' in foodModule).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// FOOD-50 crop condition / growth
// ---------------------------------------------------------------------------

describe('FOOD-50 crop condition', () => {
  const W: readonly WeatherKind[] = ['clear', 'rain', 'heatwave', 'coldSnap'];

  it('weather only (not a tile-power consumer): heatwave / cold snap => weatherAnomaly; clear / rain => normal', () => {
    expect(W.map((w) => api.cropCondition(w, null, cfg))).toEqual(['normal', 'normal', 'weatherAnomaly', 'weatherAnomaly']);
  });

  it('a powered tile follows the weather; an unpowered tile is unpowered whatever the weather', () => {
    expect(W.map((w) => api.cropCondition(w, true, cfg))).toEqual(['normal', 'normal', 'weatherAnomaly', 'weatherAnomaly']);
    for (const w of W) expect(api.cropCondition(w, false, cfg), w).toBe('unpowered');
  });

  it('growth factor = crops[crop].factorByCondition[condition]', () => {
    for (const id of GROWING_CROP_IDS) {
      for (const c of CROP_CONDITIONS) expect(api.cropGrowthFactor(id, c, cfg), `${id}/${c}`).toBe(cfg.crops[id].factorByCondition[c]);
    }
  });
});

describe('FOOD-50 growth: 24 h a day, reverse growth, never dies', () => {
  it('a normal crop matures after growDays × 24 game hours (rice 72, sweet potato 48, mushroom 96)', () => {
    for (const id of GROWING_CROP_IDS) {
      const hours = cfg.crops[id].growDays * 24;
      let state = crop({ crop: id });
      for (let h = 1; h < hours; h++) state = api.advanceCropHour(state, 'normal', cfg);
      expect(state.growth, id).toBeLessThan(1);
      state = api.advanceCropHour(state, 'normal', cfg);
      expect(state.growth, id).toBe(1);
      expect(Object.keys(state).sort(), id).toEqual(['crop', 'growth']); // no frost gauge
    }
  });

  it('rice in a heatwave / cold snap shrinks by 0.5 / (growDays × 24) per hour — a mature crop too', () => {
    const step = 0.5 / (cfg.crops.rice.growDays * 24);
    expect(api.advanceCropHour(crop({ growth: 0.5 }), 'weatherAnomaly', cfg).growth).toBeCloseTo(0.5 - step, 12);
    expect(api.advanceCropHour(crop({ growth: 1 }), 'weatherAnomaly', cfg).growth).toBeCloseTo(1 - step, 12);
  });

  it('sweet potato stops in a weather anomaly (same object); mushroom shrinks while unpowered', () => {
    const potato = crop({ crop: 'sweetPotato', growth: 0.4 });
    expect(api.advanceCropHour(potato, 'weatherAnomaly', cfg)).toBe(potato);
    const step = 0.5 / (cfg.crops.mushroom.growDays * 24);
    expect(api.advanceCropHour(crop({ crop: 'mushroom', growth: 0.4 }), 'unpowered', cfg).growth).toBeCloseTo(0.4 - step, 12);
    // Weather does not touch the mushroom.
    const mush = api.advanceCropHour(crop({ crop: 'mushroom', growth: 0.4 }), 'weatherAnomaly', cfg);
    expect(mush.growth).toBeCloseTo(0.4 + 1 / (cfg.crops.mushroom.growDays * 24), 12);
  });

  it('floor 0: a crop never dies and never goes negative', () => {
    let state = crop({ growth: 0.001 });
    for (let h = 0; h < 10; h++) state = api.advanceCropHour(state, 'weatherAnomaly', cfg);
    expect(state).toEqual({ crop: 'rice', growth: 0 });
  });

  it('boundary snap (W2-4.5 ⑥): ten 0.1 steps reach exactly 1; ten −0.1 steps from 1 reach exactly 0', () => {
    const tenth = { ...cfg, crops: { ...cfg.crops, rice: { ...cfg.crops.rice, growDays: 10 / 24, factorByCondition: { normal: 1, weatherAnomaly: -1, unpowered: 1 } } } };
    let up = crop();
    for (let i = 0; i < 10; i++) up = api.advanceCropHour(up, 'normal', tenth);
    expect(up.growth).toBe(1);
    let down = crop({ growth: 1 });
    for (let i = 0; i < 10; i++) down = api.advanceCropHour(down, 'weatherAnomaly', tenth);
    expect(down.growth).toBe(0);
    // Farther than epsilon from a bound: no rounding.
    expect(api.advanceCropHour(crop({ growth: 0.9 - 10 * cfg.boundarySnapEpsilon }), 'normal', tenth).growth).toBeLessThan(1);
  });

  it('never mutates its input', () => {
    const state = Object.freeze(crop({ growth: 0.3 }));
    api.advanceCropHour(state, 'weatherAnomaly', cfg);
    expect(state).toEqual({ crop: 'rice', growth: 0.3 });
  });
});

describe('FOOD-50 / 51 yield and labour', () => {
  it('harvest yield = harvestYield (no frost loss); sow / harvest work = 100 for every crop', () => {
    expect(GROWING_CROP_IDS.map((id) => api.getHarvestYield(id, cfg))).toEqual([3, 2, 5]);
    for (const id of GROWING_CROP_IDS) {
      expect(api.getSowWork(id, cfg), id).toBe(cfg.farming.sowWorkTicks);
      expect(api.getHarvestWork(id, cfg), id).toBe(cfg.farming.harvestWorkTicks);
    }
  });
});

describe('FOOD-20 wild berry regrowth', () => {
  it('a bush is ready without an entry or once its tick has come', () => {
    expect(api.isBerryReady({}, 5, 0)).toBe(true);
    expect(api.isBerryReady({ '5': 100 }, 5, 99)).toBe(false);
    expect(api.isBerryReady({ '5': 100 }, 5, 100)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// FOOD-53 binary spoilage (DAG invariant ① — pure part)
// ---------------------------------------------------------------------------

describe('FOOD-53 binary spoilage (DAG invariant ①)', () => {
  it('not cooled: 1 / shelfLife per hour (short 1/72, long 1/480); non-perishables 0', () => {
    expect(api.spoilagePerHour('fineMeal', false, rt)).toBeCloseTo(1 / 72, 15);
    expect(api.spoilagePerHour('luxuryMeal', false, rt)).toBeCloseTo(1 / 72, 15);
    expect(api.spoilagePerHour('mushroom', false, rt)).toBeCloseTo(1 / 480, 15);
    expect(api.spoilagePerHour('rice', false, rt)).toBeCloseTo(1 / 480, 15);
    expect(api.spoilagePerHour('preservedMeal', false, rt)).toBe(0);
    expect(api.spoilagePerHour('wood', false, rt)).toBe(0);
  });

  it('cooled (freezer rack with cold hold): 0 for every kind', () => {
    for (const kind of ITEM_KIND_IDS) expect(api.spoilagePerHour(kind, true, rt), kind).toBe(0);
  });

  it('a cooked meal left uncooled is gone after exactly 72 hourly losses', () => {
    let f = 1;
    for (let h = 0; h < 72; h++) f -= api.spoilagePerHour('simpleMeal', false, rt);
    expect(f).toBeCloseTo(0, 9);
  });
});

// ---------------------------------------------------------------------------
// FOOD-54 ingredients
// ---------------------------------------------------------------------------

describe('FOOD-33 / 54 ingredient choice', () => {
  const c = (kind: IngredientCandidate['kind'], freshness: number | null, amount: number, distance: number): IngredientCandidate => ({
    kind,
    freshness,
    amount,
    distance,
  });

  it('simple meal: any 1 raw food, berries and mushrooms included, lowest freshness first; cooked meals never', () => {
    const list = [c('fineMeal', 0.05, 9, 0), c('rice', 0.9, 4, 1), c('wildBerry', 0.1, 2, 10)];
    expect(api.chooseIngredients('simpleMeal', list, cfg)).toEqual([{ index: 2, amount: 1 }]);
    expect(api.chooseIngredients('simpleMeal', [c('mushroom', 0.5, 1, 0)], cfg)).toEqual([{ index: 0, amount: 1 }]);
    expect(api.chooseIngredients('simpleMeal', [c('rice', 0.9, 0, 0)], cfg)).toBeNull();
  });

  it('fine / preserved meal: 2 different kinds, berries count', () => {
    const list = [c('rice', 0.3, 5, 1), c('rice', 0.2, 1, 2), c('wildBerry', 0.9, 2, 3)];
    expect(api.chooseIngredients('fineMeal', list, cfg)).toEqual([
      { index: 1, amount: 1 },
      { index: 2, amount: 1 },
    ]);
    expect(api.chooseIngredients('preservedMeal', list, cfg)).toEqual([
      { index: 1, amount: 1 },
      { index: 2, amount: 1 },
    ]);
    expect(api.chooseIngredients('fineMeal', [c('rice', 0.3, 5, 1), c('rice', 0.2, 1, 2)], cfg)).toBeNull();
  });

  it('luxury meal: the required mushroom is picked first (even when it is the freshest), then 2 other kinds', () => {
    const list = [c('rice', 0.2, 5, 1), c('sweetPotato', 0.3, 5, 1), c('wildBerry', 0.4, 5, 1), c('mushroom', 0.95, 5, 9)];
    expect(api.chooseIngredients('luxuryMeal', list, cfg)).toEqual([
      { index: 3, amount: 1 },
      { index: 0, amount: 1 },
      { index: 1, amount: 1 },
    ]);
  });

  it('luxury meal without a mushroom is null even with 3 other kinds; with a mushroom but 1 other kind null', () => {
    expect(api.chooseIngredients('luxuryMeal', [c('rice', 0.2, 5, 1), c('sweetPotato', 0.3, 5, 1), c('wildBerry', 0.4, 5, 1)], cfg)).toBeNull();
    expect(api.chooseIngredients('luxuryMeal', [c('mushroom', 0.2, 5, 1), c('rice', 0.3, 5, 1)], cfg)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// FOOD-55 / 56 kitchen and the 4-row target (DAG invariant ③ — pure part)
// ---------------------------------------------------------------------------

describe('FOOD-55 kitchen speed', () => {
  it('1 + kitchenSpeedBonus in a kitchen, else 1', () => {
    expect(api.cookWorkMultiplier(true, cfg)).toBeCloseTo(1 + cfg.cooking.kitchenSpeedBonus, 15);
    expect(api.cookWorkMultiplier(false, cfg)).toBe(1);
  });
});

describe('FOOD-56 meal targets', () => {
  it('isValidMealTarget: integers 0..maxTarget only', () => {
    const max = cfg.cooking.maxTarget;
    for (const t of [0, 1, max]) expect(api.isValidMealTarget(t, cfg), String(t)).toBe(true);
    for (const t of [-1, max + 1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(api.isValidMealTarget(t, cfg), String(t)).toBe(false);
  });
});

describe('FOOD-56 chooseMealToCook (DAG invariant ③)', () => {
  const base = (patch: Partial<MealPickInput> = {}): MealPickInput => ({
    targets: { luxuryMeal: 1, fineMeal: 1, simpleMeal: 1, preservedMeal: 1 },
    stock: perRecipe(0),
    inProgress: perRecipe(0),
    kitchen: true,
    ingredientsReady: perRecipe(true),
    ...patch,
  });

  it('fixed order 호화 → 일반 → 간편 → 보존: the first row still short of its target wins', () => {
    expect(api.chooseMealToCook(base(), cfg)).toBe('luxuryMeal');
    expect(api.chooseMealToCook(base({ stock: { ...perRecipe(0), luxuryMeal: 1 } }), cfg)).toBe('fineMeal');
    expect(api.chooseMealToCook(base({ stock: { ...perRecipe(0), luxuryMeal: 1, fineMeal: 1 } }), cfg)).toBe('simpleMeal');
    expect(api.chooseMealToCook(base({ stock: { ...perRecipe(1), preservedMeal: 0 } }), cfg)).toBe('preservedMeal');
  });

  it('stock + in progress >= target => no new cook for that row; all rows met => null', () => {
    expect(api.chooseMealToCook(base({ inProgress: perRecipe(1) }), cfg)).toBeNull();
    expect(api.chooseMealToCook(base({ stock: perRecipe(1) }), cfg)).toBeNull();
    expect(api.chooseMealToCook(base({ targets: perRecipe(0) }), cfg)).toBeNull();
    // stock 1 + in progress 1 < target 3 => still assigned
    const r = base({ targets: { ...perRecipe(0), fineMeal: 3 }, stock: { ...perRecipe(0), fineMeal: 1 }, inProgress: { ...perRecipe(0), fineMeal: 1 } });
    expect(api.chooseMealToCook(r, cfg)).toBe('fineMeal');
  });

  it('a row without ingredients is skipped (the next row is tried)', () => {
    expect(api.chooseMealToCook(base({ ingredientsReady: { ...perRecipe(true), luxuryMeal: false } }), cfg)).toBe('fineMeal');
    expect(api.chooseMealToCook(base({ ingredientsReady: perRecipe(false) }), cfg)).toBeNull();
  });

  it('FOOD-55 the luxury meal needs a kitchen stove; elsewhere the next row is tried', () => {
    expect(api.chooseMealToCook(base({ kitchen: false }), cfg)).toBe('fineMeal');
    expect(api.chooseMealToCook(base({ kitchen: false, targets: { ...perRecipe(0), luxuryMeal: 5 } }), cfg)).toBeNull();
  });
});
