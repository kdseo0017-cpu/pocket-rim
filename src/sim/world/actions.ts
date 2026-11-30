import { getCapacities } from '../health';
import {
  addBlueprintWork,
  addDelivery,
  addDesignationWork,
  completeBlueprint,
  completeHarvest,
  getBlueprintWork,
  getDesignationWork,
  getTileSpeed,
  isTilePassable,
  RESOURCE_IDS,
  toTilePos,
} from '../map';
import type { TileIndex } from '../map/types';
import { findPathToAny } from '../pathfinding';
import type { ColonistId, GroundItem, ItemId, Job, SimConfig, SimEvent, WorldState } from './types';
import {
  cancelJob,
  centerOfTile,
  colonistStatus,
  dropItem,
  neighboursOf,
  passableNeighbours,
  releaseReservation,
  setJob,
  setMovementPath,
  tileIndexAt,
  tileOf,
  withMap,
} from './jobs';
import { getMoveSpeed, getWorkSpeed } from './speeds';

// ---------------------------------------------------------------------------
// Stage 4 (WLD-45)
// ---------------------------------------------------------------------------

/** Goal tiles for the current job stage; null = the job can no longer be served (cancel). */
function jobGoals(world: WorldState, job: Job, config: SimConfig): readonly TileIndex[] | null {
  switch (job.kind) {
    case 'harvest':
    case 'build':
      return passableNeighbours(world.map, job.target, config);
    case 'deliver':
      return job.stage === 'toStorage'
        ? [world.map.hatchIndex]
        : passableNeighbours(world.map, job.target, config);
    case 'haul': {
      if (job.stage === 'toItem') {
        const item = world.items[job.itemId];
        return item === undefined ? null : [item.tile];
      }
      return [world.map.hatchIndex];
    }
    case 'move':
      return [job.goal];
  }
}

function isTravelStage(job: Job): boolean {
  switch (job.kind) {
    case 'harvest':
    case 'build':
      return job.stage === 'travel';
    case 'deliver':
    case 'haul':
      return true;
    case 'move':
      return true;
  }
}

/** WLD-30~33 movement for one tick. */
function moveAlong(world: WorldState, colonistId: ColonistId, config: SimConfig): WorldState {
  const initialPath = world.movementById[colonistId]?.path ?? [];
  if (initialPath.length === 0) return world;
  const health = world.healthById[colonistId];
  const initialPosition = world.positionById[colonistId];
  const firstTile = initialPath[0];
  if (health === undefined || initialPosition === undefined || firstTile === undefined) return world;

  const status = colonistStatus(health, config);
  const capacities = getCapacities(health, config.health);
  const tileSpeed = getTileSpeed(world.map, firstTile, config.movement);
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
  events: SimEvent[],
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
  }
}

function arriveDeliver(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'deliver' }>,
  config: SimConfig,
): WorldState {
  if (job.stage === 'toStorage') {
    const start = tileOf(world, colonistId);
    const goals = passableNeighbours(world.map, job.target, config);
    const path = findPathToAny(world.nav, start, goals);
    if (path.length === 0 && !goals.includes(start)) return cancelJob(world, colonistId);
    const stored = world.storage[job.resource] ?? 0;
    const take = Math.min(job.amount, stored);
    if (!(take > 0)) return cancelJob(world, colonistId);
    let result: WorldState = {
      ...world,
      storage: { ...world.storage, [job.resource]: stored - take },
      carryById: { ...world.carryById, [colonistId]: { resource: job.resource, amount: take } },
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
  events: SimEvent[],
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
      carryById: { ...world.carryById, [colonistId]: { resource: item.resource, amount: take } },
    };
    result = releaseReservation(result, 'item:' + job.itemId);
    result = setJob(result, colonistId, { ...job, reservedKey: null, stage: 'toStorage' });
    return setMovementPath(result, colonistId, path);
  }

  const carry = world.carryById[colonistId] ?? null;
  if (carry === null) return setJob(world, colonistId, null);
  let result: WorldState = {
    ...world,
    storage: { ...world.storage, [carry.resource]: (world.storage[carry.resource] ?? 0) + carry.amount },
    carryById: { ...world.carryById, [colonistId]: null },
  };
  result = setJob(result, colonistId, null);
  events.push({
    tick,
    kind: 'itemsStored',
    causeKey: 'labor',
    payload: { resource: carry.resource, amount: carry.amount, colonistId },
  });
  return result;
}

/** WLD-45~47/50 work progress. */
function work(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
  tick: number,
  events: SimEvent[],
): WorldState {
  const job = world.jobById[colonistId];
  if (job === null || job === undefined) return world;
  if (job.kind === 'harvest') return harvestWork(world, colonistId, job, config, tick, events);
  if (job.kind === 'build') return buildWork(world, colonistId, job, config, tick, events);
  return world;
}

function harvestWork(
  world: WorldState,
  colonistId: ColonistId,
  job: Extract<Job, { kind: 'harvest' }>,
  config: SimConfig,
  tick: number,
  events: SimEvent[],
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
    if (amount > 0) result = dropItem(result, resource, amount, job.target);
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
  events: SimEvent[],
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

  result = withMap(result, completeBlueprint(result.map, job.blueprintKey, config.build));
  result = releaseReservation(result, job.reservedKey);
  result = setJob(result, colonistId, null);
  const pos = toTilePos(result.map.width, blueprint.tile);
  events.push({
    tick,
    kind: 'structureCompleted',
    causeKey: 'labor',
    payload: { structure: blueprint.kind, x: pos.x, y: pos.y, colonistId },
  });
  if (config.build.structures[blueprint.kind].passable === false) {
    result = displace(result, blueprint.tile, config);
  }
  return result;
}

/** WLD-33: push colonists and ground items off a tile that just became impassable. */
function displace(world: WorldState, tile: TileIndex, config: SimConfig): WorldState {
  const push = neighboursOf(world.map.width, world.map.height, tile).find((index) =>
    isTilePassable(world.map, index, config.map, config.build),
  );
  if (push === undefined) return world;

  let result = world;
  for (const colonistId of result.colonistIds) {
    if (tileOf(result, colonistId) !== tile) continue;
    result = cancelJob(result, colonistId);
    result = {
      ...result,
      positionById: { ...result.positionById, [colonistId]: centerOfTile(result.map.width, push) },
    };
  }

  const onTile = Object.keys(result.items)
    .map((itemId) => result.items[itemId])
    .filter((item): item is GroundItem => item !== undefined && item.tile === tile)
    .sort((a, b) => a.seq - b.seq);
  if (onTile.length === 0) return result;

  const items: Record<ItemId, GroundItem> = { ...result.items };
  for (const item of onTile) items[item.id] = { ...item, tile: push };
  result = { ...result, items };
  for (const item of onTile) {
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
  events: SimEvent[],
): WorldState {
  const job = world.jobById[colonistId];
  if (job === null || job === undefined) return world;

  const path = world.movementById[colonistId]?.path ?? [];
  if (path.length > 0) {
    const moved = moveAlong(world, colonistId, config);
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
