/**
 * World domain contract (headless). SSOT: `docs/spec/world.md` (WLD-xx).
 *
 * The world composes the other domains: map (`sim/map`), pathfinding (`sim/pathfinding`),
 * seeded PRNG streams (`sim/rng`), items (`sim/items`), health (`sim/health`), power (`sim/power`, PWR-xx) and
 * temperature / weather (`sim/temp`, TMP-xx). It owns colonists (normalized tables,
 * ARCH-02), jobs + the reservation table (ARCH-08), ground items, the shelter storage, the fixed
 * 10 TPS tick pipeline (ARCH-04/06), commands/events (ARCH-12) and the save schema (ARCH-13).
 *
 * Saved state is plain JSON (WLD-80); derived caches (`nav`, `powerGrid`, the map's room / building caches) may be
 * TypedArrays.
 * All functions are pure (inputs never mutated) and deterministic.
 */

import type { BodyPartId, Capacities, DeathCause, HealthConfig, HealthState, IncapacitationCause, PainPenalty } from '../health/types';
import type { ItemConfig, ItemKindId } from '../items/types';
import type {
  BlueprintKey,
  BlueprintKind,
  BuildConfig,
  BuildingId,
  BuildingKindId,
  BuildingPlacementRejectReason,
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
  ZoneId,
  ZoneKind,
  ZoneSettings,
  ZoneTileRejectReason,
} from '../map/types';
import type { PathGrid } from '../pathfinding/types';
import type { PowerConfig, PowerEventDraft, PowerGrid } from '../power/types';
import type { RngStreams } from '../rng/types';
import type { ClimateState, TempConfig, TempEventDraft, WeatherConfig, WeatherKind } from '../temp/types';

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

/** `"c" + sequence`, e.g. "c1" (WLD-21). */
export type ColonistId = string;

/** `"i" + sequence`, e.g. "i7". */
export type ItemId = string;

/**
 * `designation:<i>` | `blueprint:<layer>:<i>` | `item:<itemId>` (WLD-40) | `refuel:<buildingId>` |
 * `repair:<buildingId>` (WLD-55 / WLD-56, W2-1).
 */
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

/** WLD-93. What a colonist carries: one stack of one item kind. */
export interface CarriedStack {
  readonly itemKind: ItemKindId;
  readonly amount: number;
  /** null for a non-perishable kind, otherwise [0, 1] (WLD-93). */
  readonly freshness: number | null;
}

/** WLD-93 ground item stack (week 1 `resource` renamed to `itemKind`; v3 saves migrate, WLD-85). */
export interface GroundItem {
  readonly id: ItemId;
  /** Creation sequence number (tie-break, WLD-42). */
  readonly seq: number;
  readonly itemKind: ItemKindId;
  readonly amount: number;
  readonly tile: TileIndex;
  /** null for a non-perishable kind, otherwise [0, 1] (WLD-93). */
  readonly freshness: number | null;
}

/**
 * Jobs (finite state machine per colonist, WLD-41~52).
 * Goal tiles per stage (access tiles = MAP-54 getAccessTiles):
 *   harvest (travel)          -> access tiles of getTargetFootprint(target)
 *   build (travel)            -> access tiles of the blueprint footprint (getBlueprintFootprint)
 *   deliver toStorage         -> [map.hatchIndex];  deliver toSite -> access tiles of the blueprint footprint
 *   haul toItem               -> [item.tile];       haul toStorage  -> [map.hatchIndex]
 *   refuel toStorage          -> [map.hatchIndex];  refuel toSite   -> access tiles of the building footprint
 *   repair (travel)           -> access tiles of the building footprint (getBuildingFootprint)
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

/**
 * WLD-55 (PWR-15) refuel: shelter fuel -> a fuel generator. Work type = `WorkConfig.hauling.workType` (no skill).
 * While stage === 'toStorage' `amount` counts as a storage claim of the generator's `fuelItem` (like DeliverJob).
 */
