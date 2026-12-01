import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../../data/buildConfig';
import { MAP_CONFIG } from '../../data/mapConfig';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import { createRng } from '../rng';
import * as mapModule from './index';
import {
  addBlueprintWork,
  addDelivery,
  addDesignationWork,
  blueprintKey,
  cancelBlueprints,
  cancelDesignations,
  completeBlueprint,
  completeHarvest,
  computeRooms,
  designate,
  generateMap,
  getBlueprintWork,
  getDesignationWork,
  getMissingCost,
  getTileSpeed,
  isTilePassable,
  placeBlueprints,
  toIndex,
  toTilePos,
  undoLastPlacement,
} from './index';
import { DESIGNATION_KINDS, MAP_OBJECT_IDS, STRUCTURE_KINDS } from './types';
import type {
  MapApi,
  MapObjectId,
  MapState,
  StructureKind,
  StructureLayer,
  TerrainId,
  TilePos,
} from './types';

// ---------------------------------------------------------------------------
// Test helpers (state construction only — no implementation logic)
// ---------------------------------------------------------------------------

const mcfg = MAP_CONFIG;
const bcfg = BUILD_CONFIG;

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
  }
  return value;
}

/**
 * Hand-made map. Characters:
 *   '.' soil, 'r' rock floor, 'T' tree, 'B' berry bush, 'R' rock hill (rock floor), 'V' steel vein
 *   (rock floor), 'U' ruin (soil), 'H' shelter hatch (soil), 'G' geyser (soil).
 */
function makeMap(rows: readonly string[], extra: Partial<MapState> = {}): MapState {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const terrain: TerrainId[] = [];
  const objects: (MapObjectId | null)[] = [];
  let hatchIndex = 0;
  const geyserIndices: number[] = [];
  const objectOf: Record<string, MapObjectId | null> = {
    '.': null,
    r: null,
    T: 'tree',
    B: 'berryBush',
    R: 'rockHill',
    V: 'steelVein',
    U: 'ruin',
    H: 'shelterHatch',
    G: 'geyser',
  };
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      terrain.push(ch === 'r' || ch === 'R' || ch === 'V' ? 'rockFloor' : 'soil');
      objects.push(objectOf[ch] ?? null);
      if (ch === 'H') hatchIndex = y * width + x;
      if (ch === 'G') geyserIndices.push(y * width + x);
    });
  });
  const n = width * height;
  const map: MapState = {
    width,
    height,
    terrain,
    objects,
    structures: {
      building: new Array<StructureKind | null>(n).fill(null),
      floor: new Array<StructureKind | null>(n).fill(null),
      roof: new Array<StructureKind | null>(n).fill(null),
    },
    blueprints: {},
    designations: {},
    ruinParts: {},
    hatchIndex,
    geyserIndices,
    lastPlacement: [],
    gridDirty: false,
    roomIdByTile: new Array<number>(n).fill(-1),
    rooms: [],
    ...extra,
  };
  return deepFreeze(map);
}

/** Returns a copy of `map` with completed structures set directly (test setup only). */
function withStructures(map: MapState, placements: readonly [StructureKind, number, number][]): MapState {
  const building = [...map.structures.building];
  const floor = [...map.structures.floor];
  const roof = [...map.structures.roof];
  const layers: Record<StructureLayer, (StructureKind | null)[]> = { building, floor, roof };
  for (const [kind, x, y] of placements) {
    layers[bcfg.structures[kind].layer][y * map.width + x] = kind;
  }
  return deepFreeze({ ...map, structures: { building, floor, roof } });
}

/** Perimeter tiles of the rectangle [x0, x0 + w) x [y0, y0 + h). */
function ring(x0: number, y0: number, w: number, h: number): TilePos[] {
  const tiles: TilePos[] = [];
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (x === x0 || y === y0 || x === x0 + w - 1 || y === y0 + h - 1) tiles.push({ x, y });
    }
  }
  return tiles;
}

function rect(x0: number, y0: number, w: number, h: number): TilePos[] {
  const tiles: TilePos[] = [];
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) tiles.push({ x, y });
  return tiles;
}

function blankRows(width: number, height: number): string[] {
  return Array.from({ length: height }, () => '.'.repeat(width));
}

const chebyshev = (a: number, b: number, width: number): number => {
  const ax = a % width;
  const bx = b % width;
  return Math.max(Math.abs(ax - bx), Math.abs((a - ax) / width - (b - bx) / width));
};
const manhattan = (a: number, b: number, width: number): number => {
  const ax = a % width;
  const bx = b % width;
  return Math.abs(ax - bx) + Math.abs((a - ax) / width - (b - bx) / width);
};

