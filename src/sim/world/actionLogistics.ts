import {
  addDelivery,
  getAccessTiles,
  getBlueprintFootprint,
  getBuildingFootprint,
  toTilePos,
} from '../map';
import { findPathToAny } from '../pathfinding';
import { readPowerSlots, writePowerSlots } from '../power';
import {
  cancelJob,
  releaseReservation,
  setJob,
  setMovementPath,
  tileOf,
  withMap,
} from './jobPrimitives';
import { depositToStorage } from './storage';
import type {
  ColonistId,
  GroundItem,
  ItemId,
  Job,
  SimConfig,
  SimEventDraft,
  WorldState,
} from './types';

export function arriveDeliver(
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

export function arriveHaul(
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
    const destinationTile = world.map.hatchIndex;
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

/** WLD-55: shelter fuel -> an auto-refuelling generator (mirrors the deliver job). */
export function arriveRefuel(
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