export interface RefuelJob {
  readonly kind: 'refuel';
  /** `refuel:<buildingId>`. */
  readonly reservedKey: TargetKey;
  readonly buildingId: BuildingId;
  /** Claimed fuel units (integer >= 1). */
  readonly amount: number;
  readonly stage: 'toStorage' | 'toSite';
}

/**
 * WLD-56 (PWR-31) repair of a broken building. Work type + skill = `WorkConfig.construction`. `workDone` grows by
 * the WLD-46 work speed every tick of stage 'work' until it reaches `PowerConfig.repair.workTicks`.
 */
export interface RepairJob {
  readonly kind: 'repair';
  /** `repair:<buildingId>`. */
  readonly reservedKey: TargetKey;
  readonly buildingId: BuildingId;
  readonly stage: 'travel' | 'work';
  readonly workDone: number;
}

export type Job = HarvestJob | BuildJob | DeliverJob | HaulJob | MoveJob | RefuelJob | RepairJob;

/**
 * Movement graph cache rebuilt only when map.dirtyFlags.nav (WLD-70). Derived, never saved; TypedArrays (WLD-73):
 * passable 1 / 0, moveCost = 1 / tileSpeed as float32, regionByTile = PTH-06 labels (-1 = impassable).
 * Never mutated in place (a rebuild makes new arrays).
 */
export interface NavCache extends PathGrid {
  readonly passable: Readonly<Uint8Array>;
  readonly moveCost: Readonly<Float32Array>;
  readonly regionByTile: Readonly<Int32Array>;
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
  /**
   * Shelter built-in storage at map.hatchIndex (WLD-90, WLD-94): every material always present; other item kinds
   * only once deposited (missing = 0).
   */
  readonly storage: Readonly<Record<ResourceId, number>> & Readonly<Partial<Record<ItemKindId, number>>>;
  /**
   * WLD-94 count-weighted freshness of each perishable kind held in `storage` (present iff its count > 0).
   * Non-perishable kinds never appear. Spoilage over time is W2-2.
   */
  readonly storageFreshness: Readonly<Partial<Record<ItemKindId, number>>>;
  /** Reservation table (ARCH-08, WLD-40). */
  readonly reservations: Readonly<Record<TargetKey, ColonistId>>;
  /** WLD-18: id of the next emitted event (starts at 1, +1 per event, never reused). */
  readonly nextEventSeq: number;
  /**
   * WLD-19 recent milestone events, oldest first: every emitted event whose kind is not in EVENT_LOG_EXCLUDED_KINDS,
   * pruned to the last eventLog.maxAgeHours and eventLog.maxEntries. Saved.
   */
  readonly eventLog: readonly SimEvent[];
  /**
   * PWR-02 power nets, rebuilt only when map.dirtyFlags.power (WLD-70) = `computePowerGrid(map, build, power)`.
   * Derived, never saved (rebuilt on load, ARCH-13). Never mutated in place.
   */
  readonly powerGrid: PowerGrid;
  /** TMP-01 weather + indoor room temperatures. Saved. */
  readonly climate: ClimateState;
}

// ---------------------------------------------------------------------------
// Commands (ARCH-12, WLD-12)
// ---------------------------------------------------------------------------

