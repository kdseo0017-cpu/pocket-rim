import { computeRooms } from '../map';
import type { MapState } from '../map/types';
import { buildNav } from './create';
import type { SaveFile, SavedWorld, SimConfig, WorldState } from './types';
import { CURRENT_SCHEMA_VERSION } from './types';

/** Copy of `value` without `keys` (never mutates the input). */
function omit<T extends object, K extends keyof T>(value: T, keys: readonly K[]): Omit<T, K> {
  const copy = { ...value } as T;
  for (const key of keys) delete (copy as Partial<T>)[key];
  return copy;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** WLD-82 v1 -> v2: drop `world.nav`, `world.map.roomIdByTile` and `world.map.rooms`. */
function migrateV1ToV2(raw: Record<string, unknown>): Record<string, unknown> {
  const world = raw.world;
  if (!isPlainObject(world)) return { ...raw, schemaVersion: CURRENT_SCHEMA_VERSION };

  const savedWorld = omit(world, ['nav']);
  const map = world.map;
  return {
    ...raw,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    world: {
      ...savedWorld,
      map: isPlainObject(map) ? omit(map, ['roomIdByTile', 'rooms']) : map,
    },
  };
}

/** Version N -> N+1 migration table. */
const SAVE_MIGRATIONS: Readonly<Record<number, (raw: Record<string, unknown>) => Record<string, unknown>>> = {
  1: migrateV1ToV2,
};

/** WLD-81. `{ schemaVersion: 2, world }` with the derived caches removed (input not mutated). */
export function serializeWorld(world: WorldState): SaveFile {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    world: {
      ...omit(world, ['nav']),
      map: omit(world.map, ['roomIdByTile', 'rooms']),
    },
  };
}

/**
 * WLD-82. Validates the envelope, applies migrations up to the current schema version and returns
 * `{ schemaVersion, world }`. Throws `Error('invalidSave')` / `Error('unsupportedSchemaVersion')`.
 */
export function migrateSave(raw: unknown): SaveFile {
  if (!isPlainObject(raw)) throw new Error('invalidSave');

  let migrated = raw;
  const version = migrated.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Error('invalidSave');
  }
  if (version > CURRENT_SCHEMA_VERSION) throw new Error('unsupportedSchemaVersion');

  for (let from = version; from < CURRENT_SCHEMA_VERSION; from++) {
    const migration = SAVE_MIGRATIONS[from];
    if (migration === undefined) throw new Error('invalidSave');
    migrated = migration(migrated);
  }

  const world = migrated.world;
  if (!isPlainObject(world)) throw new Error('invalidSave');
  return { schemaVersion: CURRENT_SCHEMA_VERSION, world: world as SavedWorld };
}

/** WLD-82/83: rebuild the derived caches from the saved map (`gridDirty` kept as saved). */
export function deserializeSave(raw: unknown, config: SimConfig): WorldState {
  const saved = migrateSave(raw).world;
  const mapBase: MapState = { ...saved.map, roomIdByTile: [], rooms: [] };
  const map: MapState = { ...mapBase, ...computeRooms(mapBase, config.map, config.build) };
  return { ...saved, map, nav: buildNav(map, config) };
}
