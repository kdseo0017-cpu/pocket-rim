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
import type { CitadelStatus, FortGridTile, GridTileKind, OrdersGrid } from '../orders/types';
import { computeFlowField } from '../pathfinding';
import { computePowerGrid, computePoweredFortCache, readPowerSlots } from '../power';
import type { PowerGrid } from '../power/types';
import type { CombatNavCache, FortDerivedCache, SimConfig, WorldCombatState, WorldState } from './types';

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
    // 개편 R8 WRP-42: the retreat field is built on the first retreat (ensureExitFlow), not on every rebuild.
    exitFlow: null,
    // 개편 R8 CMB-37: the hunt field is built on the first hunt (runEnemyPhase), cached while its goals are unchanged.
    huntFlow: null,
  };
}

/**
 * 개편 R8 WRP-42 the retreat flow field of `nav` (toward its spawn tiles over the same enemy path grid as the approach
 * field), computed when missing. Pure: the same nav + world nav give the same field as an eager build would — this
 * relies on the invariant that a rebuilt `world.nav` always drops the combat nav (step.ts rebuildDerivedCaches
 * `withoutCombatNav` on dirtyFlags.nav), so `world.nav.moveCost` here is the one the nav was built from.
 */
export function ensureExitFlow(nav: CombatNavCache, world: WorldState, config: SimConfig): CombatNavCache {
  if (nav.exitFlow !== null) return nav;
  const enemyGrid = buildEnemyPathGrid(nav.grid, world.nav.moveCost, config.combat);
  return { ...nav, exitFlow: computeFlowField(enemyGrid, nav.spawnTiles) };
}

/**
 * WLD-134 orders grid (ORD-40): a building-layer room-boundary structure is 'wall' when impassable and 'door' when
 * passable (build config flags); every other tile is 'open'.
 */
export function buildOrdersGrid(map: MapState, config: Pick<SimConfig, 'build'>): OrdersGrid {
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

/** 개편 R6 WLD-230: compute the derived fortification cache from the map and its (current) power grid. */
export function computeFortDerived(
  map: MapState,
  grid: PowerGrid,
  config: Pick<SimConfig, 'build'>,
  // 개편 R8 WRP-42: a citadel status already computed for this map (the stage-2a rebuild shares one).
  citadel: CitadelStatus = computeCitadelStatus(buildOrdersGrid(map, config)),
): FortDerivedCache {
  const poweredTiles = computePoweredFortCache(map, grid, config.build, 0).poweredTiles;
  const poweredRampartTiles = poweredTiles.filter((tile) => {
    const kind = map.structures.building[tile] ?? null;
    return kind !== null && config.build.structures[kind].fortification === 'rampart';
  });
  return {
    poweredTiles,
    poweredRampartTiles,
    citadelSealed: citadel.sealed,
    citadelSealedWithoutGate: citadel.sealedWithoutGate,
  };
}

/**
 * 개편 R6 WLD-230: the cached fortification cache — O(1) for the HUD. Recomputed only for a hand-built world without
 * the cache, or while a map change still waits for the next stage-2a rebuild (dirtyFlags power / safeZone).
 */
export function getFortDerived(world: WorldState, config: Pick<SimConfig, 'build' | 'power'>): FortDerivedCache {
  const flags = world.map.dirtyFlags;
  if (world.fortCache !== undefined && world.fortCache !== null && !flags.power && !flags.safeZone) return world.fortCache;
  const grid = flags.power ? computePowerGrid(world.map, config.build, config.power) : world.powerGrid;
  return computeFortDerived(world.map, grid, config);
}

/** 개편 R6 ORD-82: true while the citadel is sealed without any completed gate touching the outside (cached). */
export function isCitadelSealedWithoutGate(world: WorldState, config: Pick<SimConfig, 'build' | 'power'>): boolean {
  return getFortDerived(world, config).citadelSealedWithoutGate;
}

/**
 * 개편 R7 WLD-246 spawn tiles of one map side, ordered from the side's middle outwards (ties ascending index): north =
 * row 0, south = row H − 1 (corners included), west / east = column 0 / W − 1 without the corners. Falls back to
 * listRaidSpawnTiles when the side has no passable tile.
 */
export function listRaidSpawnTilesForDirection(
  map: MapState,
  config: SimConfig,
  direction: import('../storyteller/types').RaidDirection,
): readonly TileIndex[] {
  const { width, height } = map;
  const side: { tile: TileIndex; offset: number }[] = [];
  const midX = (width - 1) / 2;
  const midY = (height - 1) / 2;
  if (direction === 'north' || direction === 'south') {
    const y = direction === 'north' ? 0 : height - 1;
    for (let x = 0; x < width; x++) side.push({ tile: y * width + x, offset: Math.abs(x - midX) });
  } else {
    const x = direction === 'west' ? 0 : width - 1;
    for (let y = 1; y < height - 1; y++) side.push({ tile: y * width + x, offset: Math.abs(y - midY) });
  }
  const open = side.filter((s) => isTilePassable(map, s.tile, config.map, config.build));
  if (open.length === 0) return listRaidSpawnTiles(map, config);
  open.sort((a, b) => a.offset - b.offset || a.tile - b.tile);
  return open.map((s) => s.tile);
}

/** 개편 R7 WLD-248 the planned raid's main attack tile per direction (first tile of WLD-246); [] without a plan. */
export function getRaidMainAttackTiles(world: WorldState, config: SimConfig): readonly TileIndex[] {
  const plan = world.storyteller.plannedRaid;
  if (plan === null) return [];
  return plan.directions.map((d) => listRaidSpawnTilesForDirection(world.map, config, d)[0] as TileIndex);
}
