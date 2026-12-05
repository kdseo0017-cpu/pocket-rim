import { getCapacities } from '../health';
import { getHarvestWork, getHarvestYield, getSowWork } from '../food';
import { initialFreshness, mergeStacks } from '../items';
import {
  addBlueprintWork,
  addDelivery,
  addDesignationWork,
  completeBlueprint,
  completeHarvest,
  getAccessTiles,
  getBlueprintFootprint,
  getBlueprintWork,
  getBuildingFootprint,
  getDesignationWork,
  getTargetFootprint,
  getTileSpeed,
  isBuildingKind,
  isTilePassable,
  RESOURCE_IDS,
  toTilePos,
} from '../map';
import type { TileIndex } from '../map/types';
import { continueEating, eatFood, shouldWake, startMeal } from '../needs';
import { shouldEndEmergencySleep } from '../ai';
import { findPathToAny } from '../pathfinding';
import { readPowerSlots, writePowerSlots } from '../power';
import { isRaining } from '../temp';
import type {
  CarriedStack,
  ColonistId,
  CookIngredient,
  GroundItem,
  ItemId,
  Job,
  SimConfig,
  SimEventDraft,
  WorldState,
} from './types';
import {
  cancelJob,
  centerOfTile,
  colonistStatus,
  dropItem,
  manhattan,
  releaseReservation,
  setJob,
  setMovementPath,
  startSleepJob,
  tileIndexAt,
  tileOf,
  withMap,
} from './jobs';
import { getColonistScheduleSlot } from './aiWorld';
import {
  getColonistFoodPolicy,
  getColonistNeedsEffects,
  sourceHasFood,
  takeFoodUnit,
} from './needsWorld';
import { trainSkill } from './skillsWorld';
import { resolveCook } from './farmFood';
import { applyPercentModifier, getMoveSpeed, getWorkSpeedWithModifiers } from './speeds';
import { depositToStorage } from './storage';
import { getStockpileZoneAt, stockpileAccepts } from './supply';

// ---------------------------------------------------------------------------
// Stage 4 (WLD-45)
// ---------------------------------------------------------------------------

/** Goal tiles for the current job stage; null = the job can no longer be served (cancel). */
function jobGoals(world: WorldState, job: Job, config: SimConfig): readonly TileIndex[] | null {
  switch (job.kind) {
    case 'harvest':
      return getAccessTiles(
        world.map,
        getTargetFootprint(world.map, job.target, config.build),
        config.map,
        config.build,
      );
    case 'build': {
      const blueprint = world.map.blueprints[job.blueprintKey];
      if (blueprint === undefined) return null;
      return getAccessTiles(
        world.map,
        getBlueprintFootprint(world.map, blueprint, config.build),
        config.map,
        config.build,
      );
    }
    case 'deliver': {
      if (job.stage === 'toStorage') {
        if (job.source.kind === 'storage') return [world.map.hatchIndex];
        const item = world.items[job.source.itemId];
        return item === undefined ? null : [item.tile];
      }
      const blueprint = world.map.blueprints[job.blueprintKey];
      if (blueprint === undefined) return null;
      return getAccessTiles(
        world.map,
        getBlueprintFootprint(world.map, blueprint, config.build),
        config.map,
        config.build,
      );
    }
    case 'haul': {
      if (job.stage === 'toItem') {
        const item = world.items[job.itemId];
        return item === undefined ? null : [item.tile];
      }
      return job.destination.kind === 'storage' ? [world.map.hatchIndex] : [job.destination.tile];
    }
    case 'unload':
      return job.stage === 'toStorage' ? [world.map.hatchIndex] : [job.tile];
    case 'refuel': {
      const building = world.map.buildingsById[job.buildingId];
      if (building === undefined) return null;
      if (job.stage === 'toStorage') {
        if (job.source.kind === 'storage') return [world.map.hatchIndex];
        const item = world.items[job.source.itemId];
        return item === undefined ? null : [item.tile];
      }
      const footprint = getBuildingFootprint(
        world.map,
        building.kind,
        toTilePos(world.map.width, building.anchorTile),
        building.rotation,
        config.build,
      );
      if (footprint === null) return null;
      return getAccessTiles(world.map, footprint, config.map, config.build);
    }
    case 'repair': {
      const building = world.map.buildingsById[job.buildingId];
      if (building === undefined || !readPowerSlots(building, config.power).broken) return null;
      const footprint = getBuildingFootprint(
        world.map,
        building.kind,
        toTilePos(world.map.width, building.anchorTile),
        building.rotation,
        config.build,
      );
      if (footprint === null) return null;
      return getAccessTiles(world.map, footprint, config.map, config.build);
    }
    case 'move':
      return [job.goal];
    case 'eat': {
      if (job.stage === 'eat') return [];
      if (job.source.kind === 'storage') return [world.map.hatchIndex];
      const item = world.items[job.source.itemId];
      return item === undefined ? null : [item.tile];
    }
    case 'sleep':
      return job.stage === 'sleep' ? [] : [job.target];
    case 'sow':
    case 'harvestCrop':
      return job.stage === 'work' ? [] : [job.target];
    case 'cook': {
      if (job.stage === 'work') return [];
      const ingredient = job.stage === 'fetch' ? job.ingredients[job.fetched] : undefined;
      if (ingredient !== undefined) {
        if (ingredient.source.kind === 'storage') return [world.map.hatchIndex];
        const item = world.items[ingredient.source.itemId];
        return item === undefined ? null : [item.tile];
      }
      const building = world.map.buildingsById[job.buildingId];
      if (building === undefined) return null;
      const footprint = getBuildingFootprint(
        world.map,
        building.kind,
        toTilePos(world.map.width, building.anchorTile),
        building.rotation,
        config.build,
      );
      if (footprint === null) return null;
      return getAccessTiles(world.map, footprint, config.map, config.build);
    }
  }
}

