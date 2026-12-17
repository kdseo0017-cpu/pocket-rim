/**
 * Needs domain contract (headless). SSOT: `docs/spec/needs.md` (NDS-xx).
 *
 * Three need gauges per colonist — hunger · rest · recreation, all `0..100` (100 = full, 0 = empty, OQ-103) — the
 * activity-tiered hunger burn (NDS-03, no magic discount factor), the three ration policies luxury / standard / ration
 * (NDS-20~24), the well-fed buff (NDS-30) and the anti-cheese accumulation gauges malnutrition / exhaustion (NDS-40~44).
 *
 * Domain split (ARCH-02): the malnutrition and exhaustion severities are stored on `HealthState` (like the TMP illness
 * severities) because `sim/health` turns them into incapacitation / death (HLT-28); this domain only advances them.
 * This module never sees the world, jobs, items or the map: the world maps a colonist's job to a `NeedsActivity` and
 * lists food candidates; this module answers pure questions about them.
 *
 * Every function is pure (inputs never mutated) and deterministic. Balance numbers come from NeedsConfig (src/data).
 */

import type { FoodItemId, ItemCategory, ItemKindId } from '../items/types';
import type { FoodPolicy } from '../orders/types';

export type { FoodPolicy } from '../orders/types';

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

/** NDS-01 the three need gauges (OQ-103: one scale, 100 = full / 0 = empty). */
export type NeedId = 'hunger' | 'rest' | 'recreation';
export const NEED_IDS: readonly NeedId[] = ['hunger', 'rest', 'recreation'];

/** NDS-20 ration policies (display names 특식 / 정량 / 절식 live in ko.ts). The order is the UI order. */
export const FOOD_POLICIES: readonly FoodPolicy[] = ['luxury', 'standard', 'ration'];

/**
 * NDS-03 hunger burn tiers (thermodynamics: every burn is the base rate times one of these four multipliers).
 * sleep 0.45× · rest 0.70× · light 1.00× · heavy 1.35× (needsConfig.hunger.tierMultiplier).
 */
export type ActivityTier = 'sleep' | 'rest' | 'light' | 'heavy';
export const ACTIVITY_TIERS: readonly ActivityTier[] = ['sleep', 'rest', 'light', 'heavy'];

/**
 * NDS-04 what a colonist does during one tick (the world derives it from the colonist's job / life state, WLD-101).
 * The tier of each activity is data (needsConfig.activityTier):
 *   sleep (bed or floor) -> sleep
 *   idle, eat, recreation -> rest
 *   move, research, cook, doctor, craft, clean -> light
 *   mine, chop, construct, repair, plant, forage, haul, firefight, hunt -> heavy
 */
export type NeedsActivity =
  | 'sleep'
  | 'idle'
  | 'eat'
  | 'recreation'
  | 'move'
  | 'research'
  | 'cook'
  | 'doctor'
  | 'craft'
  | 'clean'
  | 'mine'
  | 'chop'
  | 'construct'
  | 'repair'
  | 'plant'
  | 'forage'
  | 'haul'
  | 'firefight'
  | 'hunt';
export const NEEDS_ACTIVITIES: readonly NeedsActivity[] = [
  'sleep',
  'idle',
  'eat',
  'recreation',
  'move',
  'research',
  'cook',
  'doctor',
  'craft',
  'clean',
  'mine',
  'chop',
  'construct',
  'repair',
  'plant',
  'forage',
  'haul',
  'firefight',
  'hunt',
];

/** NDS-11 sleeping surface (bed = full recovery, floor = rest.floorMultiplier). */
export type SleepSurface = 'bed' | 'floor';

/** NDS-42 malnutrition stage (lower bounds inclusive, needsConfig.malnutrition.stages). */
export type MalnutritionStage = 'none' | 'mild' | 'severe' | 'critical';
export const MALNUTRITION_STAGES: readonly MalnutritionStage[] = ['none', 'mild', 'severe', 'critical'];

