import type { CaravanState, RecruitmentState, RelayState } from './act1';
import type { ActivityPolicy, ColonistProfile, SkillTalents, SkillXp } from '../../ai/types';
import type {
  AmmoKindId,
  ArmorId,
  CombatGrid,
  EnemyAiState,
  EnemyKindId,
  EnemyPressureState,
  ReinforceField,
  SmokeArea,
  SpellCooldowns,
  SupportCooldowns,
  WaveMoraleState,
  WeaponId,
} from '../../combat/types';
import type { CropState, MealTargets } from '../../food/types';
import type { HealthState } from '../../health/types';
import type { ItemKindId } from '../../items/types';
import type { MapState, ResourceId } from '../../map/types';
import type { MoodState } from '../../mood/types';
import type { NeedsState } from '../../needs/types';
import type { BattleFormationState, FoodPolicy, ShelterState } from '../../orders/types';
import type { FlowField, PathGrid, RegionGraph, TileIndex } from '../../pathfinding/types';
import type { PowerGrid } from '../../power/types';
import type { ResearchState } from '../../research/types';
import type { RngStreams } from '../../rng/types';
import type { StorytellerState } from '../../storyteller/types';
import type { ClimateState, HvacCoverageCache, TileBufferState } from '../../temp/types';
import type {
  CarriedStack,
  ColonistId,
  CombatOutfit,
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
 * passable 1 / 0, moveCost = 1 / tileSpeed as float32, regionByTile = PTH-10 labels (-1 = impassable).
 * Never mutated in place (a rebuild makes new arrays). PR-R PTH-12: this is the COLONIST grid (MAP-74 colonist 'open'
 * = MAP-30). PR-S S2 WLD-73: `exitBlocked` = computeColonistExitBlocked(map) (MAP-80 — no climbing a rampart through
 * its outward face); optional in the type only like minMoveCost — every NavCache built by `buildNav` carries it.
 */
export interface NavCache extends PathGrid {
  readonly passable: Readonly<Uint8Array>;
  readonly moveCost: Readonly<Float32Array>;
  /**
   * PR-R PTH-10 / WLD-153: strongly connected regions — same label = "can go there AND come back". Every "same region"
   * check of the world keeps its code; only the move order uses one-way reachability (regionGraph, WLD-52).
   */
  readonly regionByTile: Readonly<Int32Array>;
  /** PR-R PTH-11 / WLD-73: computeRegionGraph(nav, regionByTile) — one-way reachability between regions (WLD-52). */
  readonly regionGraph: RegionGraph;
  /**
   * W2-4.5 (PTH-03 cache): `min(moveCost[i] for passable[i] === 1)`, computed once per rebuild by `buildNav` (never
   * per search). Optional in the type only so phase 1 compiles; every NavCache built by `buildNav` carries it.
   * Derived like the arrays — never saved.
   */
  readonly minMoveCost?: number;
  /** PR-S S2 MAP-80 / PTH-09 colonist one-way bits (derived, never saved). */
  readonly exitBlocked?: Readonly<Uint8Array>;
}

// ---------------------------------------------------------------------------
// PR-W3-2A combat world state (WLD-130, save v11)
// ---------------------------------------------------------------------------

/** WLD-130 the raid in progress (one at a time). */
export interface ActiveRaid {
  readonly raidId: number;
  readonly startedAtTick: number;
  readonly morale: WaveMoraleState;
  /** CMB-34 auto mop-up fired (stays true until the raid ends). */
  readonly mopUpTriggered: boolean;
}

/** WLD-130 enemy id = "e" + nextEnemySeq (from 1, never reused). */
export type EnemyId = string;

/** WLD-130 one enemy on the map (id ascending in WorldCombatState.enemies). */
export interface WorldEnemy {
  readonly id: EnemyId;
  readonly kind: EnemyKindId;
  readonly raidId: number;
  readonly tile: TileIndex;
  /** Full health of the roster healthScale config at spawn (CMB-71 rule). */
  readonly health: HealthState;
  readonly aiState: EnemyAiState;
  readonly pressure: EnemyPressureState;
  /** CMB-36 remaining pressure-advance path, next tile first. */
  readonly advancePath: readonly TileIndex[];
  /** Fraction (0..1) of the way to the next tile (WLD-30 movement rule). */
  readonly moveProgress: number;
  readonly nextShotTick: number;
  readonly disruptedUntilTick: number;
  /** 개편 R6 CMB-80~84: stun until this tick (0 / missing = not stunned). */
  readonly stunnedUntilTick?: number;
  /** 개편 R6 CMB-80~84: movement slow until this tick (0 / missing = not slowed). */
  readonly slowedUntilTick?: number;
}

/** WLD-130 per-colonist combat state (every colonist in colonistIds has one). */
export interface ColonistCombatState {
  readonly weapon: WeaponId;
  readonly armor: readonly ArmorId[];
  /** WLD-134 outfit to change into at a locker; null = none. */
  readonly combatOutfit: CombatOutfit | null;
  /** CMB-53 personal smoke carried (<= combatWorld.smokeSlotCapacity). */
  readonly smokeCharges: number;
  /** AST-22 PRD consecutive misses `m`. */
  readonly prdStreak: number;
  readonly nextShotTick: number;
  // 개편 R5: `gearSwapTicksLeft` is deleted — the locker stay lives in the gearSwap job (WLD-203).
}

/** 개편 R5 WLD-202 a pending power-panel lever request (`combat.powerLever`). */
export interface PowerLeverRequest {
  /** combatPowerMode after the lever is pulled. Never equal to the current combatPowerMode (such a request is dropped). */
  readonly target: boolean;
  /** muster = a muster / individual draft asked for combat power; dismiss = the auto restore; manual = the panel tapped. */
  readonly source: 'muster' | 'dismiss' | 'manual';
  /** The colonist running to the lever (its operateLever job), or null while nobody is chosen. */
  readonly operatorId: ColonistId | null;
}
export const POWER_LEVER_SOURCES: readonly PowerLeverRequest['source'][] = ['muster', 'dismiss', 'manual'];

/** WLD-130 combat block of the world (saved). */
export interface WorldCombatState {
  readonly raid: ActiveRaid | null;
  readonly enemies: readonly WorldEnemy[];
  readonly nextEnemySeq: number;
  /** Expired areas are removed at the end of stage 5. */
  readonly smokeAreas: readonly SmokeArea[];
  /** CMB-51 first tick each pulse kind is ready again. */
  readonly supportReadyAtTick: SupportCooldowns;
  /** CMB-44 sparse: tile index string -> last tick a player structure / building on it was hit. */
  readonly lastHitTickByTile: Readonly<Record<string, number>>;
  /** CMB-25 shared colonist ammo kind ('standard' by default). */
  readonly ammoKind: AmmoKindId;
  /**
   * WLD-135 / CMB-27 (PR-W3-3B) shared stock of the stocked ammo kinds (`combatConfig.ammo[kind].stocked`), in rounds.
   * Optional and sparse: a missing field or key reads as 0 (`readAmmoStock`) — Save v11 files written before PR-W3-3B
   * have no field and load unchanged (no schema / version change, no migration). Unstocked kinds are unlimited and
   * never stored here. createWorld leaves it out; the WLD-140 preset fills it.
   */
  readonly ammoStock?: Readonly<Partial<Record<AmmoKindId, number>>>;
  // PR-R WLD-133: `gate` 🗑 (CMB-60·61 abolished; deleted by the v11 -> v12 migration, WLD-97).
  readonly colonistById: Readonly<Record<ColonistId, ColonistCombatState>>;
  /**
   * 개편 R5 PWR-70 「전투 전력 전환」: true = the panel lever is in the combat position (room lights off, priority-4
   * consumers stopped, lockers at combat priority 0). Changed only when an operateLever job finishes (WLD-202).
   * createWorld false. Saved.
   */
  readonly combatPowerMode: boolean;
  /** 개편 R5 WLD-202 the pending lever request, or null. createWorld null. Saved. */
  readonly powerLever: PowerLeverRequest | null;
  /**
   * 개편 R5 WLD-201 / 203 / 205: true = the colonist wears its locker combat gear (set when a gear swap finishes, cleared
   * by a return / auto release). Exactly one key per colonist in colonistIds. createWorld all false. Saved.
   */
  readonly gearedById: Readonly<Record<ColonistId, boolean>>;
  /** 개편 R6 CMB-80~86 spell cooldowns (one key per SpellKind). createWorld all 0. Saved. */
  readonly spellReadyAtTick: SpellCooldowns;
  /** 개편 R6 CMB-86 active emergency-reinforce force fields. createWorld []. Saved. */
  readonly reinforceFields: readonly ReinforceField[];
  /** 개편 R6 CMB-90~92 [엄폐] toggle per colonist (one key per colonist). createWorld all false. Saved. */
  readonly coveredById: Readonly<Record<ColonistId, boolean>>;
  /** 개편 R6 CMB-93~95 active self-tend (지혈) per colonist (sparse; missing = not tending). Saved. */
  readonly selfTendById: Readonly<Partial<Record<ColonistId, SelfTendState>>>;
}

/** 개편 R6 CMB-93~95 one colonist's active self-tend (지혈) action. */
export interface SelfTendState {
  readonly startedAtTick: number;
  readonly completeAtTick: number;
  /** true = the colonist was in [엄폐] when self-tend started (cover kept on completion). */
  readonly postureCovered: boolean;
}

/**
 * WLD-130 / WLD-132 derived combat navigation (never saved; built while a raid is active, rebuilt on dirtyFlags.nav).
 * PR-R: `breachRequired` / `breachFlow` 🗑 — both flow fields run over the CMB-46 enemy path grid
 * (buildEnemyPathGrid(grid, world.nav.moveCost, config.combat)).
 */
export interface CombatNavCache {
  readonly grid: CombatGrid;
  /** WLD-131 spawn tiles (also the exit goals). */
  readonly spawnTiles: readonly TileIndex[];
  /**
   * PR-R WLD-132 / WLD-133: the 4-neighbours of the shelter hatch that are passable on the enemy grid (MAP-74 enemy
   * 'open' or 'breakable'), ascending — never empty just because walls surround the hatch. (The gate is gone.)
   */
  readonly goalTiles: readonly TileIndex[];
  /** Enemy path grid flow field toward goalTiles (approach / assault). */
  readonly approachFlow: FlowField;
  /**
   * Enemy path grid flow field toward spawnTiles (retreat). 개편 R8 WRP-42: null until the first retreat of this nav
   * (built on demand by `ensureExitFlow` in the enemy phase and kept until the nav is dropped) — a structure-destroyed
   * tick no longer pays for a retreat field nobody uses.
   */
  readonly exitFlow: FlowField | null;
  /**
   * 개편 R8 CMB-37 hunt: the last flow field toward the able, visible colonist tiles (`goals`, ascending unique, built at
   * `tick`) — reused while the goal set is unchanged or for one realtime step (`world.realtime.ticksPerStep`) after it
   * was built (moving colonists change the set every tick), then rebuilt; null until the first hunt of this nav.
   * Derived (never saved), dropped with the nav.
   */
  readonly huntFlow: { readonly goals: readonly TileIndex[]; readonly field: FlowField; readonly tick: number } | null;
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
  /** TMP-52 saved weather, including pending forecasts. */
  readonly climate: ClimateState;
  readonly thermalBuffer: TileBufferState;
  readonly hvacCoverage: HvacCoverageCache;
  readonly functionalRooms: import('../../map/types').FunctionalRoomCache;
  readonly roomLights: import('../../power/types').RoomLightCache;
  /** NDS-01 (W2-2) needs per colonist (every colonist in colonistIds has one). Saved. */
  readonly needsById: Readonly<Record<ColonistId, NeedsState>>;
  /**
   * NDS-20 (W2-2) personal food policies. Sparse: a colonist without an entry uses config.needs.defaultPolicy
   * (setFoodPolicy always writes an entry). Overhaul R0 ORD-60: no ration override — this is the effective policy.
   */
  readonly foodPolicyById: Readonly<Record<ColonistId, FoodPolicy>>;
  readonly activityPolicyById: Readonly<Record<ColonistId, ActivityPolicy>>;
  /** FOOD-10 (W2-2) planted crops by growing tile (`String(tile)`). Saved. */
  readonly cropsByTile: Readonly<Record<string, CropState>>;
  /**
   * FOOD-20 (W2-2) wild berry bushes that were foraged: `String(tile)` -> the tick from which the bush can be foraged
   * again. Entries whose tick has passed are removed by the food bucket. Saved.
   */
  readonly berryRegrowByTile: Readonly<Record<string, number>>;
  /**
   * Overhaul R3 FOOD-56 colony-wide 4-row meal target (integers 0..food.cooking.maxTarget). createWorld writes
   * food.cooking.defaultTargets. The in-progress count is derived from the cook jobs (`inProgressCookCount`), never
   * saved. Saved (WLD-195).
   */
  readonly mealTargets: MealTargets;
  /**
   * Overhaul R3 WLD-191 logistics cooldown (pre-R0 G5 kept): tick of the last assignment of a move whose srcRank >= 1,
   * overall and per item kind (null / missing = never). Saved (WLD-195).
   */
  readonly logisticsCooldown: LogisticsCooldownState;
  /**
   * Overhaul R3 WLD-193 freezer cold-hold gauge (0..1 Float32, same shape as thermalBuffer): only freezer-rack tiles
   * hold a value; > 0 => stacks on the tile do not spoil (FOOD-53). Saved as sparse raw Float32 values (WLD-195).
   */
  readonly coolingBuffer: TileBufferState;
  /**
   * Overhaul R3 PWR-60 last dispatch result of every `tilePower` tile (`String(tile)`); a tilePower tile without an
   * entry = not powered. Shed => restartTick = tick + restartCooldownHours × tph (no restart before). Saved (WLD-195).
   */
  readonly tileModulePower: import('../../power/types').TileModulePowerCache;
  /** Overhaul R3 WLD-190 derived shelf index (rebuilt on building-layer changes and on load). Never saved. */
  readonly shelfIndex: import('./api').ShelfIndexCache;
  /**
   * AI-02 (W2-3) schedule preset per colonist. Sparse: a colonist without an entry uses config.ai.defaultPreset
   * ('standard'); setSchedulePreset always writes an entry. Saved (v7).
   */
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
  /** R4-05: one last-use tick per skill, retained for morale. */
  readonly workedSkillsById: Readonly<Record<ColonistId, import('../../ai/types').RecentSkills>>;
  readonly moraleEvents: Omit<import('../../mood/types').MoraleEvents, 'downedAllies'>;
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
  /** STY-01 (PR-W3-2A) storyteller state (createStorytellerState). Saved (v11). */
  readonly storyteller: StorytellerState;
  /** ORD-30~38 (PR-W3-2A) battle formation (createBattleFormationState). Saved (v11). */
  readonly battleFormation: BattleFormationState;
  /** ORD-40~48 (PR-W3-2A) shelter-in-place order (createShelterState). Saved (v11). */
  readonly shelter: ShelterState;
  /** ORD-49 (PR-W3-2A) the active shelter order was switched on by a muster. Saved (v11). */
  readonly shelterLinkedToMuster: boolean;
  /** WLD-130 (PR-W3-2A) combat block. Saved (v11). */
  readonly combat: WorldCombatState;
  /** 개편 R7 WLD-240 act-1 relay (saved). */
  readonly relay: RelayState;
  /** 개편 R7 WLD-250 recruitment (saved). */
  readonly recruitment: RecruitmentState;
  /** 개편 R7 WLD-260 caravan (saved). */
  readonly caravan: CaravanState;
  /** 개편 R7 WLD-260 caravan credits, integer >= 0 (saved). */
  readonly credits: number;
  /** WLD-130 (PR-W3-2A) derived combat navigation; absent / null outside raids and after a load. Never saved. */
  readonly combatNav?: CombatNavCache | null;
  /**
   * 개편 R6 WLD-230 (review B-6, ARCH-09) derived fortification cache: built on create / load and rebuilt in stage 2a
   * on dirtyFlags.power / safeZone. Absent in hand-built test worlds (readers fall back to computing). Never saved.
   */
  readonly fortCache?: FortDerivedCache | null;
}

/** 개편 R6 WLD-230 derived fortification cache (PWR-80 platforms + ORD-80 citadel flags). Never saved. */
export interface FortDerivedCache {
  /** PWR-80 powered fortification tiles (completed rampart / gate on a battery net), ascending. */
  readonly poweredTiles: readonly TileIndex[];
  /** PWR-80 powered rampart tiles only (no gates), ascending — the rampartPulse origins (review B-3). */
  readonly poweredRampartTiles: readonly TileIndex[];
  /** ORD-80 `sealed`. */
  readonly citadelSealed: boolean;
  /** ORD-80 `sealedWithoutGate` (the ORD-82 chip). */
  readonly citadelSealedWithoutGate: boolean;
}

/** Overhaul R3 WLD-191 logistics cooldown (saved). */
export interface LogisticsCooldownState {
  /** Tick of the last srcRank >= 1 assignment, null = never. */
  readonly lastTick: number | null;
  /** Same, per item kind (missing = never). */
  readonly lastTickByKind: Readonly<Partial<Record<ItemKindId, number>>>;
}