function isTravelStage(job: Job): boolean {
  switch (job.kind) {
    case 'harvest':
    case 'build':
    case 'repair':
      return job.stage === 'travel';
    case 'deliver':
    case 'haul':
    case 'unload':
    case 'refuel':
      return true;
    case 'move':
      return true;
    case 'eat':
    case 'sleep':
      return job.stage === 'travel';
    case 'sow':
    case 'harvestCrop':
      return job.stage === 'travel';
    case 'cook':
      return job.stage !== 'work';
  }
}

/** WLD-30~33 movement for one tick. */
function moveAlong(world: WorldState, colonistId: ColonistId, config: SimConfig, tick: number): WorldState {
  const initialPath = world.movementById[colonistId]?.path ?? [];
  if (initialPath.length === 0) return world;
  const health = world.healthById[colonistId];
  const initialPosition = world.positionById[colonistId];
  const firstTile = initialPath[0];
  if (health === undefined || initialPosition === undefined || firstTile === undefined) return world;

  const status = colonistStatus(health, config);
  const capacities = getCapacities(health, config.health);
  let tileSpeed = getTileSpeed(world.map, firstTile, config.movement);
  if (isRaining(world.climate.weather, tick) && (world.map.structures.roof[firstTile] ?? null) === null) {
    tileSpeed *= config.weather.rain.outdoorMoveMultiplier;
  }
  // WLD-30 / NDS-42 (ARCH-11): the malnutrition move % is a derived multiplier, never stored.
  const movePercent = getColonistNeedsEffects(world, colonistId, config)?.moveSpeedPct ?? 0;
  let budget = applyPercentModifier(
    getMoveSpeed(status.painPenalty, capacities, tileSpeed, config.movement),
    movePercent,
  );
  if (!(budget > 0)) return world;

  let position = initialPosition;
  let path: readonly TileIndex[] = initialPath;
  let repathed = false;
  let cancelled = false;

  while (budget > 0 && path.length > 0) {
    const next = path[0];
    if (next === undefined) break;

    if (!isTilePassable(world.map, next, config.map, config.build)) {
      if (repathed) break;
      repathed = true;
      const job = world.jobById[colonistId] ?? null;
      if (job === null) break;
      const goals = jobGoals(world, job, config);
      if (goals === null) {
        cancelled = true;
        break;
      }
      const start = tileIndexAt(world.map.width, position);
      path = findPathToAny(world.nav, start, goals);
      if (path.length === 0) {
        if (!goals.includes(start)) cancelled = true;
        break;
      }
      continue;
    }

    const tilePos = toTilePos(world.map.width, next);
    const targetX = tilePos.x + 0.5;
    const targetY = tilePos.y + 0.5;
    const dx = targetX - position.x;
    const dy = targetY - position.y;
    const distance = Math.hypot(dx, dy);
    if (distance <= budget) {
      position = { x: targetX, y: targetY };
      budget -= distance;
      path = path.slice(1);
    } else {
      position = { x: position.x + (dx / distance) * budget, y: position.y + (dy / distance) * budget };
      budget = 0;
    }
  }

  let result = world;
  if (position !== initialPosition) {
    result = { ...result, positionById: { ...result.positionById, [colonistId]: position } };
  }
  result = setMovementPath(result, colonistId, path);
  if (cancelled) result = cancelJob(result, colonistId);
  return result;
}

/** WLD-45 arrival handling. */
function arrive(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const job = world.jobById[colonistId];
  if (job === null || job === undefined) return world;

  switch (job.kind) {
    case 'move':
      return setJob(world, colonistId, null);
    case 'harvest':
    case 'build':
      if (job.stage !== 'travel') return world;
      return setJob(world, colonistId, { ...job, stage: 'work' });
    case 'deliver':
      return arriveDeliver(world, colonistId, job, config);
    case 'haul':
      return arriveHaul(world, colonistId, job, config, tick, events);
    case 'unload':
      return arriveUnload(world, colonistId, job, config);
    case 'refuel':
      return arriveRefuel(world, colonistId, job, config);
    case 'repair':
      if (job.stage !== 'travel') return world;
      return setJob(world, colonistId, { ...job, stage: 'work' });
    case 'eat':
      if (job.stage !== 'travel') return world;
      return startEatUnit(world, colonistId, job, tick);
    case 'sleep':
      if (job.stage !== 'travel') return world;
      return setJob(world, colonistId, { ...job, stage: 'sleep' });
    case 'sow':
    case 'harvestCrop':
      if (job.stage !== 'travel') return world;
      return setJob(world, colonistId, { ...job, stage: 'work' });
    case 'cook':
      return arriveCook(world, colonistId, job, config);
  }
}

/** WLD-106: one unit leaves the source into carryById; the first unit records the NDS-22 meal start. */
function startEatUnit(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'eat' }>,
  tick: number,
): WorldState {
  const taken = takeFoodUnit(world, job.source, job.itemKind);
  if (taken === null) return cancelJob(world, colonistId);

  let result: WorldState = {
    ...taken.world,
    carryById: {
      ...taken.world.carryById,
      [colonistId]: { itemKind: job.itemKind, amount: 1, freshness: taken.freshness },
    },
  };
  if (job.unitsEaten === 0) {
    const needs = result.needsById[colonistId];
    if (needs !== undefined) {
      result = { ...result, needsById: { ...result.needsById, [colonistId]: startMeal(needs, tick) } };
    }
  }
  return setJob(result, colonistId, { ...job, stage: 'eat', progress: 0 });
}

