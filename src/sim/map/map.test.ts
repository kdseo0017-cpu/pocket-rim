import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../../data/buildConfig';
import { ITEM_CATEGORIES, ITEM_KIND_IDS } from '../items/types';
import { MAP_CONFIG } from '../../data/mapConfig';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import { createRng } from '../rng';
import * as mapModule from './index';
import {
  addBlueprintWork,
  addDelivery,
  addDesignationWork,
  addZoneTiles,
  blueprintKey,
  cancelBlueprints,
  cancelDesignations,
  completeBlueprint,
  completeHarvest,
  computeBuildingIdByTile,
  computeRooms,
  createZone,
  deleteZone,
  designate,
  generateMap,
  getAccessTiles,
  getBlueprintFootprint,
  getBlueprintSkillHurdle,
  getBlueprintWork,
  getBuildingAt,
  getBuildingFootprint,
  getDesignationWork,
  getEmbedSides,
  getMapZone,
  getMissingCost,
  getRuinClusterTiles,
  getTargetFootprint,
  getTileSpeed,
  isBuildingKind,
  isTilePassable,
  isValidZoneSettings,
  mergeDirtyFlags,
  placeBlueprints,
  placeBuildingBlueprint,
  removeZoneTiles,
  toIndex,
  toTilePos,
  undoLastPlacement,
} from './index';
import {
  BUILDING_KIND_IDS,
  DESIGNATION_KINDS,
  MAP_OBJECT_IDS,
  MAP_ZONE_IDS,
  STRUCTURE_KINDS,
  STRUCTURE_LAYER_DIRTY,
} from './types';
import type {
  BuildingKindId,
  DirtyFlags,
  MapApi,
  MapConfig,
  MapObjectId,
  MapState,
  MapZoneId,
  StructureKind,
  StructureLayer,
  TerrainId,
  TilePos,
  ZoneSettings,
} from './types';

// ---------------------------------------------------------------------------
// Test helpers (state construction only — no implementation logic)
// ---------------------------------------------------------------------------

const mcfg = MAP_CONFIG;
const bcfg = BUILD_CONFIG;

const CLEAN: DirtyFlags = { nav: false, room: false, power: false };
const ALL_DIRTY: DirtyFlags = { nav: true, room: true, power: true };

/** Deep-freezes plain objects / arrays; TypedArray caches cannot be frozen and are skipped. */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !ArrayBuffer.isView(value) && !Object.isFrozen(value)) {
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
      wire: new Array<StructureKind | null>(n).fill(null),
    },
    buildingsById: {},
    nextBuildingSeq: 1,
    buildingIdByTile: new Int32Array(n).fill(-1),
    zonesById: {},
    nextZoneSeq: 1,
    blueprints: {},
    designations: {},
    ruinParts: {},
    ruinClusterByTile: {},
    hatchIndex,
    geyserIndices,
    lastPlacement: [],
    dirtyFlags: CLEAN,
    roomIdByTile: new Int32Array(n).fill(-1),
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
  const wire = [...map.structures.wire];
  const layers: Record<StructureLayer, (StructureKind | null)[]> = { building, floor, roof, wire };
  for (const [kind, x, y] of placements) {
    layers[bcfg.structures[kind].layer][y * map.width + x] = kind;
  }
  return deepFreeze({ ...map, structures: { building, floor, roof, wire } });
}

