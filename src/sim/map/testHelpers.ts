import { BUILD_CONFIG } from '../../data/buildConfig';
import { MAP_CONFIG } from '../../data/mapConfig';
import { completeBlueprint, placeBuildingBlueprint, toIndex } from './index';
import type {
  BuildingKindId,
  DirtyFlags,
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

export const mcfg = MAP_CONFIG;
export const bcfg = BUILD_CONFIG;

export const CLEAN: DirtyFlags = { nav: false, room: false, power: false };
export const ALL_DIRTY: DirtyFlags = { nav: true, room: true, power: true };

/** Deep-freezes plain objects / arrays; TypedArray caches cannot be frozen and are skipped. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !ArrayBuffer.isView(value) && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
  }
  return value;
}

/**
 * Hand-made map. Characters:
 *   '.' soil, 'r' rock floor, 'T' tree, 'B' berry bush, 'R' rock hill (rock floor), 'V' steel vein
 *   (rock floor), 'U' ruin (soil), 'H' shelter hatch (soil), 'O' orbital beam node tile (soil),
 *   'X' bedrock (rock floor, PR-W3-0 MAP-03 / MAP-18).
 * Layout defaults to a hand-made flat map: `layout: 'legacy'`, `canyon: null` (override through `extra`).
 * Orbital beam node anchors (MAP-10) = every 'O' whose left and upper neighbours are not 'O' (the top-left tile of each
 * 'O' block), in row-major order — draw a 2x2 'OO' / 'OO' block for a generated-style node, a lone 'O' for a legacy
 * 1x1 node (WLD-88).
 */
export function makeMap(rows: readonly string[], extra: Partial<MapState> = {}): MapState {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const terrain: TerrainId[] = [];
  const objects: (MapObjectId | null)[] = [];
  let hatchIndex = 0;
  const orbitalBeamNodeAnchors: number[] = [];
  const objectOf: Record<string, MapObjectId | null> = {
    '.': null,
    r: null,
    T: 'tree',
    B: 'berryBush',
    R: 'rockHill',
    V: 'steelVein',
    U: 'ruin',
    H: 'shelterHatch',
    O: 'orbitalBeamNode',
    X: 'bedrock',
  };
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      terrain.push(ch === 'r' || ch === 'R' || ch === 'V' || ch === 'X' ? 'rockFloor' : 'soil');
      objects.push(objectOf[ch] ?? null);
      if (ch === 'H') hatchIndex = y * width + x;
      if (ch === 'O' && row[x - 1] !== 'O' && rows[y - 1]?.[x] !== 'O') orbitalBeamNodeAnchors.push(y * width + x);
    });
  });
  const n = width * height;
  const map: MapState = {
    width,
    height,
    layout: 'legacy',
    canyon: null,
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
    orbitalBeamNodeAnchors,
    lastPlacement: [],
    dirtyFlags: CLEAN,
    structureHp: {},
    facingByTile: {},
    roomIdByTile: new Int32Array(n).fill(-1),
    rooms: [],
    ...extra,
  };
  return deepFreeze(map);
}


/** Returns a copy of `map` with completed structures set directly (test setup only). */
export function withStructures(map: MapState, placements: readonly [StructureKind, number, number][]): MapState {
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
export function withBuilding(map: MapState, kind: BuildingKindId, x: number, y: number, rotation = 0): MapState {
  const placed = placeBuildingBlueprint(map, kind, { x, y }, rotation, mcfg, bcfg);
  if (placed.placed === null) throw new Error(`setup: ${kind} rejected (${String(placed.rejected)})`);
  return deepFreeze({ ...completeBlueprint(placed.map, placed.placed, bcfg), dirtyFlags: CLEAN, lastPlacement: [] });
}


/** Perimeter tiles of the rectangle [x0, x0 + w) x [y0, y0 + h). */
export function ring(x0: number, y0: number, w: number, h: number): TilePos[] {
  const tiles: TilePos[] = [];
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (x === x0 || y === y0 || x === x0 + w - 1 || y === y0 + h - 1) tiles.push({ x, y });
    }
  }
  return tiles;
}


export function rect(x0: number, y0: number, w: number, h: number): TilePos[] {
  const tiles: TilePos[] = [];
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) tiles.push({ x, y });
  return tiles;
}


export function blankRows(width: number, height: number): string[] {
  return Array.from({ length: height }, () => '.'.repeat(width));
}


export const chebyshev = (a: number, b: number, width: number): number => {
  const ax = a % width;
  const bx = b % width;
  return Math.max(Math.abs(ax - bx), Math.abs((a - ax) / width - (b - bx) / width));
};
export const manhattan = (a: number, b: number, width: number): number => {
  const ax = a % width;
  const bx = b % width;
  return Math.abs(ax - bx) + Math.abs((a - ax) / width - (b - bx) / width);
};