/** WLD-109: one cook ingredient leaves its source (storage count or ground stack) into the job's fetched list. */
function takeCookIngredient(
  world: WorldState,
  ingredient: CookIngredient,
): { readonly world: WorldState; readonly freshness: number | null } | null {
  if (ingredient.source.kind === 'storage') {
    const count = world.storage[ingredient.itemKind] ?? 0;
    if (count < ingredient.amount) return null;
    const freshness = world.storageFreshness[ingredient.itemKind] ?? null;
    const next = count - ingredient.amount;
    let storageFreshness = world.storageFreshness;
    if (next === 0 && storageFreshness[ingredient.itemKind] !== undefined) {
      const remaining = { ...storageFreshness };
      delete remaining[ingredient.itemKind];
      storageFreshness = remaining;
    }
    return {
      world: {
        ...world,
        storage: { ...world.storage, [ingredient.itemKind]: next },
        storageFreshness,
      },
      freshness,
    };
  }

  const item = world.items[ingredient.source.itemId];
  if (item === undefined || item.amount < ingredient.amount) return null;
  const remaining = item.amount - ingredient.amount;
  const items = { ...world.items };
  if (remaining > 0) items[item.id] = { ...item, amount: remaining };
  else delete items[item.id];
  return { world: { ...world, items }, freshness: item.freshness };
}

/** WLD-109: walk to the next unfetched ingredient source, or to the stove once everything is picked up. */
function walkToCookGoal(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'cook' }>,
  config: SimConfig,
): WorldState {
  const start = tileOf(world, colonistId);
  const ingredient = job.stage === 'fetch' ? job.ingredients[job.fetched] : undefined;
  if (ingredient !== undefined) {
    const goal =
      ingredient.source.kind === 'storage'
        ? world.map.hatchIndex
        : (world.items[ingredient.source.itemId]?.tile ?? null);
    if (goal === null) return cancelJob(world, colonistId);
    const path = findPathToAny(world.nav, start, [goal]);
    if (path.length === 0 && start !== goal) return cancelJob(world, colonistId);
    return setMovementPath(world, colonistId, path);
  }

  const building = world.map.buildingsById[job.buildingId];
  if (building === undefined) return cancelJob(world, colonistId);
  const footprint = getBuildingFootprint(
    world.map,
    building.kind,
    toTilePos(world.map.width, building.anchorTile),
    building.rotation,
    config.build,
  );
  if (footprint === null) return cancelJob(world, colonistId);
  const goals = getAccessTiles(world.map, footprint, config.map, config.build);
  const path = findPathToAny(world.nav, start, goals);
  if (path.length === 0 && !goals.includes(start)) return cancelJob(world, colonistId);
  return setMovementPath(world, colonistId, path);
}

/** WLD-109 arrival: pick up the current ingredient, then walk to the next source / the stove. */
function arriveCook(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'cook' }>,
  config: SimConfig,
): WorldState {
  if (job.stage === 'toStove') {
    return setJob(world, colonistId, { ...job, stage: 'work' });
  }
  if (job.stage === 'work') return world;

  const ingredient = job.ingredients[job.fetched];
  if (ingredient === undefined) {
    let result = setJob(world, colonistId, { ...job, stage: 'toStove' });
    result = walkToCookGoal(result, colonistId, { ...job, stage: 'toStove' }, config);
    return result;
  }

  const taken = takeCookIngredient(world, ingredient);
  if (taken === null) return cancelJob(world, colonistId);
  const ingredients = job.ingredients.map((entry, index) =>
    index === job.fetched ? { ...entry, freshness: taken.freshness } : entry,
  );
  const fetched = job.fetched + 1;
  const nextJob: Extract<Job, { kind: 'cook' }> =
    fetched < ingredients.length
      ? { ...job, ingredients, fetched, stage: 'fetch' }
      : { ...job, ingredients, fetched, stage: 'toStove' };
  let result = setJob(taken.world, colonistId, nextJob);
  result = walkToCookGoal(result, colonistId, nextJob, config);
  return result;
}

function arriveDeliver(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'deliver' }>,
  config: SimConfig,
): WorldState {
  if (job.stage === 'toStorage') {
    const blueprint = world.map.blueprints[job.blueprintKey];
    if (blueprint === undefined) return cancelJob(world, colonistId);
    const start = tileOf(world, colonistId);
    const goals = getAccessTiles(
      world.map,
      getBlueprintFootprint(world.map, blueprint, config.build),
      config.map,
      config.build,
    );
    const path = findPathToAny(world.nav, start, goals);
    if (path.length === 0 && !goals.includes(start)) return cancelJob(world, colonistId);

    if (job.source.kind === 'item') {
      const item = world.items[job.source.itemId];
      if (item === undefined) return cancelJob(world, colonistId);
      const take = Math.min(job.amount, item.amount);
      if (!(take > 0)) return cancelJob(world, colonistId);
      const remaining = item.amount - take;
      const items = { ...world.items };
      if (remaining > 0) items[item.id] = { ...item, amount: remaining };
      else delete items[item.id];
      let result: WorldState = {
        ...world,
        items,
        carryById: {
          ...world.carryById,
          [colonistId]: { itemKind: item.itemKind, amount: take, freshness: item.freshness },
        },
      };
      result = setJob(result, colonistId, { ...job, amount: take, stage: 'toSite' });
      return setMovementPath(result, colonistId, path);
    }

    const stored = world.storage[job.resource] ?? 0;
    const take = Math.min(job.amount, stored);
    if (!(take > 0)) return cancelJob(world, colonistId);
    let result: WorldState = {
      ...world,
      storage: { ...world.storage, [job.resource]: stored - take },
      carryById: {
        ...world.carryById,
        [colonistId]: { itemKind: job.resource, amount: take, freshness: null },
      },
    };
    result = setJob(result, colonistId, { ...job, amount: take, stage: 'toSite' });
    return setMovementPath(result, colonistId, path);
  }

  const carry = world.carryById[colonistId] ?? null;
  const amount = carry === null ? 0 : carry.amount;
  let result = withMap(world, addDelivery(world.map, job.blueprintKey, job.resource, amount));
  result = { ...result, carryById: { ...result.carryById, [colonistId]: null } };
  result = releaseReservation(result, job.reservedKey);
  return setJob(result, colonistId, null);
}

