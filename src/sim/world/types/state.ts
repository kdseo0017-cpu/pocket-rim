import type { ColonistProfile, SchedulePresetId, SkillId, SkillTalents, SkillXp } from '../../ai/types';
import type { Bill, CropState } from '../../food/types';
import type { HealthState } from '../../health/types';
import type { ItemKindId } from '../../items/types';
import type { MapState, ResourceId } from '../../map/types';
import type { MoodState } from '../../mood/types';
import type { NeedsState } from '../../needs/types';
import type { FoodPolicy, RationOverrideState } from '../../orders/types';
import type { PathGrid } from '../../pathfinding/types';
import type { PowerGrid } from '../../power/types';
import type { ResearchState } from '../../research/types';
import type { RngStreams } from '../../rng/types';
import type { ClimateState } from '../../temp/types';
import type {
  CarriedStack,
  ColonistId,
  GroundItem,
  ItemId,
  LifeState,
  MovementState,
  Skills,
  TargetKey,
  Vec2,
  WorkPriorities,
} from './entities';
import type { SimEvent } from './events';
import type { Job } from './jobs';

/**
 * Movement graph cache rebuilt only when map.dirtyFlags.nav (WLD-70). Derived, never saved; TypedArrays (WLD-73):
 * passable 1 / 0, moveCost = 1 / tileSpeed as float32, regionByTile = PTH-06 labels (-1 = impassable).
 * Never mutated in place (a rebuild makes new arrays).
 */
export interface NavCache extends PathGrid {
  readonly passable: Readonly<Uint8Array>;
  readonly moveCost: Readonly<Float32Array>;
  readonly regionByTile: Readonly<Int32Array>;
  /**
   * W2-4.5 (PTH-03 cache): `min(moveCost[i] for passable[i] === 1)`, computed once per rebuild by `buildNav` (never
   * per search). Optional in the type only so phase 1 compiles; every NavCache built by `buildNav` carries it.
   * Derived like the arrays — never saved.
   */
  readonly minMoveCost?: number;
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
   * Non-perishable kinds never appear. W2-2: spoils hourly in the food bucket (FOOD-41 'shelter' exposure).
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
  /** NDS-01 (W2-2) needs per colonist (every colonist in colonistIds has one). Saved. */
  readonly needsById: Readonly<Record<ColonistId, NeedsState>>;
  /**
   * NDS-20 (W2-2) personal food policies. Sparse: a colonist without an entry uses config.needs.defaultPolicy
   * (setFoodPolicy always writes an entry). Read through getEffectiveFoodPolicy with `rationOverride` (ORD-51).
   */
  readonly foodPolicyById: Readonly<Record<ColonistId, FoodPolicy>>;
  /** ORD-50~52 (W2-2) colony-wide ration override. `{ mode: 'none' }` at start. Saved. */
  readonly rationOverride: RationOverrideState;
  /** FOOD-10 (W2-2) planted crops by growing tile (`String(tile)`). Saved. */
  readonly cropsByTile: Readonly<Record<string, CropState>>;
  /**
   * FOOD-20 (W2-2) wild berry bushes that were foraged: `String(tile)` -> the tick from which the bush can be foraged
   * again. Entries whose tick has passed are removed by the food bucket. Saved.
   */
  readonly berryRegrowByTile: Readonly<Record<string, number>>;
  /** FOOD-32 (W2-2) ordered bill list per stove (`String(buildingId)`; missing = no bills). Saved. */
  readonly billsByBuildingId: Readonly<Record<string, readonly Bill[]>>;
  /** FOOD-32 id of the next bill (starts at 1). */
  readonly nextBillSeq: number;
  /**
   * WLD-105 (W2-2, OQ-126 보완 ②) stockpile -> stockpile haul cooldowns: the tick of the last such assignment (null =
   * never) and the last one per item kind. Saved.
   */
  readonly stockpileHaul: {
    readonly lastTick: number | null;
    readonly lastTickByKind: Readonly<Partial<Record<ItemKindId, number>>>;
  };
  /**
   * AI-02 (W2-3) schedule preset per colonist. Sparse: a colonist without an entry uses config.ai.defaultPreset
   * ('standard'); setSchedulePreset always writes an entry. Saved (v7).
   */
  readonly schedulePresetById: Readonly<Record<ColonistId, SchedulePresetId>>;
  /** AI-30 (W2-3) talent of every skill (every colonist in colonistIds has one; spawn default all 'none'). Saved (v7). */
  readonly skillTalentsById: Readonly<Record<ColonistId, SkillTalents>>;
  /**
   * AI-33 (W2-3) XP inside the current level of every skill (at the talent cap: the cap buffer). Every colonist has one
   * (spawn: all 0). Saved (v7).
   */
  readonly skillXpById: Readonly<Record<ColonistId, SkillXp>>;
  /**
   * AI-31/32 (W2-3) occupation bucket / name key / age / flaw slot; null = no generation info (old saves, spawned without
   * a profile). Every colonist has an entry. Saved (v7).
   */
  readonly profileById: Readonly<Record<ColonistId, ColonistProfile | null>>;
  /**
   * AI-33/34 (W2-3) skills whose work stage progressed >= 1 tick since the last needsMood bucket (SKILL_IDS order, no
   * duplicates): exempt from that bucket's decay, emptied by every needsMood bucket. Every colonist has one. Saved (v7).
   */
  readonly workedSkillsById: Readonly<Record<ColonistId, readonly SkillId[]>>;
  /**
   * RES-10 (W2-4) colony-wide research: completed nodes (completion order), sparse RP per node, the active node.
   * createWorld / v8 -> v9 start from createResearchState(). Saved (v9).
   */
  readonly research: ResearchState;
  /**
   * MOOD-01 (W2-4) mood per colonist (every colonist in colonistIds has one: spawnColonist adds createMoodState(),
   * removeColonist deletes it — WLD-21/116). Factors / target / band are derived, never saved. Saved (v9).
   */
  readonly moodById: Readonly<Record<ColonistId, MoodState>>;
}
