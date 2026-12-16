/**
 * Food domain contract (headless). SSOT: `docs/spec/foodLogistics.md` (overhaul R3 FOOD-50~56) over `docs/spec/food.md`.
 *
 * Overhaul R3: crops grow on 1×1 crop tiles by a weather / power condition factor (FOOD-50, no temperature, no frost,
 * crops never die), binary spoilage (FOOD-53: 0× on a cooled freezer rack, 1× everywhere else), four recipes
 * (FOOD-54) and the colony-wide 4-row meal target (FOOD-56, no bills). Pure answers only: the world (`sim/world`) owns
 * jobs, reservations, items and the hourly `food` bucket (WLD-194, offset 150) and calls these functions.
 *
 * Data-driven (ARCH-18): crops, recipes and stoves are registry entries; logic reads their properties, never ids.
 * Every function is pure (inputs never mutated) and deterministic; no function draws a random number any more.
 *
 * `Legacy` section: bills / stove hygiene / cooking failure are deleted by R3 (FOOD-54~56 replace them). They stay
 * declared only until the R3 stage 2 removes their world / UI callers — new code must not use them.
 */

import type { FoodItemId, ItemConfig, ItemKindId, SpoilageGroup } from '../items/types';
import type { BuildConfig, BuildingInstance, BuildingKindId, GrowingCropId, MapState, TerrainId } from '../map/types';
import type { RngState } from '../rng/types';
import type { WeatherKind } from '../temp/types';

export type { GrowingCropId } from '../map/types';

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

/**
 * FOOD-54 recipes. The order is the FOOD-56 fixed target order (호화 → 일반 → 간편 → 보존) — the cook assignment walks
 * it and the 4-row target UI lists it. `fineMeal` is shown as "일반식" (id kept, interpretation R3).
 */
export type RecipeId = 'luxuryMeal' | 'fineMeal' | 'simpleMeal' | 'preservedMeal';
export const RECIPE_IDS: readonly RecipeId[] = ['luxuryMeal', 'fineMeal', 'simpleMeal', 'preservedMeal'];

/** FOOD-56 colony-wide target per meal (`world.mealTargets`, integers 0..cooking.maxTarget). */
export type MealTargets = Readonly<Record<RecipeId, number>>;

/**
 * FOOD-50 growth condition of one crop tile for one game hour, decided by `cropCondition`:
 * `unpowered` (the tile is a tile-power consumer that is not powered — blackout, shed or manual OFF) beats
 * `weatherAnomaly` (heatwave / cold snap), else `normal`.
 */
export type CropCondition = 'normal' | 'weatherAnomaly' | 'unpowered';
export const CROP_CONDITIONS: readonly CropCondition[] = ['normal', 'weatherAnomaly', 'unpowered'];

// ---------------------------------------------------------------------------
// State (plain JSON, saved — WLD-195)
// ---------------------------------------------------------------------------

/** FOOD-50 one planted crop (`WorldState.cropsByTile["<tile>"]`). R3: no frost gauge. */
export interface CropState {
  readonly crop: GrowingCropId;
  /** 0..1; >= 1 = mature (harvest job). A negative factor shrinks it, mature included (floor 0). */
  readonly growth: number;
}

// ---------------------------------------------------------------------------
// Config (values live in src/data/foodConfig.ts)
// ---------------------------------------------------------------------------

/** FOOD-50 crop registry entry (SSOT Q2-2). */
export interface CropSpec {
  /** Harvested item kind. */
  readonly item: FoodItemId;
  /** Game days from 0 to 1 growth at factor 1 (rice [F 3.0] · sweet potato [F 2.0] · mushroom [F 4.0]). */
  readonly growDays: number;
  /** Units dropped by one harvest (rice [F 3] · sweet potato [F 2] · mushroom [F 5]). */
  readonly harvestYield: number;
  /**
   * Growth factor per condition (ARCH-18 table): rice weatherAnomaly [F −0.5] · sweet potato [F 0] · mushroom
   * unpowered [F −0.5]; every other cell 1.
   */
  readonly factorByCondition: Readonly<Record<CropCondition, number>>;
}

/** FOOD-54 recipe registry entry. */
export interface RecipeSpec {
  readonly product: FoodItemId;
  /** Units produced by one cook (integer >= 1, [T 1]). */
  readonly productAmount: number;
  /**
   * Ingredients consumed: `count` units, each one of `allowed`; `distinctKinds` => all of different kinds; `required`
   * kinds are picked first, one unit each (luxury meal `['mushroom']`).
   */
  readonly ingredients: {
    readonly count: number;
    readonly distinctKinds: boolean;
    readonly allowed: readonly FoodItemId[];
    readonly required: readonly FoodItemId[];
  };
  /** Work (work speed 1.0 for 1 tick = 1) before the kitchen bonus. */
  readonly workTicks: number;
  /** FOOD-55 true = only a stove in a dedicated kitchen (functional room role `kitchen`) may cook it. */
  readonly requiresKitchen: boolean;
}