/** 8-connected components of tiles matching `pred`. */
function components(map: MapState, pred: (i: number) => boolean): number[][] {
  const seen = new Array<boolean>(map.width * map.height).fill(false);
  const result: number[][] = [];
  for (let i = 0; i < map.width * map.height; i++) {
    if (seen[i] || !pred(i)) continue;
    const comp: number[] = [];
    const stack = [i];
    seen[i] = true;
    while (stack.length > 0) {
      const t = stack.pop() as number;
      comp.push(t);
      const tx = t % map.width;
      const ty = (t - tx) / map.width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = tx + dx;
          const ny = ty + dy;
          if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
          const j = ny * map.width + nx;
          if (!seen[j] && pred(j)) {
            seen[j] = true;
            stack.push(j);
          }
        }
      }
    }
    result.push(comp);
  }
  return result;
}

/** Bounding box of a component and whether it is completely filled. */
function boxOf(comp: readonly number[], width: number): { w: number; h: number; filled: boolean } {
  const xs = comp.map((t) => t % width);
  const ys = comp.map((t) => (t - (t % width)) / width);
  const w = Math.max(...xs) - Math.min(...xs) + 1;
  const h = Math.max(...ys) - Math.min(...ys) + 1;
  return { w, h, filled: w * h === comp.length };
}

const SEEDS = [1, 2, 3, 7, 42, 99, 123, 2024, 31337, 65535];
const generated = SEEDS.map((seed) => ({ seed, map: generateMap(createRng(seed), mcfg).map }));
const centerIndex = (m: MapState): number => toIndex(m.width, Math.floor(m.width / 2), Math.floor(m.height / 2));

// ---------------------------------------------------------------------------

describe('map module surface', () => {
  it('implements the MapApi contract', () => {
    const api: MapApi = mapModule;
    expect(typeof api.generateMap).toBe('function');
    expect(typeof api.computeRooms).toBe('function');
  });
});

describe('config spec values', () => {
  it('[F] confirmed values (GDD Block 1)', () => {
    expect(mcfg.minPassageWidth).toBe(3);
    expect(mcfg.rockHills.size).toEqual({ min: 4, max: 7 });
    expect(mcfg.geysers.count).toBe(3);
    expect(mcfg.rooms.indoorRoofRatio).toBe(0.75);
  });

  it('[T] initial values (Claude proposal, 2026-11-30)', () => {
    expect([mcfg.width, mcfg.height]).toEqual([56, 56]);
    expect(mcfg.rockFloor.targetRatio).toBe(0.2);
    expect(mcfg.rockFloor.tolerance).toBe(0.02);
    expect(mcfg.hatch).toEqual({ centerRadius: 4, clearRadius: 6 });
    expect(mcfg.geysers.minSpacing).toBe(16);
    expect(bcfg.structures.wall.cost).toEqual({ stone: 5 });
    expect(bcfg.structures.door.cost).toEqual({ wood: 10 });
    expect(bcfg.structures.floor.cost).toEqual({ stone: 2 });
    expect(bcfg.structures.roof.cost).toEqual({});
    expect(MOVEMENT_CONFIG.structureSpeed).toEqual({ floor: 1.1, door: 0.7 });
  });

  it('OQ-109 base speed = 2.5 tiles per real second at 1x = 0.25 tiles per tick', () => {
    expect(MOVEMENT_CONFIG.baseTilesPerTick * 10).toBeCloseTo(2.5, 12);
  });

  it('GDD §1: ruins give steel more efficiently than steel veins', () => {
    const ruin = mcfg.objects.ruin.harvest;
    const vein = mcfg.objects.steelVein.harvest;
    expect((ruin?.yield.steel ?? 0) / (ruin?.workTicks ?? 1)).toBeGreaterThan(
      (vein?.yield.steel ?? 0) / (vein?.workTicks ?? 1),
    );
  });

  it('MAP-03/20 registries cover every id with structural rules', () => {
    expect(Object.keys(mcfg.objects).sort()).toEqual([...MAP_OBJECT_IDS].sort());
    expect(Object.keys(bcfg.structures).sort()).toEqual([...STRUCTURE_KINDS].sort());
    for (const id of MAP_OBJECT_IDS) {
      const h = mcfg.objects[id].harvest;
      if (h) expect(DESIGNATION_KINDS).toContain(h.designation);
    }
    expect(bcfg.structures.wall).toMatchObject({ layer: 'building', passable: false, roomBoundary: true });
    expect(bcfg.structures.door).toMatchObject({ layer: 'building', passable: true, roomBoundary: true });
    expect(bcfg.structures.floor).toMatchObject({ layer: 'floor', roomBoundary: false });
    expect(bcfg.structures.roof).toMatchObject({ layer: 'roof', roomBoundary: false });
  });
});

describe('MAP-01 grid & coordinates', () => {
  it('MAP-01 row-major index round trip and blueprint key format', () => {
    expect(toIndex(56, 3, 2)).toBe(115);
    expect(toTilePos(56, 115)).toEqual({ x: 3, y: 2 });
    expect(blueprintKey('building', 115)).toBe('building:115');
    expect(blueprintKey('roof', 0)).toBe('roof:0');
  });
});

