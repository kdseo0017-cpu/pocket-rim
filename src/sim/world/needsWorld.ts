/**
 * W2-2 (WLD-101 / 106 / 107 / 110 / 111): the world side of needs / food.
 *
 * Pure: inputs are never mutated. Every value comes from the injected config. Selection helpers return descriptors;
 * the job state transitions (reservations, paths) live in `./jobs` / `./actions`.
 */

import type { FoodExposure } from '../food/types';
import { ITEM_KIND_IDS } from '../items/types';
import type { FoodItemId, ItemKindId } from '../items/types';
import { toIndex } from '../map';
import type { BuildingId, TileIndex } from '../map/types';
import {
  advanceNeedsTick,
  chooseFood,
  getNeedsEffects,
  type FoodCandidate,
  type FoodPolicy,
  type NeedsEffects,
} from '../needs';
import { getEffectiveFoodPolicy } from '../orders';
import { outdoorTemperature, temperatureAt } from '../temp';
import { getSupplyClaims, listSupplySources, tileDistance } from './supply';
import type {
  ColonistActivity,
  ColonistId,
  SimConfig,
  SupplySource,
  TargetKey,
  TileFoodClimate,
  WorldState,
} from './types';

/** Tile index of the colonist's position (WLD-22); -1 when unknown. */
function colonistTile(world: WorldState, colonistId: ColonistId): TileIndex {
  const position = world.positionById[colonistId];
  if (position === undefined) return -1;
  return toIndex(world.map.width, Math.floor(position.x), Math.floor(position.y));
}

/** NDS-20 / ORD-51: the effective (override applied) food policy of one colonist. */
export function getColonistFoodPolicy(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
): FoodPolicy {
  const personal = world.foodPolicyById[colonistId] ?? config.needs.defaultPolicy;
  return getEffectiveFoodPolicy(personal, world.rationOverride);
}

/** NDS-23 / WLD-106: no colonist has a cook job (reserved or running) -> fallback tiers are allowed. */
export function isCookJobRunning(world: WorldState): boolean {
  for (const colonistId of world.colonistIds) {
    if ((world.jobById[colonistId] ?? null)?.kind === 'cook') return true;
  }
  return false;
}

/**
 * WLD-101 first-match activity derivation (see the `ColonistActivity` JSDoc for the order).
 */
export function getColonistActivity(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
): ColonistActivity | null {
  if (world.healthById[colonistId] === undefined) return null;
  const life = world.lifeById[colonistId] ?? 'active';
  if (life === 'dead') return null;
  if (life === 'incapacitated') return { activity: 'sleep', sleepSurface: 'floor' };

  const job = world.jobById[colonistId] ?? null;

  if (job !== null && job.kind === 'sleep' && job.stage === 'sleep') {
    return { activity: 'sleep', sleepSurface: job.bedId !== null ? 'bed' : 'floor' };
  }
  if (job !== null && job.kind === 'eat' && job.stage === 'eat') {
    return { activity: 'eat', sleepSurface: null };
  }
  if ((world.carryById[colonistId] ?? null) !== null) {
    return { activity: 'haul', sleepSurface: null };
  }
  if ((world.movementById[colonistId]?.path.length ?? 0) > 0) {
    return { activity: 'move', sleepSurface: null };
  }
  if (job === null) return { activity: 'idle', sleepSurface: null };

  switch (job.kind) {
    case 'harvest': {
      const designation = world.map.designations[String(job.target)];
      const activity =
        designation === undefined ? 'idle' : config.work.designationWork[designation.kind].activity;
      return { activity, sleepSurface: null };
    }
    case 'build':
      return { activity: 'construct', sleepSurface: null };
    case 'repair':
      return { activity: 'repair', sleepSurface: null };
    // PR-R WLD-151 / WLD-101: structure repair (travel stages are 'move' above) = the building repair activity.
    case 'repairStructure':
      return { activity: 'repair', sleepSurface: null };
    case 'sow':
    case 'harvestCrop':
      return { activity: 'plant', sleepSurface: null };
    case 'cook':
      return { activity: 'cook', sleepSurface: null };
    case 'eat':
      return { activity: 'eat', sleepSurface: null };
    case 'deliver':
    case 'haul':
    case 'unload':
    case 'refuel':
      return { activity: 'haul', sleepSurface: null };
    case 'sleep':
    case 'move':
      return { activity: 'idle', sleepSurface: null };
    case 'research':
      return { activity: 'research', sleepSurface: null };
    // WLD-137 (PR-W3-2A): emergency medicine is the 'doctor' activity.
    case 'tend':
    case 'rescue':
      return { activity: 'doctor', sleepSurface: null };
  }
}

