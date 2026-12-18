/**
 * Storyteller contract (PR-W3-2A, act-1 track B raids). SSOT: `docs/spec/storyteller.md` (STY-01~50).
 *
 * Pure functions over minimal inputs (ARCH-02): the storyteller never sees the world. It imports only the types of
 * map / combat / rng and the rng entry point (ARCH-01, src/arch.test.ts STY rule). Inputs are never mutated (ARCH-03),
 * every number comes from `StorytellerConfig` (src/data/storytellerConfig.ts) and the only randomness is the injected
 * `storyteller` stream (ARCH-05, draw order = storyteller.md §7). State is flat JSON (ARCH-13, save v11 WLD-96).
 */

import type { CombatConfig, EnemyKindId, EnemyLine } from '../combat/types';
import type { BuildConfig, MapState, ResourceId } from '../map/types';
import type { RngState } from '../rng/types';

// ---------------------------------------------------------------------------
// State (STY-01, saved)
// ---------------------------------------------------------------------------

/** 개편 R7 STY-73 the four raid directions (fixed order — nextInt index). */
export type RaidDirection = 'north' | 'east' | 'south' | 'west';
export const RAID_DIRECTIONS: readonly RaidDirection[] = ['north', 'east', 'south', 'west'];

/** STY-12 / STY-20 / STY-40~42: one composed raid. */
export interface PlannedRaid {
  /** = raidsLaunched + 1 at compose time. */
  readonly raidId: number;
  readonly arrivalTick: number;
  /** STY-20 shelter detector warning tick (always issued). */
  readonly detectorWarningTick: number;
  /**
   * 개편 R7 STY-72: the 24h warning start tick = max(composeTick, arrivalTick − signLeadHours × ticksPerGameHour). The
   * name is kept from STY-20, the meaning changed: issued with or without a radar (source 'sign' / 'radar' — WLD-249).
   */
  readonly radarWarningTick: number;
  /** Wave order (STY-41 greedy order, STY-42 commander swap applied). */
  readonly enemyKinds: readonly EnemyKindId[];
  /** STY-32 budget in eHP; null for the first raid (STY-40). */
  readonly budget: number | null;
  /** 개편 R7 STY-73 one or two distinct directions (primary first), drawn at compose time. */
  readonly directions: readonly RaidDirection[];
  /** 개편 R7 STY-76 relay wave number (1-based); null for a regular raid. */
  readonly relayWave: number | null;
}

export interface StorytellerState {
  /** Next raid arrival tick while only the time is known; null otherwise. */
  readonly nextRaidTick: number | null;
  /** The composed next raid; null otherwise. */
  readonly plannedRaid: PlannedRaid | null;
  /** Raids that arrived so far (= next raid id − 1). */
  readonly raidsLaunched: number;
  /** Tick the last raid ended; null before the first end. */
  readonly lastRaidEndedTick: number | null;
  /** STY-31 hourly power supply samples, oldest first, at most budget.powerWindowHours. */
  readonly supplySamples: readonly number[];
  /**
   * 개편 R5 STY-60 the first storyteller bucket tick at which `hasCompletedCombatLocker` was true; null before. Once set it
   * never returns to null (lockers are never destroyed — MAP-126). createStorytellerState: null.
   */
  readonly lockerReadyTick: number | null;
  /** 개편 R5 STY-61 the first-raid window drawn once (one nextFloat) on the first bucket of fromDay; null before. */
  readonly firstRaidWindow: FirstRaidWindow | null;
  /** 개편 R7 STY-76 relay waves composed so far (createStorytellerState: 0). */
  readonly relayWavesComposed: number;
  /** 개편 R7 STY-78 the act-1 completion rest was applied (createStorytellerState: false). */
  readonly relayCompletionHandled: boolean;
}

/** 개편 R7 STY-79 one relay wave composition. */
export interface RelayWaveSpec {
  /** [T] STY-32 budget × this. */
  readonly budgetMultiplier: number;
  /** [T] siege line share (0..1); the other lines keep their ratios × (1 − siegeShare). */
  readonly siegeShare: number;
  /** [T] 1 or 2 raid directions (STY-73). */
  readonly directionCount: 1 | 2;
}

/** 개편 R7 STY-74 what the player may see of the planned raid. */
export type RaidIntel =
  | { readonly level: 'sign'; readonly directions: readonly RaidDirection[] }
  | {
      readonly level: 'scan';
      readonly directions: readonly RaidDirection[];
      readonly arrivalTick: number;
      readonly enemyKinds: readonly EnemyKindId[];
    };

/** 개편 R7 STY-76 the flat relay input (computed by the world from WorldState.relay — WLD-245). */
export interface StorytellerRelayInput {
  readonly activatedTick: number | null;
  readonly completedTick: number | null;
}

