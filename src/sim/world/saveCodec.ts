import type { StructureKind, StructureLayer } from '../map/types';
import { STRUCTURE_LAYERS } from '../map/types';
import type { RleLayer, SaveFile, SparseLayer, WorldState } from './types';
import { CURRENT_SCHEMA_VERSION, SAVE_FORMAT } from './types';

/** Copy of `value` without `keys` (never mutates the input). */
export function omit<T extends object, K extends keyof T>(value: T, keys: readonly K[]): Omit<T, K> {
  const copy = { ...value } as T;
  for (const key of keys) delete (copy as Partial<T>)[key];
  return copy;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const UINT32_SPACE = 2 ** 32;

export function isUint32(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < UINT32_SPACE;
}

/** WLD-81 canonical run-length encoding. Pure. */
export function encodeRle<T>(layer: readonly T[]): RleLayer<T> {
  const values: T[] = [];
  const runs: number[] = [];
  for (const value of layer) {
    const last = values.length - 1;
    if (last >= 0 && values[last] === value) runs[last] = (runs[last] ?? 0) + 1;
    else {
      values.push(value);
      runs.push(1);
    }
  }
  return { values, runs };
}

/** WLD-82 inverse of encodeRle; malformed layers throw `Error('invalidSave')`. */
export function decodeRle<T>(layer: unknown, length: number): T[] {
  if (!isPlainObject(layer)) throw new Error('invalidSave');
  const values = layer.values;
  const runs = layer.runs;
  if (!Array.isArray(values) || !Array.isArray(runs) || values.length !== runs.length) {
    throw new Error('invalidSave');
  }

  const out: T[] = [];
  let total = 0;
  for (let k = 0; k < runs.length; k++) {
    const run = runs[k];
    if (!Number.isInteger(run) || run < 1) throw new Error('invalidSave');
    total += run;
    if (total > length) throw new Error('invalidSave');
    for (let i = 0; i < run; i++) out.push(values[k] as T);
  }
  if (total !== length) throw new Error('invalidSave');
  return out;
}

/** WLD-81 sparse structure layer: `String(tileIndex) -> kind` for non-null cells, ascending tile order. */
function encodeSparseLayer(layer: readonly (StructureKind | null)[]): SparseLayer<StructureKind> {
  const out: Record<string, StructureKind> = {};
  layer.forEach((kind, index) => {
    if (kind !== null) out[String(index)] = kind;
  });
  return out;
}

export function encodeStructureLayers(
  structures: Readonly<Record<StructureLayer, readonly (StructureKind | null)[]>>,
  layers: readonly StructureLayer[] = STRUCTURE_LAYERS,
): Readonly<Record<StructureLayer, SparseLayer<StructureKind>>> {
  const out = {} as Record<StructureLayer, SparseLayer<StructureKind>>;
  for (const layer of layers) out[layer] = encodeSparseLayer(structures[layer]);
  return out;
}

/** WLD-82/83. Expand one sparse structure layer to a `width * height` array. */
export function decodeSparseLayer(layer: Record<string, unknown>, length: number): (StructureKind | null)[] {
  const cells = new Array<StructureKind | null>(length).fill(null);
  for (const key of Object.keys(layer)) {
    const index = Number(key);
    if (!Number.isInteger(index) || String(index) !== key || index < 0 || index >= length) {
      throw new Error('invalidSave');
    }
    cells[index] = layer[key] as StructureKind;
  }
  return cells;
}

/** WLD-81. v3 save: derived caches dropped, terrain / objects run-length encoded, structures sparse. */
export function serializeWorld(world: WorldState): SaveFile {
  const thermalBuffer: Record<number, number> = {},
    lightRestartByTile: Record<number, number> = {};
  world.thermalBuffer.values.forEach((v, t) => {
    if (v > 0) thermalBuffer[t] = v;
  });
  // Overhaul R3 WLD-195: the freezer cold hold uses the thermalBuffer codec (sparse raw Float32 values).
  const coolingBuffer: Record<number, number> = {};
  world.coolingBuffer.values.forEach((v, t) => {
    if (v > 0) coolingBuffer[t] = v;
  });
  for (const r of Object.values(world.functionalRooms)) {
    const light = world.roomLights[r.roomId];
    if (light) lightRestartByTile[r.firstTile] = light.powered ? 0 : light.restartTick;
  }
  return {
    saveFormat: SAVE_FORMAT,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    world: {
      // WLD-80 / WLD-130: derived caches are never saved (combatNav is rebuilt during a raid).
      ...omit(world, [
        'nav',
        'powerGrid',
        'combatNav',
        'thermalBuffer',
        'coolingBuffer',
        'shelfIndex',
        'functionalRooms',
        'roomLights',
        'hvacCoverage',
        'fortCache',
      ]),
      thermalBuffer,
      coolingBuffer,
      lightRestartByTile,
      map: {
        ...omit(world.map, [
          'roomIdByTile',
          'enclosedDoors',
          'rooms',
          'buildingIdByTile',
          'terrain',
          'objects',
          'structures',
        ]),
        terrain: encodeRle(world.map.terrain),
        objects: encodeRle(world.map.objects),
        structures: encodeStructureLayers(world.map.structures),
      },
    },
  };
}