describe('MAP-04 deterministic generation', () => {
  it('MAP-04 same seed -> deeply equal map and rng; different seeds differ', () => {
    const a = generateMap(createRng(5), mcfg);
    const b = generateMap(createRng(5), mcfg);
    expect(a).toEqual(b);
    expect(a.rng).not.toEqual(createRng(5));
    expect(generateMap(createRng(6), mcfg).map).not.toEqual(a.map);
  });

  it('MAP-04 initial bookkeeping and layer sizes', () => {
    for (const { map } of generated) {
      const n = map.width * map.height;
      expect(map.width).toBe(mcfg.width);
      expect(map.height).toBe(mcfg.height);
      expect(map.terrain.length).toBe(n);
      expect(map.objects.length).toBe(n);
      expect(map.structures.building.every((s) => s === null)).toBe(true);
      expect(map.structures.floor.every((s) => s === null)).toBe(true);
      expect(map.structures.roof.every((s) => s === null)).toBe(true);
      expect(map.blueprints).toEqual({});
      expect(map.designations).toEqual({});
      expect(map.lastPlacement).toEqual([]);
      expect(map.gridDirty).toBe(true);
      expect(map.roomIdByTile.length).toBe(n);
      expect(map.roomIdByTile.every((r) => r === -1)).toBe(true);
      expect(map.rooms).toEqual([]);
    }
  });

  it('MAP-04 the map is plain JSON', () => {
    const { map } = generated[0] as { map: MapState };
    expect(JSON.parse(JSON.stringify(map))).toEqual(map);
  });
});