/** 개편 R5 STY-61 the two candidate first-raid ticks (integers, naturalTick <= deadlineTick). */
export interface FirstRaidWindow {
  /** The R5-before STY-10 time: t + floor(f × (end(toDay) − t)), end = max(end of toDay, t + one game day). */
  readonly naturalTick: number;
  /**
   * max(naturalTick, start of lockerGate.forcedFromDay + floor(f × (forcedToDay − forcedFromDay + 1) × ticksPerGameDay))
   * — the 4~5일차 forced raid when no locker is built (same f as naturalTick).
   */
  readonly deadlineTick: number;
}

// ---------------------------------------------------------------------------
// Config (src/data/storytellerConfig.ts)
// ---------------------------------------------------------------------------

export interface IntRange {
  readonly min: number;
  readonly max: number;
}

/** STY-41 line order for ties (shooter → assault → support → 개편 R7 siege). */
export const ENEMY_LINE_ORDER: readonly EnemyLine[] = ['shooter', 'assault', 'support', 'siege'];

export interface StorytellerConfig {
  readonly raids: {
    /** [F true] STY-02; the 1st-layer bench runs with false (BNC-04). */
    readonly enabled: boolean;
  };
  readonly firstRaid: {
    /** [F 2] first calendar day the first raid may be scheduled on (STY-10). */
    readonly fromDay: number;
    /** [F 3] the first raid arrives before this day ends (STY-10). */
    readonly toDay: number;
    /** [F 1~2] vagrant count, integer uniform (STY-40). */
    readonly count: IntRange;
    /** STY-40 'vagrantRaider'. */
    readonly kind: EnemyKindId;
  };
  /** 개편 R5 STY-60~63 first raid ↔ T1 combat locker gate (SSOT Q10-2). */
  readonly lockerGate: {
    /** [F 12] game hours after lockerReadyTick before the first raid may arrive (STY-62). */
    readonly graceHours: number;
    /** [F 4] first calendar day of the forced first raid without a locker (STY-61). */
    readonly forcedFromDay: number;
    /** [F 5] last calendar day of the forced first raid (it arrives before this day ends). */
    readonly forcedToDay: number;
    /** [F 2] first calendar day the "no locker" warning chip shows (STY-63). */
    readonly warnFromDay: number;
  };
  readonly trackB: {
    /** [F 4.5] act-1 mean time between raids (game days, STY-11 / 개편 R7 STY-70). */
    readonly mtbDays: number;
    /** [F 3] act-1 minimum rest (game days, STY-11 / STY-70). */
    readonly minRestDays: number;
  };
  readonly compose: {
    /** [F 24] compose this many game hours before arrival (STY-12 / 개편 R7 STY-71); >= warnings.signLeadHours. */
    readonly leadHours: number;
  };
  readonly warnings: {
    /** [R 30~60] real seconds at 1x before arrival, real uniform (STY-20 detector). */
    readonly detectorLeadRealSeconds: IntRange;
    /** 개편 R7 STY-72 [F 24] the sign / scan warning starts this many game hours before arrival (fixed, no draw). */
    readonly signLeadHours: number;
  };
  /** 개편 R7 STY-76~79 the act-1 relay (oldWorldRelay) timeline and waves (SSOT Q10-1). */
  readonly relay: {
    /** [F 60] powered game hours to 100 % (WLD-243). */
    readonly progressHours: number;
    /** [F 12, 36, 60] arrival hours of waves 1~3 after activation. */
    readonly waveHours: readonly number[];
    /** [F 24] hours between the extra waves after the last waveHours entry (4th, 5th …). */
    readonly extraIntervalHours: number;
    /** [F 4] guaranteed rest after the act-1 completion (STY-78). */
    readonly restDays: number;
    /** [T] waves 1~3 (index n − 1). */
    readonly waves: readonly RelayWaveSpec[];
    /** [T] every wave after waves.length. */
    readonly extraWave: RelayWaveSpec;
  };
  readonly budget: {
    /** [T 150] eHP. */
    readonly base: number;
    /** [T 40] eHP per living colonist. */
    readonly perColonist: number;
    /** [T 8] eHP per calendar day. */
    readonly perDay: number;
    /** [T 0.08] eHP per base-asset point. */
    readonly perAssetValue: number;
    /** [T 3] eHP per average ⚡ supply. */
    readonly perAvgSupply: number;
    /** [T 0.12 (0.10~0.15)] budget × (1 + v), v uniform in [−variance, +variance). */
    readonly variance: number;
    /** [F 72] game hours of supply samples kept (STY-31). */
    readonly powerWindowHours: number;
    /** [T] asset points per unit of build cost (STY-30). */
    readonly assetValuePerResource: Readonly<Record<ResourceId, number>>;
  };
  readonly composition: {
    /** [T 1] unit cost = baseEhp × this (STY-41). */
    readonly unitCostPerEhp: number;
    /** [T 0.60 / 0.25 / 0.15] line shares (sum 1). */
    readonly lineShares: Readonly<Record<EnemyLine, number>>;
    /** Line → the enemy kind added for it (ARCH-18). */
    readonly lineKinds: Readonly<Record<EnemyLine, EnemyKindId>>;
    /** [F 1] a raid always has at least this many members. */
    readonly minUnits: number;
    /** [F 24] cap (개편 R7 STY-75). */
    readonly maxUnits: number;
    readonly commander: {
      /** [T 3] the commander roll happens only for waves at least this large (STY-42). */
      readonly minWaveSize: number;
      /** [T 0.35] chance a qualifying wave gets one commander. */
      readonly waveChance: number;
      /** 'raiderCommander'. */
      readonly kind: EnemyKindId;
    };
  };
}

