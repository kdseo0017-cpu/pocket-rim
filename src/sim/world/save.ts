import type { SaveFile, WorldState } from './types';
import { CURRENT_SCHEMA_VERSION } from './types';

/** Version N -> N+1 migration table (none yet). */
const SAVE_MIGRATIONS: Readonly<Record<number, (raw: Record<string, unknown>) => Record<string, unknown>>> = {};

/** WLD-81. */
export function serializeWorld(world: WorldState): SaveFile {
  return { schemaVersion: CURRENT_SCHEMA_VERSION, world };
}

/**
 * WLD-82. Validates the envelope, applies migrations up to the current schema version and returns
 * `{ schemaVersion, world }`. Throws `Error('invalidSave')` / `Error('unsupportedSchemaVersion')`.
 */
export function migrateSave(raw: unknown): SaveFile {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('invalidSave');

  let migrated = raw as Record<string, unknown>;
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
  if (world === null || typeof world !== 'object' || Array.isArray(world)) throw new Error('invalidSave');
  return { schemaVersion: CURRENT_SCHEMA_VERSION, world: world as WorldState };
}

/** WLD-82. */
export function deserializeSave(raw: unknown): WorldState {
  return migrateSave(raw).world;
}
