/**
 * PR-W3-2A combat world helpers (WLD-131~137). SSOT: docs/spec/world.md §4-14.
 *
 * Pure snapshots of the world for the combat / orders domains: raid spawn tiles (WLD-131), the derived combat
 * navigation (WLD-132 — grid, enemy path grid, two flow fields; PR-R), the orders grid (WLD-134 / ORD-40) and the alarm
 * radar check (STY-21). Every rule reads config tables (ARCH-18 — no kind-id branches).
 */

import { buildCombatGrid, buildEnemyPathGrid } from '../combat';
import type { AmmoKindId } from '../combat/types';
import { getTileTraversal, isTilePassable, toIndex, toTilePos } from '../map';
import type { MapState, TileIndex } from '../map/types';
import { computeCitadelStatus } from '../orders';
import type { FortGridTile, GridTileKind, OrdersGrid } from '../orders/types';
import { computeFlowField } from '../pathfinding';
import { readPowerSlots } from '../power';
import type { CombatNavCache, SimConfig, WorldCombatState, WorldState } from './types';

/**
 * Overhaul R0 WLD-169 spawn (and exit) tiles: every passable map-edge tile (x = 0 / W - 1 or y = 0 / H - 1),
 * ascending (row-major); none when nothing is passable. The canyon-entrance branch is deleted with the canyon map.
 */
export function listRaidSpawnTiles(map: MapState, config: SimConfig): readonly TileIndex[] {
  const passable = (i: TileIndex): boolean => isTilePassable(map, i, config.map, config.build);
  const edge: TileIndex[] = [];
  for (let i = 0; i < map.width * map.height; i++) {
    const x = i % map.width;
    const y = Math.floor(i / map.width);
    if ((x === 0 || y === 0 || x === map.width - 1 || y === map.height - 1) && passable(i)) edge.push(i);
  }
  return edge;
}

/**
 * WLD-132 / WLD-133 (PR-R) goal tiles: the 4-neighbours of the shelter hatch passable on the enemy grid (MAP-74 enemy
 * 'open' or 'breakable'), ascending — walls around the hatch never empty it. (The gate is gone.)
 */
export function listRaidGoalTiles(world: WorldState, config: SimConfig): readonly TileIndex[] {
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
    if (getTileTraversal(map, i, 'enemy', config.map, config.build) !== 'blocked') goals.push(i);
  }
  return goals.sort((a, b) => a - b);
}

/**
 * WLD-80 / WLD-132: drops the derived combat nav. The key is removed (never set to null) so a running world and a
 * saved → loaded one stay structurally equal (the save never carries the key).
 */
export function withoutCombatNav(world: WorldState): WorldState {
  if (!('combatNav' in world)) return world;
  const { combatNav: _dropped, ...rest } = world;
  return rest;
}

/**
 * WLD-132 ② derived combat navigation (PR-R): CMB-05 grid → CMB-46 enemy path grid (open cost = world.nav.moveCost)
 * → PTH-08 approach (goal tiles) / exit (spawn tiles) flow fields over it.
 */
export function buildCombatNav(world: WorldState, config: SimConfig): CombatNavCache {
  const grid = buildCombatGrid(world.map, config.map, config.build, config.combat);
  const enemyGrid = buildEnemyPathGrid(grid, world.nav.moveCost, config.combat);
  const spawnTiles = listRaidSpawnTiles(world.map, config);
  const goalTiles = listRaidGoalTiles(world, config);
  return {
    grid,
    spawnTiles,
    goalTiles,
    approachFlow: computeFlowField(enemyGrid, goalTiles),
    exitFlow: computeFlowField(enemyGrid, spawnTiles),
  };
}

/**
 * WLD-134 orders grid (ORD-40): a building-layer room-boundary structure is 'wall' when impassable and 'door' when
 * passable (build config flags); every other tile is 'open'.
 */
export function buildOrdersGrid(map: MapState, config: SimConfig): OrdersGrid {
  const tiles: GridTileKind[] = new Array<GridTileKind>(map.width * map.height).fill('open');
  const fortifications: FortGridTile[] = new Array<FortGridTile>(map.width * map.height).fill('none');
  const layer = map.structures.building;
  for (let i = 0; i < tiles.length; i++) {
    const kind = layer[i] ?? null;
    if (kind === null) continue;
    const spec = config.build.structures[kind];
    if (spec.fortification !== undefined) fortifications[i] = spec.fortification;
    if (!spec.roomBoundary) continue;
    tiles[i] = spec.passable ? 'door' : 'wall';
  }
  return { width: map.width, height: map.height, tiles, fortifications, hatchIndex: map.hatchIndex };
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

/** 개편 R6 ORD-82: true while the citadel is sealed without any completed gate touching the outside. */
export function isCitadelSealedWithoutGate(world: WorldState, config: SimConfig): boolean {
  return computeCitadelStatus(buildOrdersGrid(world.map, config)).sealedWithoutGate;
}