/** Places and completes one building through the public API (test setup), then clears the change flags. */
function withBuilding(map: MapState, kind: BuildingKindId, x: number, y: number, rotation = 0): MapState {
  const placed = placeBuildingBlueprint(map, kind, { x, y }, rotation, mcfg, bcfg);
  if (placed.placed === null) throw new Error(`setup: ${kind} rejected (${String(placed.rejected)})`);
  return deepFreeze({ ...completeBlueprint(placed.map, placed.placed, bcfg), dirtyFlags: CLEAN, lastPlacement: [] });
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
    expect(typeof api.placeBuildingBlueprint).toBe('function');
    expect(typeof api.createZone).toBe('function');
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
    expect(bcfg.structures.wire).toMatchObject({ layer: 'wire', passable: true, roomBoundary: false });
    expect(Object.keys(bcfg.buildings).sort()).toEqual([...BUILDING_KIND_IDS].sort());
  });

  it('MAP-50 building registry: integer footprints, wall-embedded devices are rotatable 1x1 impassable room boundaries', () => {
    for (const id of BUILDING_KIND_IDS) {
      const b = bcfg.buildings[id];
      expect(Number.isInteger(b.size.w) && b.size.w >= 1, id).toBe(true);
      expect(Number.isInteger(b.size.h) && b.size.h >= 1, id).toBe(true);
      expect(b.workTicks, id).toBeGreaterThan(0);
      expect(b.maxPerBase === null || (Number.isInteger(b.maxPerBase) && b.maxPerBase >= 1), id).toBe(true);
      if (b.wallEmbedded) {
        expect(b.size, id).toEqual({ w: 1, h: 1 });
        expect(b, id).toMatchObject({ rotatable: true, passable: false, roomBoundary: true });
      }
      // A non-square footprint must be rotatable (it has two orientations).
      if (b.size.w !== b.size.h) expect(b.rotatable, id).toBe(true);
    }
  });

  it('director W2-0 building list (2026-12-02): sizes, one power panel per base, wall-embedded cooler / vent', () => {
    const b = bcfg.buildings;
    const sizes = Object.fromEntries(BUILDING_KIND_IDS.map((id) => [id, [b[id].size.w, b[id].size.h]]));
    expect(sizes).toEqual({
      powerPanel: [1, 1],
      woodGenerator: [2, 2],
      solarPanel: [2, 2],
      battery: [1, 2],
      cooler: [1, 1],
      heater: [1, 1],
      vent: [1, 1],
      electricStove: [2, 1],
      researchBench: [2, 1],
      lamp: [1, 1],
      bed: [1, 2],
      table: [2, 2],
    });
    expect(b.powerPanel.maxPerBase).toBe(1);
    for (const id of ['cooler', 'vent'] as const) {
      expect(b[id]).toMatchObject({ wallEmbedded: true, roomBoundary: true, rotatable: true, conductsPower: true });
    }
    expect(BUILDING_KIND_IDS.filter((id) => b[id].wallEmbedded)).toEqual(['cooler', 'vent']);
    expect(BUILDING_KIND_IDS.filter((id) => b[id].maxPerBase !== null)).toEqual(['powerPanel']);
  });

  it('GDD Block 1 power table / OQ-120 / OQ-125: power deltas, conduction, research unlocks', () => {
    const b = bcfg.buildings;
    const delta = Object.fromEntries(BUILDING_KIND_IDS.map((id) => [id, b[id].powerDelta]));
    expect(delta).toEqual({
      powerPanel: 0,
      woodGenerator: 10,
      solarPanel: 16,
      battery: 0,
      cooler: -3,
      heater: -3,
      vent: 0,
      electricStove: -3,
      researchBench: 0,
      lamp: -1,
      bed: 0,
      table: 0,
    });
    // OQ-120: walls, floors, doors, wires and powered buildings conduct; roofs and furniture do not.
    expect(STRUCTURE_KINDS.filter((k) => bcfg.structures[k].conductsPower)).toEqual(['wall', 'door', 'floor', 'wire']);
    expect(BUILDING_KIND_IDS.filter((id) => !b[id].conductsPower)).toEqual(['bed', 'table']);
    // Tier 0 (no research) per GDD: power panel, research bench, lamp, bed, table. Battery unlocks with solar (OQ-125).
    expect(BUILDING_KIND_IDS.filter((id) => b[id].requiredResearch === null)).toEqual([
      'powerPanel',
      'researchBench',
      'lamp',
      'bed',
      'table',
    ]);
    expect(b.battery.requiredResearch).toBe(b.solarPanel.requiredResearch);
    expect(b.cooler.requiredResearch).toBe(b.heater.requiredResearch);
    expect(b.vent.requiredResearch).toBe(b.heater.requiredResearch);
  });

  it('[T] W2-0 initial values (Claude proposal 2026-12-02): wire cost / work, building passability and rotation', () => {
    expect(bcfg.structures.wire).toMatchObject({ cost: { steel: 1 }, workTicks: 20, skillHurdle: 0 });
    const b = bcfg.buildings;
    expect(BUILDING_KIND_IDS.filter((id) => b[id].passable)).toEqual(['bed']);
    expect(BUILDING_KIND_IDS.filter((id) => b[id].rotatable)).toEqual([
      'battery',
      'cooler',
      'vent',
      'electricStove',
      'researchBench',
      'bed',
    ]);
    expect(BUILDING_KIND_IDS.every((id) => b[id].skillHurdle === 0)).toBe(true);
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
      expect(map.structures.wire.length).toBe(n);
      expect(map.structures.wire.every((s) => s === null)).toBe(true);
      expect(map.blueprints).toEqual({});
      expect(map.designations).toEqual({});
      expect(map.lastPlacement).toEqual([]);
      expect(map.dirtyFlags).toEqual(ALL_DIRTY);
      expect(map.buildingsById).toEqual({});
      expect(map.nextBuildingSeq).toBe(1);
      expect(map.zonesById).toEqual({});
      expect(map.nextZoneSeq).toBe(1);
      expect(map.buildingIdByTile).toBeInstanceOf(Int32Array);
      expect(map.buildingIdByTile.length).toBe(n);
      expect(map.buildingIdByTile.every((b) => b === -1)).toBe(true);
      expect(map.roomIdByTile).toBeInstanceOf(Int32Array);
      expect(map.roomIdByTile.length).toBe(n);
      expect(map.roomIdByTile.every((r) => r === -1)).toBe(true);
      expect(map.rooms).toEqual([]);
    }
  });

  it('MAP-04/42 the saved map fields are plain JSON (derived TypedArray caches excluded)', () => {
    const { map } = generated[0] as { map: MapState };
    const { roomIdByTile: _rooms, buildingIdByTile: _buildings, ...saved } = map;
    expect(JSON.parse(JSON.stringify(saved))).toEqual(saved);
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
    expect(r.map.blueprints['building:43']).toEqual({ kind: 'wall', tile: 43, rotation: 0, delivered: {}, workDone: 0 });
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

  it('MAP-29 placement copies no grid array and keeps dirtyFlags', () => {
    const r = placeBlueprints(base, 'floor', [{ x: 3, y: 4 }], mcfg, bcfg);
    expect(r.map.terrain).toBe(base.terrain);
    expect(r.map.objects).toBe(base.objects);
    expect(r.map.structures.building).toBe(base.structures.building);
    expect(r.map.structures.floor).toBe(base.structures.floor);
    expect(r.map.roomIdByTile).toBe(base.roomIdByTile);
    expect(r.map.buildingIdByTile).toBe(base.buildingIdByTile);
    expect(r.map.dirtyFlags).toBe(base.dirtyFlags);
  });
});

