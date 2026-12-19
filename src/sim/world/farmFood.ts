/**
 * Overhaul R3 (foodLogistics.md FOOD-50~56, WLD-194): the world side of crop tiles, foraging, cooking and binary
 * spoilage.
 *
 * Pure: inputs are never mutated and every value comes from the injected config (ARCH-03). Candidate generation is a
 * descriptor list — the job state transitions (reservations, paths, work) live in `./jobs` / `./actions`. Supply
 * sources / availability reuse `./supply` (WLD-100, no duplicate implementation). Logic reads `StructureSpec.crop` and
 * the stove registry, never ids (ARCH-18).
 */

import { advanceCropHour, chooseIngredients, chooseMealToCook, cookWorkMultiplier, cropCondition, spoilagePerHour } from '../food';
import type { CropState, IngredientCandidate, RecipeId } from '../food';
import { RECIPE_IDS } from '../food/types';
import { ITEM_KIND_IDS } from '../items/types';
import type { FoodItemId, ItemKindId } from '../items/types';
import { getAccessTiles, getBuildingFootprint, toTilePos } from '../map';
import type { BuildingId, BuildingInstance, GrowingCropId, TileIndex } from '../map/types';
import { readPowerSlots } from '../power';
import { getWeatherKind } from '../temp';
import { cancelJob } from './jobPrimitives';
import { isTileCooled } from './shelfIndex';
import { getSupplyClaims, listSupplySources, tileDistance } from './supply';
import type {
  CookIngredient,
  GroundItem,
  Job,
  SimConfig,
  SimEventDraft,
  SupplyClaims,
  SupplySource,
  TargetKey,
  WorkPriorities,
  WorkTypeId,
  WorldState,
} from './types';

// ---------------------------------------------------------------------------
// FOOD-51 / FOOD-56 job candidate generation
// ---------------------------------------------------------------------------

/** One sow / harvestCrop / cook candidate before `jobs.ts` folds it into a job (FOOD-51, FOOD-56). */
export interface FarmWorkCandidate {
  readonly kind: 'sow' | 'harvestCrop' | 'cook';
  readonly workType: WorkTypeId;
  readonly priority: number;
  readonly target: TileIndex;
  readonly reservationKey: TargetKey;
  readonly distance: number;
  /** sow: the tile's `StructureSpec.crop`. */
  readonly crop: GrowingCropId | null;
  /** cook: stove building, recipe and resolved ingredient list. */
  readonly buildingId: BuildingId | null;
  readonly recipe: RecipeId | null;
  readonly ingredients: readonly CookIngredient[] | null;
}

function farmCandidate(
  kind: FarmWorkCandidate['kind'],
  workType: WorkTypeId,
  priority: number,
  target: TileIndex,
  reservationKey: TargetKey,
  distance: number,
  patch: Partial<FarmWorkCandidate> = {},
): FarmWorkCandidate {
  return { kind, workType, priority, target, reservationKey, distance, crop: null, buildingId: null, recipe: null, ingredients: null, ...patch };
}

/**
 * FOOD-56 stock of a meal = hatch storage + every ground stack (racks included) + stacks being carried between them
 * (haul / unload — interpretation R3: a stack in transit is still stock, so a haul never triggers an extra cook).
 */
export function mealStock(world: WorldState, kind: ItemKindId): number {
  let total = world.storage[kind] ?? 0;
  for (const item of Object.values(world.items)) {
    if (item === undefined || item.itemKind !== kind) continue;
    total += item.amount;
  }
  for (const id of world.colonistIds) {
    const carry = world.carryById[id] ?? null;
    if (carry !== null && carry.itemKind === kind) total += carry.amount;
  }
  return total;
}

/** FOOD-56 number of current cook jobs (any stage) of `recipe` — derived from the job table, never saved. */
export function inProgressCookCount(world: WorldState, recipe: RecipeId): number {
  let count = 0;
  for (const id of world.colonistIds) {
    const job = world.jobById[id] ?? null;
    if (job !== null && job.kind === 'cook' && job.recipe === recipe) count++;
  }
  return count;
}

/** FOOD-55 the stove's anchor tile is in a room whose functional role is `kitchen` (R2 cache). */
export function isKitchenStove(world: WorldState, building: BuildingInstance): boolean {
  const roomId = world.map.roomIdByTile[building.anchorTile] ?? -1;
  return roomId >= 0 && world.functionalRooms[roomId]?.role === 'kitchen';
}

/**
 * FOOD-33: resolve a recipe's ingredient picks to supply sources. Candidates are listed kind by kind in the recipe's
 * allowed order (hatch, then ground stacks `seq` order) so the chooseIngredients index tiebreak follows that order.
 */