export type SimCommand =
  | { readonly type: 'moveColonist'; readonly colonistId: ColonistId; readonly x: number; readonly y: number }
  | { readonly type: 'placeBlueprints'; readonly structure: StructureKind; readonly tiles: readonly TilePos[] }
  | {
      readonly type: 'placeBuilding';
      readonly building: BuildingKindId;
      /** Anchor = top-left tile of the rotated footprint (MAP-51). */
      readonly x: number;
      readonly y: number;
      /** 0..3 (MAP-51); anything else is rejected with `invalidRotation` (MAP-53). */
      readonly rotation: number;
    }
  | { readonly type: 'createZone'; readonly zone: ZoneSettings; readonly tiles: readonly TilePos[] }
  | { readonly type: 'addZoneTiles'; readonly zoneId: ZoneId; readonly tiles: readonly TilePos[] }
  | { readonly type: 'removeZoneTiles'; readonly zoneId: ZoneId; readonly tiles: readonly TilePos[] }
  | { readonly type: 'deleteZone'; readonly zoneId: ZoneId }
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
    }
  /** WLD-12 / PWR-24: switch a building on / off (vent: open / closed). */
  | { readonly type: 'setBuildingEnabled'; readonly buildingId: BuildingId; readonly enabled: boolean }
  /** PWR-14: fuel generator overdrive toggle. */
  | { readonly type: 'setGeneratorOverdrive'; readonly buildingId: BuildingId; readonly overdrive: boolean }
  /** PWR-15: fuel generator auto-refuel toggle. */
  | { readonly type: 'setGeneratorAutoRefuel'; readonly buildingId: BuildingId; readonly autoRefuel: boolean }
  /** PWR-31: ask colonists to repair a broken building. */
  | { readonly type: 'designateRepair'; readonly buildingId: BuildingId }
  /** TMP-31: heater / cooler target temperature (°C). */
  | { readonly type: 'setTargetTemperature'; readonly buildingId: BuildingId; readonly target: number }
  /** TMP-06 debug / test trigger: force a weather for `hours` game hours. */
  | { readonly type: 'debugSetWeather'; readonly weather: WeatherKind; readonly hours: number };

export type SimCommandType = SimCommand['type'];

/**
 * Whole-command rejection reasons.
 * moveColonist checks, in order: unknownColonist -> colonistUnavailable (dead or incapacitated)
 *   -> outOfBounds -> impassable -> unreachable (different nav region).
 * debugDamageColonist: unknownColonist. setSpeed: invalidSpeed. debugSkipTicks: invalidTicks.
 * createZone: invalidZoneSettings (MAP-60 isValidZoneSettings). addZoneTiles / removeZoneTiles / deleteZone:
 *   unknownZone.
 * W2-1 building commands check `unknownBuilding` (no `map.buildingsById[buildingId]`) first, then:
 *   setBuildingEnabled: notApplicable unless getPowerRole(kind) !== 'none' or `temp.vents[kind]` exists.
 *   setGeneratorOverdrive / setGeneratorAutoRefuel: notApplicable unless getPowerRole(kind) === 'fuelGenerator'.
 *   designateRepair: notBroken unless readPowerSlots(building).broken.
 *   setTargetTemperature: notApplicable unless `temp.heaters[kind]` or `temp.coolers[kind]` exists, then
 *     invalidTemperature when normalizeTargetTemperature(target) is null.
 * debugSetWeather: invalidWeather unless WEATHER_KINDS includes `weather`, then invalidTicks unless `hours` is an
 *   integer >= 1.
 */
export type CommandRejectReason =
  | 'unknownColonist'
  | 'colonistUnavailable'
  | 'outOfBounds'
  | 'impassable'
  | 'unreachable'
  | 'invalidSpeed'
  | 'invalidTicks'
  | 'invalidZoneSettings'
  | 'unknownZone'
  | 'unknownBuilding'
  | 'notApplicable'
  | 'notBroken'
  | 'invalidTemperature'
  | 'invalidWeather';

// ---------------------------------------------------------------------------
// Events (ARCH-12, WLD-13) — identifier keys only, no display strings (ARCH-17)
// ---------------------------------------------------------------------------

export type CauseKey = 'power' | 'temp' | 'food' | 'injury' | 'mood' | 'combat' | 'labor' | 'system';

interface EventBase<K extends string, C extends CauseKey, P> {
  /** WLD-18: unique, strictly increasing in emission order (taken from world.nextEventSeq at stage 6). */
  readonly id: number;
  /** WLD-18: id of the earlier event that caused this one (chronicle chains). Absent when there is none. */
  readonly causeId?: number;
  /** The tick number simulated by the step that emitted the event (value before increment). */
  readonly tick: number;
  readonly kind: K;
  readonly causeKey: C;
  readonly payload: P;
}

