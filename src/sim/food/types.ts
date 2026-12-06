/**
 * Food domain contract (headless). SSOT: `docs/spec/food.md` (FOOD-xx).
 *
 * Crops (growth + frost gauge, OQ-107), wild berry foraging / regrowth, cooking recipes + bills (OQ-123), stove
 * hygiene (floor-based, OQ-123) and spoilage (GDD 조각 ④). Pure answers only: the world (`sim/world`) owns jobs,
 * reservations, items and the hourly `food` bucket (WLD-17 offset 150) and calls these functions.
 *
 * Data-driven (ARCH-18): crops, recipes and stoves are registry entries; logic reads their properties, never ids.
 * Every function is pure (inputs never mutated) and deterministic; the only random draw (cooking failure) takes the
 * `food` PRNG stream (WLD-03 k = 5) as an argument.
 */

import type { FoodItemId, ItemConfig, ItemKindId, SpoilageGroup } from '../items/types';
import type { BuildConfig, BuildingInstance, BuildingKindId, GrowingCropId, MapState, TerrainId } from '../map/types';
import type { RngState } from '../rng/types';

export type { GrowingCropId } from '../map/types';

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

/** FOOD-30 recipes (OQ-123). The order is the UI / bill order. */
export type RecipeId = 'simpleMeal' | 'fineMeal' | 'preservedMeal';
export const RECIPE_IDS: readonly RecipeId[] = ['simpleMeal', 'fineMeal', 'preservedMeal'];

/** FOOD-32 bill modes: X 개 제작 / X 개 유지 / 무한 반복. */
export type BillMode = 'doX' | 'doUntilX' | 'forever';
export const BILL_MODES: readonly BillMode[] = ['doX', 'doUntilX', 'forever'];

/** FOOD-41 where a stack sits for spoilage: under a roof, unroofed outdoors, or in the shelter hatch storage. */
export type FoodExposure = 'roofed' | 'outdoor' | 'shelter';

/** FOOD-40 temperature band. */
export type SpoilageBand = 'room' | 'chilled' | 'frozen';

/** FOOD-35 stove hygiene (OQ-123 floor-based lite). */
export type StoveHygiene = 'normal' | 'dirty';

// ---------------------------------------------------------------------------
// State (plain JSON, saved — WLD-80)
// ---------------------------------------------------------------------------

/** FOOD-10 one planted crop (`WorldState.cropsByTile["<tile>"]`). */
export interface CropState {
  readonly crop: GrowingCropId;
  /** 0..1; >= 1 = mature (harvest job). */
  readonly growth: number;
  /** FOOD-12 frost damage gauge 0..1; reaching 1 kills the crop. Accumulates and recovers gradually (OQ-107). */
  readonly frost: number;
}

/** FOOD-32 one cooking bill (order list per stove: `WorldState.billsByBuildingId["<id>"]`). */
export interface Bill {
  /** `WorldState.nextBillSeq` at creation (1, 2, 3, ...), never reused. */
  readonly id: number;
  readonly recipe: RecipeId;
  readonly mode: BillMode;
  /** doX: how many to make; doUntilX: how many to keep in stock; forever: 0. */
  readonly target: number;
  /** Products finished by this bill (doX completes when done >= target). */
  readonly done: number;
}

// ---------------------------------------------------------------------------
// Config (values live in src/data/foodConfig.ts)
// ---------------------------------------------------------------------------

/** FOOD-10~13 crop registry entry (OQ-107: rice T = 3.0 days, other crops by the GDD ratios). */
export interface CropSpec {
  /** Harvested item kind. */
  readonly item: FoodItemId;
  /** T: game days from 0 to 1 growth at full speed (rice [T 3.0], sweet potato 0.5× = 1.5). */
  readonly growDays: number;
  /** L: multiplier of the sow / harvest work (rice 1.0, sweet potato 1.0). */
  readonly laborMultiplier: number;
  /** Y: multiplier of farming.baseYield (rice 1.0, sweet potato 0.5). */
  readonly yieldMultiplier: number;
  /** Full-speed growth range (°C, inclusive). */
  readonly growTemp: { readonly min: number; readonly max: number };
  /** Growth factor while frostBelow <= T < growTemp.min (rice 0, sweet potato 0.5 = cold-tolerant 성장 둔화). */
  readonly coldGrowthMultiplier: number;
  /** Frost accumulates while T < frostBelow (°C). */
  readonly frostBelow: number;
  /** Game hours below frostBelow from frost 0 to 1 (death). */
  readonly frostHoursToKill: number;
  /** Game hours at T >= frostBelow from frost 1 to 0 (gradual recovery, never an instant reset). */
  readonly frostRecoveryHours: number;
}