/**
 * NDS-50 (W2-4 1B revision) hunger condition: 'starving' at hunger 0, 'hungry' while 0 < hunger < hunger.hungryBelow,
 * else 'normal'. The mood values / sum moved to `src/sim/mood` (MOOD-10/12, moodConfig.factors) — this domain only
 * judges the condition (one boundary, shared with the roster badge P1a-06).
 */
export type HungerState = 'normal' | 'hungry' | 'starving';
export const HUNGER_STATES: readonly HungerState[] = ['normal', 'hungry', 'starving'];

// ---------------------------------------------------------------------------
// State (plain JSON, saved — WLD-80)
// ---------------------------------------------------------------------------

/** NDS-01 per-colonist needs state (`WorldState.needsById`). */
export interface NeedsState {
  /** 0..100. */
  readonly hunger: number;
  /** 0..100. */
  readonly rest: number;
  /** 0..100 (OQ-103 recreation details are week 4; W2-2 only tracks the gauge). */
  readonly recreation: number;
  /** NDS-30: the well-fed buff is active iff `tick < wellFedUntilTick`. null = none. */
  readonly wellFedUntilTick: number | null;
  /** NDS-22: tick at which the last meal STARTED (eating began). null = never ate (the ration 23h rule passes). */
  readonly lastMealStartTick: number | null;
}

/** The two accumulation gauges stored on HealthState (HLT-28), advanced here. Both 0..1. */
export interface NeedsSeverities {
  readonly malnutrition: number;
  readonly exhaustion: number;
}

// ---------------------------------------------------------------------------
// Config (values live in src/data/needsConfig.ts)
// ---------------------------------------------------------------------------

/** NDS-21 one diet tier: the item kinds it accepts; `spoilingOnly` keeps only stacks at freshness <= meal.spoilingAtOrBelow. */
export interface DietTier {
  readonly items: readonly FoodItemId[];
  readonly spoilingOnly: boolean;
}

/** NDS-20 one ration policy. */
export interface FoodPolicySpec {
  /** Start a meal when hunger <= this (luxury 55 / standard 25 / ration 20). */
  readonly startAtOrBelow: number;
  /** ration: also require `tick - lastMealStartTick >= this × ticksPerGameHour` (null lastMealStartTick passes). null = no rule. */
  readonly minHoursSinceLastMealStart: number | null;
  /** Tiers tried in order (the first tier with a candidate wins). */
  readonly diet: readonly DietTier[];
  /** Tiers appended after `diet` only when the world says no cooked meal can come (NDS-23 `allowFallback`). */
  readonly fallback: readonly DietTier[];
  /** NDS-30 the meal can grant the well-fed buff. */
  readonly wellFedOnOverflow: boolean;
}

/** NDS-42 one malnutrition stage band. */
export interface MalnutritionStageSpec {
  /** Inclusive lower bound (0..1). */
  readonly from: number;
  /** Work speed % added to the WLD-46 % sum (negative). */
  readonly workSpeedPct: number;
  /** Move speed % added to the WLD-30 % sum (negative). */
  readonly moveSpeedPct: number;
  // W2-4 1B (NDS-50): the stage mood moved to moodConfig.factors.malnourished (MOOD-10).
}

