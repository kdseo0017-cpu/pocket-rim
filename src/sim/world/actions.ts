import { getCapacities } from '../health';
import { initialFreshness } from '../items';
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
import { findPathToAny } from '../pathfinding';
import { readPowerSlots, writePowerSlots } from '../power';
import { isRaining } from '../temp';
import type {
  ColonistId,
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
  tileIndexAt,
  tileOf,
  withMap,
} from './jobs';
import { getMoveSpeed, getWorkSpeed } from './speeds';
import { depositToStorage } from './storage';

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
      if (job.stage === 'toStorage') return [world.map.hatchIndex];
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
      return [world.map.hatchIndex];
    }
    case 'refuel': {
      const building = world.map.buildingsById[job.buildingId];
      if (building === undefined) return null;
      if (job.stage === 'toStorage') return [world.map.hatchIndex];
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
    // W2-2 phase-1 compile stub (new job kinds, implemented in phase 2): no goal => the job is cancelled.
    case 'unload':
    case 'eat':
    case 'sleep':
    case 'sow':
    case 'harvestCrop':
    case 'cook':
      return null;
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
    case 'refuel':
      return true;
    case 'move':
      return true;
    // W2-2 phase-1 compile stub (implemented in phase 2).
    case 'unload':
    case 'eat':
    case 'sleep':
    case 'sow':
    case 'harvestCrop':
    case 'cook':
      return true;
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
  let budget = getMoveSpeed(status.painPenalty, capacities, tileSpeed, config.movement);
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
    case 'refuel':
      return arriveRefuel(world, colonistId, job, config);
    case 'repair':
      if (job.stage !== 'travel') return world;
      return setJob(world, colonistId, { ...job, stage: 'work' });
    // W2-2 phase-1 compile stub (implemented in phase 2).
    case 'unload':
    case 'eat':
    case 'sleep':
    case 'sow':
    case 'harvestCrop':
    case 'cook':
      return world;
  }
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
    const path = findPathToAny(world.nav, start, [world.map.hatchIndex]);
    if (path.length === 0 && start !== world.map.hatchIndex) return cancelJob(world, colonistId);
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
  const speed = getWorkSpeed(skills[skill], getCapacities(health, config.health), config.work);
  let result = withMap(world, addDesignationWork(world.map, job.target, speed));
  const progressed = result.map.designations[String(job.target)];
  if (progressed === undefined) return cancelJob(result, colonistId);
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

  const speed = getWorkSpeed(
    skills[config.work.construction.skill],
    getCapacities(health, config.health),
    config.work,
  );
  let result = withMap(world, addBlueprintWork(world.map, job.blueprintKey, speed));
  const progressed = result.map.blueprints[job.blueprintKey];
  if (progressed === undefined) return cancelJob(result, colonistId);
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

  const speed = getWorkSpeed(
    skills[config.work.construction.skill],
    getCapacities(health, config.health),
    config.work,
  );
  const workDone = job.workDone + speed;
  if (workDone < config.power.repair.workTicks) {
    return setJob(world, colonistId, { ...job, workDone });
  }

  const cost = config.power.repair.cost;
  const affordable = RESOURCE_IDS.every(
    (resource) => (world.storage[resource] ?? 0) >= (cost[resource] ?? 0),
  );
  if (!affordable) return cancelJob(world, colonistId);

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
    ...world,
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