function chooseCookIngredients(
  world: WorldState,
  colonistTile: TileIndex,
  recipe: RecipeId,
  claims: SupplyClaims,
  accept: (source: SupplySource, tile: TileIndex) => boolean,
  config: SimConfig,
): readonly CookIngredient[] | null {
  const spec = config.food.recipes[recipe];
  const candidates: IngredientCandidate[] = [];
  const sources: { readonly source: SupplySource; readonly itemKind: FoodItemId }[] = [];

  for (const kind of spec.ingredients.allowed) {
    for (const choice of listSupplySources(world, kind, claims, accept)) {
      const freshness =
        choice.source.kind === 'storage'
          ? (world.storageFreshness[kind] ?? null)
          : (choice.item?.freshness ?? null);
      candidates.push({
        kind,
        freshness,
        amount: choice.available,
        distance: tileDistance(world.map.width, colonistTile, choice.tile),
      });
      sources.push({ source: choice.source, itemKind: kind });
    }
  }

  const picks = chooseIngredients(recipe, candidates, config.food);
  if (picks === null) return null;

  const ingredients: CookIngredient[] = [];
  for (const pick of picks) {
    const from = sources[pick.index];
    if (from === undefined) return null;
    ingredients.push({ source: from.source, itemKind: from.itemKind, amount: pick.amount, freshness: null });
  }
  return ingredients;
}

/**
 * FOOD-51: sow (empty crop tile) / harvestCrop (growth >= 1) candidates on every `crop` structure tile; FOOD-56: one cook
 * candidate per stove (a `food.stoves` kind, enabled, powered, not broken, free) with the recipe chooseMealToCook gives
 * (4-row target in fixed order, stock + in progress < target, ingredients ready, luxury only in a kitchen).
 */
export function collectFarmCandidates(
  world: WorldState,
  region: number,
  priorities: WorkPriorities,
  colonistTile: TileIndex,
  config: SimConfig,
): FarmWorkCandidate[] {
  const out: FarmWorkCandidate[] = [];
  const width = world.map.width;

  const growing = config.work.growing;
  const growingPriority = priorities[growing.workType];
  if (growingPriority > 0) {
    const building = world.map.structures.building;
    for (let tile = 0; tile < building.length; tile++) {
      const kind = building[tile] ?? null;
      if (kind === null) continue;
      const crop = config.build.structures[kind].crop;
      if (crop === undefined) continue;
      const reservationKey = 'crop:' + tile;
      if (world.reservations[reservationKey] !== undefined) continue;
      if (world.nav.regionByTile[tile] !== region) continue;
      const state = world.cropsByTile[String(tile)];
      const distance = tileDistance(width, colonistTile, tile);
      if (state === undefined) {
        out.push(farmCandidate('sow', growing.workType, growingPriority, tile, reservationKey, distance, { crop }));
      } else if (state.growth >= 1) {
        out.push(farmCandidate('harvestCrop', growing.workType, growingPriority, tile, reservationKey, distance));
      }
    }
  }

  const cooking = config.work.cooking;
  const cookingPriority = priorities[cooking.workType];
  if (cookingPriority > 0) {
    const claims = getSupplyClaims(world, config);
    const buildings = Object.values(world.map.buildingsById).sort((a, b) => a.id - b.id);
    const accept = (_source: SupplySource, tile: TileIndex): boolean => world.nav.regionByTile[tile] === region;
    let stock: Record<RecipeId, number> | null = null;
    let inProgress: Record<RecipeId, number> | null = null;
    const ingredientsByRecipe = new Map<RecipeId, readonly CookIngredient[] | null>();
    const ingredientsOf = (recipe: RecipeId): readonly CookIngredient[] | null => {
      if (!ingredientsByRecipe.has(recipe)) {
        ingredientsByRecipe.set(recipe, chooseCookIngredients(world, colonistTile, recipe, claims, accept, config));
      }
      return ingredientsByRecipe.get(recipe) ?? null;
    };

    for (const building of buildings) {
      const stove = config.food.stoves[building.kind];
      if (stove === undefined) continue;
      const slots = readPowerSlots(building, config.power);
      if (!building.enabled || !slots.powered || slots.broken) continue;

      const reservationKey = 'stove:' + building.id;
      if (world.reservations[reservationKey] !== undefined) continue;

      const footprint = getBuildingFootprint(
        world.map,
        building.kind,
        toTilePos(width, building.anchorTile),
        building.rotation,
        config.build,
      );
      if (footprint === null) continue;
      const goals = getAccessTiles(world.map, footprint, config.map, config.build);
      if (!goals.some((goal) => world.nav.regionByTile[goal] === region)) continue;

      stock ??= Object.fromEntries(RECIPE_IDS.map((r) => [r, mealStock(world, config.food.recipes[r].product)])) as Record<RecipeId, number>;
      inProgress ??= Object.fromEntries(RECIPE_IDS.map((r) => [r, inProgressCookCount(world, r)])) as Record<RecipeId, number>;
      const ready = Object.fromEntries(
        RECIPE_IDS.map((r) => [r, stove.recipes.includes(r) && stock![r] + inProgress![r] < world.mealTargets[r] && ingredientsOf(r) !== null]),
      ) as Record<RecipeId, boolean>;
      const recipe = chooseMealToCook(
        { targets: world.mealTargets, stock, inProgress, kitchen: isKitchenStove(world, building), ingredientsReady: ready },
        config.food,
      );
      if (recipe === null) continue;
      const ingredients = ingredientsOf(recipe);
      if (ingredients === null) continue;
      out.push(
        farmCandidate('cook', cooking.workType, cookingPriority, building.anchorTile, reservationKey, tileDistance(width, colonistTile, building.anchorTile), {
          buildingId: building.id,
          recipe,
          ingredients,
        }),
      );
    }
  }

  return out;
}