export interface NeedsConfig {
  readonly luxuryAtOrBelow: number;
  readonly feedBelow: number;
  /**
   * W2-4.5 [F 1e-9] IEEE 754 boundary snap (`BOUNDARY_SNAP_EPSILON`): after an accumulate / decrement step a guarded
   * value v with |v − b| ≤ ε for one of its boundaries b is written as b exactly. Guarded: `hunger` / `rest` (0, 100), `malnutrition` / `exhaustion` (0, 1) — NDS-10~44.
   */
  readonly boundarySnapEpsilon: number;
  readonly hunger: {
    /** [T 16] game hours from 100 to 0 at the light tier (base burn 100 / 16 = 6.25 per hour). */
    readonly hoursToEmpty: number;
    /** [F] 0.45 / 0.70 / 1.00 / 1.35 (director 2026-12-03). */
    readonly tierMultiplier: Readonly<Record<ActivityTier, number>>;
    /**
     * [T 15] 'hungry' below this (strict) — NDS-50 getHungerState, the roster badge (P1a-06) and the MOOD-12 hungry
     * factor share this one boundary. (W2-4 1B: hungryMood / starvingMood moved to moodConfig.factors.)
     */
    readonly hungryBelow: number;
  };
  /** NDS-04 tier of every activity. */
  readonly activityTier: Readonly<Record<NeedsActivity, ActivityTier>>;
  readonly rest: {
    /** [T 20] game hours from 100 to 0 while awake. */
    readonly hoursToEmpty: number;
    /** [T 8] game hours from 0 to 100 sleeping in a bed. */
    readonly bedHoursToFull: number;
    /** [T 0.7] floor sleep recovery multiplier. */
    readonly floorMultiplier: number;
    /** [T 25] an idle colonist goes to sleep when rest <= this. */
    readonly sleepAtOrBelow: number;
    /** [F 100] a sleeper wakes when rest >= this. */
    readonly wakeAtOrAbove: number;
  };
  readonly recreation: {
    /** [T 48] game hours from 100 to 0 (light / heavy tiers). */
    readonly hoursToEmpty: number;
    /** [T 2] gain per game hour during rest-tier activities (sleep: unchanged). */
    readonly restRecoveryPerHour: number;
  };
  readonly malnutrition: {
    /** [F 72] hours at hunger 0 from 0 to 1. */
    readonly hoursToFull: number;
    /** [F 120] hours at hunger > 0 from 1 to 0. */
    readonly hoursToRecover: number;
    /** [F 1.25] hunger burn multiplier while hunger > 0 and malnutrition > 0. */
    readonly recoveryBurnMultiplier: number;
    /** mild 0.15 / severe 0.40 / critical 0.70 (director 2026-12-03). */
    readonly stages: Readonly<Record<Exclude<MalnutritionStage, 'none'>, MalnutritionStageSpec>>;
  };
  readonly exhaustion: {
    /** [T 12] hours at rest 0 from 0 to 1. */
    readonly hoursToFull: number;
    /** [T 12] hours at rest > 0 from 1 to 0 (no extra burn). */
    readonly hoursToRecover: number;
  };
  readonly wellFed: {
    /** [F 14] game hours. */
    readonly durationHours: number;
    /** [F 15] minimum overflow (hunger points above 100) of one cooked meal. */
    readonly minOverflow: number;
    /** [F] categories that can grant it: cookedMeal only (raw / berries / preserved never). */
    readonly categories: readonly ItemCategory[];
    // W2-4 1B (NDS-50): the +5 mood moved to moodConfig.factors.wellFed (MOOD-10).
    /** [F 1.25] blood recovery multiplier passed to advanceHealth (HLT-15). */
    readonly bloodRecoveryMultiplier: number;
    /** [F 0.9] rest burn multiplier (−10%). */
    readonly restBurnMultiplier: number;
  };
  /** NDS-10 [F] hunger restored by one unit: cooked meals / preserved meal 80, berries / raw crops 30. */
  readonly nutrition: Readonly<Record<FoodItemId, number>>;
  readonly meal: {
    /** [T 80] keep eating more units of the same source while hunger < this (raw food fills up unit by unit). */
    readonly satisfiedBelow: number;
    /** [T 75] ticks to eat one unit (12 game minutes). */
    readonly eatTicksPerUnit: number;
    /** [F 0.20] (GDD piece 4) "변질 임박(적)": a perishable stack at freshness <= this is spoiling (DietTier.spoilingOnly, UI red). */
    readonly spoilingAtOrBelow: number;
  };
  readonly policies: Readonly<Record<FoodPolicy, FoodPolicySpec>>;
  /** [F 'standard'] policy of a new colonist. */
  readonly defaultPolicy: FoodPolicy;
}

/** Minimal runtime contract: the needs config + the game hour length (ARCH-04). */
export interface NeedsRuntimeConfig {
  readonly needs: NeedsConfig;
  readonly ticksPerGameHour: number;
}

