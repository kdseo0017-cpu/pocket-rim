/**
 * World domain contract (headless). SSOT: `docs/spec/world.md` (WLD-xx).
 *
 * The world composes the other domains: map (`sim/map`), pathfinding (`sim/pathfinding`),
 * seeded PRNG streams (`sim/rng`) and health (`sim/health`). It owns colonists (normalized tables,
 * ARCH-02), jobs + the reservation table (ARCH-08), ground items, the shelter storage, the fixed
 * 10 TPS tick pipeline (ARCH-04/06), commands/events (ARCH-12) and the save schema (ARCH-13).
 *
 * All state is plain JSON. All functions are pure (inputs never mutated) and deterministic.
 */

import type { BodyPartId, Capacities, DeathCause, HealthConfig, HealthState, IncapacitationCause, PainPenalty } from '../health/types';
import type {
  BlueprintKey,
  BuildConfig,
  DesignationKind,
  DesignationRejectReason,
  IntRange,
  MapConfig,
  MapObjectId,
  MapState,
  MovementConfig,
  PlacementRejectReason,
  ResourceId,
  StructureKind,
  StructureLayer,
  TerrainId,
  TileIndex,
  TilePos,
} from '../map/types';
import type { PathGrid } from '../pathfinding/types';
import type { RngStreams } from '../rng/types';

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

/** `"c" + sequence`, e.g. "c1" (WLD-21). */
export type ColonistId = string;

/** `"i" + sequence`, e.g. "i7". */
export type ItemId = string;

/** `designation:<i>` | `blueprint:<layer>:<i>` | `item:<itemId>` (WLD-40). */
export type TargetKey = string;

/** GDD §2-1 seven core skills, in GDD order. */
export type SkillId = 'shooting' | 'construction' | 'crafting' | 'plants' | 'cooking' | 'medicine' | 'research';
export const SKILL_IDS: readonly SkillId[] = [
  'shooting',
  'construction',
  'crafting',
  'plants',
  'cooking',
  'medicine',
  'research',
];

/** GDD §2-5 eleven work types (the default left-to-right order is data: WorkConfig.workTypeOrder). */
export type WorkTypeId =
  | 'firefighting'
  | 'patient'
  | 'doctor'
  | 'cooking'
  | 'hunting'
  | 'construction'
  | 'growing'
  | 'crafting'
  | 'hauling'
  | 'cleaning'
  | 'research';
export const WORK_TYPE_IDS: readonly WorkTypeId[] = [
  'firefighting',
  'patient',
  'doctor',
  'cooking',
  'hunting',
  'construction',
  'growing',
  'crafting',
  'hauling',
  'cleaning',
  'research',
];

/** Last evaluated life state (WLD-61). */
export type LifeState = 'active' | 'incapacitated' | 'dead';

// ---------------------------------------------------------------------------
// Entity tables
// ---------------------------------------------------------------------------

/** Continuous position in tiles (ARCH-16). Tile = (floor(x), floor(y)). */
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

/** Skill levels 0..10 for every SkillId. */
export type Skills = Readonly<Record<SkillId, number>>;

/** Priority per work type: 1 (first) .. 4 (last), 0 = disabled. */
export type WorkPriorities = Readonly<Record<WorkTypeId, number>>;

export interface MovementState {
  /** Remaining waypoints (tile indices); path[0] is the next tile centre to reach. */
  readonly path: readonly TileIndex[];
}

export interface CarriedStack {
  readonly resource: ResourceId;
  readonly amount: number;
}

export interface GroundItem {
  readonly id: ItemId;
  /** Creation sequence number (tie-break, WLD-42). */
  readonly seq: number;
  readonly resource: ResourceId;
  readonly amount: number;
  readonly tile: TileIndex;
}

/**
 * Jobs (finite state machine per colonist, WLD-41~52).
 * Goal tiles per stage:
 *   harvest / build (travel)  -> passable 4-neighbours of `target`
 *   deliver toStorage         -> [map.hatchIndex];  deliver toSite -> passable 4-neighbours of `target`
 *   haul toItem               -> [item.tile];       haul toStorage  -> [map.hatchIndex]
 *   move                      -> [goal]
 * `reservedKey` is the reservation the job holds (null = none).
 */
export interface HarvestJob {
  readonly kind: 'harvest';
  readonly reservedKey: TargetKey;
  readonly target: TileIndex;
  readonly stage: 'travel' | 'work';
}

