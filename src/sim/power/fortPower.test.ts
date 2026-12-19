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
  // isolated fortification at (15, 5): it conducts by itself (its own battery-less net) and never counts (PWR-80)
  put(5 * 20 + 15, 'rampartWood');
  // a non-fortification structure is never a powered fortification
  put(5 * 20 + 10, 'wall');
  return { ...base, structures: { ...base.structures, building } };
}

const map = mapWithFort();
const grid = computePowerGrid(map, BUILD_CONFIG, POWER_CONFIG);

describe('PWR-80 powered fortification tiles', () => {
  it('only completed ramparts / gates on a battery net count; an isolated fortification and a wall are excluded', () => {
    const cache = computePoweredFortCache(map, grid, BUILD_CONFIG, 12);
    expect(cache.poweredTiles).toEqual([5, 6, 7, 8]);
    expect(cache.poweredTiles).not.toContain(5 * 20 + 15);
    expect(cache.poweredTiles).not.toContain(5 * 20 + 10);
  });

  it('a wired fortification net without any battery does not count (hatch alone is not a battery)', () => {
    // Same layout without the battery: hatch 0 + wires + ramparts form one net that holds no battery-role building.
    const noBattery: MapState = { ...map, buildingsById: {}, buildingIdByTile: new Int32Array(map.width * map.height).fill(-1) };
    const g = computePowerGrid(noBattery, BUILD_CONFIG, POWER_CONFIG);
    expect(g.nets.some((n) => n.hasBattery)).toBe(false);
    expect(computePoweredFortCache(noBattery, g, BUILD_CONFIG, 12).poweredTiles).toEqual([]);
    expect(getConnectedFortSegment(noBattery, g, BUILD_CONFIG, 6, 8, true)).toEqual([]);
  });

  it('cutting the wire (debris does not conduct) drops the cut-off part of the ring', () => {
    // A destroyed wire tile: the structure is gone and a debris object (conductsPower false) is left (MAP-71).
    const building = [...map.structures.building];
    building[3] = null;
    const objects = map.objects.map((o, i) => (i === 3 ? ('debris' as const) : o));
    const cut: MapState = { ...map, objects, structures: { ...map.structures, building } };
    const g = computePowerGrid(cut, BUILD_CONFIG, POWER_CONFIG);
    expect(computePoweredFortCache(cut, g, BUILD_CONFIG, 12).poweredTiles).toEqual([]);
  });

  it('the battery net flag is set on exactly the nets holding a battery building', () => {
    const batteryNet = grid.netByTile[5] ?? -1;
    const isolatedNet = grid.netByTile[5 * 20 + 15] ?? -1;
    expect(batteryNet).toBeGreaterThanOrEqual(0);
    expect(isolatedNet).toBeGreaterThanOrEqual(0);
    expect(grid.nets[batteryNet]?.hasBattery).toBe(true);
    expect(grid.nets[isolatedNet]?.hasBattery).toBe(false);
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
    expect(getConnectedFortSegment(map, grid, BUILD_CONFIG, 5 * 20 + 15, 8, true)).toEqual([]);
    expect(getConnectedFortSegment(map, grid, BUILD_CONFIG, 5 * 20 + 10, 8, true)).toEqual([]);
    expect(getConnectedFortSegment(map, grid, BUILD_CONFIG, 0, 8, true)).toEqual([]);
  });
});