/** FOOD-31 a building that cooks (ARCH-18: read from this table, never from the building id). */
export interface StoveSpec {
  readonly recipes: readonly RecipeId[];
  /** @deprecated Legacy (bills) — deleted by R3 stage 2. */
  readonly maxBills: number;
}

export interface FoodConfig {
  /**
   * W2-4.5 [F 1e-9] IEEE 754 boundary snap (`BOUNDARY_SNAP_EPSILON`): after an accumulate / decrement step a guarded
   * value v with |v − b| ≤ ε for one of its boundaries b is written as b exactly. Guarded: crop `growth` (0 and 1) —
   * FOOD-50; item `freshness` (0) — FOOD-53.
   */
  readonly boundarySnapEpsilon: number;
  readonly crops: Readonly<Record<GrowingCropId, CropSpec>>;
  readonly farming: {
    /** FOOD-51 [F 100] sow work (every crop). */
    readonly sowWorkTicks: number;
    /** FOOD-51 [F 100] harvest work (every crop). */
    readonly harvestWorkTicks: number;
    /** FOOD-50 [F heatwave · coldSnap] weathers that make the condition `weatherAnomaly`. */
    readonly anomalyWeathers: readonly WeatherKind[];
  };
  readonly forage: {
    /** [F wildBerry] dropped item (freshness 1.0). */
    readonly item: FoodItemId;
    /** [T 4] units per forage. */
    readonly amount: number;
    /** [F 72] game hours until the bush can be foraged again (the bush never disappears). */
    readonly regrowHours: number;
  };
  readonly spoilage: {
    /** [F] shelf life per group in game hours at 1×: short 72 (3 days), long 480 (20 days), none null. */
    readonly shelfLifeHours: Readonly<Record<SpoilageGroup, number | null>>;
  };
  readonly recipes: Readonly<Record<RecipeId, RecipeSpec>>;
  readonly stoves: Readonly<Partial<Record<BuildingKindId, StoveSpec>>>;
  readonly cooking: {
    /** FOOD-55 [F 0.3] work speed × (1 + bonus) at a stove in a dedicated kitchen. */
    readonly kitchenSpeedBonus: number;
    /** FOOD-56 [T 30] max meal target (integer). */
    readonly maxTarget: number;
    /** FOOD-56 [T luxury 0 · fine 6 · simple 3 · preserved 0] `world.mealTargets` of a new world. */
    readonly defaultTargets: MealTargets;
    /** @deprecated Legacy (FOOD-36 cooking failure) — deleted by R3 stage 2. */
    readonly dirtyFailChance: number;
    /** @deprecated Legacy (FOOD-35 hygiene) — deleted by R3 stage 2. */
    readonly dirtyTerrains: readonly TerrainId[];
  };
}

/** Minimal runtime contract for the pure food functions. */
export interface FoodRuntimeConfig {
  readonly food: FoodConfig;
  readonly item: ItemConfig;
}

// ---------------------------------------------------------------------------
// Inputs / outputs
// ---------------------------------------------------------------------------

/** FOOD-33 one ingredient stack the world can reach, in the world's source order. */
export interface IngredientCandidate {
  readonly kind: ItemKindId;
  /** null for a non-perishable kind. */
  readonly freshness: number | null;
  /** Units available (after claims), integer >= 0. */
  readonly amount: number;
  readonly distance: number;
}

/** FOOD-33 one chosen ingredient: candidate index + units taken from it. */
export interface IngredientPick {
  readonly index: number;
  readonly amount: number;
}

/** FOOD-56 what one stove can be given this assignment pass. */
export interface MealPickInput {
  readonly targets: MealTargets;
  /** Stock per meal: hatch storage + every ground stack (racks included). */
  readonly stock: Readonly<Record<RecipeId, number>>;
  /** `inProgressCookCount` per recipe (assigned cook jobs, those assigned earlier in the same tick included). */
  readonly inProgress: Readonly<Record<RecipeId, number>>;
  /** FOOD-55 the stove's anchor tile is in a room whose functional role is `kitchen`. */
  readonly kitchen: boolean;
  /** `chooseIngredients(recipe, …) !== null` per recipe. */
  readonly ingredientsReady: Readonly<Record<RecipeId, boolean>>;
}