export type SimEvent =
  | EventBase<'commandRejected', 'system', { readonly command: SimCommandType; readonly reason: CommandRejectReason }>
  | EventBase<'blueprintPlaced', 'labor', { readonly structure: BlueprintKind; readonly x: number; readonly y: number }>
  | EventBase<
      'blueprintRejected',
      'labor',
      { readonly structure: StructureKind; readonly x: number; readonly y: number; readonly reason: PlacementRejectReason }
    >
  | EventBase<
      'buildingRejected',
      'labor',
      {
        readonly building: BuildingKindId;
        readonly x: number;
        readonly y: number;
        readonly rotation: number;
        readonly reason: BuildingPlacementRejectReason;
      }
    >
  | EventBase<'blueprintCancelled', 'labor', { readonly structure: BlueprintKind; readonly x: number; readonly y: number }>
  | EventBase<
      'zoneTileRejected',
      'labor',
      { readonly zoneId: ZoneId | null; readonly x: number; readonly y: number; readonly reason: ZoneTileRejectReason }
    >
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
  /** A structure (wall, floor, door, roof, wire, ...) blueprint finished. Buildings emit buildingCompleted instead. */
  | EventBase<
      'structureCompleted',
      'labor',
      { readonly structure: StructureKind; readonly x: number; readonly y: number; readonly colonistId: ColonistId }
    >
  /** WLD-13 (W2-1): a building blueprint finished; x, y = its anchor tile. Replaces structureCompleted for buildings. */
  | EventBase<
      'buildingCompleted',
      'labor',
      {
        readonly building: BuildingKindId;
        readonly buildingId: BuildingId;
        readonly x: number;
        readonly y: number;
        readonly colonistId: ColonistId;
      }
    >
  /** TMP-27: a newly closed indoor room (no tile was indoor before); x, y = its smallest tile. */
  | EventBase<'roomFormed', 'labor', { readonly roomId: number; readonly tileCount: number; readonly x: number; readonly y: number }>
  /** A createZone command succeeded with `tileCount` accepted tiles. */
  | EventBase<'zoneCreated', 'labor', { readonly zoneId: ZoneId; readonly zone: ZoneKind; readonly tileCount: number }>
  /** PWR-31: a repair job finished; x, y = the building's anchor tile. */
  | EventBase<
      'buildingRepaired',
      'power',
      {
        readonly building: BuildingKindId;
        readonly buildingId: BuildingId;
        readonly x: number;
        readonly y: number;
        readonly colonistId: ColonistId;
      }
    >
  | EventBase<'itemsStored', 'labor', { readonly itemKind: ItemKindId; readonly amount: number; readonly colonistId: ColonistId }>
  | EventBase<
      'colonistIncapacitated',
      'injury',
      { readonly colonistId: ColonistId; readonly causes: readonly IncapacitationCause[] }
    >
  /** causeKey 'temp' when `causes` contains 'hypothermia' or 'heatstroke' (TMP-30 / HLT-16), else 'injury'. */
  | EventBase<'colonistDied', 'injury' | 'temp', { readonly colonistId: ColonistId; readonly causes: readonly DeathCause[] }>
  /** PWR-xx hourly power events (PowerEventDraft), causeKey 'power'. */
  | DraftEvent<PowerEventDraft, 'power'>
  /** TMP-03 / TMP-32 weather and temperature illness events (TempEventDraft), causeKey 'temp'. */
  | DraftEvent<TempEventDraft, 'temp'>;

/** Lifts a domain `{ kind, payload }` draft union into world events with a fixed causeKey (distributive). */
type DraftEvent<D, C extends CauseKey> = D extends { readonly kind: infer K extends string; readonly payload: infer P }
  ? EventBase<K, C, P>
  : never;

export type SimEventKind = SimEvent['kind'];

/**
 * WLD-19 (2026-12-03 director W2-1 §0): per-tile / per-command noise kinds that are still returned by stepWorld
 * every tick but never stored in `eventLog` (and are filtered out of older saves' logs by v4 -> v5).
 */