/**
 * WLD-104 / WLD-92: puts a carried stack down on a stockpile tile. A still valid slot merges into a same-kind stack
 * (overflow as a new stack); an invalid slot (filter change, another kind, full) just gets the stack as it is.
 */
function placeOnSlot(
  world: WorldState,
  tile: TileIndex,
  stack: CarriedStack,
  config: SimConfig,
): WorldState {
  const zone = getStockpileZoneAt(world, tile);
  const filterOk = zone !== null && stockpileAccepts(zone, stack.itemKind, config);

  let same: GroundItem | undefined;
  let otherKind = false;
  for (const item of Object.values(world.items)) {
    if (item === undefined || item.tile !== tile) continue;
    if (item.itemKind === stack.itemKind) {
      if (same === undefined || item.seq < same.seq) same = item;
    } else {
      otherKind = true;
    }
  }

  if (!filterOk || otherKind) {
    return dropItem(world, stack.itemKind, stack.amount, tile, stack.freshness);
  }

  const merge = mergeStacks(
    stack.itemKind,
    same === undefined ? null : { amount: same.amount, freshness: same.freshness },
    { amount: stack.amount, freshness: stack.freshness },
    config.item,
  );
  let result = world;
  if (same === undefined) {
    result = dropItem(result, stack.itemKind, merge.merged.amount, tile, merge.merged.freshness);
  } else {
    result = {
      ...result,
      items: {
        ...result.items,
        [same.id]: { ...same, amount: merge.merged.amount, freshness: merge.merged.freshness },
      },
    };
  }
  if (merge.overflow !== null) {
    result = dropItem(result, stack.itemKind, merge.overflow.amount, tile, merge.overflow.freshness);
  }
  return result;
}

function arriveHaul(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'haul' }>,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  if (job.stage === 'toItem') {
    const item = world.items[job.itemId];
    if (item === undefined) return cancelJob(world, colonistId);
    const start = tileOf(world, colonistId);
    const destinationTile =
      job.destination.kind === 'storage' ? world.map.hatchIndex : job.destination.tile;
    const path = findPathToAny(world.nav, start, [destinationTile]);
    if (path.length === 0 && start !== destinationTile) return cancelJob(world, colonistId);
    const take = Math.min(item.amount, config.work.carryCapacity);
    const remaining = item.amount - take;
    let items: Record<ItemId, GroundItem> = { ...world.items };
    if (remaining > 0) {
      items[job.itemId] = { ...item, amount: remaining };
    } else {
      delete items[job.itemId];
    }
    let result: WorldState = {
      ...world,
      items,
      carryById: {
        ...world.carryById,
        [colonistId]: { itemKind: item.itemKind, amount: take, freshness: item.freshness },
      },
    };
    result = releaseReservation(result, 'item:' + job.itemId);
    result = setJob(result, colonistId, { ...job, reservedKey: null, stage: 'toStorage' });
    return setMovementPath(result, colonistId, path);
  }

  const carry = world.carryById[colonistId] ?? null;

  if (job.destination.kind === 'slot') {
    let result = carry === null ? world : placeOnSlot(world, job.destination.tile, carry, config);
    result = { ...result, carryById: { ...result.carryById, [colonistId]: null } };
    if (job.slotKey !== null) result = releaseReservation(result, job.slotKey);
    return setJob(result, colonistId, null);
  }

  if (carry === null) return setJob(world, colonistId, null);
  let result = depositToStorage(world, carry.itemKind, carry.amount, carry.freshness, config);
  result = { ...result, carryById: { ...result.carryById, [colonistId]: null } };
  result = setJob(result, colonistId, null);
  events.push({
    tick,
    kind: 'itemsStored',
    causeKey: 'labor',
    payload: { itemKind: carry.itemKind, amount: carry.amount, colonistId },
  });
  return result;
}

