/**
 * WLD-82 / WLD-98 save envelope check + post-chain normalization (docs/spec/world.md §4-8).
 *
 * PR-S S2 (ARCH-13 revised 2026-12-14): old saves are NOT converted until the act-1 beta — any schema version other
 * than CURRENT_SCHEMA_VERSION is `saveVersionMismatch` and the UI offers a new game. The v1 → v12 conversion functions
 * were deleted (git history keeps them); `fillSaveDefaults` (WLD-84) stays for when conversion reopens. The name
 * `migrateSave` is kept: it now only checks.
 */
import { createRngStreams } from '../rng';
import { fillSaveDefaults, isPlainObject, isUint32 } from './saveCodec';
import { validateCombatWorldSave } from './saveValidateCombat';
import type { SaveFile, SavedWorld } from './types';
import { CURRENT_SCHEMA_VERSION } from './types';

/** WLD-95. Integer in `[0, max)`; strings such as `'5'` and `1.5` are not integers. */
function isIndexBelow(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < max;
}

/** WLD-95. Post-chain map layout meta check (`layout` / `canyon`), also applied to saves already at v10. */
function validateMapLayoutMeta(map: Record<string, unknown>): void {
  const layout = map.layout;
  if (layout !== 'mountainEast' && layout !== 'legacy') throw new Error('invalidSave');

  const canyon = map.canyon;
  if (layout === 'legacy') {
    if (canyon !== null) throw new Error('invalidSave');
    return;
  }
  if (!isPlainObject(canyon)) throw new Error('invalidSave');

  const width = map.width;
  const height = map.height;
  if (typeof width !== 'number' || !Number.isInteger(width) || width < 1) throw new Error('invalidSave');
  if (typeof height !== 'number' || !Number.isInteger(height) || height < 1) throw new Error('invalidSave');

  const { entry, x0, x1, y0, y1, mouthTile, entranceTiles } = canyon;
  if (entry !== 'east') throw new Error('invalidSave');
  if (!isIndexBelow(x0, width) || !isIndexBelow(x1, width) || x0 > x1) throw new Error('invalidSave');
  if (!isIndexBelow(y0, height) || !isIndexBelow(y1, height) || y0 > y1) throw new Error('invalidSave');

  const tileCount = width * height;
  if (!isIndexBelow(mouthTile, tileCount)) throw new Error('invalidSave');
  if (!Array.isArray(entranceTiles) || !entranceTiles.every((tile) => isIndexBelow(tile, tileCount))) {
    throw new Error('invalidSave');
  }
}

/**
 * PR-R WLD-97 체인 이후 검사 (no config needed — the `≥ maxHp` drop lives in deserializeSave): map.structureHp is a
 * plain object whose keys are canonical decimal tile indices inside the grid (`String(n) === key`) naming an HP
 * feature key (MAP-70: a tile with a building-layer structure, or the anchorTile of a completed building), and whose
 * values are finite numbers > 0. Anything else → invalidSave.
 */
function validateStructureHpSave(map: Record<string, unknown>): void {
  const structureHp = map.structureHp;
  if (!isPlainObject(structureHp)) throw new Error('invalidSave');
  const entries = Object.entries(structureHp);
  if (entries.length === 0) return;

  const { width, height } = map;
  if (typeof width !== 'number' || !Number.isInteger(width) || width < 1) throw new Error('invalidSave');
  if (typeof height !== 'number' || !Number.isInteger(height) || height < 1) throw new Error('invalidSave');
  const tileCount = width * height;

  const structures = map.structures;
  if (!isPlainObject(structures) || !isPlainObject(structures.building)) throw new Error('invalidSave');
  const building = structures.building;
  const buildingsById = map.buildingsById;
  if (!isPlainObject(buildingsById)) throw new Error('invalidSave');
  const anchors = new Set<number>();
  for (const b of Object.values(buildingsById)) {
    if (isPlainObject(b) && isIndexBelow(b.anchorTile, tileCount)) anchors.add(b.anchorTile);
  }

  for (const [key, value] of entries) {
    const tile = Number(key);
    if (!isIndexBelow(tile, tileCount) || String(tile) !== key) throw new Error('invalidSave');
    const kind = building[key];
    const hasStructure = kind !== undefined && kind !== null;
    if (!hasStructure && !anchors.has(tile)) throw new Error('invalidSave');
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw new Error('invalidSave');
  }
}

/** WLD-82/84/95/96. Common post-chain normalization: validate the seed / rng / climate / W2-4 tables / map layout meta / combat-world fields and fill missing streams. */
function normalizeSavedWorld(world: Record<string, unknown>): SavedWorld {
  const map = world.map;
  if (!isPlainObject(map)) throw new Error('invalidSave');

  // WLD-95: the map layout meta (also validated for saves already at v10).
  validateMapLayoutMeta(map);

  const seed = world.seed;
  if (!isUint32(seed)) throw new Error('invalidSave');

  const rng = world.rng;
  if (!isPlainObject(rng)) throw new Error('invalidSave');
  const normalizedRng = fillSaveDefaults(rng, createRngStreams(seed));

  const climate = world.climate;
  if (!isPlainObject(climate) || !isPlainObject(climate.weather) || !isPlainObject(climate.roomTemps)) {
    throw new Error('invalidSave');
  }

  // WLD-89: the W2-4 saved tables (also validated for saves already at v9).
  const research = world.research;
  if (!isPlainObject(research) || !Array.isArray(research.completed) || !isPlainObject(research.progressById)) {
    throw new Error('invalidSave');
  }
  if (!isPlainObject(world.moodById)) throw new Error('invalidSave');

  // WLD-96 (PR-W3-2A): the combat-world fields (also validated for saves already at v11).
  validateCombatWorldSave(world, map);

  // WLD-97 (PR-R): the structure HP record (also validated for saves already at v12).
  validateStructureHpSave(map);

  return { ...world, rng: normalizedRng } as unknown as SavedWorld;
}

/**
 * WLD-82 / PR-S S2 WLD-98. Validates the envelope and returns `{ schemaVersion, world }` after the post-chain checks.
 * Not an object / `schemaVersion` not an integer >= 1 → `Error('invalidSave')`; any version other than the current
 * one (older or newer) → `Error('saveVersionMismatch')` before any content check — no conversion.
 */
export function migrateSave(raw: unknown): SaveFile {
  if (!isPlainObject(raw)) throw new Error('invalidSave');
  const version = raw.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Error('invalidSave');
  }
  if (version !== CURRENT_SCHEMA_VERSION) throw new Error('saveVersionMismatch');

  const world = raw.world;
  if (!isPlainObject(world)) throw new Error('invalidSave');
  return { saveFormat: 'pocketRim_v2', schemaVersion: CURRENT_SCHEMA_VERSION, world: normalizeSavedWorld(world) };
}