export const EVENT_LOG_EXCLUDED_KINDS: readonly SimEventKind[] = [
  'commandRejected',
  'blueprintPlaced',
  'blueprintRejected',
  'buildingRejected',
  'blueprintCancelled',
  'zoneTileRejected',
  'designationRejected',
  'harvestCompleted',
  'structureCompleted',
  'itemsStored',
];

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** An event before stage 6 numbers it (WLD-18): producers build drafts, stage 6 adds `id`. */
export type SimEventDraft = DistributiveOmit<SimEvent, 'id'>;

// ---------------------------------------------------------------------------
// Config (values live in src/data/worldConfig.ts and workConfig.ts)
// ---------------------------------------------------------------------------

/**
 * WLD-17 hourly computation buckets (ARCH-04 매시 계산): each domain runs once per game hour at its own offset so
 * the hourly work is spread over the 375-tick hour instead of landing on one tick.
 */
export type HourlyBucketId = 'power' | 'temp' | 'food' | 'needsMood' | 'storyteller';
export const HOURLY_BUCKET_IDS: readonly HourlyBucketId[] = ['power', 'temp', 'food', 'needsMood', 'storyteller'];

export interface WorldConfig {
  /** [F 375] ARCH-04. */
  readonly ticksPerGameHour: number;
  /** [T] WLD-17 tick offset of each bucket inside the hour: distinct integers in [0, ticksPerGameHour). */
  readonly hourlyOffsets: Readonly<Record<HourlyBucketId, number>>;
  /** WLD-19 event log retention: both limits apply (age AND count). */
  readonly eventLog: {
    /** [T 200] most recent events kept. */
    readonly maxEntries: number;
    /** [T 24] game hours of history kept (24 x 375 = 9,000 ticks). */
    readonly maxAgeHours: number;
  };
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

/** WLD-17 minimal hourly-bucket contract. */
export type HourlyConfig = Pick<WorldConfig, 'ticksPerGameHour' | 'hourlyOffsets'>;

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
  /** WLD-91 item registry. */
  readonly item: ItemConfig;
  /** PWR (src/data/powerConfig.ts). */
  readonly power: PowerConfig;
  /** TMP (src/data/tempConfig.ts). */
  readonly temp: TempConfig;
  /** TMP weather (src/data/weatherConfig.ts); `weather.rain` doubles as the power domain's RainPowerEffects. */
  readonly weather: WeatherConfig;
}

// ---------------------------------------------------------------------------
// Save (ARCH-13, WLD-80~84)
// ---------------------------------------------------------------------------

/**
 * WLD-81 / WLD-85. v1 = whole WorldState; v2 = derived caches removed; v3 = v2 + `seed` + compact map layers
 * (RLE terrain / objects, sparse structures); v4 = v3 + W2-0 infrastructure (dirtyFlags, wire layer, buildings,
 * zones, blueprint rotation, item kinds + freshness, storageFreshness, event ids + eventLog); v5 = v4 + W2-1
 * climate (weather + room temperatures) and the milestone-only eventLog (power state lives in building slots).
 */
export const CURRENT_SCHEMA_VERSION = 5;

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

