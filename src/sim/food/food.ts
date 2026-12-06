/**
 * FOOD (W2-2) pure implementation: crops, foraging, cooking bills / ingredients, stove hygiene and spoilage.
 *
 * Every function is pure (inputs are never mutated) and deterministic. All balance values are read from the
 * `FoodConfig` / `FoodRuntimeConfig` / `BuildConfig` arguments; the only random draw is the dirty-stove failure roll
 * on the injected `food` stream (ARCH-05). Crops / recipes / stoves are registry entries, never hardcoded ids
 * (ARCH-18).
 */

import { getBuildingFootprint, toTilePos } from '../map';
import type { ItemKindId } from '../items/types';
import type { BuildConfig, BuildingInstance, BuildingKindId, MapState } from '../map/types';
import { nextChance } from '../rng';
import type { RngState } from '../rng/types';
import type {
  Bill,
  BillMode,
  CookRollResult,
  CropHourResult,
  CropState,
  FoodApi,
  FoodConfig,
  FoodExposure,
  FoodRuntimeConfig,
  GrowingCropId,
  IngredientCandidate,
  IngredientPick,
  RecipeId,
  SpoilageBand,
  StoveHygiene,
} from './types';

/** W2-4.5 ⑥: write `value` as `boundary` exactly when within ε (IEEE 754 residue), else leave it unchanged. */
function snapToBound(value: number, boundary: number, eps: number): number {
  return Math.abs(value - boundary) <= eps ? boundary : value;
}

/** FOOD-11 growth factor at a given temperature. */
export function cropGrowthFactor(crop: GrowingCropId, tempC: number, config: FoodConfig): number {
  const spec = config.crops[crop];
  if (tempC > spec.growTemp.max) return 0;
  if (tempC >= spec.growTemp.min) return 1;
  if (tempC >= spec.frostBelow) return spec.coldGrowthMultiplier;
  return 0;
}

/** FOOD-11/12 one game hour of growth and frost accrual / recovery. */
export function advanceCropHour(state: CropState, tempC: number, config: FoodConfig): CropHourResult {
  const spec = config.crops[state.crop];
  const factor = cropGrowthFactor(state.crop, tempC, config);
  const growth = snapToBound(
    Math.min(1, state.growth + factor / (spec.growDays * 24)),
    1,
    config.boundarySnapEpsilon,
  );
  const freezing = tempC < spec.frostBelow;
  const frost = freezing
    ? state.frost + 1 / spec.frostHoursToKill
    : Math.max(0, state.frost - 1 / spec.frostRecoveryHours);

  if (frost >= 1) return { crop: null, died: true };
  return { crop: { crop: state.crop, growth, frost }, died: false };
}

/** FOOD-13 harvest amount from the mature crop. */
export function getHarvestYield(state: CropState, config: FoodConfig): number {
  const spec = config.crops[state.crop];
  return Math.max(0, Math.floor(config.farming.baseYield * spec.yieldMultiplier * (1 - state.frost)));
}

/** FOOD-14 sow work = base × L. */
export function getSowWork(crop: GrowingCropId, config: FoodConfig): number {
  return config.farming.sowWorkTicks * config.crops[crop].laborMultiplier;
}

/** FOOD-14 harvest work = base × L. */
export function getHarvestWork(crop: GrowingCropId, config: FoodConfig): number {
  return config.farming.harvestWorkTicks * config.crops[crop].laborMultiplier;
}

/** FOOD-20 a bush is ready when it has no regrow entry or its tick has come. */
export function isBerryReady(regrowByTile: Readonly<Record<string, number>>, tile: number, tick: number): boolean {
  const regrowAt = regrowByTile[String(tile)];
  return regrowAt === undefined || tick >= regrowAt;
}

/** FOOD-40 temperature band of `tempC`. */
export function spoilageBand(tempC: number, config: FoodConfig): SpoilageBand {
  const { roomAbove, chilledAbove } = config.spoilage;
  if (tempC > roomAbove) return 'room';
  if (tempC > chilledAbove) return 'chilled';
  return 'frozen';
}

/** FOOD-40/41 freshness lost per game hour. */
export function spoilagePerHour(
  kind: ItemKindId,
  tempC: number,
  exposure: FoodExposure,
  config: FoodRuntimeConfig,
): number {
  const { spoilage } = config.food;
  const group = config.item.items[kind].spoilageGroup;
  const shelfLife = spoilage.shelfLifeHours[group];
  if (shelfLife === null) return 0;

  const band = exposure === 'shelter' ? spoilage.shelterBand : spoilageBand(tempC, config.food);
  return (1 / shelfLife) * spoilage.bandMultiplier[band] * spoilage.exposureMultiplier[exposure];
}

/** FOOD-32 whether a bill still wants another product. */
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

/** FOOD-32 bill validation against the stove's recipe list and target bounds. */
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

/** Freshness order: numbers ascending, nulls after every number (FOOD-33). */
function compareFreshness(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

/** FOOD-33 picks the ingredients of one cook, or null when the candidates are not enough. */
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

/** FOOD-35 checked tiles: the whole indoor room of the stove, else its footprint. */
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

/** FOOD-36 one failure roll at a cook's completion (only a dirty stove draws). */
export function rollCookingFailure(hygiene: StoveHygiene, rng: RngState, config: FoodConfig): CookRollResult {
  if (hygiene !== 'dirty') return { failed: false, rng };
  const draw = nextChance(rng, config.cooking.dirtyFailChance);
  return { failed: draw.value, rng: draw.rng };
}

const _api: FoodApi = {
  cropGrowthFactor,
  advanceCropHour,
  getHarvestYield,
  getSowWork,
  getHarvestWork,
  isBerryReady,
  spoilageBand,
  spoilagePerHour,
  isBillActive,
  isValidBill,
  chooseIngredients,
  getStoveHygiene,
  rollCookingFailure,
};
void _api;
