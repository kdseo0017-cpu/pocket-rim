import type { MapObjectId, MapState, StructureKind, StructureLayer, TerrainId } from '../../map/types';
import type { WorldState } from './state';

// ---------------------------------------------------------------------------
// Save (ARCH-13, WLD-80~84)
// ---------------------------------------------------------------------------

/**
 * WLD-81 / WLD-85. v1 = whole WorldState; v2 = derived caches removed; v3 = v2 + `seed` + compact map layers
 * (RLE terrain / objects, sparse structures); v4 = v3 + W2-0 infrastructure (dirtyFlags, wire layer, buildings,
 * zones, blueprint rotation, item kinds + freshness, storageFreshness, event ids + eventLog); v5 = v4 + W2-1
 * climate (weather + room temperatures) and the milestone-only eventLog (power state lives in building slots);
 * v6 = v5 + W2-2 needs / food / stockpiles (needsById, foodPolicyById, rationOverride, cropsByTile, berryRegrowByTile,
 * billsByBuildingId, nextBillSeq, stockpileHaul, HealthState malnutrition / exhaustion, job supply sources / haul
 * destinations, the `food` PRNG stream); v7 = v6 + W2-3 autonomous work AI (schedulePresetById, skillTalentsById,
 * skillXpById, profileById, workedSkillsById, SleepJob.emergency, EatJob.resumeSleepEmergency — WLD-87); v8 = v7 with
 * the late-game fixed power sites as 2x2 orbital beam nodes (`map.orbitalBeamNodeAnchors`, object id
 * 'orbitalBeamNode' — WLD-88, MAP-10; the legacy v7 key / id strings live only in save.ts); v9 = v8 + W2-4 research
 * and mood (`research`, `moodById`, EatJob.table / plannedUnits / stage 'toTable', ResearchJob — WLD-89; mood factors,
 * target, band, node status and light / hygiene / temperature checks are derived and never saved); v10 = v9 + the
 * PR-W3-0 map layout meta (`map.layout` 'mountainEast' | 'legacy', `map.canyon` CanyonMeta | null — WLD-95; canyon
 * tiles and `bedrock` live in the existing terrain / objects RLE; v1~v9 maps migrate as 'legacy' / null untouched);
 * v11 = v10 + the PR-W3-2A combat world (`storyteller`, `battleFormation`, `shelter`, `shelterLinkedToMuster`,
 * `combat` — WLD-130; object id 'debris'; storage `textile`; HealthState `burnLoss?` — WLD-96; `combatNav` is derived
 * and never saved); v12 = v11 + the PR-R structure HP (`map.structureHp` — damaged features only, MAP-70; job kind
 * `repairStructure`, WLD-151) − `combat.gate` (WLD-133 gate abolished) — WLD-97; `nav.regionGraph` is derived;
 * v13 = v12 + the PR-S S2 fortifications (`map.facingByTile` MAP-76, Blueprint `facing?`, MovementState `edgeWait?`
 * WLD-154) − structure kind 'firingPlatform' (MAP-56) — WLD-98. PR-S S2 (ARCH-13 revised 2026-12-14): there is NO
 * conversion any more — any other schemaVersion is rejected with `saveVersionMismatch` (the UI starts a new game).
 */
export const CURRENT_SCHEMA_VERSION = 13;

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
 * sparse. Every other MapState field (dirtyFlags, buildingsById, zonesById included) is saved as is.
 */
export type SavedMap = Omit<
  MapState,
  'roomIdByTile' | 'rooms' | 'buildingIdByTile' | 'terrain' | 'objects' | 'structures'
> & {
  readonly terrain: RleLayer<TerrainId>;
  readonly objects: RleLayer<MapObjectId | null>;
  readonly structures: Readonly<Record<StructureLayer, SparseLayer<StructureKind>>>;
};

/** WLD-81 v13: the world without its derived caches (`nav`, `powerGrid`, `combatNav`, the map's caches), map compacted. */
export type SavedWorld = Omit<WorldState, 'nav' | 'map' | 'powerGrid' | 'combatNav'> & { readonly map: SavedMap };

export interface SaveFile {
  readonly schemaVersion: typeof CURRENT_SCHEMA_VERSION;
  readonly world: SavedWorld;
}
