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

/**
 * WLD-82. Rebuilds `ruinClusterByTile` for a v1 save: `ruin` tiles grouped into 8-connected
 * components, ids 0, 1, 2, ... by ascending smallest tile index. Throws `Error('invalidSave')`
 * when the map dimensions / objects array are unusable.
 */
function backfillRuinClusters(map: Record<string, unknown>): Record<string, number> {
  const width = map.width;
  const height = map.height;
  const objects = map.objects;
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    !Array.isArray(objects) ||
    objects.length !== width * height
  ) {
    throw new Error('invalidSave');
  }

  const total = width * height;
  const visited = new Array<boolean>(total).fill(false);
  const ruinClusterByTile: Record<string, number> = {};
  let nextId = 0;

  for (let start = 0; start < total; start++) {
    if (objects[start] !== 'ruin' || visited[start]) continue;
    const id = nextId++;
    const stack: number[] = [start];
    visited[start] = true;
    while (stack.length > 0) {
      const tile: number = stack.pop() as number;
      ruinClusterByTile[String(tile)] = id;
      const x: number = tile % width;
      const y: number = Math.floor(tile / width);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx: number = x + dx;
          const ny: number = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const neighbour: number = ny * width + nx;
          if (visited[neighbour] || objects[neighbour] !== 'ruin') continue;
          visited[neighbour] = true;
          stack.push(neighbour);
        }
      }
    }
  }

  return ruinClusterByTile;
}

/** WLD-82 v1 -> v2: drop `world.nav`, `world.map.roomIdByTile` / `rooms` and backfill ruin clusters. */
function migrateV1ToV2(raw: Record<string, unknown>): Record<string, unknown> {
  const world = raw.world;
  if (!isPlainObject(world)) return { ...raw, schemaVersion: 2 };

  const savedWorld = omit(world, ['nav']);
  const map = world.map;
  if (!isPlainObject(map)) {
    return { ...raw, schemaVersion: 2, world: { ...savedWorld, map } };
  }

  const ruinClusterByTile = isPlainObject(map.ruinClusterByTile)
    ? map.ruinClusterByTile
    : backfillRuinClusters(map);
  return {
    ...raw,
    schemaVersion: 2,
    world: {
      ...savedWorld,
      map: { ...omit(map, ['roomIdByTile', 'rooms']), ruinClusterByTile },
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
  if (!isPlainObject(world) || !isPlainObject(world.map)) throw new Error('invalidSave');
  return { schemaVersion: CURRENT_SCHEMA_VERSION, world: world as SavedWorld };
}

/** WLD-82/83: rebuild the derived caches from the saved map (`gridDirty` kept as saved). */
export function deserializeSave(raw: unknown, config: SimConfig): WorldState {
  const saved = migrateSave(raw).world;
  const mapBase: MapState = { ...saved.map, roomIdByTile: [], rooms: [] };
  const map: MapState = { ...mapBase, ...computeRooms(mapBase, config.map, config.build) };
  return { ...saved, map, nav: buildNav(map, config) };
}