/** WLD-105: hatch storage -> a strictly higher priority stockpile slot. */
function arriveUnload(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'unload' }>,
  config: SimConfig,
): WorldState {
  if (job.stage === 'toStorage') {
    const stored = world.storage[job.itemKind] ?? 0;
    const take = Math.min(job.amount, stored);
    if (!(take > 0)) return cancelJob(world, colonistId);
    const start = tileOf(world, colonistId);
    const path = findPathToAny(world.nav, start, [job.tile]);
    if (path.length === 0 && start !== job.tile) return cancelJob(world, colonistId);

    const nextCount = stored - take;
    const freshness = world.storageFreshness[job.itemKind] ?? null;
    const storage = { ...world.storage, [job.itemKind]: nextCount };
    let storageFreshness = world.storageFreshness;
    if (nextCount === 0 && storageFreshness[job.itemKind] !== undefined) {
      const remaining = { ...storageFreshness };
      delete remaining[job.itemKind];
      storageFreshness = remaining;
    }
    let result: WorldState = {
      ...world,
      storage,
      storageFreshness,
      carryById: {
        ...world.carryById,
        [colonistId]: { itemKind: job.itemKind, amount: take, freshness },
      },
    };
    result = setJob(result, colonistId, { ...job, amount: take, stage: 'toSlot' });
    return setMovementPath(result, colonistId, path);
  }

  const carry = world.carryById[colonistId] ?? null;
  let result = world;
  if (carry !== null) result = placeOnSlot(result, job.tile, carry, config);
  result = { ...result, carryById: { ...result.carryById, [colonistId]: null } };
  result = releaseReservation(result, job.reservedKey);
  return setJob(result, colonistId, null);
}

/** WLD-55: shelter fuel -> an auto-refuelling generator (mirrors the deliver job). */
function arriveRefuel(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'refuel' }>,
  config: SimConfig,
): WorldState {
  const building = world.map.buildingsById[job.buildingId];
  if (building === undefined) return cancelJob(world, colonistId);
  const spec = config.power.fuelGenerators[building.kind];
  if (spec === undefined) return cancelJob(world, colonistId);

  if (job.stage === 'toStorage') {
    const footprint = getBuildingFootprint(
      world.map,
      building.kind,
      toTilePos(world.map.width, building.anchorTile),
      building.rotation,
      config.build,
    );
    if (footprint === null) return cancelJob(world, colonistId);
    const goals = getAccessTiles(world.map, footprint, config.map, config.build);
    const start = tileOf(world, colonistId);
    const path = findPathToAny(world.nav, start, goals);
    if (path.length === 0 && !goals.includes(start)) return cancelJob(world, colonistId);

    if (job.source.kind === 'item') {
      const item = world.items[job.source.itemId];
      if (item === undefined) return cancelJob(world, colonistId);
      const take = Math.min(job.amount, item.amount);
      if (!(take > 0)) return cancelJob(world, colonistId);
      const remaining = item.amount - take;
      const items = { ...world.items };
      if (remaining > 0) items[item.id] = { ...item, amount: remaining };
      else delete items[item.id];
      let result: WorldState = {
        ...world,
        items,
        carryById: {
          ...world.carryById,
          [colonistId]: { itemKind: item.itemKind, amount: take, freshness: item.freshness },
        },
      };
      result = setJob(result, colonistId, { ...job, amount: take, stage: 'toSite' });
      return setMovementPath(result, colonistId, path);
    }

    const stored = world.storage[spec.fuelItem] ?? 0;
    const take = Math.min(job.amount, stored);
    if (!(take > 0)) return cancelJob(world, colonistId);
    let result: WorldState = {
      ...world,
      storage: { ...world.storage, [spec.fuelItem]: stored - take },
      carryById: {
        ...world.carryById,
        [colonistId]: { itemKind: spec.fuelItem, amount: take, freshness: null },
      },
    };
    result = setJob(result, colonistId, { ...job, amount: take, stage: 'toSite' });
    return setMovementPath(result, colonistId, path);
  }

  const carry = world.carryById[colonistId] ?? null;
  const carried = carry === null ? 0 : carry.amount;
  const slots = readPowerSlots(building, config.power);
  const refuelled = writePowerSlots(building, {
    fuel: Math.min(spec.fuelCapacity, slots.fuel + carried),
  });
  let result = world;
  if (refuelled !== building) {
    result = {
      ...result,
      map: { ...result.map, buildingsById: { ...result.map.buildingsById, [building.id]: refuelled } },
    };
  }
  result = { ...result, carryById: { ...result.carryById, [colonistId]: null } };
  result = releaseReservation(result, job.reservedKey);
  return setJob(result, colonistId, null);
}

/** WLD-45~47/50 work progress. */
function work(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const job = world.jobById[colonistId];
  if (job === null || job === undefined) return world;
  if (job.kind === 'harvest') return harvestWork(world, colonistId, job, config, tick, events);
  if (job.kind === 'build') return buildWork(world, colonistId, job, config, tick, events);
  if (job.kind === 'repair') return repairWork(world, colonistId, job, config, tick, events);
  if (job.kind === 'eat') return eatWork(world, colonistId, job, config, tick, events);
  if (job.kind === 'sleep') return sleepWork(world, colonistId, job, config);
  if (job.kind === 'sow') return sowWork(world, colonistId, job, config, tick, events);
  if (job.kind === 'harvestCrop') return harvestCropWork(world, colonistId, job, config, tick, events);
  if (job.kind === 'cook') return cookWork(world, colonistId, job, config, tick, events);
  return world;
}

function harvestWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'harvest' }>,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const designation = world.map.designations[String(job.target)];
  const health = world.healthById[colonistId];
  const skills = world.skillsById[colonistId];
  if (designation === undefined || health === undefined || skills === undefined) {
    return cancelJob(world, colonistId);
  }

  const skill = config.work.designationWork[designation.kind].skill;
  const speed = getWorkSpeedWithModifiers(
    skills[skill],
    getCapacities(health, config.health),
    getColonistNeedsEffects(world, colonistId, config)?.workSpeedPct ?? 0,
    config.work,
  );
  let result = withMap(world, addDesignationWork(world.map, job.target, speed));
  const progressed = result.map.designations[String(job.target)];
  if (progressed === undefined) return cancelJob(result, colonistId);
  result = trainSkill(result, colonistId, skill, config);
  const required = getDesignationWork(result.map, job.target, config.map, config.build);
  if (progressed.workDone < required) return result;

  const harvested = completeHarvest(result.map, job.target, config.map, config.build);
  result = withMap(result, harvested.map);
  for (const resource of RESOURCE_IDS) {
    const amount = harvested.yields[resource] ?? 0;
    if (amount > 0) {
      result = dropItem(result, resource, amount, job.target, initialFreshness(resource, config.item));
    }
  }
  // FOOD-20: a foraged bush keeps its object, drops its berries and records the regrow tick.
  if (designation.kind === 'forage') {
    const forage = config.food.forage;
    result = dropItem(
      result,
      forage.item,
      forage.amount,
      job.target,
      initialFreshness(forage.item, config.item),
    );
    result = {
      ...result,
      berryRegrowByTile: {
        ...result.berryRegrowByTile,
        [String(job.target)]: tick + forage.regrowHours * config.world.ticksPerGameHour,
      },
    };
  }
  result = releaseReservation(result, job.reservedKey);
  result = setJob(result, colonistId, null);
  const pos = toTilePos(result.map.width, job.target);
  events.push({
    tick,
    kind: 'harvestCompleted',
    causeKey: 'labor',
    payload: { designation: designation.kind, x: pos.x, y: pos.y, colonistId },
  });
  return result;
}

function buildWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'build' }>,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const blueprint = world.map.blueprints[job.blueprintKey];
  const health = world.healthById[colonistId];
  const skills = world.skillsById[colonistId];
  if (blueprint === undefined || health === undefined || skills === undefined) {
    return cancelJob(world, colonistId);
  }

  const speed = getWorkSpeedWithModifiers(
    skills[config.work.construction.skill],
    getCapacities(health, config.health),
    getColonistNeedsEffects(world, colonistId, config)?.workSpeedPct ?? 0,
    config.work,
  );
  let result = withMap(world, addBlueprintWork(world.map, job.blueprintKey, speed));
  const progressed = result.map.blueprints[job.blueprintKey];
  if (progressed === undefined) return cancelJob(result, colonistId);
  result = trainSkill(result, colonistId, config.work.construction.skill, config);
  if (progressed.workDone < getBlueprintWork(progressed, config.build)) return result;

  const footprint = getBlueprintFootprint(result.map, blueprint, config.build);
  const passable = isBuildingKind(blueprint.kind)
    ? config.build.buildings[blueprint.kind].passable
    : config.build.structures[blueprint.kind].passable;
  const buildingId = isBuildingKind(blueprint.kind) ? result.map.nextBuildingSeq : 0;

  result = withMap(result, completeBlueprint(result.map, job.blueprintKey, config.build));
  result = releaseReservation(result, job.reservedKey);
  result = setJob(result, colonistId, null);
  const pos = toTilePos(result.map.width, blueprint.tile);
  if (isBuildingKind(blueprint.kind)) {
    events.push({
      tick,
      kind: 'buildingCompleted',
      causeKey: 'labor',
      payload: { building: blueprint.kind, buildingId, x: pos.x, y: pos.y, colonistId },
    });
  } else {
    events.push({
      tick,
      kind: 'structureCompleted',
      causeKey: 'labor',
      payload: { structure: blueprint.kind, x: pos.x, y: pos.y, colonistId },
    });
  }
  if (!passable) result = displace(result, footprint, config);
  return result;
}

/** WLD-56: repair work on a broken building, paid with the shelter's repair cost on completion. */
function repairWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'repair' }>,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const building = world.map.buildingsById[job.buildingId];
  const health = world.healthById[colonistId];
  const skills = world.skillsById[colonistId];
  if (building === undefined || health === undefined || skills === undefined) {
    return cancelJob(world, colonistId);
  }
  if (!readPowerSlots(building, config.power).broken) return cancelJob(world, colonistId);

  const speed = getWorkSpeedWithModifiers(
    skills[config.work.construction.skill],
    getCapacities(health, config.health),
    getColonistNeedsEffects(world, colonistId, config)?.workSpeedPct ?? 0,
    config.work,
  );
  const trained = trainSkill(world, colonistId, config.work.construction.skill, config);
  const workDone = job.workDone + speed;
  if (workDone < config.power.repair.workTicks) {
    return setJob(trained, colonistId, { ...job, workDone });
  }

  const cost = config.power.repair.cost;
  const affordable = RESOURCE_IDS.every(
    (resource) => (world.storage[resource] ?? 0) >= (cost[resource] ?? 0),
  );
  if (!affordable) return cancelJob(trained, colonistId);

  let storage = world.storage;
  for (const resource of RESOURCE_IDS) {
    const amount = cost[resource] ?? 0;
    if (amount > 0) storage = { ...storage, [resource]: (storage[resource] ?? 0) - amount };
  }
  const repaired = writePowerSlots(building, {
    broken: false,
    repairRequested: false,
    durability: 1,
    heat: 0,
  });
  let result: WorldState = {
    ...trained,
    storage,
    map: { ...world.map, buildingsById: { ...world.map.buildingsById, [building.id]: repaired } },
  };
  result = releaseReservation(result, job.reservedKey);
  result = setJob(result, colonistId, null);
  const pos = toTilePos(result.map.width, building.anchorTile);
  events.push({
    tick,
    kind: 'buildingRepaired',
    causeKey: 'power',
    payload: { building: building.kind, buildingId: building.id, x: pos.x, y: pos.y, colonistId },
  });
  return result;
}

