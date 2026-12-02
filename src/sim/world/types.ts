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
  MapState,
  MovementConfig,
  PlacementRejectReason,
  ResourceId,
  StructureKind,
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
  /** [F 10] ARCH-04. */
  readonly ticksPerRealSecond1x: number;
  /** [F 3] starting colonists. */
  readonly colonistCount: number;
  /** [F 1, 3, 6, 10]. */
  readonly speedOptions: readonly number[];
  readonly startingStorage: Readonly<Record<ResourceId, number>>;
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
// Save (ARCH-13, WLD-80~83)
// ---------------------------------------------------------------------------

/** WLD-81. v1 = whole WorldState; v2 = derived caches removed (see SavedWorld). */
export const CURRENT_SCHEMA_VERSION = 2;

/**
 * WLD-81 v2: the map without its derived room cache (`roomIdByTile`, `rooms` = MAP-40 output).
 * Every other MapState field (gridDirty included) is saved as is.
 */
export type SavedMap = Omit<MapState, 'roomIdByTile' | 'rooms'>;

/** WLD-81 v2: the world without its derived caches (`nav`, the map's room cache). */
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
  /** WLD-20. tick 0, not paused, speed = speedOptions[0], gridDirty false with rooms + nav computed. */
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

  /**
   * WLD-81. `{ schemaVersion: 2, world }` where `world` is the input minus `nav`, `map.roomIdByTile` and
   * `map.rooms` (every other field and value unchanged). Pure: the input world is not mutated.
   */
  serializeWorld(world: WorldState): SaveFile;

  /**
   * WLD-82. Validates the envelope and migrates older versions to the current one, one N -> N+1 step at a
   * time (each step's result has schemaVersion N+1):
   * v1 -> v2 deletes `world.nav`, `world.map.roomIdByTile` and `world.map.rooms`, and when
   * `world.map.ruinClusterByTile` is not a plain object (week-1 saves) backfills it: the `ruin` tiles of
   * `map.objects` grouped into 8-connected components, ids 0, 1, 2, ... in ascending order of each
   * component's smallest tile index (an existing plain-object `ruinClusterByTile` is kept as is).
   * Throws Error('unsupportedSchemaVersion') for a future version and Error('invalidSave') for a bad
   * envelope, a `world` / `world.map` that is not a plain object after migration, or (backfill only)
   * `map.width` / `map.height` not integers >= 1 or `map.objects` not an array of length width * height.
   */
  migrateSave(raw: unknown): SaveFile;

  /**
   * WLD-82/83: `migrateSave(raw).world` with the derived caches rebuilt from the saved map:
   * `{ ...map, ...computeRooms(map, config.map, config.build) }` (gridDirty kept as saved) and
   * `nav = buildNav(map, config)`. Throws the same errors as `migrateSave`.
   */
  deserializeSave(raw: unknown, config: SimConfig): WorldState;
}
