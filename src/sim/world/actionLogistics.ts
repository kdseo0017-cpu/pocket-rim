import { mergeStacks } from '../items';
import {
  addDelivery,
  getAccessTiles,
  getBlueprintFootprint,
  getBuildingFootprint,
  toTilePos,
} from '../map';
import { findPathToAny } from '../pathfinding';
import { readPowerSlots, writePowerSlots } from '../power';
import type { TileIndex } from '../map/types';
import {
  cancelJob,
  dropItem,
  releaseReservation,
  setJob,
  setMovementPath,
  tileOf,
  withMap,
} from './jobPrimitives';
import { getStorageRank } from './shelfIndex';
import { depositToStorage } from './storage';
import { itemsByTile, shelfRoom } from './supply';
import type {
  CarriedStack,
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

/**
 * WLD-191 / WLD-104 puts a carried stack down on a shelf tile. A still valid shelf (the class has a rank there, no other
 * kind lies there) merges into the same-kind stack (overflow as a new stack); otherwise the stack is dropped as it is.
 */
function placeOnShelf(world: WorldState, tile: TileIndex, stack: CarriedStack, config: SimConfig): WorldState {
  let same: GroundItem | undefined;
  let otherKind = false;
  for (const item of Object.values(world.items)) {
    if (item === undefined || item.tile !== tile) continue;
    // 개편 R7 WLD-272: never merge into a crate stack (out only — R7 독립 검수 B3); a crate occupies the tile.
    if (item.itemKind === stack.itemKind && item.inCrate !== true) {
      if (same === undefined || item.seq < same.seq) same = item;
    } else {
      otherKind = true;
    }
  }
  if (otherKind || getStorageRank(world.map, { kind: 'tile', tile }, stack.itemKind, config) < 1 || same === undefined) {
    return dropItem(world, stack.itemKind, stack.amount, tile, stack.freshness);
  }
  const merge = mergeStacks(
    stack.itemKind,
    { amount: same.amount, freshness: same.freshness },
    { amount: stack.amount, freshness: stack.freshness },
    config.item,
  );
  let result: WorldState = {
    ...world,
    items: { ...world.items, [same.id]: { ...same, amount: merge.merged.amount, freshness: merge.merged.freshness } },
  };
  if (merge.overflow !== null) {
    result = dropItem(result, stack.itemKind, merge.overflow.amount, tile, merge.overflow.freshness);
  }
  return result;
}

/** WLD-191 hatch storage -> a shelf tile of a higher rank (pick-up at the hatch, drop on the shelf). */
export function arriveUnload(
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
    let storageFreshness = world.storageFreshness;
    if (nextCount === 0 && storageFreshness[job.itemKind] !== undefined) {
      const remaining = { ...storageFreshness };
      delete remaining[job.itemKind];
      storageFreshness = remaining;
    }
    let result: WorldState = {
      ...world,
      storage: { ...world.storage, [job.itemKind]: nextCount },
      storageFreshness,
      carryById: { ...world.carryById, [colonistId]: { itemKind: job.itemKind, amount: take, freshness } },
    };
    result = setJob(result, colonistId, { ...job, amount: take, stage: 'toSlot' });
    return setMovementPath(result, colonistId, path);
  }

  const carry = world.carryById[colonistId] ?? null;
  let result = world;
  if (carry !== null) result = placeOnShelf(result, job.tile, carry, config);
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
    const shelf = job.destination.kind === 'shelf' ? job.destination.tile : null;
    const destinationTile = shelf ?? world.map.hatchIndex;
    const path = findPathToAny(world.nav, start, [destinationTile]);
    if (path.length === 0 && start !== destinationTile) return cancelJob(world, colonistId);
    // WLD-191: never carry more than the shelf can still take (its `slot:<tile>` is ours, so ignore that reservation).
    const room = shelf === null ? Infinity : shelfRoom(world, shelf, item.itemKind, itemsByTile(world), config, true);
    const take = Math.min(item.amount, config.work.carryCapacity, room);
    if (!(take > 0)) return cancelJob(world, colonistId);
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

  if (job.destination.kind === 'shelf') {
    let result = carry === null ? world : placeOnShelf(world, job.destination.tile, carry, config);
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
