import { nextChance, nextFloat, nextInt } from '../rng';
import type { RngState } from '../rng/types';
import type {
  IntRange,
  MapConfig,
  MapGenResult,
  MapObjectId,
  MapState,
  StructureKind,
  TerrainId,
} from './types';

interface FeatureRect {
  readonly x0: number;
  readonly y0: number;
  readonly w: number;
  readonly h: number;
}

interface FeatureSpec {
  readonly count: IntRange;
  readonly size: IntRange;
}

/** Chebyshev distance between two solid rectangles (as tile sets). */
function rectDistance(a: FeatureRect, b: FeatureRect): number {
  const ax1 = a.x0 + a.w - 1;
  const ay1 = a.y0 + a.h - 1;
  const bx1 = b.x0 + b.w - 1;
  const by1 = b.y0 + b.h - 1;
  const dx = Math.max(a.x0 - bx1, b.x0 - ax1, 0);
  const dy = Math.max(a.y0 - by1, b.y0 - ay1, 0);
  return Math.max(dx, dy);
}

/** MAP-04 ~ MAP-13 deterministic map generation. */
export function generateMap(rng: RngState, config: MapConfig): MapGenResult {
  const width = config.width;
  const height = config.height;
  const n = width * height;
  const minPassageWidth = config.minPassageWidth;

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

  // 1. Empty soil grid.
  const terrain: TerrainId[] = new Array<TerrainId>(n).fill('soil');
  const objects: (MapObjectId | null)[] = new Array<MapObjectId | null>(n).fill(null);

  // 2. Shelter hatch near the map centre (MAP-05).
  const centreX = Math.floor(width / 2);
  const centreY = Math.floor(height / 2);
  const hatchX = drawInt(centreX - config.hatch.centerRadius, centreX + config.hatch.centerRadius);
  const hatchY = drawInt(centreY - config.hatch.centerRadius, centreY + config.hatch.centerRadius);
  const hatchIndex = hatchY * width + hatchX;
  objects[hatchIndex] = 'shelterHatch';

  const inClearing = (x: number, y: number): boolean =>
    Math.max(Math.abs(x - hatchX), Math.abs(y - hatchY)) <= config.hatch.clearRadius;

  // 3. Natural features: rock hills, steel veins, ruins (MAP-06 ~ MAP-09).
  const placedRects: FeatureRect[] = [];

  const acceptFeature = (rect: FeatureRect): boolean => {
    for (let y = rect.y0; y < rect.y0 + rect.h; y++) {
      for (let x = rect.x0; x < rect.x0 + rect.w; x++) {
        if (inClearing(x, y)) return false;
        if (objects[y * width + x] !== null) return false;
      }
    }
    for (const placed of placedRects) {
      if (rectDistance(rect, placed) < minPassageWidth + 1) return false;
    }
    return true;
  };

  const placeFeatures = (
    spec: FeatureSpec,
    objectId: MapObjectId,
    terrainUnder: TerrainId | null,
  ): void => {
    const count = drawInt(spec.count.min, spec.count.max);
    for (let feature = 0; feature < count; feature++) {
      for (let attempt = 0; attempt < config.maxPlacementAttempts; attempt++) {
        const w = drawInt(spec.size.min, spec.size.max);
        const h = drawInt(spec.size.min, spec.size.max);
        const maxX = width - minPassageWidth - w;
        const maxY = height - minPassageWidth - h;
        if (maxX < minPassageWidth || maxY < minPassageWidth) continue;
        const x0 = drawInt(minPassageWidth, maxX);
        const y0 = drawInt(minPassageWidth, maxY);
        const rect: FeatureRect = { x0, y0, w, h };
        if (!acceptFeature(rect)) continue;
        for (let y = y0; y < y0 + h; y++) {
          for (let x = x0; x < x0 + w; x++) {
            const i = y * width + x;
            objects[i] = objectId;
            if (terrainUnder !== null) terrain[i] = terrainUnder;
          }
        }
        placedRects.push(rect);
        break;
      }
    }
  };

  placeFeatures(config.rockHills, 'rockHill', 'rockFloor');
  placeFeatures(config.steelVeins, 'steelVein', 'rockFloor');
  placeFeatures(config.ruins, 'ruin', null);

  // 4. Geysers (MAP-10).
  const geyserIndices: number[] = [];
  const validGeyser = (i: number): boolean => {
    if (objects[i] !== null) return false;
    const x = i % width;
    const y = (i - x) / width;
    if (inClearing(x, y)) return false;
    for (const g of geyserIndices) {
      const gx = g % width;
      const gy = (g - gx) / width;
      if (Math.abs(x - gx) + Math.abs(y - gy) < config.geysers.minSpacing) return false;
    }
    return true;
  };

  for (let placed = 0; placed < config.geysers.count; placed++) {
    let chosen = -1;
    for (let attempt = 0; attempt < config.maxPlacementAttempts; attempt++) {
      const x = drawInt(0, width - 1);
      const y = drawInt(0, height - 1);
      const i = y * width + x;
      if (validGeyser(i)) {
        chosen = i;
        break;
      }
    }
    if (chosen < 0) {
      for (let i = 0; i < n; i++) {
        if (validGeyser(i)) {
          chosen = i;
          break;
        }
      }
    }
    if (chosen < 0) break;
    objects[chosen] = 'geyser';
    geyserIndices.push(chosen);
  }

  // 5. Rock floor patches (MAP-11).
  const target = Math.round(config.rockFloor.targetRatio * n);
  let rockFloorCount = 0;
  for (let i = 0; i < n; i++) {
    if (terrain[i] === 'rockFloor') rockFloorCount++;
  }

  for (
    let attempt = 0;
    rockFloorCount < target && attempt < config.maxPlacementAttempts;
    attempt++
  ) {
    const sx = drawInt(0, width - 1);
    const sy = drawInt(0, height - 1);
    const start = sy * width + sx;
    if (terrain[start] !== 'soil' || objects[start] !== null) continue;

    const size = drawInt(config.rockFloor.patchSize.min, config.rockFloor.patchSize.max);
    const visited = new Array<boolean>(n).fill(false);
    visited[start] = true;
    const queue: number[] = [start];
    let head = 0;
    let converted = 0;

    while (head < queue.length && converted < size && rockFloorCount < target) {
      const i = queue[head] as number;
      head++;
      terrain[i] = 'rockFloor';
      converted++;
      rockFloorCount++;

      const x = i % width;
      const y = (i - x) / width;
      const neighbours = [
        y > 0 ? i - width : -1,
        x > 0 ? i - 1 : -1,
        x < width - 1 ? i + 1 : -1,
        y < height - 1 ? i + width : -1,
      ];
      for (const j of neighbours) {
        if (j < 0 || visited[j]) continue;
        if (terrain[j] !== 'soil' || objects[j] !== null) continue;
        visited[j] = true;
        queue.push(j);
      }
    }
  }

  // 6. Vegetation (MAP-12).
  for (let i = 0; i < n; i++) {
    if (terrain[i] !== 'soil' || objects[i] !== null) continue;
    const x = i % width;
    const y = (i - x) / width;
    if (inClearing(x, y)) continue;
    const f = drawFloat();
    if (f < config.vegetation.treeChance) {
      objects[i] = 'tree';
    } else if (f < config.vegetation.treeChance + config.vegetation.berryChance) {
      objects[i] = 'berryBush';
    }
  }

  // 7. Pre-rolled ruin parts (MAP-08).
  const ruinParts: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    if (objects[i] !== 'ruin') continue;
    if (!drawChance(config.ruins.partsChance)) continue;
    ruinParts[String(i)] = drawInt(
      config.ruins.partsAmount.min,
      config.ruins.partsAmount.max,
    );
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
    },
    blueprints: {},
    designations: {},
    ruinParts,
    hatchIndex,
    geyserIndices,
    lastPlacement: [],
    gridDirty: true,
    roomIdByTile: new Array<number>(n).fill(-1),
    rooms: [],
  };

  return { map, rng: state };
}