/** The calendar fields the storyteller needs (structurally a subset of the world's WorldConfig, WLD-16). */
export interface StorytellerCalendar {
  readonly ticksPerGameHour: number;
  readonly hoursPerGameDay: number;
  readonly startHour: number;
  readonly ticksPerRealSecond1x: number;
}

export interface StorytellerDeps {
  readonly config: StorytellerConfig;
  readonly combatConfig: CombatConfig;
  readonly buildConfig: BuildConfig;
  readonly calendar: StorytellerCalendar;
}

// ---------------------------------------------------------------------------
// Inputs / results
// ---------------------------------------------------------------------------

/** STY-32 budget input (derived at compose time). */
export interface RaidBudgetInput {
  /** Living colonists (incapacitated included). */
  readonly colonists: number;
  /** Calendar day of the compose tick. */
  readonly day: number;
  /** STY-30 base assets. */
  readonly assets: number;
  /** STY-31 mean of the supply samples (0 when none). */
  readonly avgSupply: number;
}

/** STY-03 input of one storyteller bucket. */
export interface StorytellerHourInput {
  readonly tick: number;
  /** PWR getPowerSummary(map, tick).supply, measured by the world (the storyteller never imports power). */
  readonly supply: number;
  /** Living colonists (incapacitated included). */
  readonly colonists: number;
  /** For STY-30 base assets. */
  readonly map: MapState;
  /**
   * 개편 R5 STY-60 / 64 (DAG ④-3): >= 1 completed combat locker, computed by the world (a flat boolean — the storyteller
   * never looks for lockers in `map`).
   */
  readonly hasCompletedCombatLocker: boolean;
  /** 개편 R7 STY-76 the relay activation / completion ticks (WorldState.relay). */
  readonly relay: StorytellerRelayInput;
}

export interface StorytellerStep {
  readonly state: StorytellerState;
  readonly rng: RngState;
}

export interface RaidWarningTicks {
  readonly detectorWarningTick: number;
  readonly radarWarningTick: number;
}

export interface RaidLaunch {
  readonly state: StorytellerState;
  /** The raid that arrives this tick; null when nothing arrives (not due, none planned, or deferred). */
  readonly raid: PlannedRaid | null;
}