// ---------------------------------------------------------------------------
// Inputs / outputs
// ---------------------------------------------------------------------------

/** NDS-02 one tick of needs. Every condition reads the INPUT (start-of-tick) values. */
export interface NeedsTickInput {
  readonly needs: NeedsState;
  readonly severities: NeedsSeverities;
  readonly activity: NeedsActivity;
  /** Required when activity === 'sleep' (bed / floor), ignored otherwise. */
  readonly sleepSurface: SleepSurface | null;
  /** The tick being simulated (well-fed expiry). */
  readonly tick: number;
}

export interface NeedsTickResult {
  readonly needs: NeedsState;
  readonly severities: NeedsSeverities;
}

/** NDS-10 result of eating one unit. */
export interface EatResult {
  readonly needs: NeedsState;
  /** Hunger points above 100 that were thrown away (>= 0). */
  readonly overflow: number;
  /** true when this unit (re)started the well-fed buff (NDS-30). */
  readonly wellFedGranted: boolean;
}

/**
 * NDS-20/22 meal decision input (awake rule). W2-3: the `sleeping` input is gone — whether a sleeper wakes to eat is
 * the AI-22 critical-meal rule (`sim/ai` getNeedLayers + the world), which replaces NDS-24.
 */
export interface EatDecisionInput {
  readonly accessibleLuxury?: number;
  readonly luxuryActive?: boolean;
  readonly needs: NeedsState;
  readonly policy: FoodPolicy;
  readonly tick: number;
}

/** NDS-21 one food source the world can reach (hatch kind or stockpile stack), in the world's source order. */
export interface FoodCandidate {
  readonly kind: ItemKindId;
  /** null for a non-perishable kind. */
  readonly freshness: number | null;
  /** Manhattan distance from the colonist's tile to the source tile. */
  readonly distance: number;
}

/** NDS-42/50 derived effects (ARCH-11: never stored). */
export interface NeedsEffects {
  readonly malnutritionStage: MalnutritionStage;
  /** Sum of % modifiers for work speed (WLD-46), <= 0. */
  readonly workSpeedPct: number;
  /** Sum of % modifiers for move speed (WLD-30), <= 0. */
  readonly moveSpeedPct: number;
  readonly wellFed: boolean;
  /** advanceHealth recoveryMultiplier (wellFed.bloodRecoveryMultiplier or 1). */
  readonly bloodRecoveryMultiplier: number;
  // W2-4 1B (NDS-50): `mood` / `moodReasons` removed — mood factors are MOOD-10 (src/sim/mood, moodConfig).
}