/** FOOD-30 recipe registry entry. */
export interface RecipeSpec {
  readonly product: FoodItemId;
  /** Units produced by one cook (integer >= 1). */
  readonly productAmount: number;
  /** Ingredients consumed: `count` units, each one of `allowed`; `distinctKinds` => all of different kinds. */
  readonly ingredients: {
    readonly count: number;
    readonly distinctKinds: boolean;
    readonly allowed: readonly FoodItemId[];
  };
  /** Work (work speed 1.0 for 1 tick = 1). */
  readonly workTicks: number;
}

/** FOOD-31 a building that cooks (ARCH-18: read from this table, never from the building id). */
export interface StoveSpec {
  readonly recipes: readonly RecipeId[];
  /** Max bills in one stove's list. */
  readonly maxBills: number;
}

export interface FoodConfig {
  /**
   * W2-4.5 [F 1e-9] IEEE 754 boundary snap (`BOUNDARY_SNAP_EPSILON`): after an accumulate / decrement step a guarded
   * value v with |v − b| ≤ ε for one of its boundaries b is written as b exactly. Guarded: crop `growth` (1) — FOOD-11; item `freshness` (0) — FOOD-40 / WLD-112.
   */
  readonly boundarySnapEpsilon: number;
  readonly crops: Readonly<Record<GrowingCropId, CropSpec>>;
  readonly farming: {
    /** [T 4] units per mature tile before Y and frost: yield = floor(baseYield × Y × (1 - frost)). */
    readonly baseYield: number;
    /** [T 75] sow work before L. */
    readonly sowWorkTicks: number;
    /** [T 75] harvest work before L. */
    readonly harvestWorkTicks: number;
  };
  readonly forage: {
    /** [F wildBerry] dropped item (freshness 1.0). */
    readonly item: FoodItemId;
    /** [T 6] units per forage. */
    readonly amount: number;
    /** [F 72] game hours until the bush can be foraged again (the bush never disappears). */
    readonly regrowHours: number;
  };
  readonly spoilage: {
    /** [F] room-temperature shelf life per group in game hours: short 72 (3 days), long 480 (20 days), none null. */
    readonly shelfLifeHours: Readonly<Record<SpoilageGroup, number | null>>;
    /** [F 10] T > roomAbove => 'room'. */
    readonly roomAbove: number;
    /** [F 0] chilledAbove < T <= roomAbove => 'chilled'; T <= chilledAbove => 'frozen'. */
    readonly chilledAbove: number;
    /** [F room 1.0 / chilled T 0.25 / frozen 0]. */
    readonly bandMultiplier: Readonly<Record<SpoilageBand, number>>;
    /** [F outdoor 1.5 / roofed 1.0 / shelter 1.0]. */
    readonly exposureMultiplier: Readonly<Record<FoodExposure, number>>;
    /** [F 'room'] the shelter storage always spoils at this band (상온). */
    readonly shelterBand: SpoilageBand;
  };
  readonly recipes: Readonly<Record<RecipeId, RecipeSpec>>;
  readonly stoves: Readonly<Partial<Record<BuildingKindId, StoveSpec>>>;
  readonly cooking: {
    /** [T 0.2] failure chance of one cook at a dirty stove (food stream, one draw per dirty completion). */
    readonly dirtyFailChance: number;
    /** [F soil] terrains that are dirty unless a floor structure covers them. */
    readonly dirtyTerrains: readonly TerrainId[];
    /** [T 99] max bill target (doX / doUntilX). */
    readonly maxTarget: number;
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

/** FOOD-11/12 result of one game hour of a crop. */
export interface CropHourResult {
  /** The advanced crop, or null when frost reached 1 (the crop died). */
  readonly crop: CropState | null;
  readonly died: boolean;
}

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

/** FOOD-36 result of the hygiene roll at a cook's completion. */
export interface CookRollResult {
  readonly failed: boolean;
  /** Same state when no draw was made (clean stove). */
  readonly rng: RngState;
}

// ---------------------------------------------------------------------------
// Public API contract (implemented under ./, re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface FoodApi {
  /**
   * FOOD-11 growth factor at temperature t: 1 when growTemp.min <= t <= growTemp.max; coldGrowthMultiplier when
   * frostBelow <= t < growTemp.min; 0 otherwise (too hot or freezing).
   */
  cropGrowthFactor(crop: GrowingCropId, tempC: number, config: FoodConfig): number;

  /**
   * FOOD-11/12 one game hour: growth = min(1, growth + factor / (growDays × 24)); frost = t < frostBelow ?
   * frost + 1 / frostHoursToKill : max(0, frost - 1 / frostRecoveryHours). frost >= 1 => { crop: null, died: true }.
   */
  advanceCropHour(state: CropState, tempC: number, config: FoodConfig): CropHourResult;

  /** FOOD-13 floor(baseYield × yieldMultiplier × (1 - frost)) (>= 0). */
  getHarvestYield(state: CropState, config: FoodConfig): number;

  /** FOOD-14 sowWorkTicks × laborMultiplier. */
  getSowWork(crop: GrowingCropId, config: FoodConfig): number;

  /** FOOD-14 harvestWorkTicks × laborMultiplier. */
  getHarvestWork(crop: GrowingCropId, config: FoodConfig): number;

  /** FOOD-20 the bush at `tile` is ready iff it has no regrow entry or `tick >= regrowByTile[tile]`. */
  isBerryReady(regrowByTile: Readonly<Record<string, number>>, tile: number, tick: number): boolean;

  /** FOOD-40 band of temperature t (°C). */
  spoilageBand(tempC: number, config: FoodConfig): SpoilageBand;

  /**
   * FOOD-40/41 freshness lost per game hour: 0 for a non-perishable kind; otherwise
   * (1 / shelfLifeHours[group]) × bandMultiplier[band] × exposureMultiplier[exposure] where band = shelterBand for
   * 'shelter' (temperature ignored) and spoilageBand(tempC) otherwise.
   */
  spoilagePerHour(kind: ItemKindId, tempC: number, exposure: FoodExposure, config: FoodRuntimeConfig): number;

  /**
   * FOOD-32 bill wants another product: doX => done < target; doUntilX => productStock < target; forever => true.
   */
  isBillActive(bill: Bill, productStock: number): boolean;

  /**
   * FOOD-32 bill validation: the recipe is one of the stove's recipes; doX / doUntilX need an integer target in
   * [1, cooking.maxTarget]; forever needs target 0. Unknown stove kind => false.
   */
  isValidBill(stoveKind: BuildingKindId, recipe: RecipeId, mode: BillMode, target: number, config: FoodConfig): boolean;

  /**
   * FOOD-33 picks the ingredients of one cook from `candidates`, or null when they are not enough.
   * Allowed candidates: kind ∈ recipe.ingredients.allowed and amount >= 1. Preference: lowest freshness first
   * (null after numbers), then smallest distance, then smallest index. Not distinct: take from the preferred
   * candidates in that order until `count` units. Distinct: walk the same order and take 1 unit from the first
   * candidate of each kind not yet taken until `count` kinds. Picks are returned in pick order.
   */
  chooseIngredients(recipe: RecipeId, candidates: readonly IngredientCandidate[], config: FoodConfig): readonly IngredientPick[] | null;

  /**
   * FOOD-35 hygiene of a completed stove: the checked tiles are every tile of the indoor room holding the stove's
   * anchor tile (map.roomIdByTile >= 0 and that room is indoor), otherwise the stove's footprint. Dirty iff a checked
   * tile has a terrain in cooking.dirtyTerrains and no floor structure (map.structures.floor[i] === null).
   */
  getStoveHygiene(map: MapState, building: BuildingInstance, config: FoodConfig, build: BuildConfig): StoveHygiene;

  /**
   * FOOD-36 completion roll: 'normal' => { failed: false, rng } (no draw); 'dirty' => one nextChance(rng,
   * cooking.dirtyFailChance) draw on the food stream.
   */
  rollCookingFailure(hygiene: StoveHygiene, rng: RngState, config: FoodConfig): CookRollResult;
}
