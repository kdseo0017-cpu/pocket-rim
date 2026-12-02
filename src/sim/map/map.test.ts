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
  getMapZone,
  getMissingCost,
  getRuinClusterTiles,
  getTileSpeed,
  isTilePassable,
  placeBlueprints,
  toIndex,
  toTilePos,
  undoLastPlacement,
} from './index';
import { DESIGNATION_KINDS, MAP_OBJECT_IDS, MAP_ZONE_IDS, STRUCTURE_KINDS } from './types';
import type {
  MapApi,
  MapConfig,
  MapObjectId,
  MapState,
  MapZoneId,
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
    ruinClusterByTile: {},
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

/** Bounding box (min corner + size) of a component. */
function bboxOf(comp: readonly number[], width: number): { x0: number; y0: number; x1: number; y1: number } {
  const xs = comp.map((t) => t % width);
  const ys = comp.map((t) => (t - (t % width)) / width);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** 4-connected components of tiles matching `pred`. */
function components4(map: MapState, pred: (i: number) => boolean): number[][] {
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
      const nbrs = [
        ty > 0 ? t - map.width : -1,
        tx > 0 ? t - 1 : -1,
        tx < map.width - 1 ? t + 1 : -1,
        ty < map.height - 1 ? t + map.width : -1,
      ];
      for (const j of nbrs) {
        if (j >= 0 && !seen[j] && pred(j)) {
          seen[j] = true;
          stack.push(j);
        }
      }
    }
    result.push(comp);
  }
  return result;
}

/** Squared Euclidean distance between two tiles (MAP-14 metric). */
const dist2 = (a: number, b: number, width: number): number => {
  const ax = a % width;
  const bx = b % width;
  const dx = ax - bx;
  const dy = (a - ax) / width - (b - bx) / width;
  return dx * dx + dy * dy;
};

/** Test oracle for MAP-14 (independent of getMapZone). */
const zoneOf = (m: MapState, i: number): MapZoneId => {
  const d2 = dist2(i, m.hatchIndex, m.width);
  if (d2 <= mcfg.zones.innerRadius ** 2) return 'inner';
  if (d2 <= mcfg.zones.middleRadius ** 2) return 'middle';
  return 'outer';
};

/** Number of tiles (dx, dy) with dx^2 + dy^2 <= r^2 (a digital disc). */
const discTiles = (r: number): number => {
  let count = 0;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) count++;
  return count;
};

const inClearing = (m: MapState, i: number): boolean => chebyshev(i, m.hatchIndex, m.width) <= mcfg.hatch.clearRadius;

/** Ruin tiles grouped by cluster id (ascending tiles), from ruinClusterByTile. */
function clustersOf(m: MapState): Map<number, number[]> {
  const byId = new Map<number, number[]>();
  for (const [key, id] of Object.entries(m.ruinClusterByTile)) {
    const list = byId.get(id) ?? [];
    list.push(Number(key));
    byId.set(id, list);
  }
  for (const list of byId.values()) list.sort((a, b) => a - b);
  return byId;
}

/** Tiles within Chebyshev distance `r` of any tile matching `pred` (including those tiles). */
function nearMask(m: MapState, pred: (i: number) => boolean, r: number): boolean[] {
  const mask = new Array<boolean>(m.width * m.height).fill(false);
  for (let i = 0; i < m.width * m.height; i++) {
    if (!pred(i)) continue;
    const x = i % m.width;
    const y = (i - x) / m.width;
    for (let yy = Math.max(0, y - r); yy <= Math.min(m.height - 1, y + r); yy++) {
      for (let xx = Math.max(0, x - r); xx <= Math.min(m.width - 1, x + r); xx++) mask[yy * m.width + xx] = true;
    }
  }
  return mask;
}

/** MAP-12 vegetation candidates: soil outside the start clearing whose object is none / tree / berry bush. */
const vegetationCandidate = (m: MapState, i: number): boolean => {
  const o = m.objects[i];
  return m.terrain[i] === 'soil' && !inClearing(m, i) && (o === null || o === 'tree' || o === 'berryBush');
};

const SEEDS = [1, 2, 3, 7, 42, 99, 123, 2024, 31337, 65535];
const generated = SEEDS.map((seed) => ({ seed, map: generateMap(createRng(seed), mcfg).map }));
const centerIndex = (m: MapState): number => toIndex(m.width, Math.floor(m.width / 2), Math.floor(m.height / 2));

