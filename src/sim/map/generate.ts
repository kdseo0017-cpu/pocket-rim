import { nextChance, nextFloat, nextInt } from '../rng';
import type { RngState } from '../rng/types';
import type {
  MapConfig,
  MapGenResult,
  MapObjectId,
  MapState,
  MapZoneId,
  StructureKind,
  TerrainId,
} from './types';

/** One lobe disc of an organic rock hill (MAP-06): centre offset + radius. */
interface Lobe {
  readonly ox: number;
  readonly oy: number;
  readonly rk: number;
}

/**
 * MAP-90 ~ MAP-93 deterministic generation (docs/spec/map.md §4-12). One `mapGen` stream, fixed step order:
 * soil grid → hatch at the exact centre → orbital beam nodes (MAP-92) → rock hills → steel veins → ruin clusters →
 * rock-floor spread → vegetation → ruin parts + ruin textile (MAP-93). Pure: the input rng state is never mutated.
 */
export function generateMap(rng: RngState, config: MapConfig): MapGenResult {
  const width = config.width;
  const height = config.height;
  const n = width * height;
  const margin = config.minPassageWidth;
  const innerRadius = config.zones.innerRadius;
  const middleRadius = config.zones.middleRadius;
  const innerRadius2 = innerRadius * innerRadius;
  const middleRadius2 = middleRadius * middleRadius;

  let state = rng;
  const drawInt = (min: number, max: number): number => {
    const draw = nextInt(state, min, max);
    state = draw.rng;
    return draw.value;
  };
  const drawFloat = (): number => {
    const draw = nextFloat(state);
    state = draw.rng;
    return draw.value;
  };
  const drawChance = (probability: number): boolean => {
    const draw = nextChance(state, probability);
    state = draw.rng;
    return draw.value;
  };

  // ① Empty soil grid (MAP-04).
  const terrain: TerrainId[] = new Array<TerrainId>(n).fill('soil');
  const objects: (MapObjectId | null)[] = new Array<MapObjectId | null>(n).fill(null);
  /** MAP-09 buffer: true on every tile within Chebyshev `margin` of an already placed feature tile. */
  const buffer = new Array<boolean>(n).fill(false);

  // ② Shelter hatch (MAP-05).
  const centreX = Math.floor(width / 2);
  const centreY = Math.floor(height / 2);
  const hatchX = centreX;
  const hatchY = centreY;
  const hatchIndex = hatchY * width + hatchX;
  objects[hatchIndex] = 'shelterHatch';

  const clearRadius = config.hatch.clearRadius;
  const inClearing = (x: number, y: number): boolean =>
    Math.max(Math.abs(x - hatchX), Math.abs(y - hatchY)) <= clearRadius;

  const dist2 = (x: number, y: number): number => {
    const dx = x - hatchX;
    const dy = y - hatchY;
    return dx * dx + dy * dy;
  };

  const zoneAt = (x: number, y: number): MapZoneId => {
    const d2 = dist2(x, y);
    if (d2 <= innerRadius2) return 'inner';
    if (d2 <= middleRadius2) return 'middle';
    return 'outer';
  };

  // Zone tile lists (MAP-14) for uniform zone-constrained centre draws.
  const zoneTiles: Record<MapZoneId, number[]> = { inner: [], middle: [], outer: [] };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      zoneTiles[zoneAt(x, y)].push(y * width + x);
    }
  }
  const pickTile = (tiles: readonly number[]): number => tiles[drawInt(0, tiles.length - 1)] as number;

  const insideMargin = (x: number, y: number): boolean =>
    x >= margin && x <= width - 1 - margin && y >= margin && y <= height - 1 - margin;

  /** MAP-09 acceptance (a)~(d) for a candidate feature tile set. */
  const canPlace = (tiles: readonly number[]): boolean => {
    for (const i of tiles) {
      const x = i % width;
      const y = (i - x) / width;
      if (!insideMargin(x, y)) return false;
      if (inClearing(x, y)) return false;
      if (objects[i] !== null) return false;
      if (buffer[i] === true) return false;
    }
    return true;
  };

  /** Mark every in-map tile within Chebyshev `margin` of `tiles`; returns the newly marked indices. */
  const markBuffer = (tiles: readonly number[]): number[] => {
    const added: number[] = [];
    for (const i of tiles) {
      const x = i % width;
      const y = (i - x) / width;
      const y0 = Math.max(0, y - margin);
      const y1 = Math.min(height - 1, y + margin);
      const x0 = Math.max(0, x - margin);
      const x1 = Math.min(width - 1, x + margin);
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          const j = yy * width + xx;
          if (buffer[j] !== true) {
            buffer[j] = true;
            added.push(j);
          }
        }
      }
    }
    return added;
  };

  const writeTiles = (tiles: readonly number[], objectId: MapObjectId, terrainTo: TerrainId | null): void => {
    for (const i of tiles) {
      objects[i] = objectId;
      if (terrainTo !== null) terrain[i] = terrainTo;
    }
    markBuffer(tiles);
  };

  /**
   * MAP-06 shape: union of the main disc and the kept lobe discs, then hole fill inside the
   * shape's bounding box. Returns [] when the tight bounding box leaves the MAP-09 edge margin.
   */
  const buildHillShape = (cx: number, cy: number, r0: number, lobes: readonly Lobe[]): number[] => {
    let bx0 = cx - r0;
    let bx1 = cx + r0;
    let by0 = cy - r0;
    let by1 = cy + r0;
    for (const lobe of lobes) {
      bx0 = Math.min(bx0, cx + lobe.ox - lobe.rk);
      bx1 = Math.max(bx1, cx + lobe.ox + lobe.rk);
      by0 = Math.min(by0, cy + lobe.oy - lobe.rk);
      by1 = Math.max(by1, cy + lobe.oy + lobe.rk);
    }

    // The extreme coordinates are attained by real discs, so an out-of-margin bbox is rejected.
    if (bx0 < margin || by0 < margin || bx1 > width - 1 - margin || by1 > height - 1 - margin) return [];

    const inShape = new Set<number>();
    const addDisc = (dx: number, dy: number, radius: number): void => {
      const r2 = radius * radius;
      const y0 = Math.max(by0, dy - radius);
      const y1 = Math.min(by1, dy + radius);
      const x0 = Math.max(bx0, dx - radius);
      const x1 = Math.min(bx1, dx + radius);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const ddx = x - dx;
          const ddy = y - dy;
          if (ddx * ddx + ddy * ddy <= r2) inShape.add(y * width + x);
        }
      }
    };
    addDisc(cx, cy, r0);
    for (const lobe of lobes) addDisc(cx + lobe.ox, cy + lobe.oy, lobe.rk);

    // Hole fill: flood-fill (4-dir) from the expanded bbox border through tiles NOT in the shape.
    const ex0 = Math.max(0, bx0 - 1);
    const ex1 = Math.min(width - 1, bx1 + 1);
    const ey0 = Math.max(0, by0 - 1);
    const ey1 = Math.min(height - 1, by1 + 1);
    const reached = new Set<number>();
    const stack: number[] = [];
    const seed = (x: number, y: number): void => {
      const j = y * width + x;
      if (inShape.has(j) || reached.has(j)) return;
      reached.add(j);
      stack.push(j);
    };
    for (let x = ex0; x <= ex1; x++) {
      seed(x, ey0);
      seed(x, ey1);
    }
    for (let y = ey0; y <= ey1; y++) {
      seed(ex0, y);
      seed(ex1, y);
    }
    while (stack.length > 0) {
      const j = stack.pop() as number;
      const x = j % width;
      const y = (j - x) / width;
      if (y > ey0) seed(x, y - 1);
      if (x > ex0) seed(x - 1, y);
      if (x < ex1) seed(x + 1, y);
      if (y < ey1) seed(x, y + 1);
    }

    const tiles: number[] = [];
    for (let y = by0; y <= by1; y++) {
      for (let x = bx0; x <= bx1; x++) {
        const j = y * width + x;
        if (inShape.has(j) || !reached.has(j)) tiles.push(j);
      }
    }
    return tiles;
  };

  // ③ Orbital beam nodes (MAP-92): uniform draws over the distance-band candidates, later nodes on the opposite side.
  const nodeSpec = config.orbitalBeamNodes;
  const nodeW = nodeSpec.size.w;
  const nodeH = nodeSpec.size.h;
  const nodeMargin = nodeSpec.edgeMargin;
  const cosMax = Math.cos((nodeSpec.minOppositeAngleDeg * Math.PI) / 180);
  const nodeCandidates: { readonly anchor: number; readonly vx: number; readonly vy: number }[] = [];
  for (let ay = nodeMargin; ay + nodeH - 1 <= height - 1 - nodeMargin; ay++) {
    for (let ax = nodeMargin; ax + nodeW - 1 <= width - 1 - nodeMargin; ax++) {
      let clear = true;
      for (let y = ay; y < ay + nodeH && clear; y++) {
        for (let x = ax; x < ax + nodeW; x++) {
          if (inClearing(x, y)) {
            clear = false;
            break;
          }
        }
      }
      if (!clear) continue;
      const vx = ax + 0.5 * (nodeW - 1) - hatchX;
      const vy = ay + 0.5 * (nodeH - 1) - hatchY;
      const d = Math.hypot(vx, vy);
      if (d < nodeSpec.hatchDistance.min || d > nodeSpec.hatchDistance.max) continue;
      nodeCandidates.push({ anchor: ay * width + ax, vx, vy });
    }
  }
  const orbitalBeamNodeAnchors: number[] = [];
  const placedNodes: { readonly vx: number; readonly vy: number }[] = [];
  for (let k = 0; k < nodeSpec.count; k++) {
    const pool = nodeCandidates.filter((c) =>
      placedNodes.every((p) => (p.vx * c.vx + p.vy * c.vy) / (Math.hypot(p.vx, p.vy) * Math.hypot(c.vx, c.vy)) <= cosMax),
    );
    if (pool.length === 0) throw new RangeError('generateMap: no orbital beam node candidate (check orbitalBeamNodes config)');
    const picked = pool[drawInt(0, pool.length - 1)] as { anchor: number; vx: number; vy: number };
    const tiles: number[] = [];
    for (let y = 0; y < nodeH; y++) {
      for (let x = 0; x < nodeW; x++) tiles.push(picked.anchor + y * width + x);
    }
    writeTiles(tiles, 'orbitalBeamNode', null);
    orbitalBeamNodeAnchors.push(picked.anchor);
    placedNodes.push({ vx: picked.vx, vy: picked.vy });
  }

  // ④ Organic rock hills (MAP-06), zone order inner → middle → outer.
  const placeRockHills = (zone: MapZoneId): void => {
    const spec = config.rockHills[zone];
    const count = drawInt(spec.count.min, spec.count.max);
    const candidates = zoneTiles[zone];
    for (let hill = 0; hill < count; hill++) {
      for (let attempt = 0; attempt < config.maxPlacementAttempts; attempt++) {
        const r0 = drawInt(spec.radius.min, spec.radius.max);
        const centre = pickTile(candidates);
        const cx = centre % width;
        const cy = (centre - cx) / width;

        const lobeCount = drawInt(spec.lobes.min, spec.lobes.max);
        const lobes: Lobe[] = [];
        for (let k = 0; k < lobeCount; k++) {
          const ox = drawInt(-(r0 - 1), r0 - 1);
          const oy = drawInt(-(r0 - 1), r0 - 1);
          const rk = drawInt(spec.radius.min, r0);
          if (ox * ox + oy * oy > r0 * r0) continue;
          lobes.push({ ox, oy, rk });
        }

        const tiles = buildHillShape(cx, cy, r0, lobes);
        if (tiles.length === 0) continue;

        let zoneOk = true;
        for (const i of tiles) {
          const x = i % width;
          const y = (i - x) / width;
          const tileZone = zoneAt(x, y);
          const ok =
            zone === 'inner'
              ? tileZone === 'inner'
              : zone === 'middle'
                ? tileZone !== 'inner'
                : tileZone === 'outer';
          if (!ok) {
            zoneOk = false;
            break;
          }
        }
        if (!zoneOk) continue;
        if (!canPlace(tiles)) continue;

        writeTiles(tiles, 'rockHill', 'rockFloor');
        break;
      }
    }
  };

  placeRockHills('inner');
  placeRockHills('middle');
  placeRockHills('outer');

  // ⑤ Steel veins (MAP-07).
  const veinCount = drawInt(config.steelVeins.count.min, config.steelVeins.count.max);
  for (let vein = 0; vein < veinCount; vein++) {
    for (let attempt = 0; attempt < config.maxPlacementAttempts; attempt++) {
      const w = drawInt(config.steelVeins.size.min, config.steelVeins.size.max);
      const h = drawInt(config.steelVeins.size.min, config.steelVeins.size.max);
      const maxX = width - margin - w;
      const maxY = height - margin - h;
      if (maxX < margin || maxY < margin) continue;
      const x0 = drawInt(margin, maxX);
      const y0 = drawInt(margin, maxY);

      const tiles: number[] = [];
      let outsideInner = true;
      for (let y = y0; y < y0 + h; y++) {
        for (let x = x0; x < x0 + w; x++) {
          if (dist2(x, y) <= innerRadius2) outsideInner = false;
          tiles.push(y * width + x);
        }
      }
      if (!outsideInner) continue;
      if (!canPlace(tiles)) continue;

      writeTiles(tiles, 'steelVein', 'rockFloor');
      break;
    }
  }

  // ⑥ Ruin clusters (MAP-08), zone order inner → middle → outer.
  const ruinClusterByTile: Record<string, number> = {};
  const clusterCentres: { readonly x: number; readonly y: number }[] = [];
  let nextClusterId = 0;
  const clusterRadius = config.ruins.clusterRadius;
  const pieces = config.ruins.piecesPerCluster;

  const placeRuinClusters = (zone: MapZoneId): void => {
    const zoneSpec = config.ruins.clusters[zone];
    const count = drawInt(zoneSpec.min, zoneSpec.max);
    const candidates = zoneTiles[zone];

    for (let cluster = 0; cluster < count; cluster++) {
      let accepted = false;
      for (let attempt = 0; attempt < config.maxPlacementAttempts && !accepted; attempt++) {
        const centre = pickTile(candidates);
        const cx = centre % width;
        const cy = (centre - cx) / width;

        let spaced = true;
        for (const other of clusterCentres) {
          if (Math.max(Math.abs(cx - other.x), Math.abs(cy - other.y)) < config.ruins.clusterSpacing) {
            spaced = false;
            break;
          }
        }
        if (!spaced) continue;

        const pieceCount = drawInt(pieces.min, pieces.max);
        const tiles: number[] = [];
        const marked: number[] = [];
        let placed = 0;

        for (let piece = 0; piece < pieceCount; piece++) {
          for (let pieceAttempt = 0; pieceAttempt < config.ruins.pieceAttempts; pieceAttempt++) {
            const w = drawInt(config.ruins.pieceSize.min, config.ruins.pieceSize.max);
            const h = drawInt(config.ruins.pieceSize.min, config.ruins.pieceSize.max);
            const x0 = cx + drawInt(-clusterRadius, clusterRadius);
            const y0 = cy + drawInt(-clusterRadius, clusterRadius);

            const cell: number[] = [];
            let inMap = true;
            for (let y = y0; y < y0 + h && inMap; y++) {
              for (let x = x0; x < x0 + w; x++) {
                if (x < 0 || y < 0 || x >= width || y >= height) {
                  inMap = false;
                  break;
                }
                cell.push(y * width + x);
              }
            }
            if (!inMap) continue;
            if (!canPlace(cell)) continue;

            for (const i of cell) objects[i] = 'ruin';
            for (const i of markBuffer(cell)) marked.push(i);
            for (const i of cell) tiles.push(i);
            placed++;
            break;
          }
        }

        if (placed < pieces.min) {
          // Roll back this cluster attempt (objects + buffer marks).
          for (const i of tiles) objects[i] = null;
          for (const i of marked) buffer[i] = false;
          continue;
        }

        const id = nextClusterId;
        nextClusterId++;
        for (const i of tiles) ruinClusterByTile[String(i)] = id;
        clusterCentres.push({ x: cx, y: cy });
        accepted = true;
      }
    }
  };

  placeRuinClusters('inner');
  placeRuinClusters('middle');
  placeRuinClusters('outer');

  // ⑦ Rock-floor spread, Eden growth from hill / vein footprints (MAP-11).
  const target = Math.round(config.rockFloor.targetRatio * n);
  let rockFloorCount = 0;
  for (let i = 0; i < n; i++) {
    if (terrain[i] === 'rockFloor') rockFloorCount++;
  }

  const frontier: number[] = [];
  const inFrontier = new Array<boolean>(n).fill(false);
  const pushFrontier = (i: number): void => {
    if (inFrontier[i] === true) return;
    if (terrain[i] !== 'soil' || objects[i] !== null) return;
    const x = i % width;
    const y = (i - x) / width;
    if (inClearing(x, y)) return;
    inFrontier[i] = true;
    frontier.push(i);
  };

  for (let i = 0; i < n; i++) {
    if (terrain[i] !== 'soil' || objects[i] !== null) continue;
    const x = i % width;
    const y = (i - x) / width;
    if (inClearing(x, y)) continue;
    const up = y > 0 ? i - width : -1;
    const left = x > 0 ? i - 1 : -1;
    const right = x < width - 1 ? i + 1 : -1;
    const down = y < height - 1 ? i + width : -1;
    if (
      (up >= 0 && terrain[up] === 'rockFloor') ||
      (left >= 0 && terrain[left] === 'rockFloor') ||
      (right >= 0 && terrain[right] === 'rockFloor') ||
      (down >= 0 && terrain[down] === 'rockFloor')
    ) {
      pushFrontier(i);
    }
  }

  while (rockFloorCount < target && frontier.length > 0) {
    const j = drawInt(0, frontier.length - 1);
    const tile = frontier[j] as number;
    const last = frontier.pop() as number;
    if (j < frontier.length) frontier[j] = last;
    inFrontier[tile] = false;

    terrain[tile] = 'rockFloor';
    rockFloorCount++;

    const x = tile % width;
    const y = (tile - x) / width;
    if (y > 0) pushFrontier(tile - width);
    if (x > 0) pushFrontier(tile - 1);
    if (x < width - 1) pushFrontier(tile + 1);
    if (y < height - 1) pushFrontier(tile + width);
  }

  // ⑧ Vegetation (MAP-12).
  const forestRadius2 = config.ruins.forestRadius ** 2;
  for (let i = 0; i < n; i++) {
    if (terrain[i] !== 'soil' || objects[i] !== null) continue;
    const x = i % width;
    const y = (i - x) / width;
    if (inClearing(x, y)) continue;

    const f = drawFloat();
    const veg = config.vegetation[zoneAt(x, y)];
    let treeChance = veg.treeChance;
    for (const centre of clusterCentres) {
      const dx = x - centre.x;
      const dy = y - centre.y;
      if (dx * dx + dy * dy <= forestRadius2) {
        treeChance = config.ruins.forestTreeChance;
        break;
      }
    }
    if (f < treeChance) {
      objects[i] = 'tree';
    } else if (f < treeChance + veg.berryChance) {
      objects[i] = 'berryBush';
    }
  }

  // ⑨ Pre-rolled ruin parts (MAP-08), then ruin textile (MAP-93).
  const ruinParts: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    if (objects[i] !== 'ruin') continue;
    if (!drawChance(config.ruins.partsChance)) continue;
    ruinParts[String(i)] = drawInt(config.ruins.partsAmount.min, config.ruins.partsAmount.max);
  }

  // MAP-93: spread the pre-rolled textile budget over the ruin tiles in row-major order.
  const ruinTiles: number[] = [];
  for (let i = 0; i < n; i++) {
    if (objects[i] === 'ruin') ruinTiles.push(i);
  }
  const ruinTextile: Record<string, number> = {};
  if (ruinTiles.length > 0) {
    const budget = drawInt(config.ruins.textile.min, config.ruins.textile.max);
    const share = Math.floor(budget / ruinTiles.length);
    const extra = budget % ruinTiles.length;
    ruinTiles.forEach((tile, k) => {
      const amount = share + (k < extra ? 1 : 0);
      if (amount > 0) ruinTextile[String(tile)] = amount;
    });
  }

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
    blueprints: {},
    designations: {},
    ruinParts,
    ruinTextile,
    ruinClusterByTile,
    hatchIndex,
    orbitalBeamNodeAnchors,
    lastPlacement: [],
    dirtyFlags: { nav: true, room: true, power: true, hvac: true, safeZone: true },
    // PR-R MAP-70: every feature starts at full HP (sparse record of damaged ones).
    structureHp: {},
    facingByTile: {},
    disabledTileModules: {},
    enclosedDoors: [],
    roomIdByTile: new Int32Array(n).fill(-1),
    rooms: [],
  };

  return { map, rng: state };
}