describe('MAP-05~13 generation invariants (10 seeds)', () => {
  it('MAP-05 exactly one shelter hatch near the centre and an object-free start clearing', () => {
    for (const { map } of generated) {
      const hatches = map.objects.flatMap((o, i) => (o === 'shelterHatch' ? [i] : []));
      expect(hatches).toEqual([map.hatchIndex]);
      expect(chebyshev(map.hatchIndex, centerIndex(map), map.width)).toBeLessThanOrEqual(mcfg.hatch.centerRadius);
      map.objects.forEach((o, i) => {
        if (i !== map.hatchIndex && chebyshev(i, map.hatchIndex, map.width) <= mcfg.hatch.clearRadius) {
          expect(o).toBeNull();
        }
      });
    }
  });

  it('MAP-06 rock hills are solid 4~7 rectangles on rock floor, count within range', () => {
    for (const { map } of generated) {
      const hills = components(map, (i) => map.objects[i] === 'rockHill');
      expect(hills.length).toBeGreaterThanOrEqual(mcfg.rockHills.count.min);
      expect(hills.length).toBeLessThanOrEqual(mcfg.rockHills.count.max);
      for (const hill of hills) {
        const box = boxOf(hill, map.width);
        expect(box.filled).toBe(true);
        for (const side of [box.w, box.h]) {
          expect(side).toBeGreaterThanOrEqual(mcfg.rockHills.size.min);
          expect(side).toBeLessThanOrEqual(mcfg.rockHills.size.max);
        }
        for (const t of hill) expect(map.terrain[t]).toBe('rockFloor');
      }
    }
  });

  it('MAP-07 steel veins are solid rectangles on rock floor, count within range', () => {
    for (const { map } of generated) {
      const veins = components(map, (i) => map.objects[i] === 'steelVein');
      expect(veins.length).toBeGreaterThanOrEqual(mcfg.steelVeins.count.min);
      expect(veins.length).toBeLessThanOrEqual(mcfg.steelVeins.count.max);
      for (const vein of veins) {
        const box = boxOf(vein, map.width);
        expect(box.filled).toBe(true);
        for (const side of [box.w, box.h]) {
          expect(side).toBeGreaterThanOrEqual(mcfg.steelVeins.size.min);
          expect(side).toBeLessThanOrEqual(mcfg.steelVeins.size.max);
        }
        for (const t of vein) expect(map.terrain[t]).toBe('rockFloor');
      }
    }
  });

  it('MAP-08 ruins are rectangles with pre-rolled parts only on ruin tiles', () => {
    let anyParts = false;
    for (const { map } of generated) {
      const ruins = components(map, (i) => map.objects[i] === 'ruin');
      expect(ruins.length).toBeGreaterThanOrEqual(mcfg.ruins.count.min);
      expect(ruins.length).toBeLessThanOrEqual(mcfg.ruins.count.max);
      for (const ruin of ruins) {
        const box = boxOf(ruin, map.width);
        expect(box.filled).toBe(true);
        expect(Math.max(box.w, box.h)).toBeLessThanOrEqual(mcfg.ruins.size.max);
      }
      for (const [key, parts] of Object.entries(map.ruinParts)) {
        anyParts = true;
        expect(map.objects[Number(key)]).toBe('ruin');
        expect(parts).toBeGreaterThanOrEqual(mcfg.ruins.partsAmount.min);
        expect(parts).toBeLessThanOrEqual(mcfg.ruins.partsAmount.max);
      }
    }
    expect(anyParts).toBe(true);
  });

  it('MAP-09 passages between impassable natural features are at least 3 tiles wide', () => {
    const gap = mcfg.minPassageWidth;
    for (const { map } of generated) {
      const blocked = (i: number): boolean => {
        const o = map.objects[i];
        return o !== null && o !== undefined && !mcfg.objects[o].passable;
      };
      const comps = components(map, blocked);
      expect(comps.length).toBeGreaterThan(0);
      for (const comp of comps) {
        for (const t of comp) {
          const x = t % map.width;
          const y = (t - x) / map.width;
          expect(x).toBeGreaterThanOrEqual(gap);
          expect(y).toBeGreaterThanOrEqual(gap);
          expect(x).toBeLessThanOrEqual(map.width - 1 - gap);
          expect(y).toBeLessThanOrEqual(map.height - 1 - gap);
        }
      }
      for (let a = 0; a < comps.length; a++) {
        for (let b = a + 1; b < comps.length; b++) {
          let min = Number.POSITIVE_INFINITY;
          for (const ta of comps[a] ?? []) {
            for (const tb of comps[b] ?? []) min = Math.min(min, chebyshev(ta, tb, map.width));
          }
          expect(min).toBeGreaterThanOrEqual(gap + 1);
        }
      }
    }
  });

  it('MAP-10 exactly 3 geysers, spaced apart and outside the start clearing', () => {
    for (const { map } of generated) {
      expect(map.geyserIndices.length).toBe(mcfg.geysers.count);
      expect(map.objects.filter((o) => o === 'geyser').length).toBe(mcfg.geysers.count);
      for (const g of map.geyserIndices) {
        expect(map.objects[g]).toBe('geyser');
        expect(chebyshev(g, map.hatchIndex, map.width)).toBeGreaterThan(mcfg.hatch.clearRadius);
      }
      for (let a = 0; a < map.geyserIndices.length; a++) {
        for (let b = a + 1; b < map.geyserIndices.length; b++) {
          expect(
            manhattan(map.geyserIndices[a] ?? 0, map.geyserIndices[b] ?? 0, map.width),
          ).toBeGreaterThanOrEqual(mcfg.geysers.minSpacing);
        }
      }
    }
  });

  it('MAP-11 rock floor is about 20% of the map', () => {
    for (const { map } of generated) {
      const ratio = map.terrain.filter((t) => t === 'rockFloor').length / map.terrain.length;
      expect(Math.abs(ratio - mcfg.rockFloor.targetRatio)).toBeLessThanOrEqual(mcfg.rockFloor.tolerance);
    }
  });

  it('MAP-12 trees and berry bushes grow only on soil outside the start clearing', () => {
    for (const { map } of generated) {
      let trees = 0;
      map.objects.forEach((o, i) => {
        if (o === 'tree' || o === 'berryBush') {
          expect(map.terrain[i]).toBe('soil');
          expect(chebyshev(i, map.hatchIndex, map.width)).toBeGreaterThan(mcfg.hatch.clearRadius);
        }
        if (o === 'tree') trees++;
      });
      expect(trees).toBeGreaterThan(0);
    }
  });

  it('MAP-13 all passable tiles form one 4-connected region', () => {
    for (const { map } of generated) {
      const n = map.width * map.height;
      const passable = (i: number): boolean => isTilePassable(map, i, mcfg, bcfg);
      const seen = new Array<boolean>(n).fill(false);
      const queue = [map.hatchIndex];
      seen[map.hatchIndex] = true;
      let reached = 0;
      while (queue.length > 0) {
        const t = queue.shift() as number;
        reached++;
        const x = t % map.width;
        const y = (t - x) / map.width;
        const nbrs = [
          y > 0 ? t - map.width : -1,
          x > 0 ? t - 1 : -1,
          x < map.width - 1 ? t + 1 : -1,
          y < map.height - 1 ? t + map.width : -1,
        ];
        for (const j of nbrs) {
          if (j >= 0 && !seen[j] && passable(j)) {
            seen[j] = true;
            queue.push(j);
          }
        }
      }
      let total = 0;
      for (let i = 0; i < n; i++) if (passable(i)) total++;
      expect(reached).toBe(total);
    }
  });
});

// ---------------------------------------------------------------------------
// Structures, blueprints, designations (hand-made 10x8 map)
// ---------------------------------------------------------------------------

//                  0123456789
const BASE_ROWS = ['..........', // 0
  '.T....RR..', // 1
  '......RR..', // 2
  '..U.....V.', // 3
  '..........', // 4
  '.B.......H', // 5
  '..........', // 6
  'G.........']; // 7
const base = makeMap(BASE_ROWS, { ruinParts: { [String(3 * 10 + 2)]: 2 } });
const idx = (x: number, y: number): number => y * 10 + x;

