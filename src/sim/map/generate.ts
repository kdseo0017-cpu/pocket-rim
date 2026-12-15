import { nextChance, nextFloat, nextInt } from '../rng';
import type { RngState } from '../rng/types';
import type {
  CanyonMeta,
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

/** One value-noise lattice (§5): spacing `c`, column count and row-major values. */
interface Lattice {
  readonly c: number;
  readonly cols: number;
  readonly values: Float64Array;
}

/** One FBM field (§5): one lattice per octave, octave 0 first. */
interface ValueField {
  readonly lattices: readonly Lattice[];
}

/**
 * MAP-04 ~ MAP-19 deterministic `mountainEast` canyon generation. One `mapGen` stream, fixed 13-step order:
 * soil grid → outer bedrock band → east canyon → mining slope → hatch → outpost ruins → rock hills → steel veins →
 * zone ruin clusters → orbital beam nodes → rock-floor spread → vegetation → ruin parts.
 * Pure (ARCH-03 / ARCH-05): the input rng state is never mutated; every balance value comes from `config`.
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
  /** True on every `bedrock` tile (MAP-18 / MAP-19), used by the slope distance field. */
  const isBedrockTile = new Array<boolean>(n).fill(false);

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

  const centreX = Math.floor(width / 2);
  const centreY = Math.floor(height / 2);
  const centreIndex = centreY * width + centreX;

  // ② Outer `bedrock` band (MAP-18 A): domain-warped FBM thickness field.
  const band = config.bedrock;
  const lacunarity = band.noise.lacunarity;
  const gain = band.noise.gain;
  const smoothStep = (t: number): number => t * t * (3 - 2 * t);

  // Every lattice of every field is drawn first, in field order warpX → warpY → main, octaves ascending, row-major.
  const buildField = (cellSize: number, octaves: number): ValueField => {
    const lattices: Lattice[] = [];
    for (let o = 0; o < octaves; o++) {
      const c = cellSize / Math.pow(lacunarity, o);
      const cols = Math.floor((width - 1) / c) + 2;
      const rows = Math.floor((height - 1) / c) + 2;
      const values = new Float64Array(cols * rows);
      for (let k = 0; k < values.length; k++) values[k] = drawFloat();
      lattices.push({ c, cols, values });
    }
    return { lattices };
  };

  const latticeValue = (lattice: Lattice, px: number, py: number): number => {
    const gx = px / lattice.c;
    const gy = py / lattice.c;
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    const fx = smoothStep(gx - i);
    const fy = smoothStep(gy - j);
    const base = j * lattice.cols + i;
    const v00 = lattice.values[base] as number;
    const v10 = lattice.values[base + 1] as number;
    const v01 = lattice.values[base + lattice.cols] as number;
    const v11 = lattice.values[base + lattice.cols + 1] as number;
    const top = v00 + (v10 - v00) * fx;
    const bottom = v01 + (v11 - v01) * fx;
    return top + (bottom - top) * fy;
  };

  const fieldValue = (field: ValueField, px: number, py: number): number => {
    let sum = 0;
    let weight = 1;
    let weightSum = 0;
    for (const lattice of field.lattices) {
      sum += weight * latticeValue(lattice, px, py);
      weightSum += weight;
      weight *= gain;
    }
    return sum / weightSum;
  };

  const warpXField = buildField(band.warp.cellSize, band.warp.octaves);
  const warpYField = buildField(band.warp.cellSize, band.warp.octaves);
  const mainField = buildField(band.noise.cellSize, band.noise.octaves);

  const thickness = band.thickness;
  const cornerRadius = band.cornerRadius;
  const warpStrength = band.warp.strength;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = Math.min(x, width - 1 - x);
      const dy = Math.min(y, height - 1 - y);
      const e =
        dx >= cornerRadius || dy >= cornerRadius
          ? Math.min(dx, dy)
          : cornerRadius - Math.sqrt((cornerRadius - dx) ** 2 + (cornerRadius - dy) ** 2);
      const qx = fieldValue(warpXField, x, y);
      const qy = fieldValue(warpYField, x, y);
      const wx = Math.min(width - 1, Math.max(0, x + warpStrength * (2 * qx - 1)));
      const wy = Math.min(height - 1, Math.max(0, y + warpStrength * (2 * qy - 1)));
      const noise = fieldValue(mainField, wx, wy);
      const t = thickness.min + (thickness.max - thickness.min) * noise;
      if (e < t) {
        const i = y * width + x;
        isBedrockTile[i] = true;
        objects[i] = 'bedrock';
        terrain[i] = 'rockFloor';
      }
    }
  }

  // ⓐ Island removal: remove every bedrock tile not 4-connected to a map-edge bedrock tile (ARCH-10).
  const keepBedrock = new Array<boolean>(n).fill(false);
  const keepStack: number[] = [];
  const keepSeed = (i: number): void => {
    if (isBedrockTile[i] !== true || keepBedrock[i] === true) return;
    keepBedrock[i] = true;
    keepStack.push(i);
  };
  for (let x = 0; x < width; x++) {
    keepSeed(x);
    keepSeed((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    keepSeed(y * width);
    keepSeed(y * width + width - 1);
  }
  while (keepStack.length > 0) {
    const i = keepStack.pop() as number;
    const x = i % width;
    const y = (i - x) / width;
    if (y > 0) keepSeed(i - width);
    if (x > 0) keepSeed(i - 1);
    if (x < width - 1) keepSeed(i + 1);
    if (y < height - 1) keepSeed(i + width);
  }
  for (let i = 0; i < n; i++) {
    if (isBedrockTile[i] === true && keepBedrock[i] !== true) {
      isBedrockTile[i] = false;
      objects[i] = null;
      terrain[i] = 'soil';
    }
  }

  // ⓑ Hole fill: every non-bedrock tile not 4-connected to the map centre becomes bedrock.
  const openToCentre = new Array<boolean>(n).fill(false);
  const openQueue: number[] = [];
  const openSeed = (i: number): void => {
    if (isBedrockTile[i] === true || openToCentre[i] === true) return;
    openToCentre[i] = true;
    openQueue.push(i);
  };
  openSeed(centreIndex);
  for (let head = 0; head < openQueue.length; head++) {
    const i = openQueue[head] as number;
    const x = i % width;
    const y = (i - x) / width;
    if (y > 0) openSeed(i - width);
    if (x > 0) openSeed(i - 1);
    if (x < width - 1) openSeed(i + 1);
    if (y < height - 1) openSeed(i + width);
  }
  for (let i = 0; i < n; i++) {
    if (isBedrockTile[i] !== true && openToCentre[i] !== true) {
      isBedrockTile[i] = true;
      objects[i] = 'bedrock';
      terrain[i] = 'rockFloor';
    }
  }

  // ③ East canyon (MAP-19 A ~ C).
  const canyonSpec = config.canyon;
  const canyonWidth = canyonSpec.width;
  const canyonLength = canyonSpec.length;
  const yc = centreY + drawInt(-canyonSpec.centerYJitter, canyonSpec.centerYJitter);
  const canyonX0 = width - canyonLength;
  const canyonX1 = width - 1;
  const canyonY0 = yc - Math.floor((canyonWidth - 1) / 2);
  const canyonY1 = canyonY0 + canyonWidth - 1;
  const wallThickness = canyonSpec.wallThickness;

  const setBedrock = (i: number): void => {
    isBedrockTile[i] = true;
    objects[i] = 'bedrock';
    terrain[i] = 'rockFloor';
  };

  // B. Walls above and below the corridor.
  for (let x = canyonX0; x <= canyonX1; x++) {
    for (let y = canyonY0 - wallThickness; y < canyonY0; y++) setBedrock(y * width + x);
    for (let y = canyonY1 + 1; y <= canyonY1 + wallThickness; y++) setBedrock(y * width + x);
  }
  // B. The corridor cuts through the band to x = W - 1.
  for (let x = canyonX0; x <= canyonX1; x++) {
    for (let y = canyonY0; y <= canyonY1; y++) {
      const i = y * width + x;
      isBedrockTile[i] = false;
      objects[i] = null;
      terrain[i] = 'rockFloor';
    }
  }

  // C. Two rock protrusions on opposite walls (west / east column halves).
  const protrusions = canyonSpec.protrusions;
  const protA = canyonX0 + protrusions.margin;
  const protB = canyonX1 - protrusions.margin;
  const protMid = Math.floor((protA + protB) / 2);
  const firstWall = drawInt(0, 1);
  for (let k = 0; k < protrusions.count; k++) {
    const wall = k === 0 ? firstWall : 1 - firstWall;
    const lo = k === 0 ? protA : protMid + 1;
    const hi = (k === 0 ? protMid : protB) - protrusions.length + 1;
    const startX = drawInt(lo, hi);
    const objectId = protrusions.objects[k] as MapObjectId;
    for (let dx = 0; dx < protrusions.length; dx++) {
      for (let dy = 0; dy < protrusions.depth; dy++) {
        const x = startX + dx;
        const y = wall === 0 ? canyonY0 + dy : canyonY1 - dy;
        const i = y * width + x;
        objects[i] = objectId;
        terrain[i] = 'rockFloor';
        if (objectId === 'bedrock') isBedrockTile[i] = true;
      }
    }
  }

  // E. Canyon area C = corridor + approach apron.
  const apron = canyonSpec.apron;
  const canyonLeft = canyonX0 - apron;
  const inCanyon = (x: number, y: number): boolean => x >= canyonLeft && y >= canyonY0 && y <= canyonY1;

  // F. Canyon meta.
  const mouthTile = yc * width + canyonX0;
  const entranceTiles: number[] = [];
  for (let y = canyonY0; y <= canyonY1; y++) entranceTiles.push(y * width + (width - 1));
  const canyon: CanyonMeta = {
    entry: 'east',
    x0: canyonX0,
    x1: canyonX1,
    y0: canyonY0,
    y1: canyonY1,
    mouthTile,
    entranceTiles,
  };

  // ④ Mining slope (MAP-18 B): Chebyshev distance field to the nearest bedrock tile (ARCH-10 style flood fill).
  const bedrockDist = new Int32Array(n).fill(-1);
  const distQueue: number[] = [];
  for (let i = 0; i < n; i++) {
    if (isBedrockTile[i] === true) {
      bedrockDist[i] = 0;
      distQueue.push(i);
    }
  }
  for (let head = 0; head < distQueue.length; head++) {
    const i = distQueue[head] as number;
    const x = i % width;
    const y = (i - x) / width;
    const d = bedrockDist[i] as number;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const j = ny * width + nx;
        if (bedrockDist[j] === -1) {
          bedrockDist[j] = d + 1;
          distQueue.push(j);
        }
      }
    }
  }

  const slopeWidth = config.slope.width;
  const slopeTiles: number[] = [];
  for (let i = 0; i < n; i++) {
    if (objects[i] !== null) continue;
    const x = i % width;
    const y = (i - x) / width;
    if (inCanyon(x, y)) continue;
    if ((bedrockDist[i] as number) <= slopeWidth) slopeTiles.push(i);
  }
  for (const i of slopeTiles) {
    objects[i] = 'rockHill';
    terrain[i] = 'rockFloor';
  }

  // Intermittent slope veins: one centre draw per patch from the fixed row-major slope list.
  const slopeVeinRadius = config.slope.veins.radius;
  for (let patch = 0; patch < config.slope.veins.count; patch++) {
    const centre = slopeTiles[drawInt(0, slopeTiles.length - 1)] as number;
    const ccx = centre % width;
    const ccy = (centre - ccx) / width;
    for (const i of slopeTiles) {
      const x = i % width;
      const y = (i - x) / width;
      if (Math.max(Math.abs(x - ccx), Math.abs(y - ccy)) <= slopeVeinRadius) {
        objects[i] = 'steelVein';
        terrain[i] = 'rockFloor';
      }
    }
  }

  // Isolated pocket fill: object-free tiles not 4-connected to the map centre become rockHill.
  const openAfterSlope = new Array<boolean>(n).fill(false);
  const pocketQueue: number[] = [];
  const pocketSeed = (i: number): void => {
    if (objects[i] !== null || openAfterSlope[i] === true) return;
    openAfterSlope[i] = true;
    pocketQueue.push(i);
  };
  pocketSeed(centreIndex);
  for (let head = 0; head < pocketQueue.length; head++) {
    const i = pocketQueue[head] as number;
    const x = i % width;
    const y = (i - x) / width;
    if (y > 0) pocketSeed(i - width);
    if (x > 0) pocketSeed(i - 1);
    if (x < width - 1) pocketSeed(i + 1);
    if (y < height - 1) pocketSeed(i + width);
  }
  for (let i = 0; i < n; i++) {
    if (objects[i] === null && openAfterSlope[i] !== true) {
      objects[i] = 'rockHill';
      terrain[i] = 'rockFloor';
    }
  }

  // C. The playable plain P = every tile that is not outer rock at the end of step ④ (never changes afterwards).
  const plain = new Array<boolean>(n).fill(false);
  let plainCount = 0;
  const outerRockTiles: number[] = [];
  for (let i = 0; i < n; i++) {
    if (objects[i] === null) {
      plain[i] = true;
      plainCount++;
    } else {
      outerRockTiles.push(i);
    }
  }
  // MAP-09: the whole outer rock is ONE feature — buffer it before any later feature is placed.
  markBuffer(outerRockTiles);

  // ⑤ Shelter hatch (MAP-05): reference (round(centerXRatio * W), floor(H / 2)), x then y.
  const hatchReferenceX = Math.round(config.hatch.centerXRatio * width);
  const hatchReferenceY = Math.floor(height / 2);
  const hatchX = drawInt(hatchReferenceX - config.hatch.centerRadius, hatchReferenceX + config.hatch.centerRadius);
  const hatchY = drawInt(hatchReferenceY - config.hatch.centerRadius, hatchReferenceY + config.hatch.centerRadius);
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

  // ⑥ Outpost ruin cluster (MAP-19 D) at the fixed canyon-mouth centre, cluster id 0, C exception allowed.
  const ruinsCfg = config.ruins;
  const ruinClusterByTile: Record<string, number> = {};
  const clusterCentres: { readonly x: number; readonly y: number }[] = [];
  let nextClusterId = 0;
  const clusterRadius = ruinsCfg.clusterRadius;
  const piecesCfg = ruinsCfg.piecesPerCluster;

  /** MAP-08 steps 2~3 for one fixed centre; returns the accepted tiles or null after a rollback. */
  const placeClusterAt = (cx: number, cy: number, allowCanyon: boolean): number[] | null => {
    const pieceCount = drawInt(piecesCfg.min, piecesCfg.max);
    const tiles: number[] = [];
    const marked: number[] = [];
    let placed = 0;

    for (let piece = 0; piece < pieceCount; piece++) {
      for (let pieceAttempt = 0; pieceAttempt < ruinsCfg.pieceAttempts; pieceAttempt++) {
        const pw = drawInt(ruinsCfg.pieceSize.min, ruinsCfg.pieceSize.max);
        const ph = drawInt(ruinsCfg.pieceSize.min, ruinsCfg.pieceSize.max);
        const px = cx + drawInt(-clusterRadius, clusterRadius);
        const py = cy + drawInt(-clusterRadius, clusterRadius);

        const cell: number[] = [];
        let inMap = true;
        let insideCanyon = false;
        for (let y = py; y < py + ph && inMap; y++) {
          for (let x = px; x < px + pw; x++) {
            if (x < 0 || y < 0 || x >= width || y >= height) {
              inMap = false;
              break;
            }
            if (!allowCanyon && inCanyon(x, y)) insideCanyon = true;
            cell.push(y * width + x);
          }
        }
        if (!inMap || insideCanyon) continue;
        if (!canPlace(cell)) continue;

        for (const i of cell) objects[i] = 'ruin';
        for (const i of markBuffer(cell)) marked.push(i);
        for (const i of cell) tiles.push(i);
        placed++;
        break;
      }
    }

    if (placed < piecesCfg.min) {
      // Roll back this cluster attempt (objects + buffer marks).
      for (const i of tiles) objects[i] = null;
      for (const i of marked) buffer[i] = false;
      return null;
    }
    return tiles;
  };

  const outpostCenter = { x: canyonX0 - Math.floor(apron / 2), y: yc };
  let outpostPlaced = false;
  for (let attempt = 0; attempt < config.maxPlacementAttempts && !outpostPlaced; attempt++) {
    const tiles = placeClusterAt(outpostCenter.x, outpostCenter.y, true);
    if (tiles === null) continue;
    const id = nextClusterId;
    nextClusterId++;
    for (const i of tiles) ruinClusterByTile[String(i)] = id;
    clusterCentres.push({ x: outpostCenter.x, y: outpostCenter.y });
    outpostPlaced = true;
  }

  // ⑦ Organic rock hills (MAP-06), zone order inner → middle → outer; never inside C.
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
          if (inCanyon(x, y)) {
            zoneOk = false;
            break;
          }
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

  // ⑧ Steel veins (MAP-07), outside the inner zone and C.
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
      let outsideCanyon = true;
      for (let y = y0; y < y0 + h; y++) {
        for (let x = x0; x < x0 + w; x++) {
          if (dist2(x, y) <= innerRadius2) outsideInner = false;
          if (inCanyon(x, y)) outsideCanyon = false;
          tiles.push(y * width + x);
        }
      }
      if (!outsideInner || !outsideCanyon) continue;
      if (!canPlace(tiles)) continue;

      writeTiles(tiles, 'steelVein', 'rockFloor');
      break;
    }
  }

  // ⑨ Zone ruin clusters (MAP-08), zone order inner → middle → outer; never inside C.
  const placeRuinClusters = (zone: MapZoneId): void => {
    const zoneSpec = ruinsCfg.clusters[zone];
    const count = drawInt(zoneSpec.min, zoneSpec.max);
    const candidates = zoneTiles[zone];

    for (let cluster = 0; cluster < count; cluster++) {
      for (let attempt = 0; attempt < config.maxPlacementAttempts; attempt++) {
        const centre = pickTile(candidates);
        const cx = centre % width;
        const cy = (centre - cx) / width;

        let spaced = true;
        for (const other of clusterCentres) {
          if (Math.max(Math.abs(cx - other.x), Math.abs(cy - other.y)) < ruinsCfg.clusterSpacing) {
            spaced = false;
            break;
          }
        }
        if (!spaced) continue;

        const tiles = placeClusterAt(cx, cy, false);
        if (tiles === null) continue;

        const id = nextClusterId;
        nextClusterId++;
        for (const i of tiles) ruinClusterByTile[String(i)] = id;
        clusterCentres.push({ x: cx, y: cy });
        break;
      }
    }
  };

  placeRuinClusters('inner');
  placeRuinClusters('middle');
  placeRuinClusters('outer');

  // ⑩ Orbital beam nodes (MAP-10), bands near → mid → far; footprints never inside C.
  const orbitalBeamNodeAnchors: number[] = [];
  const beamNodes = config.orbitalBeamNodes;
  const beamW = beamNodes.size.w;
  const beamH = beamNodes.size.h;
  const beamEdgeMargin = beamNodes.edgeMargin;
  const beamNodeValid = (i: number, band: { readonly min: number; readonly max: number }, checkSpacing: boolean): boolean => {
    const x = i % width;
    const y = (i - x) / width;
    if (x < beamEdgeMargin || y < beamEdgeMargin) return false;
    if (x + beamW - 1 > width - 1 - beamEdgeMargin || y + beamH - 1 > height - 1 - beamEdgeMargin) return false;
    for (let dy = 0; dy < beamH; dy++) {
      for (let dx = 0; dx < beamW; dx++) {
        const fx = x + dx;
        const fy = y + dy;
        if (objects[fy * width + fx] !== null) return false;
        if (inClearing(fx, fy)) return false;
        if (inCanyon(fx, fy)) return false;
      }
    }
    const d2 = dist2(x, y);
    if (d2 < band.min * band.min || d2 > band.max * band.max) return false;
    if (!checkSpacing) return true;
    for (const a of orbitalBeamNodeAnchors) {
      const ax = a % width;
      const ay = (a - ax) / width;
      if (Math.abs(x - ax) + Math.abs(y - ay) < beamNodes.minSpacing) return false;
    }
    return true;
  };

  for (let k = 0; k < beamNodes.count; k++) {
    const band = beamNodes.bands[k];
    if (band === undefined) break;
    const bx0 = Math.max(0, hatchX - band.max);
    const bx1 = Math.min(width - 1, hatchX + band.max);
    const by0 = Math.max(0, hatchY - band.max);
    const by1 = Math.min(height - 1, hatchY + band.max);

    let chosen = -1;
    for (let attempt = 0; attempt < config.maxPlacementAttempts && chosen < 0; attempt++) {
      const x = drawInt(bx0, bx1);
      const y = drawInt(by0, by1);
      const i = y * width + x;
      if (beamNodeValid(i, band, true)) chosen = i;
    }
    if (chosen < 0) {
      for (let i = 0; i < n; i++) {
        if (beamNodeValid(i, band, true)) {
          chosen = i;
          break;
        }
      }
    }
    if (chosen < 0) {
      for (let i = 0; i < n; i++) {
        if (beamNodeValid(i, band, false)) {
          chosen = i;
          break;
        }
      }
    }
    if (chosen < 0) break;
    const ax = chosen % width;
    const ay = (chosen - ax) / width;
    for (let dy = 0; dy < beamH; dy++) {
      for (let dx = 0; dx < beamW; dx++) {
        const t = (ay + dy) * width + (ax + dx);
        objects[t] = 'orbitalBeamNode';
        terrain[t] = 'soil';
      }
    }
    orbitalBeamNodeAnchors.push(chosen);
  }

  // ⑪ Rock-floor spread, Eden growth from hill / vein / canyon footprints (MAP-11); only P tiles count.
  const target = Math.round(config.rockFloor.targetRatio * plainCount);
  let rockFloorCount = 0;
  for (let i = 0; i < n; i++) {
    if (plain[i] === true && terrain[i] === 'rockFloor') rockFloorCount++;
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

  // ⑫ Vegetation (MAP-12); the forest centres include the outpost centre.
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

  // ⑬ Pre-rolled ruin parts (MAP-08), every ruin tile row-major (outpost ruins included).
  const ruinParts: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    if (objects[i] !== 'ruin') continue;
    if (!drawChance(config.ruins.partsChance)) continue;
    ruinParts[String(i)] = drawInt(config.ruins.partsAmount.min, config.ruins.partsAmount.max);
  }

  const map: MapState = {
    width,
    height,
    layout: 'mountainEast',
    canyon,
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
    ruinParts,
    ruinClusterByTile,
    hatchIndex,
    orbitalBeamNodeAnchors,
    lastPlacement: [],
    dirtyFlags: { nav: true, room: true, power: true },
    // PR-R MAP-70: every feature starts at full HP (sparse record of damaged ones).
    structureHp: {},
    facingByTile: {},
    roomIdByTile: new Int32Array(n).fill(-1),
    rooms: [],
  };

  return { map, rng: state };
}