// ---------------------------------------------------------------------------

describe('map module surface', () => {
  it('implements the MapApi contract', () => {
    const api: MapApi = mapModule;
    expect(typeof api.generateMap).toBe('function');
    expect(typeof api.computeRooms).toBe('function');
    expect(typeof api.getMapZone).toBe('function');
    expect(typeof api.getRuinClusterTiles).toBe('function');
  });
});

describe('config spec values', () => {
  it('[F] confirmed values (GDD Block 1)', () => {
    expect(mcfg.minPassageWidth).toBe(3);
    expect(mcfg.geysers.count).toBe(3);
    expect(mcfg.rooms.indoorRoofRatio).toBe(0.75);
  });

  it('director decisions (PR-B 2026-12-01, PR-D 2026-12-02): 160x120 (4:3), ~20% rock floor, 3~5 pieces per ruin cluster, one band per geyser, geyser edge margin 12', () => {
    expect([mcfg.width, mcfg.height]).toEqual([160, 120]);
    expect(mcfg.width * 3).toBe(mcfg.height * 4);
    expect(mcfg.geysers.edgeMargin).toBe(12);
    expect(mcfg.rockFloor.targetRatio).toBe(0.2);
    expect(mcfg.ruins.piecesPerCluster).toEqual({ min: 3, max: 5 });
    expect(mcfg.geysers.bands.length).toBe(mcfg.geysers.count);
  });

  it('[T] initial values (Claude proposal, 2026-11-30 / 2026-12-01)', () => {
    expect(mcfg.rockFloor.tolerance).toBe(0.02);
    expect(mcfg.hatch).toEqual({ centerRadius: 4, clearRadius: 6 });
    expect(mcfg.zones).toEqual({ innerRadius: 25, middleRadius: 35 });
    expect(mcfg.geysers.minSpacing).toBe(16);
    expect(mcfg.geysers.bands).toEqual([
      { min: 16, max: 24 },
      { min: 28, max: 34 },
      { min: 44, max: 56 },
    ]);
    expect(bcfg.structures.wall.cost).toEqual({ stone: 5 });
    expect(bcfg.structures.door.cost).toEqual({ wood: 10 });
    expect(bcfg.structures.floor.cost).toEqual({ stone: 2 });
    expect(bcfg.structures.roof.cost).toEqual({});
    expect(MOVEMENT_CONFIG.structureSpeed).toEqual({ floor: 1.1, door: 0.7 });
  });

  it('MAP-06/08/10/12/14 structural preconditions of the config', () => {
    const { innerRadius, middleRadius } = mcfg.zones;
    expect(innerRadius).toBeLessThan(middleRadius);
    // The whole start clearing lies in the inner zone.
    expect(2 * mcfg.hatch.clearRadius ** 2).toBeLessThan(innerRadius ** 2);
    for (const zone of MAP_ZONE_IDS) {
      const hill = mcfg.rockHills[zone];
      expect(hill.radius.min).toBeGreaterThanOrEqual(2); // cut corners need r >= 2 (MAP-06)
      expect(hill.radius.min).toBeLessThanOrEqual(hill.radius.max);
      expect(hill.lobes.min).toBeGreaterThanOrEqual(0);
      expect(hill.count.min).toBeLessThanOrEqual(hill.count.max);
      const veg = mcfg.vegetation[zone];
      expect(veg.treeChance + veg.berryChance).toBeLessThanOrEqual(1);
      expect(mcfg.ruins.forestTreeChance + veg.berryChance).toBeLessThanOrEqual(1);
    }
    // Geyser bands: increasing, disjoint, outside the start clearing.
    expect(2 * mcfg.hatch.clearRadius ** 2).toBeLessThan((mcfg.geysers.bands[0]?.min ?? 0) ** 2);
    mcfg.geysers.bands.forEach((band, k) => {
      expect(band.min).toBeLessThanOrEqual(band.max);
      const next = mcfg.geysers.bands[k + 1];
      if (next) expect(band.max).toBeLessThan(next.min);
    });
    // Every tile next to a ruin piece lies inside its cluster's forest (MAP-12 forest test relies on it).
    expect(2 * (mcfg.ruins.clusterRadius + mcfg.ruins.pieceSize.max) ** 2).toBeLessThanOrEqual(mcfg.ruins.forestRadius ** 2);
  });

  it('MAP-10 every geyser band keeps candidate tiles inside the edge margin for every possible hatch tile (3 geysers always fit)', () => {
    const { width, height } = mcfg;
    const m = mcfg.geysers.edgeMargin;
    const cx = Math.floor(width / 2);
    const cy = Math.floor(height / 2);
    const r = mcfg.hatch.centerRadius;
    for (let hy = cy - r; hy <= cy + r; hy++) {
      for (let hx = cx - r; hx <= cx + r; hx++) {
        mcfg.geysers.bands.forEach((band, k) => {
          let candidates = 0;
          for (let y = m; y <= height - 1 - m; y++) {
            for (let x = m; x <= width - 1 - m; x++) {
              if (Math.max(Math.abs(x - hx), Math.abs(y - hy)) <= mcfg.hatch.clearRadius) continue;
              const d2 = (x - hx) ** 2 + (y - hy) ** 2;
              if (d2 >= band.min ** 2 && d2 <= band.max ** 2) candidates++;
            }
          }
          // Far more candidate tiles than any object placement could cover.
          expect(candidates, `hatch (${hx}, ${hy}) band ${k}`).toBeGreaterThan(100);
        });
      }
    }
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
    expect(toIndex(128, 3, 2)).toBe(259);
    expect(toTilePos(128, 259)).toEqual({ x: 3, y: 2 });
    expect(blueprintKey('building', 259)).toBe('building:259');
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

  it('MAP-04 does not mutate the input rng state', () => {
    const rng = Object.freeze(createRng(11));
    generateMap(rng, mcfg);
    expect(rng).toEqual(createRng(11));
  });
});

describe('MAP-05~15 generation invariants (10 seeds, 160x120)', () => {
  it('MAP-05 exactly one shelter hatch near the centre and an object-free start clearing', () => {
    for (const { map } of generated) {
      const hatches = map.objects.flatMap((o, i) => (o === 'shelterHatch' ? [i] : []));
      expect(hatches).toEqual([map.hatchIndex]);
      expect(chebyshev(map.hatchIndex, centerIndex(map), map.width)).toBeLessThanOrEqual(mcfg.hatch.centerRadius);
      map.objects.forEach((o, i) => {
        if (i !== map.hatchIndex && inClearing(map, i)) expect(o).toBeNull();
      });
    }
  });

  it('MAP-06/14 rock hills: organic cut-corner blobs on rock floor, zone-bound, per-zone counts and sizes', () => {
    for (const { map } of generated) {
      const hills = components(map, (i) => map.objects[i] === 'rockHill');
      const perZone: Record<MapZoneId, number> = { inner: 0, middle: 0, outer: 0 };
      for (const hill of hills) {
        for (const t of hill) expect(map.terrain[t]).toBe('rockFloor');
        // Zone of a hill = zone of its tile closest to the hatch.
        const zone = zoneOf(map, hill.reduce((best, t) => (dist2(t, map.hatchIndex, map.width) < dist2(best, map.hatchIndex, map.width) ? t : best)));
        perZone[zone]++;
        // Inner outcrops never leave the inner zone (middle / outer hills never enter inner / middle by the zone rule).
        if (zone === 'inner') for (const t of hill) expect(zoneOf(map, t)).toBe('inner');
        const spec = mcfg.rockHills[zone];
        expect(hill.length).toBeGreaterThanOrEqual(discTiles(spec.radius.min));
        const box = bboxOf(hill, map.width);
        expect(box.x1 - box.x0 + 1).toBeLessThanOrEqual(4 * spec.radius.max - 1);
        expect(box.y1 - box.y0 + 1).toBeLessThanOrEqual(4 * spec.radius.max - 1);
        // Cut corners: no bounding-box corner tile belongs to the hill (never a solid rectangle).
        const set = new Set(hill);
        for (const [x, y] of [
          [box.x0, box.y0],
          [box.x1, box.y0],
          [box.x0, box.y1],
          [box.x1, box.y1],
        ] as const) {
          expect(set.has(y * map.width + x)).toBe(false);
        }
      }
      for (const zone of MAP_ZONE_IDS) {
        expect(perZone[zone]).toBeGreaterThanOrEqual(mcfg.rockHills[zone].count.min);
        expect(perZone[zone]).toBeLessThanOrEqual(mcfg.rockHills[zone].count.max);
      }
    }
  });

  it('MAP-07 steel veins are solid rectangles on rock floor outside the inner zone, count within range', () => {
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
        for (const t of vein) {
          expect(map.terrain[t]).toBe('rockFloor');
          expect(zoneOf(map, t)).not.toBe('inner');
        }
      }
    }
  });

  it('MAP-08 ruins form clusters of 3~5 loose rectangular pieces; ruinClusterByTile covers exactly the ruin tiles', () => {
    const r = mcfg.ruins;
    const totalMin = MAP_ZONE_IDS.reduce((s, z) => s + r.clusters[z].min, 0);
    const totalMax = MAP_ZONE_IDS.reduce((s, z) => s + r.clusters[z].max, 0);
    for (const { map } of generated) {
      const ruinTiles = map.objects.flatMap((o, i) => (o === 'ruin' ? [i] : []));
      expect(Object.keys(map.ruinClusterByTile).map(Number).sort((a, b) => a - b)).toEqual(ruinTiles);
      const clusters = clustersOf(map);
      const ids = [...clusters.keys()].sort((a, b) => a - b);
      expect(ids).toEqual(ids.map((_, k) => k));
      expect(ids.length).toBeGreaterThanOrEqual(totalMin);
      expect(ids.length).toBeLessThanOrEqual(totalMax);
      for (const [id, tiles] of clusters) {
        const pieces = components(map, (i) => map.ruinClusterByTile[String(i)] === id);
        expect(pieces.length).toBeGreaterThanOrEqual(r.piecesPerCluster.min);
        expect(pieces.length).toBeLessThanOrEqual(r.piecesPerCluster.max);
        for (const piece of pieces) {
          const box = boxOf(piece, map.width);
          expect(box.filled).toBe(true);
          for (const side of [box.w, box.h]) {
            expect(side).toBeGreaterThanOrEqual(r.pieceSize.min);
            expect(side).toBeLessThanOrEqual(r.pieceSize.max);
          }
        }
        const box = bboxOf(tiles, map.width);
        expect(box.x1 - box.x0 + 1).toBeLessThanOrEqual(2 * r.clusterRadius + r.pieceSize.max);
        expect(box.y1 - box.y0 + 1).toBeLessThanOrEqual(2 * r.clusterRadius + r.pieceSize.max);
      }
      // A connected ruin piece never mixes two clusters.
      for (const piece of components(map, (i) => map.objects[i] === 'ruin')) {
        expect(new Set(piece.map((t) => map.ruinClusterByTile[String(t)])).size).toBe(1);
      }
    }
  });

  it('MAP-08 clusters keep their spacing and ruins are denser in the inner zone', () => {
    const r = mcfg.ruins;
    const minGap = r.clusterSpacing - 2 * (r.clusterRadius + r.pieceSize.max - 1);
    const ruinCount: Record<MapZoneId, number> = { inner: 0, middle: 0, outer: 0 };
    const area: Record<MapZoneId, number> = { inner: 0, middle: 0, outer: 0 };
    for (const { map } of generated) {
      const clusters = [...clustersOf(map).values()];
      for (let a = 0; a < clusters.length; a++) {
        for (let b = a + 1; b < clusters.length; b++) {
          let min = Number.POSITIVE_INFINITY;
          for (const ta of clusters[a] ?? []) for (const tb of clusters[b] ?? []) min = Math.min(min, chebyshev(ta, tb, map.width));
          expect(min).toBeGreaterThanOrEqual(minGap);
        }
      }
      map.objects.forEach((o, i) => {
        const zone = zoneOf(map, i);
        area[zone]++;
        if (o === 'ruin') ruinCount[zone]++;
      });
    }
    expect(ruinCount.inner / area.inner).toBeGreaterThan(ruinCount.outer / area.outer);
  });

  it('MAP-08 pre-rolled parts only on ruin tiles', () => {
    let anyParts = false;
    for (const { map } of generated) {
      for (const [key, parts] of Object.entries(map.ruinParts)) {
        anyParts = true;
        expect(map.objects[Number(key)]).toBe('ruin');
        expect(parts).toBeGreaterThanOrEqual(mcfg.ruins.partsAmount.min);
        expect(parts).toBeLessThanOrEqual(mcfg.ruins.partsAmount.max);
      }
    }
    expect(anyParts).toBe(true);
  });

  it('MAP-09 passages between impassable natural features are at least 3 tiles wide; 3-tile edge margin', () => {
    const gap = mcfg.minPassageWidth;
    for (const { map } of generated) {
      const blocked = (i: number): boolean => {
        const o = map.objects[i];
        return o !== null && o !== undefined && !mcfg.objects[o].passable;
      };
      const label = new Array<number>(map.width * map.height).fill(-1);
      const comps = components(map, blocked);
      comps.forEach((comp, k) => comp.forEach((t) => (label[t] = k)));
      expect(comps.length).toBeGreaterThan(0);
      const violations: string[] = [];
      for (const comp of comps) {
        for (const t of comp) {
          const x = t % map.width;
          const y = (t - x) / map.width;
          if (x < gap || y < gap || x > map.width - 1 - gap || y > map.height - 1 - gap) violations.push(`edge ${x},${y}`);
          for (let yy = Math.max(0, y - gap); yy <= Math.min(map.height - 1, y + gap); yy++) {
            for (let xx = Math.max(0, x - gap); xx <= Math.min(map.width - 1, x + gap); xx++) {
              const u = yy * map.width + xx;
              if (label[u] !== -1 && label[u] !== label[t]) violations.push(`gap ${x},${y} - ${xx},${yy}`);
            }
          }
        }
      }
      expect(violations).toEqual([]);
    }
  });

  it('MAP-10 exactly 3 geysers in near / mid / far bands, spaced apart, outside the start clearing, on soil', () => {
    for (const { map } of generated) {
      expect(map.geyserIndices.length).toBe(mcfg.geysers.count);
      expect(map.objects.filter((o) => o === 'geyser').length).toBe(mcfg.geysers.count);
      map.geyserIndices.forEach((g, k) => {
        const band = mcfg.geysers.bands[k] ?? { min: 0, max: -1 };
        const d2 = dist2(g, map.hatchIndex, map.width);
        expect(d2).toBeGreaterThanOrEqual(band.min ** 2);
        expect(d2).toBeLessThanOrEqual(band.max ** 2);
        expect(map.objects[g]).toBe('geyser');
        expect(map.terrain[g]).toBe('soil');
        expect(inClearing(map, g)).toBe(false);
        // PR-D edge margin: at least edgeMargin tiles to every map edge.
        const { x, y } = toTilePos(map.width, g);
        const m = mcfg.geysers.edgeMargin;
        expect(Math.min(x, y, map.width - 1 - x, map.height - 1 - y)).toBeGreaterThanOrEqual(m);
      });
      for (let a = 0; a < map.geyserIndices.length; a++) {
        for (let b = a + 1; b < map.geyserIndices.length; b++) {
          expect(
            manhattan(map.geyserIndices[a] ?? 0, map.geyserIndices[b] ?? 0, map.width),
          ).toBeGreaterThanOrEqual(mcfg.geysers.minSpacing);
        }
      }
    }
  });

  it('MAP-10 fallbacks keep the edge margin: row-major first valid tile, then the same without the spacing rule', () => {
    const m = mcfg.geysers.edgeMargin;
    const inMargin = (map: MapState, i: number): boolean => {
      const { x, y } = toTilePos(map.width, i);
      return x >= m && y >= m && x <= map.width - 1 - m && y <= map.height - 1 - m;
    };
    /** Row-major first tile of band k (objects at geyser time = hatch + earlier geysers: no attempts place hills / ruins). */
    const expectedFallback = (map: MapState, k: number, spacing: boolean): number => {
      const band = mcfg.geysers.bands[k] ?? { min: 0, max: -1 };
      const earlier = map.geyserIndices.slice(0, k);
      for (let i = 0; i < map.width * map.height; i++) {
        if (i === map.hatchIndex || earlier.includes(i) || inClearing(map, i) || !inMargin(map, i)) continue;
        const d2 = dist2(i, map.hatchIndex, map.width);
        if (d2 < band.min ** 2 || d2 > band.max ** 2) continue;
        if (spacing && earlier.some((g) => manhattan(g, i, map.width) < mcfg.geysers.minSpacing)) continue;
        return i;
      }
      return -1;
    };

    // No random attempts at all -> every geyser comes from the first (spacing-checked) fallback.
    const noAttempts: MapConfig = { ...mcfg, maxPlacementAttempts: 0 };
    const a = generateMap(createRng(3), noAttempts).map;
    expect(a.geyserIndices).toHaveLength(mcfg.geysers.count);
    a.geyserIndices.forEach((g, k) => {
      expect(g).toBe(expectedFallback(a, k, true));
      expect(inMargin(a, g)).toBe(true);
    });

    // Spacing impossible -> geysers after the first come from the second fallback (spacing dropped, margin kept).
    const noSpacing: MapConfig = { ...noAttempts, geysers: { ...mcfg.geysers, minSpacing: 10_000 } };
    const b = generateMap(createRng(3), noSpacing).map;
    expect(b.geyserIndices).toHaveLength(mcfg.geysers.count);
    b.geyserIndices.forEach((g, k) => {
      expect(g).toBe(expectedFallback(b, k, k === 0));
      expect(inMargin(b, g)).toBe(true);
    });
  });

  it('MAP-11 rock floor ~20%: every rock-floor patch touches a hill or vein; clearing, ruins, geysers, hatch stay soil', () => {
    for (const { map } of generated) {
      const ratio = map.terrain.filter((t) => t === 'rockFloor').length / map.terrain.length;
      expect(Math.abs(ratio - mcfg.rockFloor.targetRatio)).toBeLessThanOrEqual(mcfg.rockFloor.tolerance);
      for (const patch of components4(map, (i) => map.terrain[i] === 'rockFloor')) {
        expect(patch.some((t) => map.objects[t] === 'rockHill' || map.objects[t] === 'steelVein')).toBe(true);
      }
      map.terrain.forEach((terrain, i) => {
        const o = map.objects[i];
        if (inClearing(map, i) || o === 'ruin' || o === 'geyser' || o === 'shelterHatch') expect(terrain).toBe('soil');
      });
    }
  });

  it('MAP-12 vegetation only on soil outside the clearing; berry density per zone follows config', () => {
    const candidates: Record<MapZoneId, number> = { inner: 0, middle: 0, outer: 0 };
    const berries: Record<MapZoneId, number> = { inner: 0, middle: 0, outer: 0 };
    for (const { map } of generated) {
      let trees = 0;
      map.objects.forEach((o, i) => {
        if (o === 'tree' || o === 'berryBush') {
          expect(map.terrain[i]).toBe('soil');
          expect(inClearing(map, i)).toBe(false);
        }
        if (o === 'tree') trees++;
        if (vegetationCandidate(map, i)) {
          candidates[zoneOf(map, i)]++;
          if (o === 'berryBush') berries[zoneOf(map, i)]++;
        }
      });
      expect(trees).toBeGreaterThan(0);
    }
    for (const zone of MAP_ZONE_IDS) {
      expect(Math.abs(berries[zone] / candidates[zone] - mcfg.vegetation[zone].berryChance)).toBeLessThanOrEqual(0.01);
    }
  });

  it('MAP-12 ruin forests: trees next to ruins follow forestTreeChance; outer zone far from ruins follows its treeChance', () => {
    const r = mcfg.ruins;
    const farFromForest = r.clusterRadius + r.pieceSize.max - 1 + r.forestRadius;
    let nearCandidates = 0;
    let nearTrees = 0;
    let farCandidates = 0;
    let farTrees = 0;
    for (const { map } of generated) {
      const isRuin = (i: number): boolean => map.objects[i] === 'ruin';
      const near = nearMask(map, isRuin, 1);
      const forestReach = nearMask(map, isRuin, farFromForest);
      map.objects.forEach((o, i) => {
        if (!vegetationCandidate(map, i)) return;
        if (near[i]) {
          nearCandidates++;
          if (o === 'tree') nearTrees++;
        } else if (!forestReach[i] && zoneOf(map, i) === 'outer') {
          farCandidates++;
          if (o === 'tree') farTrees++;
        }
      });
    }
    expect(nearCandidates).toBeGreaterThan(0);
    expect(Math.abs(nearTrees / nearCandidates - r.forestTreeChance)).toBeLessThanOrEqual(0.05);
    expect(farCandidates).toBeGreaterThan(0);
    expect(Math.abs(farTrees / farCandidates - mcfg.vegetation.outer.treeChance)).toBeLessThanOrEqual(0.02);
  });

  it('MAP-13 all passable tiles form one 4-connected region', () => {
    for (const { map } of generated) {
      const n = map.width * map.height;
      const passable = (i: number): boolean => isTilePassable(map, i, mcfg, bcfg);
      const seen = new Array<boolean>(n).fill(false);
      const queue = [map.hatchIndex];
      seen[map.hatchIndex] = true;
      for (let head = 0; head < queue.length; head++) {
        const t = queue[head] as number;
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
      expect(queue.length).toBe(total);
    }
  });

  it('MAP-14 getMapZone matches the squared-distance rule on generated maps', () => {
    for (const { map } of generated.slice(0, 3)) {
      for (let i = 0; i < map.width * map.height; i += 7) expect(getMapZone(map, i, mcfg)).toBe(zoneOf(map, i));
    }
  });

  it('MAP-14 zone boundaries are inclusive on the inner side (d = radius belongs to the inner zone)', () => {
    const { innerRadius: r1, middleRadius: r2 } = mcfg.zones;
    const rows = blankRows(r2 + 2, 2).map((row, y) => (y === 0 ? 'H' + row.slice(1) : row));
    const m = makeMap(rows);
    expect(getMapZone(m, toIndex(m.width, 0, 0), mcfg)).toBe('inner');
    expect(getMapZone(m, toIndex(m.width, r1, 0), mcfg)).toBe('inner');
    expect(getMapZone(m, toIndex(m.width, r1, 1), mcfg)).toBe('middle');
    expect(getMapZone(m, toIndex(m.width, r2, 0), mcfg)).toBe('middle');
    expect(getMapZone(m, toIndex(m.width, r2, 1), mcfg)).toBe('outer');
  });

  it('MAP-15 getRuinClusterTiles returns the whole cluster (ascending) from any of its tiles, [] elsewhere', () => {
    for (const { map } of generated) {
      for (const tiles of clustersOf(map).values()) {
        for (const t of tiles) expect(getRuinClusterTiles(map, t)).toEqual(tiles);
      }
      expect(getRuinClusterTiles(map, map.hatchIndex)).toEqual([]);
      expect(getRuinClusterTiles(map, -1)).toEqual([]);
      expect(getRuinClusterTiles(map, map.width * map.height)).toEqual([]);
    }
  });

  it('MAP-15/26 a deconstructed ruin leaves its cluster; the rest keeps the id', () => {
    const map = (generated[0] as { map: MapState }).map;
    const tiles = clustersOf(map).get(0) ?? [];
    expect(tiles.length).toBeGreaterThan(1);
    const first = tiles[0] as number;
    const designated = designate(map, 'deconstruct', [toTilePos(map.width, first)], mcfg).map;
    const done = completeHarvest(designated, first, mcfg, bcfg).map;
    expect(done.ruinClusterByTile[String(first)]).toBeUndefined();
    expect(getRuinClusterTiles(done, first)).toEqual([]);
    expect(getRuinClusterTiles(done, tiles[1] as number)).toEqual(tiles.slice(1));
    expect(map.ruinClusterByTile[String(first)]).toBe(0);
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
const base = makeMap(BASE_ROWS, { ruinParts: { [String(3 * 10 + 2)]: 2 }, ruinClusterByTile: { [String(3 * 10 + 2)]: 0 } });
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

  it('MAP-26 ruins pay the pre-rolled parts once (parts and cluster entries removed)', () => {
    const m = designate(base, 'deconstruct', [{ x: 2, y: 3 }], mcfg).map;
    const r = completeHarvest(m, 32, mcfg, bcfg);
    expect(r.yields).toEqual({ ...mcfg.objects.ruin.harvest?.yield, parts: 2 });
    expect(r.map.ruinParts).toEqual({});
    expect(r.map.ruinClusterByTile).toEqual({});
    expect(m.ruinClusterByTile).toEqual({ '32': 0 });
  });

  it('MAP-26 chopping a tree yields wood', () => {
    const m = designate(base, 'chop', [{ x: 1, y: 1 }], mcfg).map;
    const r = completeHarvest(m, 11, mcfg, bcfg);
    expect(r.yields).toEqual(mcfg.objects.tree.harvest?.yield);
    // MAP-29: ruin records untouched by a non-ruin harvest keep their reference.
    expect(r.map.ruinParts).toBe(m.ruinParts);
    expect(r.map.ruinClusterByTile).toBe(m.ruinClusterByTile);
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