describe('MAP-21 blueprint placement', () => {
  it('MAP-21 places blueprints in input order and records lastPlacement', () => {
    const r = placeBlueprints(base, 'wall', [{ x: 3, y: 4 }, { x: 4, y: 4 }], mcfg, bcfg);
    expect(r.placed).toEqual(['building:43', 'building:44']);
    expect(r.rejected).toEqual([]);
    expect(r.map.blueprints['building:43']).toEqual({ kind: 'wall', tile: 43, delivered: {}, workDone: 0 });
    expect(r.map.lastPlacement).toEqual(['building:43', 'building:44']);
  });

  it('MAP-21 rejection reasons in order: outOfBounds, naturalObject, layerOccupied, blueprintExists', () => {
    const built = withStructures(base, [['wall', 5, 6]]);
    const first = placeBlueprints(built, 'wall', [{ x: 0, y: 0 }], mcfg, bcfg).map;
    const r = placeBlueprints(
      first,
      'door',
      [
        { x: -1, y: 0 },
        { x: 10, y: 2 },
        { x: 1, y: 1 },
        { x: 9, y: 5 },
        { x: 0, y: 7 },
        { x: 5, y: 6 },
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 0 },
      ],
      mcfg,
      bcfg,
    );
    expect(r.placed).toEqual(['building:4']);
    expect(r.rejected).toEqual([
      { tile: { x: -1, y: 0 }, reason: 'outOfBounds' },
      { tile: { x: 10, y: 2 }, reason: 'outOfBounds' },
      { tile: { x: 1, y: 1 }, reason: 'naturalObject' },
      { tile: { x: 9, y: 5 }, reason: 'naturalObject' },
      { tile: { x: 0, y: 7 }, reason: 'naturalObject' },
      { tile: { x: 5, y: 6 }, reason: 'layerOccupied' },
      { tile: { x: 0, y: 0 }, reason: 'blueprintExists' },
      { tile: { x: 4, y: 0 }, reason: 'blueprintExists' },
    ]);
  });

  it('MAP-21 different layers coexist on one tile', () => {
    let m = base;
    for (const kind of ['wall', 'floor', 'roof'] as const) {
      m = placeBlueprints(m, kind, [{ x: 4, y: 4 }], mcfg, bcfg).map;
    }
    expect(Object.keys(m.blueprints).sort()).toEqual(['building:44', 'floor:44', 'roof:44']);
  });

  it('MAP-21 a placement with zero placed keeps lastPlacement', () => {
    const m = placeBlueprints(base, 'wall', [{ x: 3, y: 4 }], mcfg, bcfg).map;
    const r = placeBlueprints(m, 'wall', [{ x: 1, y: 1 }], mcfg, bcfg);
    expect(r.placed).toEqual([]);
    expect(r.map.lastPlacement).toEqual(['building:43']);
  });

  it('MAP-29 placement copies no grid array and keeps gridDirty', () => {
    const r = placeBlueprints(base, 'floor', [{ x: 3, y: 4 }], mcfg, bcfg);
    expect(r.map.terrain).toBe(base.terrain);
    expect(r.map.objects).toBe(base.objects);
    expect(r.map.structures.building).toBe(base.structures.building);
    expect(r.map.structures.floor).toBe(base.structures.floor);
    expect(r.map.roomIdByTile).toBe(base.roomIdByTile);
    expect(r.map.gridDirty).toBe(false);
  });
});

describe('MAP-22/23 cancel & undo', () => {
  it('MAP-22 cancels every layer on the tiles, tile order then layer order, delivered kept', () => {
    let m = placeBlueprints(base, 'roof', [{ x: 4, y: 4 }, { x: 5, y: 4 }], mcfg, bcfg).map;
    m = placeBlueprints(m, 'wall', [{ x: 4, y: 4 }], mcfg, bcfg).map;
    m = addDelivery(m, 'building:44', 'stone', 3);
    const r = cancelBlueprints(m, [{ x: 5, y: 4 }, { x: 4, y: 4 }, { x: 99, y: 0 }]);
    expect(r.cancelled).toEqual([
      { kind: 'roof', tile: 45, delivered: {}, workDone: 0 },
      { kind: 'wall', tile: 44, delivered: { stone: 3 }, workDone: 0 },
      { kind: 'roof', tile: 44, delivered: {}, workDone: 0 },
    ]);
    expect(r.map.blueprints).toEqual({});
  });

  it('MAP-23 undo cancels only the last placement, then clears it', () => {
    let m = placeBlueprints(base, 'wall', [{ x: 3, y: 4 }], mcfg, bcfg).map;
    m = placeBlueprints(m, 'wall', [{ x: 4, y: 4 }, { x: 5, y: 4 }], mcfg, bcfg).map;
    const r = undoLastPlacement(m);
    expect(r.cancelled.map((b) => b.tile)).toEqual([44, 45]);
    expect(Object.keys(r.map.blueprints)).toEqual(['building:43']);
    expect(r.map.lastPlacement).toEqual([]);
    const again = undoLastPlacement(r.map);
    expect(again.cancelled).toEqual([]);
    expect(again.map.blueprints).toEqual(r.map.blueprints);
  });

  it('MAP-23/29 undo with nothing left to cancel keeps the blueprints reference and only clears lastPlacement', () => {
    let m = placeBlueprints(base, 'wall', [{ x: 3, y: 4 }], mcfg, bcfg).map;
    m = placeBlueprints(m, 'wall', [{ x: 4, y: 4 }], mcfg, bcfg).map;
    m = cancelBlueprints(m, [{ x: 4, y: 4 }]).map;
    expect(m.lastPlacement).toEqual(['building:44']);
    const r = undoLastPlacement(m);
    expect(r.cancelled).toEqual([]);
    expect(r.map.blueprints).toBe(m.blueprints);
    expect(r.map.lastPlacement).toEqual([]);
  });

  it('MAP-23 undo skips blueprints that were already completed', () => {
    let m = placeBlueprints(base, 'wall', [{ x: 3, y: 4 }, { x: 4, y: 4 }], mcfg, bcfg).map;
    m = completeBlueprint(m, 'building:43', bcfg);
    const r = undoLastPlacement(m);
    expect(r.cancelled.map((b) => b.tile)).toEqual([44]);
    expect(r.map.structures.building[43]).toBe('wall');
  });
});