/** NDS-42/50 derived effects of one colonist (ARCH-11: never stored). */
export function getColonistNeedsEffects(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
): NeedsEffects | null {
  const needs = world.needsById[colonistId];
  const health = world.healthById[colonistId];
  if (needs === undefined || health === undefined) return null;
  return getNeedsEffects(
    needs,
    { malnutrition: health.malnutrition, exhaustion: health.exhaustion },
    world.tick,
    config.needs,
  );
}

// ---------------------------------------------------------------------------
// WLD-100 food sources
// ---------------------------------------------------------------------------

/** WLD-106: a reachable food source choice (the `goalTile` is where the colonist eats). */
export interface EatPlan {
  readonly itemKind: FoodItemId;
  readonly source: SupplySource;
  readonly goalTile: TileIndex;
  /** WLD-113 (W2-4): the unclaimed units at `source` when the plan is chosen. */
  readonly available: number;
}

/**
 * WLD-106 / NDS-21: the food the colonist would pick now, from every supply source (hatch + each ground stack),
 * through `chooseFood(..., allowFallback)`. Pure selection: no job is created and the hunger rule is the caller's.
 */
export function getEatPlan(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
): EatPlan | null {
  const start = colonistTile(world, colonistId);
  if (start < 0) return null;
  const region = world.nav.regionByTile[start] ?? -1;
  if (region < 0) return null;

  const accept = (_source: SupplySource, tile: TileIndex): boolean =>
    world.nav.regionByTile[tile] === region;
  const claims = getSupplyClaims(world, config);
  const candidates: FoodCandidate[] = [];
  const plans: EatPlan[] = [];

  for (const kind of ITEM_KIND_IDS) {
    if ((config.needs.nutrition as Readonly<Record<string, number>>)[kind] === undefined) continue;
    for (const choice of listSupplySources(world, kind, claims, accept)) {
      const freshness =
        choice.source.kind === 'storage'
          ? (world.storageFreshness[kind] ?? null)
          : (choice.item?.freshness ?? null);
      candidates.push({
        kind,
        freshness,
        distance: tileDistance(world.map.width, start, choice.tile),
      });
      plans.push({
        itemKind: kind as FoodItemId,
        source: choice.source,
        goalTile: choice.tile,
        available: choice.available,
      });
    }
  }

  const index = chooseFood(
    getColonistFoodPolicy(world, colonistId, config),
    candidates,
    !isCookJobRunning(world),
    config.needs,
  );
  if (index === null) return null;
  return plans[index] ?? null;
}

/** WLD-106: exactly one unit leaves `source` (WLD-106 unit start). Null when the source no longer holds one. */
export interface FoodUnitTake {
  readonly world: WorldState;
  readonly freshness: number | null;
}

export function takeFoodUnit(
  world: WorldState,
  source: SupplySource,
  kind: ItemKindId,
): FoodUnitTake | null {
  if (source.kind === 'storage') {
    const count = world.storage[kind] ?? 0;
    if (count < 1) return null;
    const freshness = world.storageFreshness[kind] ?? null;
    const next = count - 1;
    let storageFreshness = world.storageFreshness;
    if (next === 0 && storageFreshness[kind] !== undefined) {
      const remaining: Partial<Record<ItemKindId, number>> = { ...storageFreshness };
      delete remaining[kind];
      storageFreshness = remaining;
    }
    return { world: { ...world, storage: { ...world.storage, [kind]: next }, storageFreshness }, freshness };
  }

  const item = world.items[source.itemId];
  if (item === undefined || item.amount < 1) return null;
  const items = { ...world.items };
  if (item.amount <= 1) delete items[item.id];
  else items[item.id] = { ...item, amount: item.amount - 1 };
  return { world: { ...world, items }, freshness: item.freshness };
}

/** WLD-106 / NDS-25: does `source` still hold an unclaimed unit of `kind`? */
export function sourceHasFood(
  world: WorldState,
  source: SupplySource,
  kind: ItemKindId,
  config: SimConfig,
): boolean {
  const claims = getSupplyClaims(world, config);
  if (source.kind === 'storage') {
    return (world.storage[kind] ?? 0) - (claims.storage[kind] ?? 0) >= 1;
  }
  const item = world.items[source.itemId];
  if (item === undefined || item.itemKind !== kind) return false;
  return item.amount - (claims.items[item.id] ?? 0) >= 1;
}

