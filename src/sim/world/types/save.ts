import type { MapObjectId, MapState, StructureKind, StructureLayer, TerrainId } from '../../map/types';
import type { WorldState } from './state';

// ---------------------------------------------------------------------------
// Save (ARCH-13, WLD-80~84)
// ---------------------------------------------------------------------------

/**
 * Overhaul R0 WLD-160 (ARCH-13 new start): the save format restarts at schemaVersion 1 under the sentinel
 * `saveFormat: 'pocketRim_v2'`. The pre-overhaul v1~v13 history (git keeps it) is NOT converted: a JSON without the
 * sentinel but with an integer schemaVersion >= 1 is an old save and yields LegacySaveReset (WLD-161 — no crash, the UI
 * offers a new game). v1 = the S2 v13 content minus the R0-deleted features (zones, canyon layout meta, emergency orders,
 * rationOverride, shelter manual mode, table / lamp / sandbag) plus `map.ruinTextile` (MAP-93).
 */
export const CURRENT_SCHEMA_VERSION = 1;

/** WLD-160 save format sentinel; absent / different in every pre-overhaul save. */
export const SAVE_FORMAT = 'pocketRim_v2';

/** WLD-161 signal: the input is a pre-overhaul save (or the storage held one); nothing was loaded. */
export interface LegacySaveReset {
  readonly kind: 'legacySaveReset';
}

/**
 * WLD-81 run-length encoded layer: `values[k]` repeated `runs[k]` times, in row-major order.
 * Encoding is canonical: `values.length === runs.length`, every run is an integer >= 1, two adjacent values
 * always differ (`!==`, so `null` runs merge too), and the runs sum to `width * height`.
 */
export interface RleLayer<T> {
  readonly values: readonly T[];
  readonly runs: readonly number[];
}

/** WLD-81 sparse structure layer: `String(tileIndex) -> kind` for the non-null cells only. */
export type SparseLayer<T> = Readonly<Record<string, T>>;

/**
 * WLD-81 / WLD-85 saved map: the map without its derived caches (`roomIdByTile`, `rooms` = MAP-40 output,
 * `buildingIdByTile` = MAP-52), `terrain` / `objects` run-length encoded and each structure layer (wire included)
 * sparse. Every other MapState field (dirtyFlags, buildingsById, ruinTextile included) is saved as is.
 */
export type SavedMap = Omit<
  MapState,
  'roomIdByTile' | 'enclosedDoors' | 'rooms' | 'buildingIdByTile' | 'terrain' | 'objects' | 'structures'
> & {
  readonly terrain: RleLayer<TerrainId>;
  readonly objects: RleLayer<MapObjectId | null>;
  readonly structures: Readonly<Record<StructureLayer, SparseLayer<StructureKind>>>;
};

/** WLD-81 / WLD-160: the world without its derived caches (`nav`, `powerGrid`, `combatNav`, the map's caches), map compacted. */
export type SavedWorld = Omit<WorldState,
  | 'nav'
  | 'map'
  | 'powerGrid'
  | 'combatNav'
  | 'thermalBuffer'
  | 'hvacCoverage'
  | 'functionalRooms'
  | 'roomLights'
  | 'coolingBuffer'
  | 'shelfIndex'
> & {
  readonly map: SavedMap;
  /** Sparse original Float32 values (0,1]. Active bits are derived. */
  readonly thermalBuffer: SparseLayer<number>;
  /**
   * Overhaul R3 WLD-195 freezer cold hold: sparse original Float32 values (0,1] (same codec as thermalBuffer). Active
   * bits are derived on load. Missing / a value outside (0,1] / a non-Float32 value => invalidSave.
   */
  readonly coolingBuffer: SparseLayer<number>;
  /** Keyed by the minimum room tile, independent of room numbering. */
  readonly lightRestartByTile: SparseLayer<number>;
};

export interface SaveFile {
  readonly saveFormat: typeof SAVE_FORMAT;
  readonly schemaVersion: typeof CURRENT_SCHEMA_VERSION;
  readonly world: SavedWorld;
}

/** WLD-161 readSaveEnvelope result. */
export type SaveEnvelope = { readonly kind: 'current'; readonly save: SaveFile } | LegacySaveReset;