describe('MAP-24 designations', () => {
  it('MAP-24 valid targets per kind (data-driven harvest.designation, demolish on structures)', () => {
    const built = withStructures(base, [['floor', 0, 0]]);
    expect(designate(built, 'mine', [{ x: 6, y: 1 }, { x: 8, y: 3 }], mcfg).added).toEqual([16, 38]);
    expect(designate(built, 'chop', [{ x: 1, y: 1 }], mcfg).added).toEqual([11]);
    expect(designate(built, 'deconstruct', [{ x: 2, y: 3 }], mcfg).added).toEqual([32]);
    const d = designate(built, 'demolish', [{ x: 0, y: 0 }], mcfg);
    expect(d.added).toEqual([0]);
    expect(d.map.designations['0']).toEqual({ kind: 'demolish', tile: 0, workDone: 0 });
  });

  it('MAP-24 rejection reasons: outOfBounds, invalidTarget, alreadyDesignated', () => {
    const m = designate(base, 'chop', [{ x: 1, y: 1 }], mcfg).map;
    const r = designate(
      m,
      'chop',
      [
        { x: 0, y: -1 },
        { x: 6, y: 2 },
        { x: 1, y: 5 },
        { x: 3, y: 3 },
        { x: 1, y: 1 },
      ],
      mcfg,
    );
    expect(r.added).toEqual([]);
    expect(r.rejected.map((x) => x.reason)).toEqual([
      'outOfBounds',
      'invalidTarget',
      'invalidTarget',
      'invalidTarget',
      'alreadyDesignated',
    ]);
    expect(designate(base, 'demolish', [{ x: 3, y: 3 }], mcfg).rejected[0]?.reason).toBe('invalidTarget');
    expect(designate(base, 'deconstruct', [{ x: 6, y: 1 }], mcfg).rejected[0]?.reason).toBe('invalidTarget');
  });

  it('MAP-24 cancelDesignations removes only existing designations', () => {
    const m = designate(base, 'mine', [{ x: 6, y: 1 }, { x: 7, y: 1 }], mcfg).map;
    const r = cancelDesignations(m, [{ x: 7, y: 1 }, { x: 0, y: 0 }]);
    expect(r.removed).toEqual([17]);
    expect(Object.keys(r.map.designations)).toEqual(['16']);
  });
});

describe('MAP-25 required work & progress', () => {
  it('MAP-25 object designation work = harvest.workTicks', () => {
    const m = designate(base, 'mine', [{ x: 6, y: 1 }], mcfg).map;
    expect(getDesignationWork(m, 16, mcfg, bcfg)).toBe(mcfg.objects.rockHill.harvest?.workTicks);
    expect(getDesignationWork(m, 0, mcfg, bcfg)).toBe(0);
  });

  it('MAP-25 demolish work = sum of structure work x workRatio', () => {
    const built = withStructures(base, [
      ['wall', 4, 4],
      ['floor', 4, 4],
      ['roof', 4, 4],
    ]);
    const m = designate(built, 'demolish', [{ x: 4, y: 4 }], mcfg).map;
    const s = bcfg.structures;
    expect(getDesignationWork(m, 44, mcfg, bcfg)).toBeCloseTo(
      (s.wall.workTicks + s.floor.workTicks + s.roof.workTicks) * bcfg.demolish.workRatio,
      9,
    );
  });

  it('MAP-25 blueprint work, missing cost, delivery and work progress', () => {
    let m = placeBlueprints(base, 'wall', [{ x: 3, y: 4 }], mcfg, bcfg).map;
    const wallCost = bcfg.structures.wall.cost.stone ?? 0;
    const bp = m.blueprints['building:43'];
    expect(bp && getBlueprintWork(bp, bcfg)).toBe(bcfg.structures.wall.workTicks);
    expect(bp && getMissingCost(bp, bcfg)).toEqual({ stone: wallCost });
    m = addDelivery(m, 'building:43', 'stone', 2);
    expect(getMissingCost(m.blueprints['building:43'] ?? bp!, bcfg)).toEqual({ stone: wallCost - 2 });
    m = addDelivery(m, 'building:43', 'stone', wallCost - 2);
    expect(getMissingCost(m.blueprints['building:43'] ?? bp!, bcfg)).toEqual({});
    m = addBlueprintWork(m, 'building:43', 1.5);
    m = addBlueprintWork(m, 'building:43', 1.5);
    expect(m.blueprints['building:43']?.workDone).toBe(3);
    expect(addBlueprintWork(m, 'building:0', 1)).toBe(m);
    expect(addDelivery(m, 'floor:43', 'stone', 1)).toBe(m);
    const roofBp = placeBlueprints(base, 'roof', [{ x: 3, y: 4 }], mcfg, bcfg).map.blueprints['roof:43'];
    expect(roofBp && getMissingCost(roofBp, bcfg)).toEqual({});
  });

  it('MAP-25 designation work progress', () => {
    let m = designate(base, 'chop', [{ x: 1, y: 1 }], mcfg).map;
    m = addDesignationWork(m, 11, 0.84);
    expect(m.designations['11']?.workDone).toBeCloseTo(0.84, 12);
    expect(addDesignationWork(m, 0, 1)).toBe(m);
  });
});

