/**
 * FOOD pure implementation. Overhaul R3 (FOOD-50~56): crop condition / growth, binary spoilage, 4 recipes with
 * required kinds, the colony-wide 4-row meal target and the kitchen speed bonus.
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
import { RECIPE_IDS } from './types';

/** FOOD-50 unpowered tile-power consumer beats a weather anomaly; else normal. */
export function cropCondition(weather: WeatherKind, tilePowered: boolean | null, config: FoodConfig): CropCondition {
  if (tilePowered === false) return 'unpowered';
  if (config.farming.anomalyWeathers.includes(weather)) return 'weatherAnomaly';
  return 'normal';
}

/** FOOD-50 growth factor table lookup (ARCH-18). */
export function cropGrowthFactor(crop: GrowingCropId, condition: CropCondition, config: FoodConfig): number {
  return config.crops[crop].factorByCondition[condition];
}

/** FOOD-50 one game hour of growth: clamp to [0, 1] with the boundary snap; same object when unchanged. */
export function advanceCropHour(state: CropState, condition: CropCondition, config: FoodConfig): CropState {
  const spec = config.crops[state.crop];
  const factor = spec.factorByCondition[condition];
  if (factor === 0) return state;
  const eps = config.boundarySnapEpsilon;
  let growth = state.growth + factor / (spec.growDays * 24);
  if (growth >= 1 - eps) growth = 1;
  else if (growth <= eps) growth = 0;
  if (growth === state.growth) return state;
  return { crop: state.crop, growth };
}

/** FOOD-50 units dropped by one harvest. */
export function getHarvestYield(crop: GrowingCropId, config: FoodConfig): number {
  return config.crops[crop].harvestYield;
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

/** FOOD-53 binary spoilage: 0 when cooled or non-perishable, else 1 / shelf life. */
export function spoilagePerHour(kind: ItemKindId, cooled: boolean, config: FoodRuntimeConfig): number {
  if (cooled) return 0;
  const shelfLife = config.food.spoilage.shelfLifeHours[config.item.items[kind].spoilageGroup];
  if (shelfLife === null) return 0;
  return 1 / shelfLife;
}

/** Freshness order: numbers ascending, nulls after every number (FOOD-33). */
function compareFreshness(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

/** FOOD-33 / FOOD-54 picks the ingredients of one cook: `required` kinds first, then the preference order. */
export function chooseIngredients(
  recipe: RecipeId,
  candidates: readonly IngredientCandidate[],
  config: FoodConfig,
): readonly IngredientPick[] | null {
  const spec = config.recipes[recipe];
  const { count, distinctKinds, allowed, required } = spec.ingredients;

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
  const takenKinds = new Set<ItemKindId>();
  const takenByIndex = new Map<number, number>();
  for (const kind of required) {
    const found = ranked.find(({ candidate }) => candidate.kind === kind);
    if (found === undefined) return null;
    picks.push({ index: found.index, amount: 1 });
    takenKinds.add(kind);
    takenByIndex.set(found.index, (takenByIndex.get(found.index) ?? 0) + 1);
  }

  if (distinctKinds) {
    for (const { candidate, index } of ranked) {
      if (picks.length >= count) break;
      if (takenKinds.has(candidate.kind)) continue;
      takenKinds.add(candidate.kind);
      picks.push({ index, amount: 1 });
    }
    return picks.length === count ? picks : null;
  }

  let remaining = count - picks.length;
  for (const { candidate, index } of ranked) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, candidate.amount - (takenByIndex.get(index) ?? 0));
    if (take <= 0) continue;
    picks.push({ index, amount: take });
    remaining -= take;
  }
  return remaining === 0 ? picks : null;
}

/** FOOD-56 (DAG invariant ③) first row in RECIPE_IDS order still short of its target that this stove can cook. */
export function chooseMealToCook(input: MealPickInput, config: FoodConfig): RecipeId | null {
  for (const recipe of RECIPE_IDS) {
    if (input.stock[recipe] + input.inProgress[recipe] >= input.targets[recipe]) continue;
    if (!input.ingredientsReady[recipe]) continue;
    if (config.recipes[recipe].requiresKitchen && !input.kitchen) continue;
    return recipe;
  }
  return null;
}

/** FOOD-56 integer in [0, maxTarget]. */
export function isValidMealTarget(target: number, config: FoodConfig): boolean {
  return Number.isInteger(target) && target >= 0 && target <= config.cooking.maxTarget;
}

/** FOOD-55 kitchen work speed multiplier. */
export function cookWorkMultiplier(kitchen: boolean, config: FoodConfig): number {
  return kitchen ? 1 + config.cooking.kitchenSpeedBonus : 1;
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
