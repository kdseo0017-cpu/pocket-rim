/**
 * PR-W3-2A combat world helpers (WLD-131~137). SSOT: docs/spec/world.md §4-14.
 *
 * PHASE-1 COMPILE STUB (PR-W3-2A 1B): no spawn tiles, an empty combat nav (all-unreachable flow fields), an all-open
 * orders grid and no operating radar. Implemented in stage 2 (worker) together with the stepWorld combat pipeline.
 */

import type { OrdersGrid } from '../orders/types';
import type { FlowField } from '../pathfinding/types';
import type { CombatNavCache, SimConfig, WorldState } from './types';
import type { MapState, TileIndex } from '../map/types';

function emptyFlow(width: number, height: number): FlowField {
  return {
    width,
    height,
    distance: new Float32Array(width * height).fill(Infinity),
    nextTile: new Int32Array(width * height).fill(-1),
  };
}

export function listRaidSpawnTiles(_map: MapState, _config: SimConfig): readonly TileIndex[] {
  return [];
}

export function buildCombatNav(world: WorldState, _config: SimConfig): CombatNavCache {
  const { width, height } = world.map;
  const size = width * height;
  return {
    grid: {
      width,
      height,
      passable: new Uint8Array(size),
      blocksSight: new Uint8Array(size),
      cover: new Float32Array(size),
      standCover: new Float32Array(size),
      standAccuracyBonus: new Float32Array(size),
      breachable: new Uint8Array(size),
    },
    breachRequired: false,
    spawnTiles: [],
    goalTiles: [],
    approachFlow: emptyFlow(width, height),
    breachFlow: emptyFlow(width, height),
    exitFlow: emptyFlow(width, height),
  };
}

export function buildOrdersGrid(map: MapState, _config: SimConfig): OrdersGrid {
  return { width: map.width, height: map.height, tiles: new Array<'open'>(map.width * map.height).fill('open') };
}

export function isAlarmRadarOperating(_world: WorldState, _config: SimConfig): boolean {
  return false;
}