/** 8-connected components of tiles matching `pred`. */
export function components(map: MapState, pred: (i: number) => boolean): number[][] {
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
export function boxOf(comp: readonly number[], width: number): { w: number; h: number; filled: boolean } {
  const xs = comp.map((t) => t % width);
  const ys = comp.map((t) => (t - (t % width)) / width);
  const w = Math.max(...xs) - Math.min(...xs) + 1;
  const h = Math.max(...ys) - Math.min(...ys) + 1;
  return { w, h, filled: w * h === comp.length };
}


/** Bounding box (min corner + size) of a component. */
export function bboxOf(comp: readonly number[], width: number): { x0: number; y0: number; x1: number; y1: number } {
  const xs = comp.map((t) => t % width);
  const ys = comp.map((t) => (t - (t % width)) / width);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}


/** 4-connected components of tiles matching `pred`. */
export function components4(map: MapState, pred: (i: number) => boolean): number[][] {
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
export const dist2 = (a: number, b: number, width: number): number => {
  const ax = a % width;
  const bx = b % width;
  const dx = ax - bx;
  const dy = (a - ax) / width - (b - bx) / width;
  return dx * dx + dy * dy;
};


/** Test oracle for MAP-14 (independent of getMapZone). */
export const zoneOf = (m: MapState, i: number): MapZoneId => {
  const d2 = dist2(i, m.hatchIndex, m.width);
  if (d2 <= mcfg.zones.innerRadius ** 2) return 'inner';
  if (d2 <= mcfg.zones.middleRadius ** 2) return 'middle';
  return 'outer';
};


/** Number of tiles (dx, dy) with dx^2 + dy^2 <= r^2 (a digital disc). */
export const discTiles = (r: number): number => {
  let count = 0;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) count++;
  return count;
};


export const inClearing = (m: MapState, i: number): boolean => chebyshev(i, m.hatchIndex, m.width) <= mcfg.hatch.clearRadius;

/**
 * MAP-10 footprint tiles (row-major) of an orbital beam node anchored at `anchor` with mcfg.orbitalBeamNodes.size
 * (test-side oracle; tiles outside the grid are dropped).
 */
export function footprintOf(m: MapState, anchor: number): number[] {
  const { w, h } = mcfg.orbitalBeamNodes.size;
  const ax = anchor % m.width;
  const ay = (anchor - ax) / m.width;
  const tiles: number[] = [];
  for (let y = ay; y < ay + h && y < m.height; y++) {
    for (let x = ax; x < ax + w && x < m.width; x++) tiles.push(y * m.width + x);
  }
  return tiles;
}

/** Ruin tiles grouped by cluster id (ascending tiles), from ruinClusterByTile. */
export function clustersOf(m: MapState): Map<number, number[]> {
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
export function nearMask(m: MapState, pred: (i: number) => boolean, r: number): boolean[] {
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
export const vegetationCandidate = (m: MapState, i: number): boolean => {
  const o = m.objects[i];
  return m.terrain[i] === 'soil' && !inClearing(m, i) && (o === null || o === 'tree' || o === 'berryBush');
};


export const centerIndex = (m: MapState): number => toIndex(m.width, Math.floor(m.width / 2), Math.floor(m.height / 2));

// ---------------------------------------------------------------------------
// PR-W3-0 canyon map oracles (MAP-05 / MAP-18 / MAP-19, map.md §5) — independent of the generator
// ---------------------------------------------------------------------------

/** MAP-05 hatch reference tile (round(hatch.centerXRatio × W), ⌊H/2⌋) — §5 `hatchCenter`. */
export const hatchCenterIndex = (m: MapState): number =>
  toIndex(m.width, Math.round(mcfg.hatch.centerXRatio * m.width), Math.floor(m.height / 2));

/** MAP-18 A rounded-rectangle edge distance e(x, y) with corner radius `r` (§5). */
export function edgeDistance(width: number, height: number, x: number, y: number, r = mcfg.bedrock.cornerRadius): number {
  const dx = Math.min(x, width - 1 - x);
  const dy = Math.min(y, height - 1 - y);
  if (dx >= r || dy >= r) return Math.min(dx, dy);
  return r - Math.sqrt((r - dx) ** 2 + (r - dy) ** 2);
}

/** Impassable natural object on tile i (mapConfig.objects[o].passable === false). */
export const blockedObject = (m: MapState, i: number): boolean => {
  const o = m.objects[i];
  return o !== null && o !== undefined && !mcfg.objects[o].passable;
};

/**
 * MAP-18 C outer rock right after generation = the 8-connected components of impassable natural objects that contain
 * a bedrock tile (bedrock band + canyon walls + protrusions + slope + slope veins + pocket fill).
 */
export function outerRockMask(m: MapState): boolean[] {
  const mask = new Array<boolean>(m.width * m.height).fill(false);
  for (const comp of components(m, (i) => blockedObject(m, i))) {
    if (comp.some((t) => m.objects[t] === 'bedrock')) for (const t of comp) mask[t] = true;
  }
  return mask;
}

/** MAP-19 E canyon area C = { x ≥ x0 − canyon.apron, y0 ≤ y ≤ y1 } (false on a legacy map without canyon meta). */
export function inCanyonArea(m: MapState, i: number): boolean {
  const c = m.canyon;
  if (c === null) return false;
  const x = i % m.width;
  const y = (i - x) / m.width;
  return x >= c.x0 - mcfg.canyon.apron && y >= c.y0 && y <= c.y1;
}

/** MAP-19 corridor rectangle x0 ≤ x ≤ x1, y0 ≤ y ≤ y1. */
export function inCorridor(m: MapState, i: number): boolean {
  const c = m.canyon;
  if (c === null) return false;
  const x = i % m.width;
  const y = (i - x) / m.width;
  return x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1;
}

/** MAP-19 D outpost placement centre (x0 − ⌊apron/2⌋, yc), yc = the row of mouthTile (1B correction). */
export function outpostCenterOf(m: MapState): TilePos {
  const c = m.canyon;
  if (c === null) throw new Error('outpostCenterOf: legacy map has no canyon');
  return { x: c.x0 - Math.floor(mcfg.canyon.apron / 2), y: Math.floor(c.mouthTile / m.width) };
}

/** Chebyshev distance from every tile to the nearest tile matching `pred` (8-direction multi-source BFS, no obstacles). */
export function chebyshevField(m: MapState, pred: (i: number) => boolean): number[] {
  const n = m.width * m.height;
  const dist = new Array<number>(n).fill(Number.POSITIVE_INFINITY);
  const queue: number[] = [];
  for (let i = 0; i < n; i++) {
    if (pred(i)) {
      dist[i] = 0;
      queue.push(i);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const t = queue[head] as number;
    const tx = t % m.width;
    const ty = (t - tx) / m.width;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = tx + dx;
        const ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= m.width || ny >= m.height) continue;
        const j = ny * m.width + nx;
        if (dist[j] === Number.POSITIVE_INFINITY) {
          dist[j] = (dist[t] as number) + 1;
          queue.push(j);
        }
      }
    }
  }
  return dist;
}

/** Tiles 4-reachable from `starts` through tiles matching `pred` (starts must match `pred`). */
export function reach4(m: MapState, starts: readonly number[], pred: (i: number) => boolean): boolean[] {
  const seen = new Array<boolean>(m.width * m.height).fill(false);
  const queue: number[] = [];
  for (const s of starts) {
    if (pred(s) && !seen[s]) {
      seen[s] = true;
      queue.push(s);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const t = queue[head] as number;
    const tx = t % m.width;
    const ty = (t - tx) / m.width;
    const nbrs = [
      ty > 0 ? t - m.width : -1,
      tx > 0 ? t - 1 : -1,
      tx < m.width - 1 ? t + 1 : -1,
      ty < m.height - 1 ? t + m.width : -1,
    ];
    for (const j of nbrs) {
      if (j >= 0 && !seen[j] && pred(j)) {
        seen[j] = true;
        queue.push(j);
      }
    }
  }
  return seen;
}

// ---------------------------------------------------------------------------
// Hand-made 10x8 map (structures, blueprints, designations)
// ---------------------------------------------------------------------------

//                  0123456789
export const BASE_ROWS = ['..........', // 0
  '.T....RR..', // 1
  '......RR..', // 2
  '..U.....V.', // 3
  '..........', // 4
  '.B.......H', // 5
  'OO........', // 6
  'OO........']; // 7  (2x2 orbital beam node anchored at (0, 6))
export const base = makeMap(BASE_ROWS, { ruinParts: { [String(3 * 10 + 2)]: 2 }, ruinClusterByTile: { [String(3 * 10 + 2)]: 0 } });
export const idx = (x: number, y: number): number => y * 10 + x;

// ---------------------------------------------------------------------------
// Hand-made 12x10 map (W2-0 buildings, wire, change flags, zones)
// ---------------------------------------------------------------------------

/** 12x10: tree (1,1); rock floor around a rock hill at (9,7). */
export const W2_ROWS = [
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
export const W2 = makeMap(W2_ROWS);
export const ix = (x: number, y: number): number => y * 12 + x;

/** BuildConfig variant with one building spec overridden (rule tests independent of tuning). */
export function withSpec(kind: BuildingKindId, patch: Partial<(typeof bcfg.buildings)[BuildingKindId]>): typeof bcfg {
  return { ...bcfg, buildings: { ...bcfg.buildings, [kind]: { ...bcfg.buildings[kind], ...patch } } };
}

export const STOCK: ZoneSettings = { kind: 'stockpile', priority: 'normal', allowedCategories: ['material'], deniedItems: [] };