/** FOOD-55 work multiplier of a cook at this stove (1 + kitchen bonus in a kitchen). */
export function cookSpeedMultiplier(world: WorldState, buildingId: BuildingId, config: SimConfig): number {
  const building = world.map.buildingsById[buildingId];
  return cookWorkMultiplier(building !== undefined && isKitchenStove(world, building), config.food);
}

// ---------------------------------------------------------------------------
// WLD-112 hourly food bucket
// ---------------------------------------------------------------------------

/** FOOD-42 `where` of a spoiled stack. */
type SpoilWhere = 'ground' | 'storage';

interface SpoiledStack {
  readonly itemKind: ItemKindId;
  readonly amount: number;
  readonly where: SpoilWhere;
  readonly x: number;
  readonly y: number;
}

/** Cancel every job whose target/supply no longer exists (WLD-51). */
function cancelJobsWhere(world: WorldState, shouldCancel: (job: Job) => boolean): WorldState {
  let result = world;
  for (const colonistId of world.colonistIds) {
    const job = result.jobById[colonistId] ?? null;
    if (job === null) continue;
    if (shouldCancel(job)) result = cancelJob(result, colonistId);
  }
  return result;
}

function jobTakesGroundItem(job: Job, itemId: string): boolean {
  switch (job.kind) {
    case 'haul':
      return job.stage === 'toItem' && job.itemId === itemId;
    case 'deliver':
      return job.stage === 'toStorage' && job.source.kind === 'item' && job.source.itemId === itemId;
    case 'refuel':
      return job.stage === 'toStorage' && job.source.kind === 'item' && job.source.itemId === itemId;
    case 'eat':
      return job.stage === 'travel' && job.source.kind === 'item' && job.source.itemId === itemId;
    case 'cook':
      for (let i = job.fetched; i < job.ingredients.length; i++) {
        const ingredient = job.ingredients[i];
        if (ingredient !== undefined && ingredient.source.kind === 'item' && ingredient.source.itemId === itemId) {
          return true;
        }
      }
      return false;
    default:
      return false;
  }
}

function jobTakesStorageKind(job: Job, kind: ItemKindId): boolean {
  switch (job.kind) {
    case 'eat':
      return job.stage === 'travel' && job.source.kind === 'storage' && job.itemKind === kind;
    case 'unload':
      return job.stage === 'toStorage' && job.itemKind === kind;
    case 'cook':
      for (let i = job.fetched; i < job.ingredients.length; i++) {
        const ingredient = job.ingredients[i];
        if (ingredient !== undefined && ingredient.source.kind === 'storage' && ingredient.itemKind === kind) {
          return true;
        }
      }
      return false;
    default:
      return false;
  }
}

/** FOOD-53 (W2-4.5 ⑥): a decrement landing within `epsilon` of 0 snaps to 0 so it spoils on this bucket. */
function snapFreshness(freshness: number, epsilon: number): number {
  return Math.abs(freshness - 0) <= epsilon ? 0 : freshness;
}

/**
 * WLD-194 (WLD-17 `food` bucket): ① crops in tile order (`advanceCropHour` with `cropCondition` — weather, and for a
 * tile-power consumer its PWR-60 power state; never dies) ② drop passed `berryRegrowByTile` entries ③ binary spoilage
 * (FOOD-53) — ground stacks (`seq` order, cooled on a freezer rack with cold hold > 0), then hatch storage
 * (`ITEM_KIND_IDS` order, never cooled). Carried stacks and fetched cook ingredients never spoil. Freshness <= 0 removes
 * the stack / storage amount, emits `foodSpoiled` and cancels the jobs that targeted it.
 */
