import { getCapacities } from '../health';
import {
  getAccessTiles,
  getBlueprintFootprint,
  getBuildingFootprint,
  getTargetFootprint,
  getTileSpeed,
  isTilePassable,
  toTilePos,
} from '../map';
import type { TileIndex } from '../map/types';
import { findPathToAny } from '../pathfinding';
import { readPowerSlots } from '../power';
import { isRaining } from '../temp';
import {
  cancelJob,
  centerOfTile,
  colonistStatus,
  manhattan,
  setMovementPath,
  tileIndexAt,
  tileOf,
} from './jobPrimitives';
import { getColonistNeedsEffects } from './needsWorld';
import { startEatingAt } from './actionLifeCook';
import { rescueGoals, tendGoals } from './medicine';
import { applyPercentModifier, getMoveSpeed } from './speeds';
import type { ColonistId, GroundItem, ItemId, Job, SimConfig, WorldState } from './types';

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
      if (job.stage === 'toTable') return job.table === null ? [] : [job.table.tile];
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
    case 'research': {
      const building = world.map.buildingsById[job.benchId];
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
    case 'tend':
      return job.stage === 'work' ? [] : tendGoals(world, job.patientId, config);
    case 'rescue':
      return rescueGoals(world, job);
  }
}

export function isTravelStage(job: Job): boolean {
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
      return job.stage === 'travel' || job.stage === 'toTable';
    case 'sleep':
      return job.stage === 'travel';
    case 'sow':
    case 'harvestCrop':
      return job.stage === 'travel';
    case 'cook':
      return job.stage !== 'work';
    case 'research':
      return job.stage === 'travel';
    case 'tend':
      return job.stage === 'travel';
    case 'rescue':
      return true;
  }
}

/** WLD-30~33 movement for one tick. */
export function moveAlong(world: WorldState, colonistId: ColonistId, config: SimConfig, tick: number): WorldState {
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
    // PR-GAIT 1B MINIMAL COMPILE STUB (behaviour unchanged): stage 2 passes getGaitMode(world, colonistId, config).
    getMoveSpeed(status.painPenalty, capacities, tileSpeed, 'walk', config.movement),
    movePercent,
  );
  if (!(budget > 0)) return world;

  let position = initialPosition;
  let path: readonly TileIndex[] = initialPath;
  let repathed = false;
  let cancelled = false;
  let eatInPlace: Extract<Job, { kind: 'eat' }> | null = null;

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
        // W2-4: a blocked route to the table eats on the spot instead of cancelling (the load is never dropped).
        if (job.kind === 'eat' && job.stage === 'toTable') eatInPlace = job;
        else if (!goals.includes(start)) cancelled = true;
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
  if (eatInPlace !== null) result = startEatingAt(result, colonistId, { ...eatInPlace, table: null }, tick);
  return result;
}

/** WLD-33: push colonists and ground items off a footprint that just became impassable. */
export function displace(world: WorldState, footprint: readonly TileIndex[], config: SimConfig): WorldState {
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