/** WLD-106 / NDS-25: eat the held unit after `meal.eatTicksPerUnit` ticks, then continue or finish the meal. */
function eatWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'eat' }>,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const needs = world.needsById[colonistId];
  const carry = world.carryById[colonistId] ?? null;
  if (needs === undefined || carry === null) return cancelJob(world, colonistId);

  const progress = job.progress + 1;
  if (progress < config.needs.meal.eatTicksPerUnit) {
    return setJob(world, colonistId, { ...job, progress });
  }

  const eaten = eatFood(
    needs,
    carry.itemKind,
    getColonistFoodPolicy(world, colonistId, config),
    tick,
    config.item.items[carry.itemKind].category,
    { needs: config.needs, ticksPerGameHour: config.world.ticksPerGameHour },
  );
  let result: WorldState = {
    ...world,
    needsById: { ...world.needsById, [colonistId]: eaten.needs },
    carryById: { ...world.carryById, [colonistId]: null },
  };
  const units = job.unitsEaten + 1;

  if (continueEating(eaten.needs, config.needs) && sourceHasFood(result, job.source, job.itemKind, config)) {
    const next = takeFoodUnit(result, job.source, job.itemKind);
    if (next !== null) {
      result = {
        ...next.world,
        carryById: {
          ...next.world.carryById,
          [colonistId]: { itemKind: job.itemKind, amount: 1, freshness: next.freshness },
        },
      };
      return setJob(result, colonistId, { ...job, progress: 0, unitsEaten: units });
    }
  }

  events.push({
    tick,
    kind: 'mealEaten',
    causeKey: 'food',
    payload: { colonistId, itemKind: job.itemKind, units },
  });
  result = setJob(result, colonistId, null);
  // AI-22: a critical-meal sleeper goes back to sleep, inheriting the interrupted sleep's emergency flag.
  return job.resumeSleep
    ? startSleepJob(result, colonistId, config, job.resumeSleepEmergency)
    : result;
}

/** WLD-107 / NDS-11 / AI-21: sleep until rest 100, or leave an emergency sleep early. */
function sleepWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'sleep' }>,
  config: SimConfig,
): WorldState {
  const needs = world.needsById[colonistId];
  if (needs === undefined) return cancelJob(world, colonistId);
  if (shouldWake(needs, config.needs)) return cancelJob(world, colonistId);
  if (job.emergency) {
    const health = world.healthById[colonistId];
    if (health !== undefined) {
      const slot = getColonistScheduleSlot(world, colonistId, config);
      if (
        shouldEndEmergencySleep(
          { rest: needs.rest, exhaustion: health.exhaustion, slot },
          config.ai,
        )
      ) {
        return cancelJob(world, colonistId);
      }
    }
  }
  return world;
}

/** WLD-108 / FOOD-14: sow progress until `getSowWork`, then plant the zone crop (cropSown). */
function sowWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'sow' }>,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const health = world.healthById[colonistId];
  const skills = world.skillsById[colonistId];
  if (health === undefined || skills === undefined) return cancelJob(world, colonistId);
  if (world.cropsByTile[String(job.target)] !== undefined) return cancelJob(world, colonistId);

  const speed = getWorkSpeedWithModifiers(
    skills[config.work.growing.skill],
    getCapacities(health, config.health),
    getColonistNeedsEffects(world, colonistId, config)?.workSpeedPct ?? 0,
    config.work,
  );
  const trained = trainSkill(world, colonistId, config.work.growing.skill, config);
  const workDone = job.workDone + speed;
  if (workDone < getSowWork(job.crop, config.food)) {
    return setJob(trained, colonistId, { ...job, workDone });
  }

  let result: WorldState = {
    ...trained,
    cropsByTile: {
      ...world.cropsByTile,
      [String(job.target)]: { crop: job.crop, growth: 0, frost: 0 },
    },
  };
  result = releaseReservation(result, job.reservedKey);
  result = setJob(result, colonistId, null);
  const pos = toTilePos(result.map.width, job.target);
  events.push({
    tick,
    kind: 'cropSown',
    causeKey: 'labor',
    payload: { crop: job.crop, x: pos.x, y: pos.y, colonistId },
  });
  return result;
}

/** WLD-108 / FOOD-13: harvest progress until `getHarvestWork`, then drop the yield and clear the crop. */
function harvestCropWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'harvestCrop' }>,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const crop = world.cropsByTile[String(job.target)];
  const health = world.healthById[colonistId];
  const skills = world.skillsById[colonistId];
  if (crop === undefined || crop.growth < 1 || health === undefined || skills === undefined) {
    return cancelJob(world, colonistId);
  }

  const speed = getWorkSpeedWithModifiers(
    skills[config.work.growing.skill],
    getCapacities(health, config.health),
    getColonistNeedsEffects(world, colonistId, config)?.workSpeedPct ?? 0,
    config.work,
  );
  const trained = trainSkill(world, colonistId, config.work.growing.skill, config);
  const workDone = job.workDone + speed;
  if (workDone < getHarvestWork(crop.crop, config.food)) {
    return setJob(trained, colonistId, { ...job, workDone });
  }

  const item = config.food.crops[crop.crop].item;
  const amount = getHarvestYield(crop, config.food);
  let result = trained;
  if (amount > 0) {
    result = dropItem(result, item, amount, job.target, initialFreshness(item, config.item));
  }
  const cropsByTile = { ...result.cropsByTile };
  delete cropsByTile[String(job.target)];
  result = { ...result, cropsByTile };
  result = releaseReservation(result, job.reservedKey);
  result = setJob(result, colonistId, null);
  const pos = toTilePos(result.map.width, job.target);
  events.push({
    tick,
    kind: 'cropHarvested',
    causeKey: 'labor',
    payload: { crop: crop.crop, x: pos.x, y: pos.y, amount, colonistId },
  });
  return result;
}

