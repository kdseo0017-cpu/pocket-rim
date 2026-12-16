/**
 * FOOD pure implementation. Overhaul R3 (FOOD-50~56) contract — R3 1B: the new functions are MINIMAL COMPILE STUBS
 * (fixed defaults that keep the world compiling); the R3 stage 2 implements them against the RED tests in food.test.ts.
 * The Legacy functions (bills / hygiene / failure roll) stay only for their stage-2-deleted callers.
 *
 * Every function is pure (inputs are never mutated) and deterministic. All balance values are read from the config
 * arguments (ARCH-18: crops / recipes / stoves are registry entries, never hardcoded ids).
 */

import { getBuildingFootprint, toTilePos } from '../map';
import type { ItemKindId } from '../items/types';
import type { BuildConfig, BuildingInstance, BuildingKindId, MapState } from '../map/types';
import { nextChance } from '../rng';
import type { RngState } from '../rng/types';
import type { WeatherKind } from '../temp/types';
import type {
  Bill,
  BillMode,
  CookRollResult,
  CropCondition,
  CropState,
  FoodApi,
  FoodConfig,
  FoodLegacyApi,
  FoodRuntimeConfig,
  GrowingCropId,
  IngredientCandidate,
  IngredientPick,
  MealPickInput,
  RecipeId,
  StoveHygiene,
} from './types';

/** FOOD-50 STUB (R3 stage 2). */
export function cropCondition(_weather: WeatherKind, _tilePowered: boolean | null, _config: FoodConfig): CropCondition {
  return 'normal';
}

/** FOOD-50 STUB (R3 stage 2). */
export function cropGrowthFactor(_crop: GrowingCropId, _condition: CropCondition, _config: FoodConfig): number {
  return 0;
}

/** FOOD-50 STUB (R3 stage 2): no growth. */
export function advanceCropHour(state: CropState, _condition: CropCondition, _config: FoodConfig): CropState {
  return state;
}

/** FOOD-50 STUB (R3 stage 2). */
export function getHarvestYield(_crop: GrowingCropId, _config: FoodConfig): number {
  return 0;
}

/** FOOD-51 sow work (every crop). */
export function getSowWork(_crop: GrowingCropId, config: FoodConfig): number {
  return config.farming.sowWorkTicks;
}

/** FOOD-51 harvest work (every crop). */
export function getHarvestWork(_crop: GrowingCropId, config: FoodConfig): number {
  return config.farming.harvestWorkTicks;
}

/** FOOD-20 a bush is ready when it has no regrow entry or its tick has come. */
export function isBerryReady(regrowByTile: Readonly<Record<string, number>>, tile: number, tick: number): boolean {
  const regrowAt = regrowByTile[String(tile)];
  return regrowAt === undefined || tick >= regrowAt;
}

/** FOOD-53 STUB (R3 stage 2): no spoilage. */
export function spoilagePerHour(_kind: ItemKindId, _cooled: boolean, _config: FoodRuntimeConfig): number {
  return 0;
}

/** Freshness order: numbers ascending, nulls after every number (FOOD-33). */
function compareFreshness(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

/** FOOD-33 picks the ingredients of one cook (R3 stage 2 adds the `required` kinds — pre-R3 body below). */
export function chooseIngredients(
  recipe: RecipeId,
  candidates: readonly IngredientCandidate[],
  config: FoodConfig,
): readonly IngredientPick[] | null {
  const spec = config.recipes[recipe];
  const { count, distinctKinds, allowed } = spec.ingredients;

  const ranked = candidates
    .map((candidate, index) => ({ candidate, index }))
    .filter(({ candidate }) => allowed.some((kind) => kind === candidate.kind) && candidate.amount >= 1)
    .sort(
      (a, b) =>
        compareFreshness(a.candidate.freshness, b.candidate.freshness) ||
        a.candidate.distance - b.candidate.distance ||
        a.index - b.index,
    );

  const picks: IngredientPick[] = [];

  if (distinctKinds) {
    const takenKinds = new Set<ItemKindId>();
    for (const { candidate, index } of ranked) {
      if (picks.length >= count) break;
      if (takenKinds.has(candidate.kind)) continue;
      takenKinds.add(candidate.kind);
      picks.push({ index, amount: 1 });
    }
    return picks.length === count ? picks : null;
  }

  let remaining = count;
  for (const { candidate, index } of ranked) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, candidate.amount);
    picks.push({ index, amount: take });
    remaining -= take;
  }
  return remaining === 0 ? picks : null;
}

