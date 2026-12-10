/**
 * PR-W3-2A combat world helpers (WLD-131~137). SSOT: docs/spec/world.md §4-14.
 *
 * Pure snapshots of the world for the combat / orders domains: raid spawn tiles (WLD-131), the derived combat
 * navigation (WLD-132 — grid, breachRequired, three flow fields), the orders grid (WLD-134 / ORD-40) and the alarm
 * radar check (STY-21). Every rule reads config tables (ARCH-18 — no kind-id branches).
 */

import { buildCombatGrid, wideRouteExists } from '../combat';
import type { AmmoKindId, CombatGrid } from '../combat/types';
import { isTilePassable, toIndex, toTilePos } from '../map';
import type { MapState, TileIndex } from '../map/types';
import type { GridTileKind, OrdersGrid } from '../orders/types';
import { computeFlowField } from '../pathfinding';
import type { PathGrid } from '../pathfinding/types';
import { readPowerSlots } from '../power';
import type { CombatNavCache, SimConfig, WorldCombatState, WorldState } from './types';

/**
 * WLD-131 spawn (and exit) tiles: the canyon entrance tiles (ascending); a legacy map without canyon meta uses the
 * passable east-edge tiles (x = W - 1), else every passable edge tile (row-major); none when nothing is passable.
 */
export function listRaidSpawnTiles(map: MapState, config: SimConfig): readonly TileIndex[] {
  if (map.canyon !== null) return [...map.canyon.entranceTiles].sort((a, b) => a - b);
  const passable = (i: TileIndex): boolean => isTilePassable(map, i, config.map, config.build);
  const east: TileIndex[] = [];
  for (let y = 0; y < map.height; y++) {
    const i = toIndex(map.width, map.width - 1, y);
    if (passable(i)) east.push(i);
  }
  if (east.length > 0) return east;
  const edge: TileIndex[] = [];
  for (let i = 0; i < map.width * map.height; i++) {
    const x = i % map.width;
    const y = Math.floor(i / map.width);
    if ((x === 0 || y === 0 || x === map.width - 1 || y === map.height - 1) && passable(i)) edge.push(i);
  }
  return edge;
}

/** WLD-132 goal tiles: the gate tile, else the passable 4-neighbours of the shelter hatch (ascending). */
export function listRaidGoalTiles(world: WorldState, config: SimConfig): readonly TileIndex[] {
  if (world.combat.gate !== null) return [world.combat.gate.tile];
  const { map } = world;
  const h = toTilePos(map.width, map.hatchIndex);
  const goals: TileIndex[] = [];
  for (const [dx, dy] of [
    [0, -1],
    [-1, 0],
    [1, 0],
    [0, 1],
  ] as const) {
    const x = h.x + dx;
    const y = h.y + dy;
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
    const i = toIndex(map.width, x, y);
    if (isTilePassable(map, i, config.map, config.build)) goals.push(i);
  }
  return goals.sort((a, b) => a - b);
}

/** WLD-132 breach grid: the movement graph with every breachable tile passable at move cost 1. */
function breachPathGrid(world: WorldState, grid: CombatGrid): PathGrid {
  const { nav } = world;
  const size = nav.width * nav.height;
  const passable = new Uint8Array(size);
  const moveCost = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const breachable = Number(grid.breachable[i]) !== 0;
    passable[i] = Number(nav.passable[i]) !== 0 || breachable ? 1 : 0;
    moveCost[i] = breachable ? 1 : (nav.moveCost[i] ?? 1);
  }
  return { width: nav.width, height: nav.height, passable, moveCost };
}

/** WLD-132 derived combat navigation (CMB-05 grid, CMB-40 breachRequired, PTH-08 approach / breach / exit flows). */
/**
 * WLD-80 / WLD-132: drops the derived combat nav. The key is removed (never set to null) so a running world and a
 * saved → loaded one stay structurally equal (the save never carries the key).
 */
export function withoutCombatNav(world: WorldState): WorldState {
  if (!('combatNav' in world)) return world;
  const { combatNav: _dropped, ...rest } = world;
  return rest;
}

export function buildCombatNav(world: WorldState, config: SimConfig): CombatNavCache {
  const grid = buildCombatGrid(world.map, config.map, config.build, config.combat);
  const spawnTiles = listRaidSpawnTiles(world.map, config);
  const goalTiles = listRaidGoalTiles(world, config);
  return {
    grid,
    breachRequired: !wideRouteExists(grid, spawnTiles, goalTiles, config.combat),
    spawnTiles,
    goalTiles,
    approachFlow: computeFlowField(world.nav, goalTiles),
    breachFlow: computeFlowField(breachPathGrid(world, grid), goalTiles),
    exitFlow: computeFlowField(world.nav, spawnTiles),
  };
}

/**
 * WLD-134 orders grid (ORD-40): a building-layer room-boundary structure is 'wall' when impassable and 'door' when
 * passable (build config flags); every other tile is 'open'.
 */
export function buildOrdersGrid(map: MapState, config: SimConfig): OrdersGrid {
  const tiles: GridTileKind[] = new Array<GridTileKind>(map.width * map.height).fill('open');
  const layer = map.structures.building;
  for (let i = 0; i < tiles.length; i++) {
    const kind = layer[i] ?? null;
    if (kind === null) continue;
    const spec = config.build.structures[kind];
    if (!spec.roomBoundary) continue;
    tiles[i] = spec.passable ? 'door' : 'wall';
  }
  return { width: map.width, height: map.height, tiles };
}

/** STY-21: a completed alarm radar (combatWorld.alarmRadarKinds) that is enabled, not broken and powered. */
export function isAlarmRadarOperating(world: WorldState, config: SimConfig): boolean {
  for (const building of Object.values(world.map.buildingsById)) {
    if (!config.combatWorld.alarmRadarKinds.includes(building.kind)) continue;
    if (!building.enabled) continue;
    const slots = readPowerSlots(building, config.power);
    if (slots.powered && !slots.broken) return true;
  }
  return false;
}

/** WLD-135 / CMB-27 (PR-W3-3B) rounds of a stocked kind in the shared stock (missing field / key = 0). */
export function readAmmoStock(combat: Pick<WorldCombatState, 'ammoStock'>, kind: AmmoKindId): number {
  const value = combat.ammoStock?.[kind];
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}