export interface BuildJob {
  readonly kind: 'build';
  readonly reservedKey: TargetKey;
  readonly blueprintKey: BlueprintKey;
  readonly target: TileIndex;
  readonly stage: 'travel' | 'work';
}

export interface DeliverJob {
  readonly kind: 'deliver';
  readonly reservedKey: TargetKey;
  readonly blueprintKey: BlueprintKey;
  readonly target: TileIndex;
  readonly resource: ResourceId;
  /** Claimed amount (WLD-44). While stage === 'toStorage' it counts as a storage claim. */
  readonly amount: number;
  readonly stage: 'toStorage' | 'toSite';
}

export interface HaulJob {
  readonly kind: 'haul';
  /** `item:<itemId>` until pick-up, then null. */
  readonly reservedKey: TargetKey | null;
  readonly itemId: ItemId;
  readonly stage: 'toItem' | 'toStorage';
}

export interface MoveJob {
  readonly kind: 'move';
  readonly reservedKey: null;
  readonly goal: TileIndex;
}

export type Job = HarvestJob | BuildJob | DeliverJob | HaulJob | MoveJob;

/** Movement graph cache rebuilt only when map.gridDirty (WLD-70). */
export interface NavCache extends PathGrid {
  /** PTH-06 labels (-1 = impassable). */
  readonly regionByTile: readonly number[];
}

export interface WorldState {
  /**
   * World seed (WLD-20), uint32-normalized (`seed >>> 0` of the createWorld argument): `createRngStreams(seed)`
   * reproduces every stream's starting state. Saved (WLD-81); a stream missing from an older save is derived
   * from it (WLD-84).
   */
  readonly seed: number;
  /** Ticks simulated so far. */
  readonly tick: number;
  readonly paused: boolean;
  /** Host speed (one of WorldConfig.speedOptions). Never affects simulation results (WLD-10). */
  readonly speed: number;
  readonly rng: RngStreams;
  readonly map: MapState;
  readonly nav: NavCache;
  /** Spawn order. Every per-colonist iteration uses this order. */
  readonly colonistIds: readonly ColonistId[];
  /** Next colonist sequence number (ids are "c" + seq). */
  readonly nextColonistSeq: number;
  readonly positionById: Readonly<Record<ColonistId, Vec2>>;
  readonly healthById: Readonly<Record<ColonistId, HealthState>>;
  readonly lifeById: Readonly<Record<ColonistId, LifeState>>;
  readonly skillsById: Readonly<Record<ColonistId, Skills>>;
  readonly workPrioritiesById: Readonly<Record<ColonistId, WorkPriorities>>;
  readonly movementById: Readonly<Record<ColonistId, MovementState>>;
  readonly jobById: Readonly<Record<ColonistId, Job | null>>;
  readonly carryById: Readonly<Record<ColonistId, CarriedStack | null>>;
  readonly items: Readonly<Record<ItemId, GroundItem>>;
  /** Next item sequence number (ids are "i" + seq). */
  readonly nextItemSeq: number;
  /** Shelter built-in storage at map.hatchIndex (WLD-90). */
  readonly storage: Readonly<Record<ResourceId, number>>;
  /** Reservation table (ARCH-08, WLD-40). */
  readonly reservations: Readonly<Record<TargetKey, ColonistId>>;
}

// ---------------------------------------------------------------------------
// Commands (ARCH-12, WLD-12)
// ---------------------------------------------------------------------------

export type SimCommand =
  | { readonly type: 'moveColonist'; readonly colonistId: ColonistId; readonly x: number; readonly y: number }
  | { readonly type: 'placeBlueprints'; readonly structure: StructureKind; readonly tiles: readonly TilePos[] }
  | { readonly type: 'cancelBlueprints'; readonly tiles: readonly TilePos[] }
  | { readonly type: 'undoLastPlacement' }
  | { readonly type: 'designateHarvest'; readonly designation: DesignationKind; readonly tiles: readonly TilePos[] }
  | { readonly type: 'cancelDesignations'; readonly tiles: readonly TilePos[] }
  | { readonly type: 'setSpeed'; readonly speed: number }
  | { readonly type: 'togglePause' }
  | { readonly type: 'debugAddResource'; readonly resource: ResourceId; readonly amount: number }
  | { readonly type: 'debugSkipTicks'; readonly ticks: number }
  | {
      readonly type: 'debugDamageColonist';
      readonly colonistId: ColonistId;
      readonly part: BodyPartId;
      readonly amount: number;
    };

export type SimCommandType = SimCommand['type'];