// ---------------------------------------------------------------------------
// Public API contract (implemented in ./*.ts, re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface StorytellerApi {
  /** STY-01 { nextRaidTick: null, plannedRaid: null, raidsLaunched: 0, lastRaidEndedTick: null, supplySamples: [] }. */
  createStorytellerState(): StorytellerState;

  /** WLD-16 calendar day of `tick`: floor((tick + startHour × ticksPerGameHour) / ticksPerGameDay) + 1. */
  getStorytellerDay(tick: number, calendar: StorytellerCalendar): number;

  /** STY-31 append `supply` and keep the last budget.powerWindowHours samples. */
  appendSupplySample(samples: readonly number[], supply: number, config: StorytellerConfig): readonly number[];

  /** STY-31 arithmetic mean (0 for no samples). */
  averageSupply(samples: readonly number[]): number;

  /** STY-30 Σ completed structures + buildings (defense: true kinds excluded) of cost[r] × assetValuePerResource[r]. */
  computeBaseAssets(map: MapState, buildConfig: BuildConfig, config: StorytellerConfig): number;

  /** STY-32 (base + n·perColonist + day·perDay + assets·perAssetValue + avgSupply·perAvgSupply) × (1 + variance). */
  computeRaidBudget(input: RaidBudgetInput, variance: number, config: StorytellerConfig): number;

  /**
   * STY-41 largest-deficit greedy (no randomness); at least minUnits, at most maxUnits members. 개편 R7 STY-79: with
   * siegeShare s > 0 the shares are lineShares × (1 − s) for shooter / assault / support and s for siege
   * (lineKinds.siege); s = 0 (default) keeps the siege line out (its base share is 0).
   */
  composeWaveKinds(
    budget: number,
    combatConfig: CombatConfig,
    config: StorytellerConfig,
    siegeShare?: number,
  ): readonly EnemyKindId[];

  /** STY-42 commander roll (only when kinds.length >= minWaveSize): swap the first support-line kind (else the last). */
  applyCommanderVariant(
    kinds: readonly EnemyKindId[],
    rng: RngState,
    combatConfig: CombatConfig,
    config: StorytellerConfig,
  ): { readonly kinds: readonly EnemyKindId[]; readonly rng: RngState };

  /**
   * 개편 R7 STY-72 / 73: directions (primary nextInt 0..3, then — directionCount 2 only — second nextInt 0..2) then
   * detector s; radarWarningTick = max(composeTick, arrival − signLeadHours × tph) without a draw; detector clamped to
   * >= composeTick.
   */
  rollRaidWarnings(
    arrivalTick: number,
    composeTick: number,
    directionCount: 1 | 2,
    rng: RngState,
    deps: StorytellerDeps,
  ): RaidWarningTicks & { readonly directions: readonly RaidDirection[]; readonly rng: RngState };

  /**
   * STY-12 compose the scheduled raid (state.nextRaidTick !== null): first raid STY-40 (count → direction → detector),
   * later raids v → greedy → (commander roll) → direction(s) → detector. Result: plannedRaid set (relayWave null),
   * nextRaidTick null.
   */
  composeRaid(state: StorytellerState, input: StorytellerHourInput, rng: RngState, deps: StorytellerDeps): StorytellerStep;

  /**
   * STY-03 bucket: ① supply sample ② 개편 R5 locker latch (STY-60) ③ 개편 R7 relay completion (STY-78) ④ relay active →
   * STY-77 (clear nextRaidTick, compose the next relay wave when due) else first-raid window (STY-61, one draw) / target
   * (STY-62) and compose (STY-12). STY-02 off → only ① and ②.
   */
  runStorytellerHour(state: StorytellerState, input: StorytellerHourInput, rng: RngState, deps: StorytellerDeps): StorytellerStep;

  /** STY-11 at the raid end tick: one nextFloat → nextRaidTick, lastRaidEndedTick = endedTick. STY-02 off → unchanged. */
  scheduleNextRaid(state: StorytellerState, endedTick: number, rng: RngState, deps: StorytellerDeps): StorytellerStep;

  /**
   * STY-50 when plannedRaid !== null and tick >= arrivalTick: raidActive → defer (arrivalTick = tick + 1, raid null);
   * else launch (plannedRaid null, raidsLaunched + 1, raid = the plan). Otherwise unchanged, raid null.
   */
  launchPlannedRaid(state: StorytellerState, tick: number, raidActive: boolean): RaidLaunch;
}

/** 개편 R5 STY-63. A separate interface so the StorytellerApi conformance keeps compiling (implemented in ./schedule.ts). */
export interface StorytellerLockerGateApi {
  /**
   * STY-63 the "no combat locker" warning chip: raidsLaunched === 0 && day >= lockerGate.warnFromDay &&
   * !hasCompletedCombatLocker. Pure (no state / rng change).
   */
  isFirstRaidLockerWarning(
    state: StorytellerState,
    day: number,
    hasCompletedCombatLocker: boolean,
    config: StorytellerConfig,
  ): boolean;
}

/** 개편 R7 STY-74 / 76 / 79. A separate interface so the StorytellerApi conformance keeps compiling (./relayWaves.ts). */
export interface StorytellerRelayApi {
  /** STY-76 arrival tick of relay wave n (1-based) for an activation tick. */
  relayWaveArrival(activatedTick: number, n: number, deps: StorytellerDeps): number;
  /** STY-79 the wave spec of wave n: relay.waves[n − 1] for n <= waves.length, else relay.extraWave. */
  relayWaveSpec(n: number, config: StorytellerConfig): RelayWaveSpec;
  /**
   * STY-79 compose relay wave n arriving at arrivalTick: v → budget × multiplier → greedy with siegeShare → commander
   * roll → direction(s) (directionCount) → detector. plannedRaid.relayWave = n; relayWavesComposed = n.
   */
  composeRelayWave(
    state: StorytellerState,
    input: StorytellerHourInput,
    n: number,
    arrivalTick: number,
    rng: RngState,
    deps: StorytellerDeps,
  ): StorytellerStep;
  /** STY-74 null before radarWarningTick (or no plan); 'sign' without an operating radar; 'scan' with one. Pure. */
  getRaidIntel(plan: PlannedRaid | null, tick: number, radarOperating: boolean): RaidIntel | null;
}
