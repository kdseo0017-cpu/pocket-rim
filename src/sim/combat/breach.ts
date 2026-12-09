/**
 * CMB-40~44 anti-cheese B: wide-route test, bait pillar, contact breach and the repair lock (PR-W3-1).
 *
 * Pure functions over the combat grid snapshot: no input is mutated, no randomness, every number comes from the
 * injected `CombatConfig` (`docs/spec/combat.md`).
 */

import type { BuildingId } from '../map/types';
import type { CombatConfig, CombatEventDraft, CombatGrid, ContactBreachInput, ContactBreachResult, TileIndex } from './types';

/** CMB-40: 1 when the `minPassageWidth` square centred on the tile is all passable (outside the grid counts passable). */
export function computeWideTiles(grid: CombatGrid, config: CombatConfig): Uint8Array {
  const width = grid.width;
  const height = grid.height;
  const wide = new Uint8Array(width * height);
  const half = (config.breach.minPassageWidth - 1) / 2;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let open = true;
      for (let oy = -half; oy <= half && open; oy++) {
        for (let ox = -half; ox <= half; ox++) {
          const nx = x + ox;
          const ny = y + oy;
          // Tiles of the square outside the grid count as passable (enemies come from outside the map).
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          if (!Boolean(grid.passable[ny * width + nx])) {
            open = false;
            break;
          }
        }
      }
      if (open) wide[y * width + x] = 1;
    }
  }

  return wide;
}

/** CMB-40: 4-neighbour BFS over wide tiles from the wide sources to any wide goal (up → left → right → down). */
export function wideRouteExists(
  grid: CombatGrid,
  sources: readonly TileIndex[],
  goals: readonly TileIndex[],
  config: CombatConfig,
): boolean {
  const width = grid.width;
  const height = grid.height;
  const n = width * height;
  const wide = computeWideTiles(grid, config);

  const goalSet = new Uint8Array(n);
  let hasWideGoal = false;
  for (const goal of goals) {
    if (goal < 0 || goal >= n || !wide[goal]) continue;
    goalSet[goal] = 1;
    hasWideGoal = true;
  }
  if (!hasWideGoal) return false;

  const visited = new Uint8Array(n);
  const queue: number[] = [];
  for (const source of sources) {
    if (source < 0 || source >= n || !wide[source] || visited[source] === 1) continue;
    visited[source] = 1;
    queue.push(source);
  }
  if (queue.length === 0) return false;

  const push = (nx: number, ny: number): void => {
    if (nx < 0 || nx >= width || ny < 0 || ny >= height) return;
    const tile = ny * width + nx;
    if (visited[tile] === 1 || !wide[tile]) return;
    visited[tile] = 1;
    queue.push(tile);
  };

  for (let head = 0; head < queue.length; head++) {
    const tile = queue[head] as TileIndex;
    if (goalSet[tile] === 1) return true;
    const x = tile % width;
    const y = Math.floor(tile / width);
    push(x, y - 1);
    push(x - 1, y);
    push(x + 1, y);
    push(x, y + 1);
  }

  return false;
}

/** CMB-41: every 8-neighbour of `tile` is inside the grid and passable. */
export function isBaitPillar(grid: CombatGrid, tile: TileIndex): boolean {
  const width = grid.width;
  const height = grid.height;
  const x = tile % width;
  const y = Math.floor(tile / width);

  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      if (ox === 0 && oy === 0) continue;
      const nx = x + ox;
      const ny = y + oy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) return false;
      if (!Boolean(grid.passable[ny * width + nx])) return false;
    }
  }

  return true;
}

/** CMB-42 / CMB-43: perpendicular breach of breachable tiles (each destroyed tile becomes combat debris). */
export function planContactBreach(input: ContactBreachInput, config: CombatConfig): ContactBreachResult {
  const none: ContactBreachResult = { tiles: [], debrisTiles: [], event: null };
  const { grid, enemyId, enemyTile, contactTile, breachRequired } = input;
  if (!breachRequired) return none;

  const width = grid.width;
  const height = grid.height;
  const ex = enemyTile % width;
  const ey = Math.floor(enemyTile / width);
  const wx = contactTile % width;
  const wy = Math.floor(contactTile / width);

  const dx = ex - wx;
  const dy = ey - wy;
  if (Math.abs(dx) + Math.abs(dy) !== 1) return none;
  if (!Boolean(grid.breachable[contactTile])) return none;
  // CMB-42 (PR-W3-2A): a passable breachable tile (sandbag) is walked over, never a contact target.
  if (Boolean(grid.passable[contactTile])) return none;
  if (isBaitPillar(grid, contactTile)) return none;

  const half = (config.breach.detonationWidth - 1) / 2;
  const tiles: TileIndex[] = [];

  if (dx === 0) {
    // Enemy above / below the contact tile → the row through it.
    for (let x = wx - half; x <= wx + half; x++) {
      if (x < 0 || x >= width || wy < 0 || wy >= height) continue;
      const tile = wy * width + x;
      if (Boolean(grid.breachable[tile])) tiles.push(tile);
    }
  } else {
    // Enemy left / right of the contact tile → the column through it.
    for (let y = wy - half; y <= wy + half; y++) {
      if (wx < 0 || wx >= width || y < 0 || y >= height) continue;
      const tile = y * width + wx;
      if (Boolean(grid.breachable[tile])) tiles.push(tile);
    }
  }

  tiles.sort((a, b) => a - b);
  if (tiles.length === 0) return none;

  return {
    tiles,
    debrisTiles: tiles,
    event: { kind: 'breachDetonated', payload: { enemyId, tiles } },
  };
}

/** CMB-44: a structure hit recently enough is not repairable. */
export function isRepairLockedByCombat(lastHitTick: number | null, tick: number, config: CombatConfig): boolean {
  return lastHitTick !== null && tick - lastHitTick < config.repairLock.ticks;
}

/** CMB-44: repairBlockedByCombat draft with unlockAtTick = lastHitTick + repairLock.ticks. */
export function createRepairBlockedEvent(
  tile: TileIndex,
  buildingId: BuildingId | null,
  lastHitTick: number,
  config: CombatConfig,
): CombatEventDraft {
  return {
    kind: 'repairBlockedByCombat',
    payload: { tile, buildingId, unlockAtTick: lastHitTick + config.repairLock.ticks },
  };
}