/**
 * Whole-command rejection reasons.
 * moveColonist checks, in order: unknownColonist -> colonistUnavailable (dead or incapacitated)
 *   -> outOfBounds -> impassable -> unreachable (different nav region).
 * debugDamageColonist: unknownColonist. setSpeed: invalidSpeed. debugSkipTicks: invalidTicks.
 */
export type CommandRejectReason =
  | 'unknownColonist'
  | 'colonistUnavailable'
  | 'outOfBounds'
  | 'impassable'
  | 'unreachable'
  | 'invalidSpeed'
  | 'invalidTicks';

// ---------------------------------------------------------------------------
// Events (ARCH-12, WLD-13) — identifier keys only, no display strings (ARCH-17)
// ---------------------------------------------------------------------------

export type CauseKey = 'power' | 'temp' | 'food' | 'injury' | 'mood' | 'combat' | 'labor' | 'system';

interface EventBase<K extends string, C extends CauseKey, P> {
  /** The tick number simulated by the step that emitted the event (value before increment). */
  readonly tick: number;
  readonly kind: K;
  readonly causeKey: C;
  readonly payload: P;
}

export type SimEvent =
  | EventBase<'commandRejected', 'system', { readonly command: SimCommandType; readonly reason: CommandRejectReason }>
  | EventBase<'blueprintPlaced', 'labor', { readonly structure: StructureKind; readonly x: number; readonly y: number }>
  | EventBase<
      'blueprintRejected',
      'labor',
      { readonly structure: StructureKind; readonly x: number; readonly y: number; readonly reason: PlacementRejectReason }
    >
  | EventBase<'blueprintCancelled', 'labor', { readonly structure: StructureKind; readonly x: number; readonly y: number }>
  | EventBase<
      'designationRejected',
      'labor',
      { readonly designation: DesignationKind; readonly x: number; readonly y: number; readonly reason: DesignationRejectReason }
    >
  | EventBase<
      'harvestCompleted',
      'labor',
      { readonly designation: DesignationKind; readonly x: number; readonly y: number; readonly colonistId: ColonistId }
    >
  | EventBase<
      'structureCompleted',
      'labor',
      { readonly structure: StructureKind; readonly x: number; readonly y: number; readonly colonistId: ColonistId }
    >
  | EventBase<'itemsStored', 'labor', { readonly resource: ResourceId; readonly amount: number; readonly colonistId: ColonistId }>
  | EventBase<
      'colonistIncapacitated',
      'injury',
      { readonly colonistId: ColonistId; readonly causes: readonly IncapacitationCause[] }
    >
  | EventBase<'colonistDied', 'injury', { readonly colonistId: ColonistId; readonly causes: readonly DeathCause[] }>;

export type SimEventKind = SimEvent['kind'];

// ---------------------------------------------------------------------------
// Config (values live in src/data/worldConfig.ts and workConfig.ts)
// ---------------------------------------------------------------------------

export interface WorldConfig {
  /** [F 375] ARCH-04. */
  readonly ticksPerGameHour: number;
  /** [F 24] game hours per game day (WLD-16 calendar). */
  readonly hoursPerGameDay: number;
  /** [T 6] clock hour of tick 0 on day 1 (WLD-16: the colony starts in the morning). 0 <= startHour < hoursPerGameDay. */
  readonly startHour: number;
  /** [F 10] ARCH-04. */
  readonly ticksPerRealSecond1x: number;
  /** [F 3] starting colonists. */
  readonly colonistCount: number;
  /** [F 1, 3, 6, 12]. */
  readonly speedOptions: readonly number[];
  readonly startingStorage: Readonly<Record<ResourceId, number>>;
}

/** WLD-16 minimal calendar contract (also satisfied by the host config, which copies these values). */
export type CalendarConfig = Pick<WorldConfig, 'ticksPerGameHour' | 'hoursPerGameDay' | 'startHour'>;

/** WLD-16 calendar reading of a tick. */
export interface GameTime {
  /** 1-based game day (day 1 starts at 00:00, the colony arrives at startHour). */
  readonly day: number;
  /** 0 .. hoursPerGameDay - 1. */
  readonly hour: number;
  /** 0 .. 59. */
  readonly minute: number;
}

export interface WorkAssignment {
  readonly workType: WorkTypeId;
  readonly skill: SkillId;
}