// ---------------------------------------------------------------------------
// Public API contract (implemented under ./, re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface NeedsApi {
  /** NDS-01: hunger = rest = recreation = 100, wellFedUntilTick = lastMealStartTick = null. */
  createNeedsState(): NeedsState;

  /** NDS-04: config.activityTier[activity]. */
  activityTier(activity: NeedsActivity, config: NeedsConfig): ActivityTier;

  /**
   * NDS-02/03/11/12/40/41/43 one tick (per-hour rates / ticksPerGameHour). Conditions read the input values:
   * - hunger -= (100 / hunger.hoursToEmpty) × tierMultiplier[tier] × (hunger > 0 && malnutrition > 0 ?
   *   malnutrition.recoveryBurnMultiplier : 1) / tph, clamped to [0, 100].
   * - malnutrition: hunger === 0 => += 1 / hoursToFull / tph (max 1); else => -= 1 / hoursToRecover / tph (min 0).
   * - rest: activity 'sleep' => += 100 / bedHoursToFull × (floor ? floorMultiplier : 1) / tph (max 100);
   *   otherwise -= 100 / rest.hoursToEmpty × (well-fed ? wellFed.restBurnMultiplier : 1) / tph (min 0).
   * - exhaustion: rest === 0 => += 1 / hoursToFull / tph (max 1); else => -= 1 / hoursToRecover / tph (min 0).
   * - recreation: tier sleep => unchanged; tier rest => += restRecoveryPerHour / tph (max 100);
   *   light / heavy => -= 100 / recreation.hoursToEmpty / tph (min 0).
   * - wellFedUntilTick: becomes null once `tick >= wellFedUntilTick`; well-fed (for the rest burn) = `tick < until`.
   * lastMealStartTick is unchanged. Never mutates the input.
   */
  advanceNeedsTick(input: NeedsTickInput, config: NeedsRuntimeConfig): NeedsTickResult;

  /** NDS-22: `{ ...needs, lastMealStartTick: tick }`. */
  startMeal(needs: NeedsState, tick: number): NeedsState;

  /**
   * NDS-10/30 eats one unit of `kind` (a food kind): raw = hunger + nutrition[kind]; overflow = max(0, raw - 100);
   * hunger = min(100, raw). The well-fed buff starts (wellFedUntilTick = tick + durationHours × tph, replacing any
   * running one) iff policies[policy].wellFedOnOverflow && category(kind) ∈ wellFed.categories &&
   * overflow >= wellFed.minOverflow. Throws RangeError('notFood') for a kind without nutrition.
   */
  eatFood(
    needs: NeedsState,
    kind: ItemKindId,
    policy: FoodPolicy,
    tick: number,
    itemCategory: ItemCategory,
    config: NeedsRuntimeConfig,
  ): EatResult;

  /**
   * NDS-20/22 start a meal now (awake rule)? spec = policies[policy]:
   * hunger <= spec.startAtOrBelow AND (minHoursSinceLastMealStart === null || lastMealStartTick === null ||
   * tick - lastMealStartTick >= minHours × tph). (W2-3: the NDS-24 sleeping input moved to AI-22.)
   */
  wantsToEat(input: EatDecisionInput, config: NeedsRuntimeConfig): boolean;

  /** NDS-25: after one unit, keep eating (same source, same kind) iff hunger < meal.satisfiedBelow. */
  continueEating(needs: NeedsState, config: NeedsConfig): boolean;

  /**
   * NDS-21/23 index of the candidate to eat, or null. Tiers = policies[policy].diet, then (only when allowFallback)
   * policies[policy].fallback. The first tier with >= 1 matching candidate wins (kind ∈ tier.items and, when
   * spoilingOnly, freshness !== null && freshness <= meal.spoilingAtOrBelow). Inside the tier: lowest freshness first
   * (null = after every number), then smallest distance, then smallest index.
   */
  chooseFood(
    policy: FoodPolicy,
    candidates: readonly FoodCandidate[],
    allowFallback: boolean,
    config: NeedsConfig,
  ): number | null;

  /** NDS-11: rest <= rest.sleepAtOrBelow. */
  wantsToSleep(needs: NeedsState, config: NeedsConfig): boolean;

  /** NDS-11: rest >= rest.wakeAtOrAbove. */
  shouldWake(needs: NeedsState, config: NeedsConfig): boolean;

  /** NDS-30: wellFedUntilTick !== null && tick < wellFedUntilTick. */
  isWellFed(needs: NeedsState, tick: number): boolean;

  /** NDS-42: the highest stage whose `from` <= malnutrition ('none' below mild.from). */
  getMalnutritionStage(malnutrition: number, config: NeedsConfig): MalnutritionStage;

  /**
   * NDS-42/50 derived effects: stage % modifiers (none = 0) and the well-fed blood multiplier.
   * (W2-4 1B: no mood — MOOD-10/12 own the mood values.)
   */
  getNeedsEffects(needs: NeedsState, severities: NeedsSeverities, tick: number, config: NeedsConfig): NeedsEffects;

  /**
   * NDS-50 (W2-4 1B) hunger condition: hunger === 0 => 'starving'; hunger < config.hunger.hungryBelow => 'hungry';
   * else 'normal'. Input-only (no tick, no malnutrition).
   */
  getHungerState(needs: NeedsState, config: NeedsConfig): HungerState;
}