export function runFoodBucket(
  world: WorldState,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  let result = world;
  const rt = { food: config.food, item: config.item };

  // ① crops (tile order).
  const cropTiles = Object.keys(world.cropsByTile)
    .map((key) => Number(key))
    .filter((tile) => Number.isInteger(tile))
    .sort((a, b) => a - b);
  if (cropTiles.length > 0) {
    const weather = getWeatherKind(world.climate.weather, tick);
    let cropsByTile: Record<string, CropState> | null = null;
    for (const tile of cropTiles) {
      const crop = world.cropsByTile[String(tile)];
      if (crop === undefined) continue;
      const kind = world.map.structures.building[tile] ?? null;
      const tilePower = kind === null ? undefined : config.build.structures[kind].tilePower;
      const powered = tilePower === undefined ? null : world.tileModulePower[String(tile)]?.powered === true;
      const next = advanceCropHour(crop, cropCondition(weather, powered, config.food), config.food);
      if (next === crop) continue;
      cropsByTile ??= { ...world.cropsByTile };
      cropsByTile[String(tile)] = next;
    }
    if (cropsByTile !== null) result = { ...result, cropsByTile };
  }

  // ② regrowing bushes whose tick has come.
  let regrowByTile: Record<string, number> | null = null;
  for (const key of Object.keys(result.berryRegrowByTile)) {
    const readyAt = result.berryRegrowByTile[key];
    if (readyAt === undefined || tick < readyAt) continue;
    regrowByTile ??= { ...result.berryRegrowByTile };
    delete regrowByTile[key];
  }
  if (regrowByTile !== null) result = { ...result, berryRegrowByTile: regrowByTile };

  // ③ spoilage — ground stacks (seq order).
  const spoiled: SpoiledStack[] = [];
  const spoiledItems: GroundItem[] = [];
  const ground = Object.values(result.items)
    .filter((item): item is GroundItem => item !== undefined && item.freshness !== null)
    .sort((a, b) => a.seq - b.seq);
  if (ground.length > 0) {
    let items: Record<string, GroundItem> | null = null;
    for (const item of ground) {
      // 개편 R7 WLD-273: a crate stack spoils at room rate (1×) even on a freezer tile (R7 독립 검수 B3).
      const loss = spoilagePerHour(item.itemKind, item.inCrate !== true && isTileCooled(result, item.tile, config), rt);
      if (!(loss > 0)) continue;
      const freshness = snapFreshness(item.freshness! - loss, config.food.boundarySnapEpsilon);
      items ??= { ...result.items };
      if (freshness <= 0) {
        delete items[item.id];
        spoiledItems.push(item);
      } else {
        items[item.id] = { ...item, freshness };
      }
    }
    if (items !== null) result = { ...result, items };
  }
  for (const item of spoiledItems) {
    const pos = toTilePos(result.map.width, item.tile);
    spoiled.push({ itemKind: item.itemKind, amount: item.amount, where: 'ground', x: pos.x, y: pos.y });
    result = cancelJobsWhere(result, (job) => jobTakesGroundItem(job, item.id));
  }

  // ③ spoilage — hatch storage (ITEM_KIND_IDS order, never cooled).
  const storageSpoiledKinds: ItemKindId[] = [];
  {
    let storage: Record<string, number> | null = null;
    let storageFreshness: Partial<Record<ItemKindId, number>> | null = null;
    for (const kind of ITEM_KIND_IDS) {
      const count = result.storage[kind] ?? 0;
      if (count <= 0) continue;
      const old = result.storageFreshness[kind];
      if (old === undefined) continue;
      const loss = spoilagePerHour(kind, false, rt);
      if (!(loss > 0)) continue;
      const freshness = snapFreshness(old - loss, config.food.boundarySnapEpsilon);
      storageFreshness ??= { ...result.storageFreshness };
      if (freshness <= 0) {
        storage ??= { ...result.storage };
        storage[kind] = 0;
        delete storageFreshness[kind];
        storageSpoiledKinds.push(kind);
        const pos = toTilePos(result.map.width, result.map.hatchIndex);
        spoiled.push({ itemKind: kind, amount: count, where: 'storage', x: pos.x, y: pos.y });
      } else {
        storageFreshness[kind] = freshness;
      }
    }
    if (storage !== null || storageFreshness !== null) {
      result = {
        ...result,
        storage: (storage ?? result.storage) as WorldState['storage'],
        storageFreshness: storageFreshness ?? result.storageFreshness,
      };
    }
  }
  for (const kind of storageSpoiledKinds) {
    result = cancelJobsWhere(result, (job) => jobTakesStorageKind(job, kind));
  }

  for (const entry of spoiled) {
    events.push({
      tick,
      kind: 'foodSpoiled',
      causeKey: 'food',
      payload: { itemKind: entry.itemKind, amount: entry.amount, where: entry.where, x: entry.x, y: entry.y },
    });
  }

  return result;
}