describe('MAP-26 harvest completion', () => {
  it('MAP-26 mining a rock hill removes it, keeps rock floor, yields stone, sets gridDirty', () => {
    const m = designate(base, 'mine', [{ x: 6, y: 1 }], mcfg).map;
    const r = completeHarvest(m, 16, mcfg, bcfg);
    expect(r.yields).toEqual(mcfg.objects.rockHill.harvest?.yield);
    expect(r.map.objects[16]).toBeNull();
    expect(r.map.terrain[16]).toBe('rockFloor');
    expect(r.map.designations).toEqual({});
    expect(r.map.gridDirty).toBe(true);
    expect(r.map.terrain).toBe(m.terrain);
    expect(r.map.structures.building).toBe(m.structures.building);
  });

  it('MAP-26 ruins pay the pre-rolled parts once (entry removed)', () => {
    const m = designate(base, 'deconstruct', [{ x: 2, y: 3 }], mcfg).map;
    const r = completeHarvest(m, 32, mcfg, bcfg);
    expect(r.yields).toEqual({ ...mcfg.objects.ruin.harvest?.yield, parts: 2 });
    expect(r.map.ruinParts).toEqual({});
  });

  it('MAP-26 chopping a tree yields wood', () => {
    const m = designate(base, 'chop', [{ x: 1, y: 1 }], mcfg).map;
    expect(completeHarvest(m, 11, mcfg, bcfg).yields).toEqual(mcfg.objects.tree.harvest?.yield);
  });

  it('MAP-26 demolish removes every structure and refunds floor(sum cost x refundRatio)', () => {
    const built = withStructures(base, [
      ['wall', 4, 4],
      ['floor', 4, 4],
      ['roof', 4, 4],
    ]);
    const m = designate(built, 'demolish', [{ x: 4, y: 4 }], mcfg).map;
    const r = completeHarvest(m, 44, mcfg, bcfg);
    const s = bcfg.structures;
    const stone = (s.wall.cost.stone ?? 0) + (s.floor.cost.stone ?? 0) + (s.roof.cost.stone ?? 0);
    expect(r.yields).toEqual({ stone: Math.floor(stone * bcfg.demolish.refundRatio) });
    expect(r.map.structures.building[44]).toBeNull();
    expect(r.map.structures.floor[44]).toBeNull();
    expect(r.map.structures.roof[44]).toBeNull();
    expect(r.map.gridDirty).toBe(true);
  });

  it('MAP-26 no designation -> same map, no yield', () => {
    const r = completeHarvest(base, 16, mcfg, bcfg);
    expect(r.map).toBe(base);
    expect(r.yields).toEqual({});
  });
});

describe('MAP-27/29 blueprint completion & structural sharing', () => {
  it('MAP-27 completion writes the structure, removes the blueprint, sets gridDirty; other arrays shared', () => {
    const m = placeBlueprints(base, 'wall', [{ x: 3, y: 4 }], mcfg, bcfg).map;
    const done = completeBlueprint(m, 'building:43', bcfg);
    expect(done.structures.building[43]).toBe('wall');
    expect(done.blueprints).toEqual({});
    expect(done.gridDirty).toBe(true);
    expect(done.structures.building).not.toBe(m.structures.building);
    expect(done.structures.floor).toBe(m.structures.floor);
    expect(done.structures.roof).toBe(m.structures.roof);
    expect(done.terrain).toBe(m.terrain);
    expect(done.objects).toBe(m.objects);
    expect(m.structures.building[43]).toBeNull();
    expect(completeBlueprint(m, 'building:0', bcfg)).toBe(m);
  });
});