// ---------------------------------------------------------------------------
// WLD-107 sleep target
// ---------------------------------------------------------------------------

/** WLD-107: where to sleep — a free reachable bed (`bed:<id>`) or the floor where the colonist stands. */
export interface SleepPlan {
  readonly bedId: BuildingId | null;
  readonly reservedKey: TargetKey | null;
  readonly target: TileIndex;
}

/** WLD-107: nearest unreserved reachable bed (tie: building id), else the current tile (floor). */
export function getSleepPlan(
  world: WorldState,
  colonistId: ColonistId,
  _config: SimConfig,
): SleepPlan {
  const start = colonistTile(world, colonistId);
  const region = world.nav.regionByTile[start] ?? -1;

  let bestId: BuildingId | null = null;
  let bestTile: TileIndex = start;
  let bestDistance = 0;

  for (const building of Object.values(world.map.buildingsById)) {
    if (building.kind !== 'bed') continue;
    if (world.reservations['bed:' + building.id] !== undefined) continue;
    if (world.nav.regionByTile[building.anchorTile] !== region) continue;
    const distance = tileDistance(world.map.width, start, building.anchorTile);
    if (
      bestId === null ||
      distance < bestDistance ||
      (distance === bestDistance && building.id < bestId)
    ) {
      bestId = building.id;
      bestTile = building.anchorTile;
      bestDistance = distance;
    }
  }

  if (bestId === null) return { bedId: null, reservedKey: null, target: start };
  return { bedId: bestId, reservedKey: 'bed:' + bestId, target: bestTile };
}

// ---------------------------------------------------------------------------
// FOOD-41 tile food climate
// ---------------------------------------------------------------------------

/** FOOD-41: temperature + exposure of a tile (indoor room temperature, else the outdoor one; roof = 'roofed'). */
export function getTileFoodClimate(
  world: WorldState,
  tile: TileIndex,
  config: SimConfig,
): TileFoodClimate {
  const outdoor = outdoorTemperature(
    world.tick,
    world.climate.weather,
    config.world,
    config.temp,
    config.weather,
  );
  const tempC = temperatureAt(world.map, tile, world.climate.roomTemps, outdoor);
  const exposure: FoodExposure = (world.map.structures.roof[tile] ?? null) !== null ? 'roofed' : 'outdoor';
  return { tempC, exposure };
}

// ---------------------------------------------------------------------------
// WLD-111 needs advance (stage 4 end)
// ---------------------------------------------------------------------------

/**
 * WLD-111: one needs tick for every living colonist (incapacitated included) with its current activity, writing the
 * needs and the malnutrition / exhaustion severities back to `healthById` (input for the stage-5 HLT-28 check).
 */
export function advanceNeedsWorld(world: WorldState, config: SimConfig): WorldState {
  let needsById = world.needsById;
  let healthById = world.healthById;
  let needsChanged = false;
  let healthChanged = false;

  for (const colonistId of world.colonistIds) {
    if ((world.lifeById[colonistId] ?? 'active') === 'dead') continue;
    const needs = world.needsById[colonistId];
    const health = world.healthById[colonistId];
    if (needs === undefined || health === undefined) continue;

    const activity = getColonistActivity(world, colonistId, config);
    if (activity === null) continue;

    const advanced = advanceNeedsTick(
      {
        needs,
        severities: { malnutrition: health.malnutrition, exhaustion: health.exhaustion },
        activity: activity.activity,
        sleepSurface: activity.sleepSurface,
        tick: world.tick,
      },
      { needs: config.needs, ticksPerGameHour: config.world.ticksPerGameHour },
    );

    needsById = { ...needsById, [colonistId]: advanced.needs };
    needsChanged = true;

    if (
      advanced.severities.malnutrition !== health.malnutrition ||
      advanced.severities.exhaustion !== health.exhaustion
    ) {
      healthById = {
        ...healthById,
        [colonistId]: {
          ...health,
          malnutrition: advanced.severities.malnutrition,
          exhaustion: advanced.severities.exhaustion,
        },
      };
      healthChanged = true;
    }
  }

  if (!needsChanged) return world;
  return { ...world, needsById, healthById: healthChanged ? healthById : world.healthById };
}