/** WLD-109 / FOOD-34/36: cook progress, then hygiene roll -> product drop + bill done, or failure. */
function cookWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'cook' }>,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const building = world.map.buildingsById[job.buildingId];
  const health = world.healthById[colonistId];
  const skills = world.skillsById[colonistId];
  if (building === undefined || health === undefined || skills === undefined) {
    return cancelJob(world, colonistId);
  }

  const speed = getWorkSpeedWithModifiers(
    skills[config.work.cooking.skill],
    getCapacities(health, config.health),
    getColonistNeedsEffects(world, colonistId, config)?.workSpeedPct ?? 0,
    config.work,
  );
  const trained = trainSkill(world, colonistId, config.work.cooking.skill, config);
  const workDone = job.workDone + speed;
  if (workDone < config.food.recipes[job.recipe].workTicks) {
    return setJob(trained, colonistId, { ...job, workDone });
  }

  const completion = resolveCook(trained, job.buildingId, job.recipe, config);
  if (completion === null) return cancelJob(trained, colonistId);
  let result = trained;
  if (completion.rng !== trained.rng.food) {
    result = { ...result, rng: { ...result.rng, food: completion.rng } };
  }
  result = releaseReservation(result, job.reservedKey);
  result = setJob(result, colonistId, null);

  if (completion.failed) {
    events.push({
      tick,
      kind: 'cookingFailed',
      causeKey: 'food',
      payload: { buildingId: job.buildingId, recipe: job.recipe, colonistId },
    });
    return result;
  }

  const colonistTile = tileOf(result, colonistId);
  result = dropItem(
    result,
    completion.product,
    completion.amount,
    colonistTile,
    initialFreshness(completion.product, config.item),
  );
  const key = String(job.buildingId);
  const bills = result.billsByBuildingId[key] ?? [];
  const updated = bills.map((bill) =>
    bill.id === job.billId ? { ...bill, done: bill.done + 1 } : bill,
  );
  result = { ...result, billsByBuildingId: { ...result.billsByBuildingId, [key]: updated } };
  const pos = toTilePos(result.map.width, colonistTile);
  events.push({
    tick,
    kind: 'mealCooked',
    causeKey: 'food',
    payload: {
      buildingId: job.buildingId,
      recipe: job.recipe,
      product: completion.product,
      amount: completion.amount,
      x: pos.x,
      y: pos.y,
      colonistId,
    },
  });
  return result;
}

/** WLD-33: push colonists and ground items off a footprint that just became impassable. */
function displace(world: WorldState, footprint: readonly TileIndex[], config: SimConfig): WorldState {
  const access = getAccessTiles(world.map, footprint, config.map, config.build);
  if (access.length === 0) return world;

  const footprintSet = new Set<TileIndex>(footprint);
  const nearestAccess = (tile: TileIndex): TileIndex => {
    let best = access[0] as TileIndex;
    let bestDistance = manhattan(world.map.width, tile, best);
    for (const candidate of access) {
      const distance = manhattan(world.map.width, tile, candidate);
      if (distance < bestDistance || (distance === bestDistance && candidate < best)) {
        best = candidate;
        bestDistance = distance;
      }
    }
    return best;
  };

  let result = world;
  for (const colonistId of result.colonistIds) {
    const tile = tileOf(result, colonistId);
    if (!footprintSet.has(tile)) continue;
    const push = nearestAccess(tile);
    result = cancelJob(result, colonistId);
    result = {
      ...result,
      positionById: { ...result.positionById, [colonistId]: centerOfTile(result.map.width, push) },
    };
  }

  const onFootprint = Object.keys(result.items)
    .map((itemId) => result.items[itemId])
    .filter((item): item is GroundItem => item !== undefined && footprintSet.has(item.tile))
    .sort((a, b) => a.seq - b.seq);
  if (onFootprint.length === 0) return result;

  const items: Record<ItemId, GroundItem> = { ...result.items };
  for (const item of onFootprint) items[item.id] = { ...item, tile: nearestAccess(item.tile) };
  result = { ...result, items };
  for (const item of onFootprint) {
    const holder = result.reservations['item:' + item.id];
    if (holder !== undefined) result = cancelJob(result, holder);
  }
  return result;
}

/** Runs stage 4 for one able colonist. */
export function runColonistActions(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  const job = world.jobById[colonistId];
  if (job === null || job === undefined) return world;

  const path = world.movementById[colonistId]?.path ?? [];
  if (path.length > 0) {
    const moved = moveAlong(world, colonistId, config, tick);
    const remaining = moved.movementById[colonistId]?.path ?? [];
    const nextJob = moved.jobById[colonistId];
    if (remaining.length === 0 && nextJob !== null && nextJob !== undefined) {
      return arrive(moved, colonistId, config, tick, events);
    }
    return moved;
  }

  if (job.kind === 'move' || isTravelStage(job)) {
    return arrive(world, colonistId, config, tick, events);
  }
  return work(world, colonistId, config, tick, events);
}