/** WLD-81 v5: the world without its derived caches (`nav`, `powerGrid`, the map's caches), map compacted. */
export type SavedWorld = Omit<WorldState, 'nav' | 'map' | 'powerGrid'> & { readonly map: SavedMap };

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
   * WLD-20. seed = `seed >>> 0`, tick 0, not paused, speed = speedOptions[0], dirtyFlags all false with rooms + nav
   * computed, storageFreshness {}, nextEventSeq 1, eventLog [], powerGrid = computePowerGrid(map, build, power),
   * climate = { weather: { rain: null, anomaly: null }, roomTemps } with every indoor room at the tick-0 outdoor
   * temperature (TMP-26 inheritRoomTemperatures(rooms, {}, rooms, outdoor)).
   */
  createWorld(seed: number, config: SimConfig): WorldState;

  /**
   * WLD-10/11: exactly one tick (plus WLD-14 skipped ticks). Every simulated tick ends with the WLD-70 stage-6
   * selective rebuild, so the returned world has dirtyFlags all false whenever >= 1 tick was simulated. Stage 6 also
   * numbers the tick's events (WLD-18) and appends the non-excluded ones to eventLog (WLD-19); the returned `events`
   * carry their ids (all of them, excluded kinds included).
   *
   * W2-1 stage 2, in this order (`tick` = the tick being simulated):
   *   a. WLD-70 selective rebuild (also at stage 6): room -> computeRooms, then climate.roomTemps =
   *      inheritRoomTemperatures(old rooms, roomTemps, new rooms, outdoorTemperature(tick)) and one `roomFormed` per
   *      findFormedRooms (ascending id); nav -> buildNav; power -> powerGrid = computePowerGrid.
   *   b. `power` bucket due (WLD-17): runPowerHour({ map, grid: powerGrid, tick, hourOfDay: getGameTime(tick).hour,
   *      raining: isRaining(climate.weather, tick), ticksPerGameHour }) -> map.buildingsById + its events in order.
   *   c. `temp` bucket due: advanceWeatherHour(weather, tick, rng.storyteller) (+ weatherChanged); outdoor =
   *      outdoorTemperature(tick, new weather); roomTemps = runTemperatureHour with runningDeviceIds = heaters /
   *      coolers that are enabled, powered and not broken (ascending id); then runColonistTemperatureHour for every
   *      colonist whose life state is not 'dead' (colonistIds order, tile = getColonistTile) -> healthById + events.
   */
  stepWorld(world: WorldState, commands: readonly SimCommand[], config: SimConfig): StepResult;

  /**
   * WLD-17: true iff `tick mod ticksPerGameHour === hourlyOffsets[bucket]` (`tick` = the tick being simulated, an
   * integer >= 0). Every bucket is due exactly once per game hour and no two buckets share a tick.
   */
  isHourlyDue(tick: number, bucket: HourlyBucketId, config: HourlyConfig): boolean;

  /**
   * WLD-19: `[...log, ...kept]` (kept = `events` whose kind is not in EVENT_LOG_EXCLUDED_KINDS, order kept) pruned
   * for the stage-6 tick `tick`: keep only events with `tick - event.tick < maxAgeHours * ticksPerGameHour`, then only
   * the last `maxEntries`. Returns `log` itself when nothing is kept and nothing is pruned. Pure.
   */
  appendEventLog(log: readonly SimEvent[], events: readonly SimEvent[], tick: number, config: WorldConfig): readonly SimEvent[];

  /**
   * WLD-94: puts `amount` (integer >= 1) of `itemKind` into the shelter storage: `storage[itemKind] += amount`; for a
   * perishable kind `storageFreshness[itemKind]` becomes the count-weighted average of the stored and the deposited
   * freshness (the deposit alone when nothing was stored). The shelter has no stack limit. Pure.
   */
  depositToStorage(
    world: WorldState,
    itemKind: ItemKindId,
    amount: number,
    freshness: number | null,
    config: SimConfig,
  ): WorldState;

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

  /** WLD-70/73 nav cache (TypedArrays) for the current map (ignores dirtyFlags). */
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
   * WLD-81 / WLD-85. `{ schemaVersion: 5, world }` where `world` is the input minus `nav`, `powerGrid`, `map.roomIdByTile`,
   * `map.rooms` and `map.buildingIdByTile`, with `map.terrain` / `map.objects` as `encodeRle(...)` and each
   * `map.structures[layer]` (wire included) as a sparse record (non-null cells only, keys ascending). Every other
   * field and value is unchanged (`seed`, dirtyFlags, buildingsById, zonesById, eventLog included). Pure.
   */
  serializeWorld(world: WorldState): SaveFile;

  /**
   * WLD-82. Validates the envelope and migrates older versions to the current one, one N -> N+1 step at a
   * time (each step's result has schemaVersion N+1):
   * - v1 -> v2 deletes `world.nav`, `world.map.roomIdByTile` and `world.map.rooms`, and when
   *   `world.map.ruinClusterByTile` is not a plain object (week-1 saves) backfills it: the `ruin` tiles of
   *   `map.objects` grouped into 8-connected components, ids 0, 1, 2, ... in ascending order of each
   *   component's smallest tile index (an existing plain-object `ruinClusterByTile` is kept as is).
   * - v2 -> v3 encodes `map.terrain` / `map.objects` with encodeRle and each of the three week-1 structure layers
   *   (`building`, `floor`, `roof` — v2 has no `wire`) as a sparse record, and backfills `world.seed` through fillSaveDefaults when it is missing: the original world seed is
   *   recovered exactly from the never-consumed `combat` stream (WLD-03 k = 1, unused in v1 / v2):
   *   seed = (rng.combat.s ^ imul(2, 0x9E3779B9)) >>> 0.
   * - v3 -> v4 (WLD-85) requires `world.map`, `map.structures`, `map.blueprints`, `world.items` and `world.carryById`
   *   to be plain objects (else invalidSave) and then: `map.dirtyFlags` = `{ nav: g, room: g, power: g }` with
   *   g = (`map.gridDirty === true`) when absent, `map.gridDirty` deleted; `map.structures.wire` = {} when absent;
   *   map defaults buildingsById {}, nextBuildingSeq 1, zonesById {}, nextZoneSeq 1; every blueprint gets rotation 0
   *   when absent; every ground item and every non-null carried stack without `itemKind` gets `itemKind` = its old
   *   `resource` (which is deleted) and freshness null when absent; world defaults storageFreshness {},
   *   nextEventSeq 1, eventLog []. Every fill goes through fillSaveDefaults (existing values kept).
   * - v4 -> v5 (WLD-85, W2-1): `world.climate` defaults to `{ weather: { rain: null, anomaly: null }, roomTemps: {} }`
   *   through fillSaveDefaults; `world.eventLog` (absent -> []) must be an array (else invalidSave) and loses every
   *   entry whose `kind` is in EVENT_LOG_EXCLUDED_KINDS (order kept). Power state needs no step (missing building
   *   slots read as PowerSlots defaults).
   * After the chain (WLD-84): `world.seed` must be an integer in [0, 2^32), `world.rng` must be a plain object, and
   * every RNG_STREAM_IDS stream missing from `world.rng` is filled through fillSaveDefaults with
   * `createRngStreams(world.seed)[id]` (a fresh, never-consumed stream).
   * Throws Error('unsupportedSchemaVersion') for a future version and Error('invalidSave') for a bad envelope, a
   * `world` / `world.map` that is not a plain object, a v1 backfill or v2 -> v3 encoding whose `map.width` /
   * `map.height` are not integers >= 1 or whose layer arrays (terrain, objects, structures.building / floor / roof)
   * are not arrays of length width * height, a seed backfill without an integer `rng.combat.s` in [0, 2^32), an
   * invalid seed or a `world.rng` that is not a plain object after the chain, or (after the chain) a `world.climate`,
   * `climate.weather` or `climate.roomTemps` that is not a plain object.
   */
  migrateSave(raw: unknown): SaveFile;

  /**
   * WLD-82/83/85: `migrateSave(raw).world` decoded back to a WorldState: `terrain` / `objects` via decodeRle,
   * structure layers expanded to `width * height` arrays (null where absent; Error('invalidSave') when
   * `structures` or one of its four layers is not a plain object, or for a key that is not the decimal string of
   * a tile index in [0, width * height)), `buildingsById` / `zonesById` must be plain objects (else invalidSave),
   * then the derived caches rebuilt from that map: `buildingIdByTile = computeBuildingIdByTile(map, config.build)`
   * (its invalidSave propagates), `{ ...map, ...computeRooms(map, config.map, config.build) }` (dirtyFlags kept as
   * saved), `nav = buildNav(map, config)` and `powerGrid = computePowerGrid(map, config.build, config.power)`. Throws
   * the same errors as `migrateSave` and `decodeRle`.
   */
  deserializeSave(raw: unknown, config: SimConfig): WorldState;
}