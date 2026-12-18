/**
 * 개편 R6 PWR-80~82 — powered fortification cache, nearest BFS radius and connected segment (1B RED tests).
 */
import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../../data/buildConfig';
import { POWER_CONFIG } from '../../data/powerConfig';
import { blankMap, withBatteries } from '../combat/testHelpers';
import type { MapState, StructureKind } from '../map/types';
import { computePowerGrid, computePoweredFortCache, getConnectedFortSegment, nearestPoweredRampartByTile } from './index';

function mapWithFort(): MapState {
  const base = withBatteries(blankMap(20, 10), [{ x: 1, y: 0, stored: 1200 }]);
  const building = [...base.structures.building];
  const put = (tile: number, kind: StructureKind): void => {
    building[tile] = kind;
  };
  // battery footprint (1,0)-(1,1) conducts; hatch 0 conducts; wire 2,0..4,0; rampart 5,0..7,0; gate 8,0
  for (let x = 2; x <= 4; x++) put(x, 'wire');
  put(5, 'rampartWood');
  put(6, 'rampartWood');
  put(7, 'rampartWood');
  put(8, 'gateWood');
  // isolated fortification at (15, 5): it conducts by itself (its own net) and still counts
  put(5 * 20 + 15, 'rampartWood');
  // a non-fortification structure is never a powered fortification
  put(5 * 20 + 10, 'wall');
  return { ...base, structures: { ...base.structures, building } };
}

const map = mapWithFort();
const grid = computePowerGrid(map, BUILD_CONFIG, POWER_CONFIG);

describe('PWR-80 powered fortification tiles', () => {
  it('completed ramparts / gates on a power net count; a non-fortification structure is excluded', () => {
    const cache = computePoweredFortCache(map, grid, BUILD_CONFIG, 12);
    expect(cache.poweredTiles).toEqual([5, 6, 7, 8, 5 * 20 + 15]);
    expect(cache.poweredTiles).not.toContain(5 * 20 + 10);
  });
});

describe('PWR-81 nearestPoweredRampartByTile (multi-source 4-dir BFS, radius inclusive)', () => {
  it('every tile finds its nearest powered fort tile within maxRangeTiles; beyond is -1', () => {
    const cache = computePoweredFortCache(map, grid, BUILD_CONFIG, 12);
    const nearest = nearestPoweredRampartByTile(map, grid, BUILD_CONFIG, 12);
    expect(Array.from(nearest)).toEqual(Array.from(cache.nearestTileByTile));
    // tile (5,3): distance 3 to rampart (5,0) → 5
    expect(cache.nearestTileByTile[3 * 20 + 5]).toBe(5);
    expect(cache.distanceByTile[3 * 20 + 5]).toBe(3);
    // tile (0,9): distance to (5,0) = 14 > 12 → -1
    expect(cache.nearestTileByTile[9 * 20 + 0]).toBe(-1);
    expect(cache.distanceByTile[9 * 20 + 0]).toBe(-1);
    // gate is a powered fortification origin too: (8,2) → 8
    expect(cache.nearestTileByTile[2 * 20 + 8]).toBe(8);
    // a fortification tile itself has distance 0
    expect(cache.distanceByTile[6]).toBe(0);
    expect(cache.nearestTileByTile[6]).toBe(6);
  });
});

describe('PWR-82 getConnectedFortSegment', () => {
  it('collects the connected same-net segment, optionally includes gates, caps length and sorts ascending', () => {
    expect(getConnectedFortSegment(map, grid, BUILD_CONFIG, 6, 8, false)).toEqual([5, 6, 7]);
    expect(getConnectedFortSegment(map, grid, BUILD_CONFIG, 6, 8, true)).toEqual([5, 6, 7, 8]);
    expect(getConnectedFortSegment(map, grid, BUILD_CONFIG, 6, 2, false)).toEqual([5, 6]);
    expect(getConnectedFortSegment(map, grid, BUILD_CONFIG, 5 * 20 + 15, 8, true)).toEqual([5 * 20 + 15]);
    expect(getConnectedFortSegment(map, grid, BUILD_CONFIG, 5 * 20 + 10, 8, true)).toEqual([]);
    expect(getConnectedFortSegment(map, grid, BUILD_CONFIG, 0, 8, true)).toEqual([]);
  });
});