export interface WorkConfig {
  /** [F] GDD §2-5 order, left = first. */
  readonly workTypeOrder: readonly WorkTypeId[];
  /** Priority given to every work type at spawn (1..4). */
  readonly defaultPriority: number;
  /** 11 entries, index = skill level 0..10 (OQ-105). */
  readonly skillSpeedByLevel: readonly number[];
  /** OQ-105 lower clamp. */
  readonly minWorkSpeed: number;
  /** Max resources carried per trip (WLD-44). */
  readonly carryCapacity: number;
  /** Starting skill level range [R, mapGen] (WLD-20). */
  readonly startingSkillLevel: IntRange;
  /** Work type + skill per designation kind (GDD §2-1: mining = construction, chopping = plants). */
  readonly designationWork: Readonly<Record<DesignationKind, WorkAssignment>>;
  /** Work type + skill for blueprint delivery and building. */
  readonly construction: WorkAssignment;
  /** Work type for hauling ground items to storage (no skill). */
  readonly hauling: { readonly workType: WorkTypeId };
}

/** Every config the world needs, injected as an argument (ARCH-03). */
export interface SimConfig {
  readonly world: WorldConfig;
  readonly map: MapConfig;
  readonly build: BuildConfig;
  readonly movement: MovementConfig;
  readonly work: WorkConfig;
  readonly health: HealthConfig;
}

// ---------------------------------------------------------------------------
// Save (ARCH-13, WLD-80~84)
// ---------------------------------------------------------------------------

/**
 * WLD-81. v1 = whole WorldState; v2 = derived caches removed; v3 = v2 + `seed` + compact map layers
 * (RLE terrain / objects, sparse structures).
 */
export const CURRENT_SCHEMA_VERSION = 3;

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
 * WLD-81 v3 saved map: the map without its derived room cache (`roomIdByTile`, `rooms` = MAP-40 output),
 * `terrain` / `objects` run-length encoded and each structure layer sparse. Every other MapState field
 * (gridDirty included) is saved as is.
 */
export type SavedMap = Omit<MapState, 'roomIdByTile' | 'rooms' | 'terrain' | 'objects' | 'structures'> & {
  readonly terrain: RleLayer<TerrainId>;
  readonly objects: RleLayer<MapObjectId | null>;
  readonly structures: Readonly<Record<StructureLayer, SparseLayer<StructureKind>>>;
};

/** WLD-81 v3: the world without its derived caches (`nav`, the map's room cache), map compacted. */
export type SavedWorld = Omit<WorldState, 'nav' | 'map'> & { readonly map: SavedMap };

export interface SaveFile {
  readonly schemaVersion: typeof CURRENT_SCHEMA_VERSION;
  readonly world: SavedWorld;
}

// ---------------------------------------------------------------------------
// Public API contract (implemented under ./, re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface StepResult {
  readonly world: WorldState;
  readonly events: readonly SimEvent[];
}

export interface ColonistSpawnSpec {
  readonly position: Vec2;
  readonly skills: Skills;
  readonly health: HealthState;
}

export interface WorldApi {
  /**
   * WLD-20. seed = `seed >>> 0`, tick 0, not paused, speed = speedOptions[0], gridDirty false with rooms + nav
   * computed.
   */
  createWorld(seed: number, config: SimConfig): WorldState;

  /**
   * WLD-10/11: exactly one tick (plus WLD-14 skipped ticks). Every simulated tick ends with the WLD-70
   * stage-6 rebuild, so the returned world has gridDirty === false whenever >= 1 tick was simulated.
   */
  stepWorld(world: WorldState, commands: readonly SimCommand[], config: SimConfig): StepResult;

  /** WLD-21. New id "c" + nextColonistSeq; lifeById 'active'; default priorities; no job/carry; empty path. */
  spawnColonist(
    world: WorldState,
    spec: ColonistSpawnSpec,
    config: SimConfig,
  ): { readonly world: WorldState; readonly colonistId: ColonistId };

  /** WLD-21 + WLD-51. Unknown id => world unchanged. */
  removeColonist(world: WorldState, colonistId: ColonistId): WorldState;

  /** Tile index of floor(x), floor(y) (WLD-22). */
  getColonistTile(world: WorldState, colonistId: ColonistId): TileIndex;

  /** WLD-46 with no percentage modifiers. */
  getWorkSpeed(skillLevel: number, capacities: Capacities, config: WorkConfig): number;

  /** WLD-30. */
  getMoveSpeed(painPenalty: PainPenalty, capacities: Capacities, tileSpeed: number, config: MovementConfig): number;

  /** WLD-70 nav cache for the current map (ignores gridDirty). */
  buildNav(map: MapState, config: SimConfig): NavCache;

  /** WLD-16. hoursPerGameDay * ticksPerGameHour. */
  ticksPerGameDay(config: CalendarConfig): number;