describe('MAP-30/31 passability & tile speed', () => {
  const m = withStructures(base, [
    ['wall', 0, 4],
    ['door', 1, 4],
    ['floor', 2, 4],
    ['door', 3, 4],
    ['floor', 3, 4],
    ['roof', 4, 4],
  ]);
  const withBp = placeBlueprints(m, 'wall', [{ x: 5, y: 4 }], mcfg, bcfg).map;

  it('MAP-30 objects and building-layer structures decide passability', () => {
    expect(isTilePassable(withBp, idx(6, 4), mcfg, bcfg)).toBe(true);
    expect(isTilePassable(withBp, idx(1, 1), mcfg, bcfg)).toBe(true); // tree
    expect(isTilePassable(withBp, idx(6, 1), mcfg, bcfg)).toBe(false); // rock hill
    expect(isTilePassable(withBp, idx(8, 3), mcfg, bcfg)).toBe(false); // vein
    expect(isTilePassable(withBp, idx(2, 3), mcfg, bcfg)).toBe(false); // ruin
    expect(isTilePassable(withBp, idx(0, 4), mcfg, bcfg)).toBe(false); // wall
    expect(isTilePassable(withBp, idx(1, 4), mcfg, bcfg)).toBe(true); // door
    expect(isTilePassable(withBp, idx(5, 4), mcfg, bcfg)).toBe(true); // wall blueprint only
    expect(isTilePassable(withBp, -1, mcfg, bcfg)).toBe(false);
    expect(isTilePassable(withBp, 80, mcfg, bcfg)).toBe(false);
  });

  it('MAP-31 floor replaces terrain speed, building multiplies, roof ignored', () => {
    const sp = MOVEMENT_CONFIG;
    expect(getTileSpeed(m, idx(6, 4), sp)).toBe(sp.terrainSpeed.soil);
    expect(getTileSpeed(m, idx(2, 4), sp)).toBe(sp.structureSpeed.floor);
    expect(getTileSpeed(m, idx(1, 4), sp)).toBeCloseTo(sp.terrainSpeed.soil * (sp.structureSpeed.door ?? 1), 12);
    expect(getTileSpeed(m, idx(3, 4), sp)).toBeCloseTo((sp.structureSpeed.floor ?? 1) * (sp.structureSpeed.door ?? 1), 12);
    expect(getTileSpeed(m, idx(4, 4), sp)).toBe(sp.terrainSpeed.soil);
  });
});

describe('MAP-40 room detection', () => {
  const big = makeMap(blankRows(12, 10));
  // 6x6 outer ring at (2,2) with a door at (2,4) -> 4x4 interior (3..6, 3..6)
  const walls = ring(2, 2, 6, 6).filter((t) => !(t.x === 2 && t.y === 4));
  const room = withStructures(big, [
    ...walls.map((t) => ['wall', t.x, t.y] as [StructureKind, number, number]),
    ['door', 2, 4],
  ]);
  const interior = rect(3, 3, 4, 4).map((t) => t.y * 12 + t.x);

  it('MAP-40 a closed wall + door ring makes one room of its interior', () => {
    const r = computeRooms(room, mcfg, bcfg);
    expect(r.rooms).toEqual([{ id: 0, tileCount: 16, roofedCount: 0, indoor: false }]);
    r.roomIdByTile.forEach((id, i) => expect(id).toBe(interior.includes(i) ? 0 : -1));
  });

  it('MAP-40 indoor when roofed ratio >= 0.75 (inclusive)', () => {
    const roofs = (n: number): MapState =>
      withStructures(
        room,
        interior.slice(0, n).map((i) => ['roof', i % 12, Math.floor(i / 12)] as [StructureKind, number, number]),
      );
    expect(computeRooms(roofs(12), mcfg, bcfg).rooms[0]).toEqual({ id: 0, tileCount: 16, roofedCount: 12, indoor: true });
    expect(computeRooms(roofs(11), mcfg, bcfg).rooms[0]?.indoor).toBe(false);
  });

  it('MAP-40 an open gap (no door) means no room', () => {
    const open = withStructures(
      big,
      walls.map((t) => ['wall', t.x, t.y] as [StructureKind, number, number]),
    );
    expect(computeRooms(open, mcfg, bcfg).rooms).toEqual([]);
  });

  it('MAP-40 room ids follow row-major order of their first tile; natural rock is a boundary', () => {
    const rows = blankRows(12, 10);
    rows[6] = '...RRR......';
    rows[7] = '...R.R......';
    rows[8] = '...RRR......';
    const two = withStructures(
      makeMap(rows),
      ring(6, 1, 3, 3).map((t) => ['wall', t.x, t.y] as [StructureKind, number, number]),
    );
    const r = computeRooms(two, mcfg, bcfg);
    expect(r.rooms).toEqual([
      { id: 0, tileCount: 1, roofedCount: 0, indoor: false },
      { id: 1, tileCount: 1, roofedCount: 0, indoor: false },
    ]);
    expect(r.roomIdByTile[2 * 12 + 7]).toBe(0);
    expect(r.roomIdByTile[7 * 12 + 4]).toBe(1);
  });

  it('MAP-40 does not mutate the input map', () => {
    expect(() => computeRooms(room, mcfg, bcfg)).not.toThrow();
    expect(room.gridDirty).toBe(false);
  });
});