/** FOOD-56 STUB (R3 stage 2): never assigns. */
export function chooseMealToCook(_input: MealPickInput, _config: FoodConfig): RecipeId | null {
  return null;
}

/** FOOD-56 STUB (R3 stage 2). */
export function isValidMealTarget(_target: number, _config: FoodConfig): boolean {
  return false;
}

/** FOOD-55 STUB (R3 stage 2). */
export function cookWorkMultiplier(_kitchen: boolean, _config: FoodConfig): number {
  return 1;
}

// ---------------------------------------------------------------------------
// Legacy — deleted by R3 stage 2 with their callers.
// ---------------------------------------------------------------------------

/** @deprecated FOOD-32. */
export function isBillActive(bill: Bill, productStock: number): boolean {
  switch (bill.mode) {
    case 'doX':
      return bill.done < bill.target;
    case 'doUntilX':
      return productStock < bill.target;
    case 'forever':
      return true;
  }
}

/** @deprecated FOOD-32. */
export function isValidBill(
  stoveKind: BuildingKindId,
  recipe: RecipeId,
  mode: BillMode,
  target: number,
  config: FoodConfig,
): boolean {
  const stove = config.stoves[stoveKind];
  if (stove === undefined || !stove.recipes.includes(recipe)) return false;
  if (mode === 'forever') return target === 0;
  return Number.isInteger(target) && target >= 1 && target <= config.cooking.maxTarget;
}

/** @deprecated FOOD-35 checked tiles: the whole indoor room of the stove, else its footprint. */
export function getStoveHygiene(
  map: MapState,
  building: BuildingInstance,
  config: FoodConfig,
  build: BuildConfig,
): StoveHygiene {
  const anchor = building.anchorTile;
  const roomId = map.roomIdByTile[anchor] ?? -1;
  const room = roomId >= 0 ? map.rooms.find((candidate) => candidate.id === roomId) : undefined;

  let checkedTiles: readonly number[];
  if (room !== undefined && room.indoor) {
    const tiles: number[] = [];
    for (let tile = 0; tile < map.roomIdByTile.length; tile++) {
      if (map.roomIdByTile[tile] === roomId) tiles.push(tile);
    }
    checkedTiles = tiles;
  } else {
    checkedTiles = getBuildingFootprint(map, building.kind, toTilePos(map.width, anchor), building.rotation, build) ?? [];
  }

  for (const tile of checkedTiles) {
    const terrain = map.terrain[tile];
    const hasFloor = (map.structures.floor[tile] ?? null) !== null;
    if (terrain !== undefined && config.cooking.dirtyTerrains.includes(terrain) && !hasFloor) return 'dirty';
  }
  return 'normal';
}

/** @deprecated FOOD-36 one failure roll at a cook's completion (only a dirty stove draws). */
export function rollCookingFailure(hygiene: StoveHygiene, rng: RngState, config: FoodConfig): CookRollResult {
  if (hygiene !== 'dirty') return { failed: false, rng };
  const draw = nextChance(rng, config.cooking.dirtyFailChance);
  return { failed: draw.value, rng: draw.rng };
}

const _api: FoodApi = {
  cropCondition,
  cropGrowthFactor,
  advanceCropHour,
  getHarvestYield,
  getSowWork,
  getHarvestWork,
  isBerryReady,
  spoilagePerHour,
  chooseIngredients,
  chooseMealToCook,
  isValidMealTarget,
  cookWorkMultiplier,
};
const _legacy: FoodLegacyApi = { isBillActive, isValidBill, getStoveHygiene, rollCookingFailure };
void _api;
void _legacy;