  /**
   * WLD-16. With D = ticksPerGameDay and t = tick + startHour * ticksPerGameHour (ticks since day 1 00:00):
   * day = floor(t / D) + 1, hour = floor((t mod D) / ticksPerGameHour),
   * minute = floor(((t mod D) mod ticksPerGameHour) * 60 / ticksPerGameHour). `tick` is an integer >= 0.
   */
  getGameTime(tick: number, config: CalendarConfig): GameTime;

  /** WLD-81 canonical run-length encoding (see RleLayer). Pure. */
  encodeRle<T>(layer: readonly T[]): RleLayer<T>;

  /**
   * WLD-82 inverse of encodeRle for a layer of `length` cells. Throws Error('invalidSave') unless `layer` is a
   * plain object whose `values` / `runs` are arrays of equal length, every run is an integer >= 1 and the runs
   * sum to `length`. Adjacent equal values are accepted (decoding does not require canonical input).
   */
  decodeRle<T>(layer: unknown, length: number): T[];

  /**
   * WLD-84 standard default filler for old saves: a shallow copy of `value` where every key of `defaults` that is
   * absent from `value` (or holds `undefined`) takes the default. Existing values — including `null`, `0`,
   * `false` and objects — are kept as they are (no deep merge). Never mutates its inputs.
   */
  fillSaveDefaults<T extends object>(value: Readonly<Record<string, unknown>>, defaults: T): Record<string, unknown> & T;

  /**
   * WLD-81. `{ schemaVersion: 3, world }` where `world` is the input minus `nav`, `map.roomIdByTile` and
   * `map.rooms`, with `map.terrain` / `map.objects` as `encodeRle(...)` and each `map.structures[layer]` as a
   * sparse record (non-null cells only, keys ascending). Every other field and value is unchanged (`seed`
   * included). Pure: the input world is not mutated.
   */
  serializeWorld(world: WorldState): SaveFile;

  /**
   * WLD-82. Validates the envelope and migrates older versions to the current one, one N -> N+1 step at a
   * time (each step's result has schemaVersion N+1):
   * - v1 -> v2 deletes `world.nav`, `world.map.roomIdByTile` and `world.map.rooms`, and when
   *   `world.map.ruinClusterByTile` is not a plain object (week-1 saves) backfills it: the `ruin` tiles of
   *   `map.objects` grouped into 8-connected components, ids 0, 1, 2, ... in ascending order of each
   *   component's smallest tile index (an existing plain-object `ruinClusterByTile` is kept as is).
   * - v2 -> v3 encodes `map.terrain` / `map.objects` with encodeRle and each `map.structures[layer]` as a sparse
   *   record, and backfills `world.seed` through fillSaveDefaults when it is missing: the original world seed is
   *   recovered exactly from the never-consumed `combat` stream (WLD-03 k = 1, unused in v1 / v2):
   *   seed = (rng.combat.s ^ imul(2, 0x9E3779B9)) >>> 0.
   * After the chain (WLD-84): `world.seed` must be an integer in [0, 2^32), `world.rng` must be a plain object, and
   * every RNG_STREAM_IDS stream missing from `world.rng` is filled through fillSaveDefaults with
   * `createRngStreams(world.seed)[id]` (a fresh, never-consumed stream).
   * Throws Error('unsupportedSchemaVersion') for a future version and Error('invalidSave') for a bad envelope, a
   * `world` / `world.map` that is not a plain object, a v1 backfill or v2 -> v3 encoding whose `map.width` /
   * `map.height` are not integers >= 1 or whose layer arrays (terrain, objects, structures.building / floor / roof)
   * are not arrays of length width * height, a seed backfill without an integer `rng.combat.s` in [0, 2^32), an
   * invalid seed or a `world.rng` that is not a plain object after the chain.
   */
  migrateSave(raw: unknown): SaveFile;

  /**
   * WLD-82/83: `migrateSave(raw).world` decoded back to a WorldState: `terrain` / `objects` via decodeRle,
   * structure layers expanded to `width * height` arrays (null where absent; Error('invalidSave') when
   * `structures` or one of its three layers is not a plain object, or for a key that is not the decimal string of
   * a tile index in [0, width * height)), then the derived caches rebuilt from that map:
   * `{ ...map, ...computeRooms(map, config.map, config.build) }` (gridDirty kept as saved) and
   * `nav = buildNav(map, config)`. Throws the same errors as `migrateSave` and `decodeRle`.
   */
  deserializeSave(raw: unknown, config: SimConfig): WorldState;
}