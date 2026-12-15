/**
 * W2-2 (WLD-108 / 109 / 112, FOOD-10~42): the world side of farming, foraging, cooking and spoilage.
 *
 * Pure: inputs are never mutated and every value comes from the injected config (ARCH-03). Candidate generation is a
 * descriptor list — the job state transitions (reservations, paths, work) live in `./jobs` / `./actions`. Supply
 * sources / availability reuse `./supply` (WLD-100, no duplicate implementation).
 */

import {
  advanceCropHour,
  chooseIngredients,
  getStoveHygiene,
  isBillActive,
  rollCookingFailure,
  spoilagePerHour,
} from '../food';
import type { Bill, CropState, IngredientCandidate, RecipeId, StoveHygiene } from '../food';
import { ITEM_KIND_IDS } from '../items/types';
import type { FoodItemId, ItemKindId } from '../items/types';
import { getAccessTiles, getBuildingFootprint, toIndex, toTilePos } from '../map';
import type { BuildingId, BuildingInstance, GrowingCropId, TileIndex } from '../map/types';
import { readPowerSlots } from '../power';
import type { RngState } from '../rng/types';
import { cancelJob, tileOf } from './jobPrimitives';
import { getTileFoodClimate } from './needsWorld';
import { getSupplyClaims, listSupplySources, tileDistance } from './supply';
import type {
  CarriedStack,
  ColonistId,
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
// WLD-108 / 109 job candidate generation
// ---------------------------------------------------------------------------

/** One sow / harvestCrop / cook candidate before `jobs.ts` folds it into a job (WLD-108 / 109). */
export interface FarmWorkCandidate {
  readonly kind: 'sow' | 'harvestCrop' | 'cook';
  readonly workType: WorkTypeId;
  readonly priority: number;
  readonly target: TileIndex;
  readonly reservationKey: TargetKey;
  readonly distance: number;
  /** sow: the zone crop. */
  readonly crop: GrowingCropId | null;
  /** cook: stove building, bill, recipe and resolved ingredient list. */
  readonly buildingId: BuildingId | null;
  readonly billId: number | null;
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
  return {
    kind,
    workType,
    priority,
    target,
    reservationKey,
    distance,
    crop: null,
    buildingId: null,
    billId: null,
    recipe: null,
    ingredients: null,
    ...patch,
  };
}

/** FOOD-32 `doUntilX` stock = hatch storage + every ground stack of the product kind. */
function productStock(world: WorldState, kind: ItemKindId): number {
  let total = world.storage[kind] ?? 0;
  for (const item of Object.values(world.items)) {
    if (item === undefined || item.itemKind !== kind) continue;
    total += item.amount;
  }
  return total;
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
 * WLD-108 / 109: sow / harvestCrop / cook candidates for one colonist's region (jobs.ts ranks them together with
 * the other work). Sowing needs a growing zone with a crop, an empty tile and no `crop:<tile>` reservation; a mature
 * crop (growth >= 1) needs a harvest job; a stove must be a `food.stoves` kind, enabled, powered and not broken, with
 * the list's first active bill whose ingredients `chooseIngredients` can resolve (WLD-109, FOOD-31/32/33).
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
    const zones = Object.values(world.map.zonesById).sort((a, b) => a.id - b.id);
    for (const zone of zones) {
      if (zone.kind !== 'growing' || zone.crop === null) continue;
      for (const tile of zone.tiles) {
        if (world.cropsByTile[String(tile)] !== undefined) continue;
        const reservationKey = 'crop:' + tile;
        if (world.reservations[reservationKey] !== undefined) continue;
        if (world.nav.regionByTile[tile] !== region) continue;
        out.push(
          farmCandidate('sow', growing.workType, growingPriority, tile, reservationKey, tileDistance(width, colonistTile, tile), {
            crop: zone.crop,
          }),
        );
      }
    }

    const cropTiles = Object.keys(world.cropsByTile)
      .map((key) => Number(key))
      .filter((tile) => Number.isInteger(tile))
      .sort((a, b) => a - b);
    for (const tile of cropTiles) {
      const crop = world.cropsByTile[String(tile)];
      if (crop === undefined || crop.growth < 1) continue;
      const reservationKey = 'crop:' + tile;
      if (world.reservations[reservationKey] !== undefined) continue;
      if (world.nav.regionByTile[tile] !== region) continue;
      out.push(
        farmCandidate('harvestCrop', growing.workType, growingPriority, tile, reservationKey, tileDistance(width, colonistTile, tile)),
      );
    }
  }

  const cooking = config.work.cooking;
  const cookingPriority = priorities[cooking.workType];
  if (cookingPriority > 0) {
    const claims = getSupplyClaims(world, config);
    const buildings = Object.values(world.map.buildingsById).sort((a, b) => a.id - b.id);
    const accept = (_source: SupplySource, tile: TileIndex): boolean => world.nav.regionByTile[tile] === region;

    for (const building of buildings) {
      if (config.food.stoves[building.kind] === undefined) continue;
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

      const bills: readonly Bill[] = world.billsByBuildingId[String(building.id)] ?? [];
      for (const bill of bills) {
        const spec = config.food.recipes[bill.recipe];
        if (!isBillActive(bill, productStock(world, spec.product))) continue;
        const ingredients = chooseCookIngredients(world, colonistTile, bill.recipe, claims, accept, config);
        if (ingredients === null) continue;
        out.push(
          farmCandidate(
            'cook',
            cooking.workType,
            cookingPriority,
            building.anchorTile,
            reservationKey,
            tileDistance(width, colonistTile, building.anchorTile),
            { buildingId: building.id, billId: bill.id, recipe: bill.recipe, ingredients },
          ),
        );
        break;
      }
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// WLD-109 cook completion (FOOD-35/36)
// ---------------------------------------------------------------------------

/** Result of one cook completion: the hygiene roll decides product vs failure (the ingredients are already spent). */
export interface CookCompletion {
  readonly hygiene: StoveHygiene;
  readonly failed: boolean;
  readonly product: FoodItemId;
  /** Units produced on success (recipes[recipe].productAmount). */
  readonly amount: number;
  /** The `food` stream after a dirty draw (same state for a clean stove). */
  readonly rng: RngState;
}

/** FOOD-35/36: hygiene + one failure roll for a completed cook; null when the stove is gone. */
export function resolveCook(
  world: WorldState,
  buildingId: BuildingId,
  recipe: RecipeId,
  config: SimConfig,
): CookCompletion | null {
  const building: BuildingInstance | undefined = world.map.buildingsById[buildingId];
  if (building === undefined) return null;
  const hygiene = getStoveHygiene(world.map, building, config.food, config.build);
  const roll = rollCookingFailure(hygiene, world.rng.colonist, config.food);
  const spec = config.food.recipes[recipe];
  return { hygiene, failed: roll.failed, product: spec.product, amount: spec.productAmount, rng: roll.rng };
}

// ---------------------------------------------------------------------------
// WLD-112 hourly food bucket
// ---------------------------------------------------------------------------

/** FOOD-42 `where` of a spoiled stack. */
type SpoilWhere = 'ground' | 'carried' | 'storage';

interface SpoiledStack {
  readonly itemKind: ItemKindId;
  readonly amount: number;
  readonly where: SpoilWhere;
  readonly x: number;
  readonly y: number;
}

/** Cancel every job whose target/supply no longer exists (WLD-51 / WLD-112). */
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
    case 'unload':
      return job.stage === 'toStorage' && job.itemKind === kind;
    case 'eat':
      return job.stage === 'travel' && job.source.kind === 'storage' && job.itemKind === kind;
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

function sortBySeq(items: readonly GroundItem[]): GroundItem[] {
  return [...items].sort((a, b) => a.seq - b.seq);
}

/** FOOD-40 (W2-4.5 ⑥): a decrement landing within `epsilon` of 0 snaps to 0 so it spoils on this bucket. */
function snapFreshness(freshness: number, epsilon: number): number {
  return Math.abs(freshness - 0) <= epsilon ? 0 : freshness;
}

/**
 * WLD-112 (WLD-17 `food` bucket): ① grow / frost every crop in tile order (`advanceCropHour`, death removes it and
 * emits `cropDied`) ② drop passed `berryRegrowByTile` entries ③ spoilage — ground stacks (`seq` order, tile climate),
 * carried stacks (`colonistIds` order, carrier tile climate), hatch storage (`ITEM_KIND_IDS` order, 'shelter').
 * Freshness <= 0 removes the stack / storage amount, emits `foodSpoiled` and cancels the jobs that targeted it.
 */
export function runFoodBucket(
  world: WorldState,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  let result = world;

  // ① crops (tile order).
  const cropTiles = Object.keys(world.cropsByTile)
    .map((key) => Number(key))
    .filter((tile) => Number.isInteger(tile))
    .sort((a, b) => a - b);
  if (cropTiles.length > 0) {
    let cropsByTile: Record<string, CropState> = { ...result.cropsByTile };
    let changed = false;
    for (const tile of cropTiles) {
      const crop = cropsByTile[String(tile)];
      if (crop === undefined) continue;
      const climate = getTileFoodClimate(result, tile, config);
      const hour = advanceCropHour(crop, climate.tempC, config.food);
      if (!changed) {
        cropsByTile = { ...cropsByTile };
        changed = true;
      }
      if (hour.died || hour.crop === null) {
        delete cropsByTile[String(tile)];
        result = { ...result, cropsByTile };
        const pos = toTilePos(result.map.width, tile);
        events.push({
          tick,
          kind: 'cropDied',
          causeKey: 'food',
          payload: { crop: crop.crop, x: pos.x, y: pos.y },
        });
        result = cancelJobsWhere(
          result,
          (job) =>
            (job.kind === 'harvestCrop' || job.kind === 'sow') && job.target === tile,
        );
      } else {
        cropsByTile[String(tile)] = hour.crop;
        result = { ...result, cropsByTile };
      }
    }
  }

  // ② regrowing bushes whose tick has come.
  let regrowByTile: Record<string, number> = { ...result.berryRegrowByTile };
  let regrowChanged = false;
  for (const key of Object.keys(regrowByTile)) {
    const readyAt = regrowByTile[key];
    if (readyAt === undefined || tick < readyAt) continue;
    if (!regrowChanged) {
      regrowByTile = { ...regrowByTile };
      regrowChanged = true;
    }
    delete regrowByTile[key];
  }
  if (regrowChanged) result = { ...result, berryRegrowByTile: regrowByTile };

  // ③ spoilage — ground stacks.
  const spoiled: SpoiledStack[] = [];
  const spoiledItems: GroundItem[] = [];
  const ground = sortBySeq(
    Object.values(result.items).filter((item): item is GroundItem => item !== undefined),
  );
  if (ground.length > 0) {
    const items: Record<string, GroundItem> = { ...result.items };
    let itemsChanged = false;
    for (const item of ground) {
      if (item.freshness === null) continue;
      const climate = getTileFoodClimate(result, item.tile, config);
      const loss = spoilagePerHour(item.itemKind, climate.tempC, climate.exposure, {
        food: config.food,
        item: config.item,
      });
      if (!(loss > 0)) continue;
      const freshness = snapFreshness(item.freshness - loss, config.food.boundarySnapEpsilon);
      itemsChanged = true;
      if (freshness <= 0) {
        delete items[item.id];
        spoiledItems.push(item);
      } else {
        items[item.id] = { ...item, freshness };
      }
    }
    if (itemsChanged) result = { ...result, items };
  }
  for (const item of spoiledItems) {
    const pos = toTilePos(result.map.width, item.tile);
    spoiled.push({ itemKind: item.itemKind, amount: item.amount, where: 'ground', x: pos.x, y: pos.y });
    result = cancelJobsWhere(result, (job) => jobTakesGroundItem(job, item.id));
  }

  // ③ spoilage — carried stacks (colonistIds order, carrier tile climate).
  const carriedSpoiled: { colonistId: string; itemKind: ItemKindId; amount: number; tile: TileIndex }[] = [];
  {
    let carryById: Record<string, CarriedStack | null> = { ...result.carryById };
    let carryChanged = false;
    for (const colonistId of result.colonistIds) {
      const carry = carryById[colonistId] ?? null;
      if (carry === null || carry.freshness === null) continue;
      const position = result.positionById[colonistId];
      if (position === undefined) continue;
      const tile = toIndex(result.map.width, Math.floor(position.x), Math.floor(position.y));
      const climate = getTileFoodClimate(result, tile, config);
      const loss = spoilagePerHour(carry.itemKind, climate.tempC, climate.exposure, {
        food: config.food,
        item: config.item,
      });
      if (!(loss > 0)) continue;
      const freshness = snapFreshness(carry.freshness - loss, config.food.boundarySnapEpsilon);
      if (!carryChanged) {
        carryById = { ...carryById };
        carryChanged = true;
      }
      if (freshness <= 0) {
        carryById[colonistId] = null;
        carriedSpoiled.push({ colonistId, itemKind: carry.itemKind, amount: carry.amount, tile });
      } else {
        carryById[colonistId] = { ...carry, freshness };
      }
    }
    if (carryChanged) result = { ...result, carryById };
  }
  for (const entry of carriedSpoiled) {
    const pos = toTilePos(result.map.width, entry.tile);
    spoiled.push({ itemKind: entry.itemKind, amount: entry.amount, where: 'carried', x: pos.x, y: pos.y });
    // WLD-112: the carried stack is gone -> cancel the job now (releases slot:<tile>, no empty-handed walk).
    result = cancelJob(result, entry.colonistId);
  }

  // ③ spoilage — cook jobs' fetched ingredients (colonistIds order, stove anchor tile climate).
  const spoiledCooks: ColonistId[] = [];
  {
    let jobById = { ...result.jobById };
    let jobsChanged = false;
    for (const colonistId of result.colonistIds) {
      const job = jobById[colonistId] ?? null;
      if (job === null || job.kind !== 'cook') continue;
      const stove = result.map.buildingsById[job.buildingId];
      if (stove === undefined) continue;
      const climate = getTileFoodClimate(result, stove.anchorTile, config);
      const survivors: CookIngredient[] = [];
      const spoiledHere: CookIngredient[] = [];
      let changed = false;
      for (let i = 0; i < job.fetched; i++) {
        const ingredient = job.ingredients[i];
        if (ingredient === undefined) continue;
        if (ingredient.freshness === null) {
          survivors.push(ingredient);
          continue;
        }
        const loss = spoilagePerHour(ingredient.itemKind, climate.tempC, climate.exposure, {
          food: config.food,
          item: config.item,
        });
        if (!(loss > 0)) {
          survivors.push(ingredient);
          continue;
        }
        changed = true;
        const freshness = snapFreshness(ingredient.freshness - loss, config.food.boundarySnapEpsilon);
        if (freshness <= 0) spoiledHere.push(ingredient);
        else survivors.push({ ...ingredient, freshness });
      }
      if (!changed) continue;
      const updated: Extract<Job, { kind: 'cook' }> = {
        ...job,
        ingredients: [...survivors, ...job.ingredients.slice(job.fetched)],
        fetched: survivors.length,
      };
      jobById = { ...jobById, [colonistId]: updated };
      jobsChanged = true;
      if (spoiledHere.length > 0) {
        const pos = toTilePos(result.map.width, tileOf(result, colonistId));
        for (const ingredient of spoiledHere) {
          spoiled.push({
            itemKind: ingredient.itemKind,
            amount: ingredient.amount,
            where: 'carried',
            x: pos.x,
            y: pos.y,
          });
        }
        spoiledCooks.push(colonistId);
      }
    }
    if (jobsChanged) result = { ...result, jobById };
  }
  // WLD-112: the job is written first (survivors only), so cancelJob drops only the non-spoiled fetched ingredients.
  for (const colonistId of spoiledCooks) result = cancelJob(result, colonistId);

  // ③ spoilage — hatch storage (ITEM_KIND_IDS order, 'shelter' exposure).
  const storageSpoiledKinds: ItemKindId[] = [];
  {
    let storage: Record<string, number> = { ...result.storage };
    let storageFreshness: Partial<Record<ItemKindId, number>> = { ...result.storageFreshness };
    let storageChanged = false;
    let freshnessChanged = false;
    for (const kind of ITEM_KIND_IDS) {
      const count = storage[kind] ?? 0;
      if (count <= 0) continue;
      const old = storageFreshness[kind];
      if (old === undefined) continue;
      const loss = spoilagePerHour(kind, 0, 'shelter', { food: config.food, item: config.item });
      if (!(loss > 0)) continue;
      const freshness = snapFreshness(old - loss, config.food.boundarySnapEpsilon);
      if (freshness <= 0) {
        if (!storageChanged) {
          storage = { ...storage };
          storageChanged = true;
        }
        if (!freshnessChanged) {
          storageFreshness = { ...storageFreshness };
          freshnessChanged = true;
        }
        storage[kind] = 0;
        delete storageFreshness[kind];
        storageSpoiledKinds.push(kind);
        const pos = toTilePos(result.map.width, result.map.hatchIndex);
        spoiled.push({ itemKind: kind, amount: count, where: 'storage', x: pos.x, y: pos.y });
      } else {
        if (!freshnessChanged) {
          storageFreshness = { ...storageFreshness };
          freshnessChanged = true;
        }
        storageFreshness[kind] = freshness;
      }
    }
    if (storageChanged || freshnessChanged) {
      result = {
        ...result,
        storage: (storageChanged ? storage : result.storage) as WorldState['storage'],
        storageFreshness: freshnessChanged ? storageFreshness : result.storageFreshness,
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