// ---------------------------------------------------------------------------
// Public API contract (implemented under ./, re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface FoodApi {
  /**
   * FOOD-50 condition of a crop tile: `tilePowered === false` => 'unpowered' (null = the tile is not a tile-power
   * consumer); else weather ∈ farming.anomalyWeathers => 'weatherAnomaly'; else 'normal'.
   */
  cropCondition(weather: WeatherKind, tilePowered: boolean | null, config: FoodConfig): CropCondition;

  /** FOOD-50 crops[crop].factorByCondition[condition]. */
  cropGrowthFactor(crop: GrowingCropId, condition: CropCondition, config: FoodConfig): number;

  /**
   * FOOD-50 one game hour: growth = clamp(growth + factor / (growDays × 24), 0, 1), snapped to 0 / 1 within
   * boundarySnapEpsilon. Same object when the growth does not change. Never dies.
   */
  advanceCropHour(state: CropState, condition: CropCondition, config: FoodConfig): CropState;

  /** FOOD-50 crops[crop].harvestYield. */
  getHarvestYield(crop: GrowingCropId, config: FoodConfig): number;

  /** FOOD-51 farming.sowWorkTicks (every crop). */
  getSowWork(crop: GrowingCropId, config: FoodConfig): number;

  /** FOOD-51 farming.harvestWorkTicks (every crop). */
  getHarvestWork(crop: GrowingCropId, config: FoodConfig): number;

  /** FOOD-20 the bush at `tile` is ready iff it has no regrow entry or `tick >= regrowByTile[tile]`. */
  isBerryReady(regrowByTile: Readonly<Record<string, number>>, tile: number, tick: number): boolean;

  /**
   * FOOD-53 binary spoilage: freshness lost per game hour = 0 for a non-perishable kind or when `cooled` (on a freezer
   * rack whose coolingBuffer > 0 — the world decides); otherwise 1 / shelfLifeHours[group].
   */
  spoilagePerHour(kind: ItemKindId, cooled: boolean, config: FoodRuntimeConfig): number;

  /**
   * FOOD-33 / FOOD-54 picks the ingredients of one cook from `candidates`, or null when they are not enough.
   * Allowed candidates: kind ∈ recipe.ingredients.allowed and amount >= 1. Preference: lowest freshness first
   * (null after numbers), then smallest distance, then smallest index. First every `required` kind takes 1 unit from
   * its most preferred candidate (null if one is missing); then not distinct: take from the preferred candidates in
   * that order until `count` units; distinct: walk the same order and take 1 unit from the first candidate of each
   * kind not yet taken until `count` kinds. Picks are returned in pick order (required ones first).
   */
  chooseIngredients(recipe: RecipeId, candidates: readonly IngredientCandidate[], config: FoodConfig): readonly IngredientPick[] | null;

  /**
   * FOOD-56 (DAG invariant ③) the recipe one stove is given, or null: walk RECIPE_IDS (호화 → 일반 → 간편 → 보존) and
   * return the first recipe with stock + inProgress < target, ingredientsReady, and (requiresKitchen => kitchen).
   */
  chooseMealToCook(input: MealPickInput, config: FoodConfig): RecipeId | null;

  /** FOOD-56 integer in [0, cooking.maxTarget]. */
  isValidMealTarget(target: number, config: FoodConfig): boolean;

  /** FOOD-55 1 + cooking.kitchenSpeedBonus at a kitchen stove, else 1. */
  cookWorkMultiplier(kitchen: boolean, config: FoodConfig): number;
}

// ---------------------------------------------------------------------------
// Legacy — deleted by R3 stage 2 (bills FOOD-32, hygiene FOOD-35, failure FOOD-36). Do not use in new code.
// ---------------------------------------------------------------------------

/** @deprecated FOOD-32 bill modes (R3 FOOD-56 replaces bills). */
export type BillMode = 'doX' | 'doUntilX' | 'forever';
/** @deprecated */
export const BILL_MODES: readonly BillMode[] = ['doX', 'doUntilX', 'forever'];

/** @deprecated FOOD-35 stove hygiene (R3 deletes it). */
export type StoveHygiene = 'normal' | 'dirty';

/** @deprecated FOOD-32 one cooking bill (R3 FOOD-56 replaces bills). */
export interface Bill {
  readonly id: number;
  readonly recipe: RecipeId;
  readonly mode: BillMode;
  readonly target: number;
  readonly done: number;
}

/** @deprecated FOOD-36 result of the hygiene roll (R3 deletes cooking failure). */
export interface CookRollResult {
  readonly failed: boolean;
  readonly rng: RngState;
}

/** @deprecated Legacy functions kept only for their R3-stage-2-deleted callers. */
export interface FoodLegacyApi {
  isBillActive(bill: Bill, productStock: number): boolean;
  isValidBill(stoveKind: BuildingKindId, recipe: RecipeId, mode: BillMode, target: number, config: FoodConfig): boolean;
  getStoveHygiene(map: MapState, building: BuildingInstance, config: FoodConfig, build: BuildConfig): StoveHygiene;
  rollCookingFailure(hygiene: StoveHygiene, rng: RngState, config: FoodConfig): CookRollResult;
}
