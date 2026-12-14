import { evaluateHealth } from '../health';
import type { HealthContext, HealthState, HealthStatus } from '../health/types';
import { isTilePassable, toIndex, toTilePos } from '../map';
import type { GrowingCropId, MapState, TileIndex } from '../map/types';
import type { ItemKindId } from '../items/types';
import type { ColonistId, GroundItem, Job, SimConfig, TargetKey, Vec2, WorldState } from './types';

/** Every colonist is evaluated with the same neutral context (WLD-61). */
const COLONIST_HEALTH_CONTEXT: HealthContext = {
  faction: 'colonist',
  activity: 'other',
  hoursSinceCombatEnded: null,
};

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

/** Tile index of floor(x), floor(y) (WLD-22). Unknown colonist => -1. */
export function tileOf(world: WorldState, colonistId: ColonistId): TileIndex {
  const position = world.positionById[colonistId];
  if (position === undefined) return -1;
  return tileIndexAt(world.map.width, position);
}

export function tileIndexAt(width: number, position: Vec2): TileIndex {
  return toIndex(width, Math.floor(position.x), Math.floor(position.y));
}

export function centerOfTile(width: number, tile: TileIndex): Vec2 {
  const pos = toTilePos(width, tile);
  return { x: pos.x + 0.5, y: pos.y + 0.5 };
}

/** In-bounds 4-neighbours in fixed order: up, left, right, down (ARCH-09). */
export function neighboursOf(width: number, height: number, tile: TileIndex): readonly TileIndex[] {
  const pos = toTilePos(width, tile);
  const result: TileIndex[] = [];
  if (pos.y > 0) result.push(tile - width);
  if (pos.x > 0) result.push(tile - 1);
  if (pos.x + 1 < width) result.push(tile + 1);
  if (pos.y + 1 < height) result.push(tile + width);
  return result;
}

export function passableNeighbours(map: MapState, tile: TileIndex, config: SimConfig): readonly TileIndex[] {
  return neighboursOf(map.width, map.height, tile).filter((index) =>
    isTilePassable(map, index, config.map, config.build),
  );
}

export function manhattan(width: number, a: TileIndex, b: TileIndex): number {
  const pa = toTilePos(width, a);
  const pb = toTilePos(width, b);
  return Math.abs(pa.x - pb.x) + Math.abs(pa.y - pb.y);
}

/** WLD-108: `tile` is a tile of a growing zone whose crop is still `crop`. */
export function isGrowingZoneTile(world: WorldState, tile: TileIndex, crop: GrowingCropId): boolean {
  for (const zone of Object.values(world.map.zonesById)) {
    if (zone.kind !== 'growing' || zone.crop !== crop) continue;
    if (zone.tiles.includes(tile)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Health helpers
// ---------------------------------------------------------------------------

export function colonistStatus(health: HealthState, config: SimConfig): HealthStatus {
  return evaluateHealth(health, [], COLONIST_HEALTH_CONTEXT, config.health);
}

/** WLD-61 `able`: alive and not incapacitated. */
export function isColonistAble(world: WorldState, colonistId: ColonistId, config: SimConfig): boolean {
  const health = world.healthById[colonistId];
  if (health === undefined) return false;
  const status = colonistStatus(health, config);
  return status.alive && !status.incapacitated;
}

// ---------------------------------------------------------------------------
// State update helpers (copy-on-write; never mutate the input)
// ---------------------------------------------------------------------------

export function withMap(world: WorldState, map: MapState): WorldState {
  return map === world.map ? world : { ...world, map };
}

export function setMovementPath(world: WorldState, colonistId: ColonistId, path: readonly TileIndex[]): WorldState {
  const current = world.movementById[colonistId];
  if (current !== undefined && current.path === path) return world;
  return { ...world, movementById: { ...world.movementById, [colonistId]: { path } } };
}

export function setJob(world: WorldState, colonistId: ColonistId, job: Job | null): WorldState {
  if ((world.jobById[colonistId] ?? null) === job) return world;
  return { ...world, jobById: { ...world.jobById, [colonistId]: job } };
}

export function releaseReservation(world: WorldState, key: TargetKey): WorldState {
  if (world.reservations[key] === undefined) return world;
  const reservations: Record<TargetKey, ColonistId> = { ...world.reservations };
  delete reservations[key];
  return { ...world, reservations };
}

/** Adds a ground item when `amount > 0` (WLD-51/93). */
export function dropItem(
  world: WorldState,
  itemKind: ItemKindId,
  amount: number,
  tile: TileIndex,
  freshness: number | null,
): WorldState {
  if (!(amount > 0)) return world;
  const seq = world.nextItemSeq;
  const item: GroundItem = { id: 'i' + seq, seq, itemKind, amount, tile, freshness };
  return {
    ...world,
    items: { ...world.items, [item.id]: item },
    nextItemSeq: seq + 1,
  };
}

/** WLD-51: release the reservation, clear the job / path and drop what is carried. */
export function cancelJob(world: WorldState, colonistId: ColonistId): WorldState {
  const job = world.jobById[colonistId] ?? null;
  const carry = world.carryById[colonistId] ?? null;

  let result = world;
  if (job !== null) {
    if (job.reservedKey !== null) result = releaseReservation(result, job.reservedKey);
    // WLD-104: a haul toward a stockpile slot also holds `slot:<tile>`.
    if (job.kind === 'haul' && job.slotKey !== null) result = releaseReservation(result, job.slotKey);
    // WLD-137: a rescue also holds the target bed (`bed:<id>`, shared with WLD-107 sleep).
    if (job.kind === 'rescue') result = releaseReservation(result, 'bed:' + job.bedId);
    result = setJob(result, colonistId, null);
  }
  const movement = result.movementById[colonistId];
  if (movement !== undefined && movement.path.length > 0) {
    result = setMovementPath(result, colonistId, []);
  }
  // WLD-109: a cook already fetched some ingredients -> drop them like any carried stack (never lost).
  if (job !== null && job.kind === 'cook') {
    for (let i = 0; i < job.fetched; i++) {
      const ingredient = job.ingredients[i];
      if (ingredient === undefined) continue;
      result = dropItem(
        result,
        ingredient.itemKind,
        ingredient.amount,
        tileOf(result, colonistId),
        ingredient.freshness,
      );
    }
  }
  if (carry !== null) {
    result = dropItem(result, carry.itemKind, carry.amount, tileOf(result, colonistId), carry.freshness);
    result = { ...result, carryById: { ...result.carryById, [colonistId]: null } };
  }
  return result;
}

/**
 * WLD-30~33 the job's current stage walks a path (stage-4 movement). Lives here, not in actionMove.ts, so gait.ts
 * (WLD-142 getTravelCharacter) and actionMove.ts (which reads getGaitMode) do not import each other (PR-GAIT).
 */
export function isTravelStage(job: Job): boolean {
  switch (job.kind) {
    case 'harvest':
    case 'build':
    case 'repair':
    case 'repairStructure':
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