describe('MAP-22/23 cancel & undo', () => {
  it('MAP-22 cancels every layer on the tiles, tile order then layer order, delivered kept', () => {
    let m = placeBlueprints(base, 'roof', [{ x: 4, y: 4 }, { x: 5, y: 4 }], mcfg, bcfg).map;
    m = placeBlueprints(m, 'wall', [{ x: 4, y: 4 }], mcfg, bcfg).map;
    m = addDelivery(m, 'building:44', 'stone', 3);
    const r = cancelBlueprints(m, [{ x: 5, y: 4 }, { x: 4, y: 4 }, { x: 99, y: 0 }], bcfg);
    expect(r.cancelled).toEqual([
      { kind: 'roof', tile: 45, rotation: 0, delivered: {}, workDone: 0 },
      { kind: 'wall', tile: 44, rotation: 0, delivered: { stone: 3 }, workDone: 0 },
      { kind: 'roof', tile: 44, rotation: 0, delivered: {}, workDone: 0 },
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
    m = cancelBlueprints(m, [{ x: 4, y: 4 }], bcfg).map;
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
  it('MAP-26/28 mining a rock hill removes it, keeps rock floor, yields stone, raises every change flag', () => {
    const m = designate(base, 'mine', [{ x: 6, y: 1 }], mcfg).map;
    const r = completeHarvest(m, 16, mcfg, bcfg);
    expect(r.yields).toEqual(mcfg.objects.rockHill.harvest?.yield);
    expect(r.map.objects[16]).toBeNull();
    expect(r.map.terrain[16]).toBe('rockFloor');
    expect(r.map.designations).toEqual({});
    expect(r.map.dirtyFlags).toEqual(ALL_DIRTY);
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
    expect(r.map.dirtyFlags).toEqual(ALL_DIRTY);
  });

  it('MAP-26 no designation -> same map, no yield', () => {
    const r = completeHarvest(base, 16, mcfg, bcfg);
    expect(r.map).toBe(base);
    expect(r.yields).toEqual({});
  });
});

describe('MAP-27/29 blueprint completion & structural sharing', () => {
  it('MAP-27/28 completion writes the structure, removes the blueprint, raises the layer flags; other arrays shared', () => {
    const m = placeBlueprints(base, 'wall', [{ x: 3, y: 4 }], mcfg, bcfg).map;
    const done = completeBlueprint(m, 'building:43', bcfg);
    expect(done.structures.building[43]).toBe('wall');
    expect(done.blueprints).toEqual({});
    expect(done.dirtyFlags).toEqual(STRUCTURE_LAYER_DIRTY.building);
    expect(done.buildingIdByTile).toBe(m.buildingIdByTile);
    expect(done.structures.wire).toBe(m.structures.wire);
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
    expect(room.dirtyFlags).toEqual(CLEAN);
    expect(computeRooms(room, mcfg, bcfg).roomIdByTile).not.toBe(room.roomIdByTile);
  });
});

// ---------------------------------------------------------------------------
// W2-0: buildings (MAP-50~54), wire (MAP-55), change flags (MAP-28), caches (MAP-42), zones (MAP-60/61)
// ---------------------------------------------------------------------------

/** 12x10: tree (1,1); rock floor around a rock hill at (9,7). */
const W2_ROWS = [
  '............', // 0
  '.T..........', // 1
  '............', // 2
  '............', // 3
  '............', // 4
  '............', // 5
  '........rrrr', // 6
  '........rRrr', // 7
  '............', // 8
  '............', // 9
];
const W2 = makeMap(W2_ROWS);
const ix = (x: number, y: number): number => y * 12 + x;

/** BuildConfig variant with one building spec overridden (rule tests independent of tuning). */
function withSpec(kind: BuildingKindId, patch: Partial<(typeof bcfg.buildings)[BuildingKindId]>): typeof bcfg {
  return { ...bcfg, buildings: { ...bcfg.buildings, [kind]: { ...bcfg.buildings[kind], ...patch } } };
}

const STOCK: ZoneSettings = { kind: 'stockpile', priority: 'normal', allowedCategories: ['material'], deniedItems: [] };

describe('MAP-28 change flags', () => {
  it('MAP-28 mergeDirtyFlags is a field-wise OR and returns the first object when nothing is added', () => {
    const a: DirtyFlags = { nav: false, room: true, power: false };
    expect(mergeDirtyFlags(a, { nav: true, room: false, power: false })).toEqual({ nav: true, room: true, power: false });
    expect(mergeDirtyFlags(a, CLEAN)).toBe(a);
    expect(mergeDirtyFlags(a, { nav: false, room: true, power: false })).toBe(a);
  });

  it('MAP-28 completing a structure raises only its layer flags: floor nav + power, roof room, wire power', () => {
    const expected: Record<string, DirtyFlags> = {
      floor: { nav: true, room: false, power: true },
      roof: { nav: false, room: true, power: false },
      wire: { nav: false, room: false, power: true },
      wall: ALL_DIRTY,
      door: ALL_DIRTY,
    };
    for (const kind of STRUCTURE_KINDS) {
      const m = placeBlueprints(W2, kind, [{ x: 3, y: 3 }], mcfg, bcfg).map;
      const layer = bcfg.structures[kind].layer;
      const done = completeBlueprint(m, blueprintKey(layer, ix(3, 3)), bcfg);
      expect(done.dirtyFlags, kind).toEqual(expected[kind]);
      expect(done.dirtyFlags, kind).toEqual(STRUCTURE_LAYER_DIRTY[layer]);
    }
  });

  it('MAP-28 flags accumulate (never cleared by map functions)', () => {
    const roomDirty = deepFreeze({ ...W2, dirtyFlags: { nav: false, room: true, power: false } });
    const m = placeBlueprints(roomDirty, 'wire', [{ x: 3, y: 3 }], mcfg, bcfg).map;
    expect(completeBlueprint(m, blueprintKey('wire', ix(3, 3)), bcfg).dirtyFlags).toEqual({
      nav: false,
      room: true,
      power: true,
    });
  });

  it('MAP-28 completing a building raises nav = !passable, room = !passable || roomBoundary, power = !passable || conductsPower', () => {
    const complete = (cfg: typeof bcfg, kind: BuildingKindId): DirtyFlags => {
      const placed = placeBuildingBlueprint(W2, kind, { x: 3, y: 3 }, 0, mcfg, cfg);
      return completeBlueprint(placed.map, placed.placed ?? '', cfg).dirtyFlags;
    };
    expect(complete(bcfg, 'table')).toEqual(ALL_DIRTY); // impassable
    expect(complete(bcfg, 'bed')).toEqual(CLEAN); // passable furniture: no cache changes
    expect(complete(withSpec('lamp', { passable: true }), 'lamp')).toEqual({ nav: false, room: false, power: true });
    expect(complete(withSpec('bed', { roomBoundary: true }), 'bed')).toEqual({ nav: false, room: true, power: false });
  });

  it('MAP-28 demolish raises the OR of the removed layers; a lone roof only room, a lone wire only power', () => {
    const roofOnly = withStructures(W2, [['roof', 3, 3]]);
    const wireOnly = withStructures(W2, [['wire', 4, 3]]);
    const r1 = completeHarvest(designate(roofOnly, 'demolish', [{ x: 3, y: 3 }], mcfg).map, ix(3, 3), mcfg, bcfg);
    const r2 = completeHarvest(designate(wireOnly, 'demolish', [{ x: 4, y: 3 }], mcfg).map, ix(4, 3), mcfg, bcfg);
    expect(r1.map.dirtyFlags).toEqual(STRUCTURE_LAYER_DIRTY.roof);
    expect(r2.map.dirtyFlags).toEqual(STRUCTURE_LAYER_DIRTY.wire);
    expect(r2.map.structures.wire[ix(4, 3)]).toBeNull();
    expect(r2.yields).toEqual({}); // floor(1 x 0.5) = 0
  });
});

describe('MAP-50/51 building footprint & rotation', () => {
  it('MAP-50 isBuildingKind follows the registry ids', () => {
    for (const id of BUILDING_KIND_IDS) expect(isBuildingKind(id)).toBe(true);
    for (const kind of STRUCTURE_KINDS) expect(isBuildingKind(kind)).toBe(false);
  });

  it('MAP-51 footprint = rotated size from the top-left anchor, row-major ascending; odd rotations swap w / h', () => {
    expect(getBuildingFootprint(W2, 'bed', { x: 2, y: 3 }, 0, bcfg)).toEqual([ix(2, 3), ix(2, 4)]);
    expect(getBuildingFootprint(W2, 'bed', { x: 2, y: 3 }, 2, bcfg)).toEqual([ix(2, 3), ix(2, 4)]);
    expect(getBuildingFootprint(W2, 'bed', { x: 2, y: 3 }, 1, bcfg)).toEqual([ix(2, 3), ix(3, 3)]);
    expect(getBuildingFootprint(W2, 'bed', { x: 2, y: 3 }, 3, bcfg)).toEqual([ix(2, 3), ix(3, 3)]);
    expect(getBuildingFootprint(W2, 'table', { x: 4, y: 4 }, 0, bcfg)).toEqual([ix(4, 4), ix(5, 4), ix(4, 5), ix(5, 5)]);
    expect(getBuildingFootprint(W2, 'table', { x: 11, y: 4 }, 0, bcfg)).toBeNull();
    expect(getBuildingFootprint(W2, 'bed', { x: 0, y: 9 }, 0, bcfg)).toBeNull();
    expect(getBuildingFootprint(W2, 'lamp', { x: -1, y: 0 }, 0, bcfg)).toBeNull();
  });

  it('MAP-51 embed sides: front = facing neighbour (0 up, 1 right, 2 down, 3 left), back = opposite, -1 off the grid', () => {
    expect(getEmbedSides(W2, ix(3, 3), 0)).toEqual({ front: ix(3, 2), back: ix(3, 4) });
    expect(getEmbedSides(W2, ix(3, 3), 1)).toEqual({ front: ix(4, 3), back: ix(2, 3) });
    expect(getEmbedSides(W2, ix(3, 3), 2)).toEqual({ front: ix(3, 4), back: ix(3, 2) });
    expect(getEmbedSides(W2, ix(3, 3), 3)).toEqual({ front: ix(2, 3), back: ix(4, 3) });
    expect(getEmbedSides(W2, ix(3, 0), 0)).toEqual({ front: -1, back: ix(3, 1) });
    expect(getEmbedSides(W2, ix(11, 5), 1)).toEqual({ front: -1, back: ix(10, 5) });
  });
});

describe('MAP-53 building blueprint placement', () => {
  // wall (5,2), completed table (5,4)-(6,5), wall blueprint (8,2), battery blueprint (8,4)-(8,5), panel blueprint (0,9)
  const M = (() => {
    let m = withBuilding(withStructures(W2, [['wall', 5, 2]]), 'table', 5, 4);
    m = placeBlueprints(m, 'wall', [{ x: 8, y: 2 }], mcfg, bcfg).map;
    m = placeBuildingBlueprint(m, 'battery', { x: 8, y: 4 }, 0, mcfg, bcfg).map;
    m = placeBuildingBlueprint(m, 'powerPanel', { x: 0, y: 9 }, 0, mcfg, bcfg).map;
    return deepFreeze(m);
  })();

  it('MAP-53 an accepted building: key building:<anchor>, rotation kept, lastPlacement, no grid copy, flags kept', () => {
    const r = placeBuildingBlueprint(W2, 'bed', { x: 2, y: 2 }, 1, mcfg, bcfg);
    expect(r.placed).toBe('building:26');
    expect(r.rejected).toBeNull();
    expect(r.map.blueprints['building:26']).toEqual({ kind: 'bed', tile: 26, rotation: 1, delivered: {}, workDone: 0 });
    expect(r.map.lastPlacement).toEqual(['building:26']);
    expect(r.map.dirtyFlags).toBe(W2.dirtyFlags);
    expect(r.map.structures).toBe(W2.structures);
    expect(r.map.buildingIdByTile).toBe(W2.buildingIdByTile);
    expect(r.map.buildingsById).toBe(W2.buildingsById);
  });

  it('MAP-53 rejection reasons (first failing check): invalidRotation, outOfBounds, naturalObject, layerOccupied, blueprintExists, maxPerBase, embedSideBlocked', () => {
    const cases: Array<[BuildingKindId, number, number, number, string]> = [
      ['table', 2, 2, 1, 'invalidRotation'], // not rotatable
      ['bed', 2, 2, 4, 'invalidRotation'],
      ['bed', 2, 2, 0.5, 'invalidRotation'],
      ['bed', 2, 2, -1, 'invalidRotation'],
      ['table', 11, 9, 1, 'invalidRotation'], // also out of bounds: rotation is checked first
      ['table', 11, 0, 0, 'outOfBounds'],
      ['bed', 3, 9, 0, 'outOfBounds'],
      ['table', 0, 0, 0, 'naturalObject'], // covers the tree at (1,1)
      ['bed', 5, 1, 0, 'layerOccupied'], // covers the wall at (5,2)
      ['bed', 6, 3, 0, 'layerOccupied'], // covers the completed table at (6,4)
      ['bed', 8, 1, 0, 'blueprintExists'], // covers the wall blueprint at (8,2)
      ['lamp', 8, 5, 0, 'blueprintExists'], // a non-anchor tile of the battery blueprint
      ['powerPanel', 2, 8, 0, 'maxPerBase'], // one panel blueprint already exists
      ['cooler', 3, 0, 0, 'embedSideBlocked'], // front (3,-1) off the grid
      ['cooler', 5, 3, 0, 'embedSideBlocked'], // front (5,2) is a wall
      ['vent', 9, 6, 0, 'embedSideBlocked'], // back (9,7) is a rock hill
    ];
    for (const [kind, x, y, rotation, reason] of cases) {
      const r = placeBuildingBlueprint(M, kind, { x, y }, rotation, mcfg, bcfg);
      expect(r.rejected, `${kind} (${x},${y}) r${rotation}`).toBe(reason);
      expect(r.placed).toBeNull();
      expect(r.map).toBe(M);
    }
    // Accepted counterparts.
    expect(placeBuildingBlueprint(M, 'cooler', { x: 5, y: 3 }, 1, mcfg, bcfg).placed).toBe(`building:${ix(5, 3)}`);
    expect(placeBuildingBlueprint(M, 'vent', { x: 9, y: 6 }, 1, mcfg, bcfg).placed).toBe(`building:${ix(9, 6)}`);
    expect(placeBuildingBlueprint(M, 'bed', { x: 2, y: 2 }, 3, mcfg, bcfg).placed).toBe(`building:${ix(2, 2)}`);
  });

  it('MAP-53 maxPerBase counts completed buildings too', () => {
    const built = withBuilding(W2, 'powerPanel', 0, 9);
    expect(placeBuildingBlueprint(built, 'powerPanel', { x: 3, y: 3 }, 0, mcfg, bcfg).rejected).toBe('maxPerBase');
    const unlimited = withSpec('powerPanel', { maxPerBase: null });
    expect(placeBuildingBlueprint(built, 'powerPanel', { x: 3, y: 3 }, 0, mcfg, unlimited).rejected).toBeNull();
  });

  it('MAP-21/53 building-layer exclusivity: walls / doors cannot go on buildings or building blueprints; floor, roof, wire can', () => {
    const r = placeBlueprints(M, 'door', [{ x: 5, y: 4 }, { x: 8, y: 5 }, { x: 8, y: 4 }], mcfg, bcfg);
    expect(r.rejected).toEqual([
      { tile: { x: 5, y: 4 }, reason: 'layerOccupied' },
      { tile: { x: 8, y: 5 }, reason: 'blueprintExists' },
      { tile: { x: 8, y: 4 }, reason: 'blueprintExists' },
    ]);
    for (const kind of ['floor', 'roof', 'wire'] as const) {
      expect(placeBlueprints(M, kind, [{ x: 5, y: 4 }, { x: 8, y: 5 }], mcfg, bcfg).placed, kind).toEqual([
        blueprintKey(bcfg.structures[kind].layer, ix(5, 4)),
        blueprintKey(bcfg.structures[kind].layer, ix(8, 5)),
      ]);
    }
  });

  it('MAP-55 wires use their own layer: allowed under walls and buildings, not on natural objects, one per tile', () => {
    const r = placeBlueprints(M, 'wire', [{ x: 5, y: 2 }, { x: 1, y: 1 }, { x: 5, y: 2 }, { x: 0, y: 3 }], mcfg, bcfg);
    expect(r.placed).toEqual(['wire:29', 'wire:36']);
    expect(r.rejected).toEqual([
      { tile: { x: 1, y: 1 }, reason: 'naturalObject' },
      { tile: { x: 5, y: 2 }, reason: 'blueprintExists' },
    ]);
    const built = completeBlueprint(r.map, 'wire:29', bcfg);
    expect(built.structures.wire[29]).toBe('wire');
    expect(built.structures.building[29]).toBe('wall');
    expect(placeBlueprints(built, 'wire', [{ x: 5, y: 2 }], mcfg, bcfg).rejected[0]?.reason).toBe('layerOccupied');
    expect(isTilePassable(withStructures(W2, [['wire', 3, 3]]), ix(3, 3), mcfg, bcfg)).toBe(true);
  });
});

describe('MAP-22/23/27/52 building blueprint cancel, undo and completion', () => {
  it('MAP-22 a building blueprint is cancelled from any footprint tile, once, in the building slot of the first covering tile', () => {
    let m = placeBuildingBlueprint(W2, 'bed', { x: 2, y: 2 }, 0, mcfg, bcfg).map; // (2,2)-(2,3)
    m = placeBlueprints(m, 'floor', [{ x: 2, y: 3 }], mcfg, bcfg).map;
    m = placeBlueprints(m, 'roof', [{ x: 2, y: 2 }], mcfg, bcfg).map;
    const r = cancelBlueprints(m, [{ x: 2, y: 3 }, { x: 2, y: 2 }], bcfg);
    expect(r.cancelled.map((b) => [b.kind, b.tile])).toEqual([
      ['bed', ix(2, 2)],
      ['floor', ix(2, 3)],
      ['roof', ix(2, 2)],
    ]);
    expect(r.map.blueprints).toEqual({});
  });

  it('MAP-23 undo cancels the last building blueprint', () => {
    const m = placeBuildingBlueprint(W2, 'table', { x: 3, y: 3 }, 0, mcfg, bcfg).map;
    const r = undoLastPlacement(m);
    expect(r.cancelled.map((b) => b.kind)).toEqual(['table']);
    expect(r.map.blueprints).toEqual({});
  });

  it('MAP-25 building blueprints read cost / work / skill hurdle from the building registry', () => {
    const m = placeBuildingBlueprint(W2, 'table', { x: 3, y: 3 }, 0, mcfg, bcfg).map;
    const bp = m.blueprints[`building:${ix(3, 3)}`];
    if (bp === undefined) throw new Error('setup');
    expect(getMissingCost(bp, bcfg)).toEqual(bcfg.buildings.table.cost);
    expect(getBlueprintWork(bp, bcfg)).toBe(bcfg.buildings.table.workTicks);
    expect(getBlueprintSkillHurdle(bp, bcfg)).toBe(bcfg.buildings.table.skillHurdle);
    const wallBp = placeBlueprints(W2, 'wall', [{ x: 0, y: 0 }], mcfg, bcfg).map.blueprints['building:0'];
    if (wallBp === undefined) throw new Error('setup');
    expect(getBlueprintSkillHurdle(wallBp, bcfg)).toBe(bcfg.structures.wall.skillHurdle);
  });

  it('MAP-27/52 completion adds a building instance and a new occupancy cache; ids count up', () => {
    const p1 = placeBuildingBlueprint(W2, 'table', { x: 4, y: 4 }, 0, mcfg, bcfg);
    const done1 = completeBlueprint(p1.map, p1.placed ?? '', bcfg);
    expect(done1.blueprints).toEqual({});
    expect(done1.buildingsById).toEqual({
      1: { id: 1, kind: 'table', anchorTile: ix(4, 4), rotation: 0, enabled: true, state: {} },
    });
    expect(done1.nextBuildingSeq).toBe(2);
    expect(done1.buildingIdByTile).not.toBe(p1.map.buildingIdByTile);
    expect(W2.buildingIdByTile.every((v) => v === -1)).toBe(true); // input untouched
    const covered = [ix(4, 4), ix(5, 4), ix(4, 5), ix(5, 5)];
    done1.buildingIdByTile.forEach((v, i) => expect(v).toBe(covered.includes(i) ? 1 : -1));
    expect(done1.structures).toBe(W2.structures);
    expect(done1.terrain).toBe(W2.terrain);

    const p2 = placeBuildingBlueprint(done1, 'bed', { x: 7, y: 4 }, 1, mcfg, bcfg);
    const done2 = completeBlueprint(p2.map, p2.placed ?? '', bcfg);
    expect(done2.buildingsById[2]).toEqual({ id: 2, kind: 'bed', anchorTile: ix(7, 4), rotation: 1, enabled: true, state: {} });
    expect(done2.buildingIdByTile[ix(8, 4)]).toBe(2);
    expect(getBuildingAt(done2, ix(5, 5))).toEqual(done2.buildingsById[1]);
    expect(getBuildingAt(done2, ix(8, 4))?.id).toBe(2);
    expect(getBuildingAt(done2, ix(0, 0))).toBeNull();
    expect(getBuildingAt(done2, -1)).toBeNull();
    // MAP-52: the load-time rebuild equals the incrementally kept cache.
    expect(computeBuildingIdByTile(done2, bcfg)).toEqual(done2.buildingIdByTile);
  });

  it('MAP-52 computeBuildingIdByTile rejects unknown kinds, footprints off the grid and overlaps with invalidSave', () => {
    const bad = (buildingsById: MapState['buildingsById']): MapState => ({ ...W2, buildingsById });
    const inst = { enabled: true, state: {} } as const;
    expect(() =>
      computeBuildingIdByTile(bad({ 1: { ...inst, id: 1, kind: 'nope' as BuildingKindId, anchorTile: 0, rotation: 0 } }), bcfg),
    ).toThrow('invalidSave');
    expect(() =>
      computeBuildingIdByTile(bad({ 1: { ...inst, id: 1, kind: 'table', anchorTile: ix(11, 9), rotation: 0 } }), bcfg),
    ).toThrow('invalidSave');
    expect(() =>
      computeBuildingIdByTile(
        bad({
          1: { ...inst, id: 1, kind: 'table', anchorTile: ix(2, 2), rotation: 0 },
          2: { ...inst, id: 2, kind: 'lamp', anchorTile: ix(3, 3), rotation: 0 },
        }),
        bcfg,
      ),
    ).toThrow('invalidSave');
  });
});

describe('MAP-30/54 buildings: passability, footprints and access tiles', () => {
  const m = withBuilding(withBuilding(W2, 'table', 4, 4), 'bed', 8, 1, 0);

  it('MAP-30 an impassable building blocks every footprint tile; a passable one (bed) and blueprints do not', () => {
    for (const t of [ix(4, 4), ix(5, 4), ix(4, 5), ix(5, 5)]) expect(isTilePassable(m, t, mcfg, bcfg)).toBe(false);
    expect(isTilePassable(m, ix(8, 1), mcfg, bcfg)).toBe(true);
    expect(isTilePassable(m, ix(8, 2), mcfg, bcfg)).toBe(true);
    const bp = placeBuildingBlueprint(W2, 'table', { x: 4, y: 4 }, 0, mcfg, bcfg).map;
    expect(isTilePassable(bp, ix(4, 4), mcfg, bcfg)).toBe(true);
  });

  it('MAP-54 access tiles of one tile = its passable 4-neighbours in the order up, left, right, down', () => {
    expect(getAccessTiles(W2, [ix(3, 3)], mcfg, bcfg)).toEqual([ix(3, 2), ix(2, 3), ix(4, 3), ix(3, 4)]);
    expect(getAccessTiles(W2, [ix(1, 2)], mcfg, bcfg)).toEqual([ix(1, 1), ix(0, 2), ix(2, 2), ix(1, 3)]); // trees are passable
    expect(getAccessTiles(W2, [ix(9, 6)], mcfg, bcfg)).toEqual([ix(9, 5), ix(8, 6), ix(10, 6)]); // rock hill below
    expect(getAccessTiles(W2, [0], mcfg, bcfg)).toEqual([1, 12]);
  });

  it('MAP-54 access tiles of a footprint: passable tiles around it, outside it, ascending, no duplicates', () => {
    const blocked = withStructures(m, [['wall', 6, 4]]);
    expect(getAccessTiles(blocked, getTargetFootprint(blocked, ix(5, 5), bcfg), mcfg, bcfg)).toEqual([
      ix(4, 3),
      ix(5, 3),
      ix(3, 4),
      ix(3, 5),
      ix(6, 5),
      ix(4, 6),
      ix(5, 6),
    ]);
  });

  it('MAP-54 target / blueprint footprints', () => {
    expect(getTargetFootprint(m, ix(5, 5), bcfg)).toEqual([ix(4, 4), ix(5, 4), ix(4, 5), ix(5, 5)]);
    expect(getTargetFootprint(m, ix(0, 0), bcfg)).toEqual([0]);
    const bp = placeBuildingBlueprint(W2, 'bed', { x: 2, y: 2 }, 1, mcfg, bcfg).map.blueprints[`building:${ix(2, 2)}`];
    const wall = placeBlueprints(W2, 'wall', [{ x: 0, y: 0 }], mcfg, bcfg).map.blueprints['building:0'];
    if (bp === undefined || wall === undefined) throw new Error('setup');
    expect(getBlueprintFootprint(W2, bp, bcfg)).toEqual([ix(2, 2), ix(3, 2)]);
    expect(getBlueprintFootprint(W2, wall, bcfg)).toEqual([0]);
  });
});

describe('MAP-24/25/26 demolishing buildings', () => {
  // bed (2,2)-(2,3) over a floor at (2,3); table (5,5)-(6,6)
  const m = withBuilding(withBuilding(withStructures(W2, [['floor', 2, 3]]), 'bed', 2, 2, 0), 'table', 5, 5);

  it('MAP-24 demolish on any footprint tile is stored on the anchor; a second tile of the same building is alreadyDesignated', () => {
    const d = designate(m, 'demolish', [{ x: 2, y: 3 }, { x: 2, y: 2 }, { x: 6, y: 6 }], mcfg);
    expect(d.added).toEqual([ix(2, 2), ix(5, 5)]);
    expect(d.rejected).toEqual([{ tile: { x: 2, y: 2 }, reason: 'alreadyDesignated' }]);
    expect(d.map.designations[String(ix(2, 2))]).toEqual({ kind: 'demolish', tile: ix(2, 2), workDone: 0 });
    expect(d.map.designations[String(ix(2, 3))]).toBeUndefined();
  });

  it('MAP-25 demolish work of a building = workTicks x workRatio (structures under it are not counted)', () => {
    const d = designate(m, 'demolish', [{ x: 2, y: 3 }], mcfg).map;
    expect(getDesignationWork(d, ix(2, 2), mcfg, bcfg)).toBeCloseTo(bcfg.buildings.bed.workTicks * bcfg.demolish.workRatio, 9);
  });

  it('MAP-26/28 demolishing a building removes only it, refunds floor(cost x refundRatio) and raises its flags', () => {
    const d = designate(m, 'demolish', [{ x: 2, y: 3 }, { x: 6, y: 5 }], mcfg).map;
    const bed = completeHarvest(d, ix(2, 2), mcfg, bcfg);
    expect(bed.yields).toEqual({ wood: Math.floor((bcfg.buildings.bed.cost.wood ?? 0) * bcfg.demolish.refundRatio) });
    expect(bed.map.structures.floor[ix(2, 3)]).toBe('floor'); // the floor under the bed stays
    expect(getBuildingAt(bed.map, ix(2, 3))).toBeNull();
    expect(Object.values(bed.map.buildingsById).map((b) => b.kind)).toEqual(['table']);
    expect(bed.map.dirtyFlags).toEqual(CLEAN); // passable furniture
    expect(bed.map.nextBuildingSeq).toBe(m.nextBuildingSeq);
    const table = completeHarvest(bed.map, ix(5, 5), mcfg, bcfg);
    expect(table.map.dirtyFlags).toEqual(ALL_DIRTY);
    expect(table.map.buildingIdByTile.every((v) => v === -1)).toBe(true);
    expect(table.map.buildingsById).toEqual({});
  });
});

describe('MAP-40 room boundaries from buildings', () => {
  const big = makeMap(blankRows(12, 10));
  const walls = ring(2, 2, 6, 6).filter((t) => !(t.x === 2 && t.y === 4));
  const shell = withStructures(
    big,
    walls.map((t) => ['wall', t.x, t.y] as [StructureKind, number, number]),
  );

  it('MAP-40 a wall-embedded cooler / vent closes the wall ring like a wall (OQ-122)', () => {
    for (const kind of ['cooler', 'vent'] as const) {
      const room = withBuilding(shell, kind, 2, 4, 3);
      expect(isTilePassable(room, 4 * 12 + 2, mcfg, bcfg), kind).toBe(false);
      expect(computeRooms(room, mcfg, bcfg).rooms, kind).toEqual([{ id: 0, tileCount: 16, roofedCount: 0, indoor: false }]);
    }
  });

  it('MAP-40 an impassable building that is not a room boundary (table) does not split or shrink the room', () => {
    const room = withBuilding(withBuilding(shell, 'cooler', 2, 4, 3), 'table', 3, 3);
    expect(computeRooms(room, mcfg, bcfg).rooms).toEqual([{ id: 0, tileCount: 16, roofedCount: 0, indoor: false }]);
  });
});

describe('MAP-60/61 zones', () => {
  // wall (5,2), table (5,4)-(6,5)
  const Z = withBuilding(withStructures(W2, [['wall', 5, 2]]), 'table', 5, 4);

  it('MAP-60 isValidZoneSettings', () => {
    expect(isValidZoneSettings(STOCK)).toBe(true);
    expect(isValidZoneSettings({ kind: 'stockpile', priority: 'high', allowedCategories: [...ITEM_CATEGORIES], deniedItems: [...ITEM_KIND_IDS] })).toBe(true);
    expect(isValidZoneSettings({ kind: 'growing', crop: 'rice' })).toBe(true);
    expect(isValidZoneSettings({ kind: 'growing', crop: null })).toBe(true);
    for (const bad of [
      null,
      'stockpile',
      { kind: 'farm', crop: null },
      { ...STOCK, priority: 'urgent' },
      { ...STOCK, allowedCategories: ['metal'] },
      { ...STOCK, allowedCategories: 'material' },
      { ...STOCK, deniedItems: ['gold'] },
      { kind: 'growing', crop: 'wildBerry' },
      { kind: 'growing' },
    ]) {
      expect(isValidZoneSettings(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('MAP-61 createZone: normalized settings, ascending tiles, rejections in order outOfBounds -> impassable -> notSoil -> zoneOccupied', () => {
    const settings: ZoneSettings = {
      kind: 'stockpile',
      priority: 'high',
      allowedCategories: ['rawFood', 'material', 'rawFood'],
      deniedItems: ['wildBerry', 'wood', 'wood'],
    };
    const r = createZone(
      Z,
      settings,
      [{ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 5, y: 2 }, { x: -1, y: 0 }, { x: 9, y: 7 }, { x: 8, y: 6 }, { x: 6, y: 5 }],
      mcfg,
      bcfg,
    );
    expect(r.zoneId).toBe(1);
    expect(r.added).toEqual([1, 0, ix(8, 6)]);
    expect(r.rejected).toEqual([
      { tile: { x: 0, y: 0 }, reason: 'zoneOccupied' },
      { tile: { x: 5, y: 2 }, reason: 'impassable' },
      { tile: { x: -1, y: 0 }, reason: 'outOfBounds' },
      { tile: { x: 9, y: 7 }, reason: 'impassable' },
      { tile: { x: 6, y: 5 }, reason: 'impassable' },
    ]);
    expect(r.map.zonesById).toEqual({
      1: {
        id: 1,
        kind: 'stockpile',
        priority: 'high',
        allowedCategories: ['material', 'rawFood'],
        deniedItems: ['wood', 'wildBerry'],
        tiles: [0, 1, ix(8, 6)],
      },
    });
    expect(r.map.nextZoneSeq).toBe(2);
    expect(r.map.dirtyFlags).toBe(Z.dirtyFlags);
    expect(r.map.structures).toBe(Z.structures);
    expect(r.map.terrain).toBe(Z.terrain);
    expect(JSON.parse(JSON.stringify(r.map.zonesById))).toEqual(r.map.zonesById);
  });

  it('MAP-61 growing zones accept soil only; a tile in another zone is zoneOccupied; nothing accepted => no zone', () => {
    const one = createZone(Z, STOCK, [{ x: 1, y: 0 }, { x: 8, y: 6 }], mcfg, bcfg).map;
    const r = createZone(one, { kind: 'growing', crop: 'rice' }, [{ x: 8, y: 6 }, { x: 2, y: 0 }, { x: 1, y: 0 }, { x: 5, y: 4 }], mcfg, bcfg);
    expect(r.zoneId).toBe(2);
    expect(r.map.zonesById[2]).toEqual({ id: 2, kind: 'growing', crop: 'rice', tiles: [2] });
    expect(r.rejected.map((x) => x.reason)).toEqual(['notSoil', 'zoneOccupied', 'impassable']);
    const none = createZone(one, { kind: 'growing', crop: null }, [{ x: 10, y: 6 }, { x: 99, y: 0 }], mcfg, bcfg);
    expect(none.zoneId).toBeNull();
    expect(none.added).toEqual([]);
    expect(none.map).toBe(one);
  });

  it('MAP-61 addZoneTiles / removeZoneTiles / deleteZone', () => {
    let m = createZone(Z, STOCK, [{ x: 0, y: 0 }, { x: 1, y: 0 }], mcfg, bcfg).map;
    m = createZone(m, { kind: 'growing', crop: null }, [{ x: 2, y: 0 }], mcfg, bcfg).map;

    const add = addZoneTiles(m, 1, [{ x: 3, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 0 }], mcfg, bcfg);
    expect(add.added).toEqual([3]);
    expect(add.rejected.map((x) => x.reason)).toEqual(['zoneOccupied', 'zoneOccupied']);
    expect(add.map.zonesById[1]?.tiles).toEqual([0, 1, 3]);
    expect(addZoneTiles(m, 2, [{ x: 8, y: 6 }], mcfg, bcfg).rejected.map((x) => x.reason)).toEqual(['notSoil']);
    const unknown = addZoneTiles(m, 99, [{ x: 4, y: 0 }], mcfg, bcfg);
    expect(unknown).toEqual({ map: m, added: [], rejected: [] });
    expect(unknown.map).toBe(m);

    const rem = removeZoneTiles(add.map, 1, [{ x: 1, y: 0 }, { x: 7, y: 7 }]);
    expect(rem.removed).toEqual([1]);
    expect(rem.deleted).toBe(false);
    expect(rem.map.zonesById[1]?.tiles).toEqual([0, 3]);
    const last = removeZoneTiles(rem.map, 2, [{ x: 2, y: 0 }]);
    expect(last.deleted).toBe(true);
    expect(last.map.zonesById[2]).toBeUndefined();
    expect(removeZoneTiles(rem.map, 1, [{ x: 9, y: 9 }]).map).toBe(rem.map);
    expect(removeZoneTiles(rem.map, 99, [{ x: 0, y: 0 }])).toEqual({ map: rem.map, removed: [], deleted: false });

    const del = deleteZone(rem.map, 1);
    expect(Object.keys(del.zonesById)).toEqual(['2']);
    expect(deleteZone(del, 1)).toBe(del);
    expect(del.nextZoneSeq).toBe(3); // ids are never reused
  });
});
