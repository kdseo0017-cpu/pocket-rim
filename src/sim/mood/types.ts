/**
 * Mood contract (headless, W2-4). SSOT: `docs/spec/mood.md` (MOOD-xx).
 *
 * Per-colonist mood state (MOOD-01/02), the 16 week-2 mood factors (MOOD-10~16), the target / asymmetric
 * convergence / ring band / critical latch (MOOD-20~23) and the hourly update (MOOD-24). The "no magic debuff"
 * principle (MOOD-16) is structural: emergency work, rationing, cognitive load, simple / preserved / wild-berry meals
 * and darkness have no factor id and no config entry at all.
 *
 * ARCH-01: this domain imports only its own modules and pure domain types (`../needs/types`, `../health/types`,
 * `../ai/types`, `../items/types`) — never `../world` (the world depends on `mood`, one way). Mood logic never goes
 * into `sim/health` (CLAUDE.md domain split). The world-only mood settings (dining table kinds / distance) are typed
 * on the world side (`MoodWorldConfig`, src/sim/world/types/config.ts).
 * All functions are pure (inputs never mutated, the same object back when nothing changes), deterministic and take
 * every number from `MoodConfig` (ARCH-03). No randomness (mood.md §7).
 */

import type { SkillTalent } from '../ai/types';
import type { PainLevel } from '../health/types';
import type { FoodItemId } from '../items/types';
import type { HungerState, MalnutritionStage } from '../needs/types';

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

/** MOOD-02 short memories (stored as end ticks). MOOD_MEMORY_IDS order = the saved key order. */
/** (Overhaul R0 MOOD-40: `ateWithoutTable` is deleted with the dining table.) */
/** Overhaul R3 FOOD-56: `ateLuxuryMeal` 호화식 memory (SSOT Q4-2 value moved early; the 5-step morale is R4). */
export type MoodMemoryId = 'privateBedroom' | 'wellRested' | 'sleptOnFloor' | 'ateLuxuryMeal' | 'ateFineMeal' | 'ateRawFood';
export const MOOD_MEMORY_IDS: readonly MoodMemoryId[] = [
  'privateBedroom',
  'wellRested',
  'sleptOnFloor',
  'ateLuxuryMeal',
  'ateFineMeal',
  'ateRawFood',
];

/** MOOD-10 the 16 week-2 factors. MOOD_FACTOR_IDS order = display and summing order. */
export type MoodFactorId =
  | 'wellRested'
  | 'sleptOnFloor'
  | 'tired'
  | 'exhausted'
  | 'privateBedroom'
  | 'infirmary'
  | 'concussion'
  | 'deepBurn'
  | 'heat'
  | 'commander'
  | 'victory'
  | 'downedAllies'
  | 'ateLuxuryMeal'
  | 'ateFineMeal'
  | 'ateRawFood'
  | 'hungry'
  | 'starving'
  | 'malnourished'
  | 'climateDiscomfort'
  | 'climateDisaster'
  | 'pain'
  | 'workPassion'
  | 'workGenius';
export const MOOD_FACTOR_IDS: readonly MoodFactorId[] = [
  'wellRested',
  'sleptOnFloor',
  'tired',
  'exhausted',
  'privateBedroom',
  'infirmary',
  'concussion',
  'deepBurn',
  'heat',
  'commander',
  'victory',
  'downedAllies',
  'ateLuxuryMeal',
  'ateFineMeal',
  'ateRawFood',
  'hungry',
  'starving',
  'malnourished',
  'climateDiscomfort',
  'climateDisaster',
  'pain',
  'workPassion',
  'workGenius',
];

/** MOOD-22 ring colour band (green / yellow / red) of the current mood. */
export type MoodBand = 'excited' | 'calm' | 'good' | 'warn' | 'critical';
export const MOOD_BANDS: readonly MoodBand[] = ['excited', 'good', 'calm', 'warn', 'critical'];

/** MOOD-13 exposure warning by weather. */
export type TemperatureFeel = 'climateDiscomfort' | 'comfortable' | 'climateDisaster';
export const TEMPERATURE_FEELS: readonly TemperatureFeel[] = ['climateDiscomfort', 'comfortable', 'climateDisaster'];

// ---------------------------------------------------------------------------
// State (plain JSON, saved — WLD-89)
// ---------------------------------------------------------------------------

/** MOOD-02 memory end ticks: every MoodMemoryId key is always present; null = none. Active iff tick < until. */
export type MoodMemories = Readonly<Record<MoodMemoryId, number | null>>;

/** MOOD-01 one colonist's mood (`world.moodById[id]`, saved from v9). */
export interface MoodState {
  /** Current mood, clamped to [0, 100]. */
  readonly mood: number;
  /** MOOD-23 moodCritical was emitted and the mood has not climbed back to critical.resetAtOrAbove yet. */
  readonly criticalLatched: boolean;
  readonly memoryUntilTick: MoodMemories;
}

/** MOOD-10 one active factor (value !== 0; zero-valued factors are never listed). */
export interface MoodFactor {
  readonly id: MoodFactorId;
  readonly value: number;
}

/** MOOD-10~15 factor inputs (ARCH-02: built by the world from each domain's public functions). */
export interface MoodFactorInput {
  /** The tick the factors are judged at (memories: active iff tick < until). */
  readonly tick: number;
  /** NDS-11 rest 0..100. */
  readonly rest: number;
  /** NDS-50 getHungerState. */
  readonly hungerState: HungerState;
  /** NDS-42 getMalnutritionStage. */
  readonly malnutritionStage: MalnutritionStage;
  readonly morale?: MoraleInput;
  /** MOOD-13 exposure warning. */
  readonly temperature: TemperatureFeel;
  /** HLT-09 getPainLevel. */
  readonly painLevel: PainLevel;
  /** MOOD-15 talent of the skill the current job uses; null = no job or a skill-less job. */
  readonly workTalent: SkillTalent | null;
  readonly memoryUntilTick: MoodMemories;
}

/** MOOD-24 result of one hourly update. */
export interface MoodHourResult {
  readonly state: MoodState;
  /** MOOD-23: this update latched (mood fell below critical.enterBelow while unlatched) -> emit moodCritical. */
  readonly criticalEntered: boolean;
}

// ---------------------------------------------------------------------------
// Config (values live in src/data/moodConfig.ts)
// ---------------------------------------------------------------------------

/** MOOD-10 factor values (only the factors that exist — MOOD-16 has no entries). */
export interface MoodFactorValues {
  /** [F +5] memory. */
  readonly wellRested: number;
  /** [T -4 (-2~-6)] memory. */
  readonly sleptOnFloor: number;
  /** MOOD-11: active while 0 < rest < restBelow [F 15]; value [T -4 (-2~-8)]. */
  readonly tired: { readonly restBelow: number; readonly value: number };
  /** [T -10 (-6~-14)] rest === 0. */
  readonly exhausted: number;

  /** Overhaul R3 [T +20] memory (SSOT Q4-2 호화식 +20 / 24h, FOOD-56). */
  readonly ateLuxuryMeal: number;
  /** [T +4 (+2~+6)] memory. */
  readonly ateFineMeal: number;
  /** [T -3 (-2~-5)] memory. */
  readonly ateRawFood: number;
  /** [T -4] hungerState 'hungry' (moved from needsConfig.hunger.hungryMood). */
  readonly hungry: number;
  /** [T -10] hungerState 'starving' (moved from needsConfig.hunger.starvingMood). */
  readonly starving: number;
  /** [F 0 / -8 / -14] per NDS-42 stage (a 0 value lists no factor). */
  readonly malnourished: Readonly<Record<Exclude<MalnutritionStage, 'none'>, number>>;
  /** [F] exposure warning 'climateDiscomfort'. */
  readonly climateDiscomfort: number;
  /** [F] exposure warning 'climateDisaster'. */
  readonly climateDisaster: number;
  /** [T -3 / -6 / -10] per HLT-09 pain level. */
  readonly pain: Readonly<Record<Exclude<PainLevel, 'none'>, number>>;
  /** [F +4] current job skill talent 'passion' (★). */
  readonly workPassion: number;
  /** [F +8] current job skill talent 'genius' (✨). */
  readonly workGenius: number;
}

export interface MoodConfig {
  readonly effects: readonly MoraleEffect[];
  readonly infirmaryRisePerHour: number;
  readonly bonuses: Readonly<Record<'infirmary' | 'concussion' | 'deepBurn' | 'privateBedroom', number>>;
  readonly combat: { readonly heatHours: number; readonly kill: number; readonly killCap: number; readonly commander: number; readonly victory: number; readonly victoryHours: number; readonly down: number; readonly downCap: number };
  /** [F 50] MOOD-01 initial mood and MOOD-20 target with no factor. */
  readonly baseMood: number;
  /** [F 12] MOOD-21 rise per hourly update. */
  readonly risePerHour: number;
  /** [F 8] MOOD-21 fall per hourly update (positive number, subtracted). */
  readonly fallPerHour: number;
  /** MOOD-22 ring bands: mood >= goodAtOrAbove [F 50] good; >= warnAtOrAbove [F 25] warn; else critical. */
  readonly band: { readonly goodAtOrAbove: number; readonly warnAtOrAbove: number };
  /** MOOD-23 latch: enter below enterBelow [F 25], release at resetAtOrAbove [F 30]. */
  readonly critical: { readonly enterBelow: number; readonly resetAtOrAbove: number };
  readonly factors: MoodFactorValues;
  /** MOOD-02 memory durations in game hours: wellRested / sleptOnFloor [T 12], meal memories [T 8]. */
  readonly memories: Readonly<Record<MoodMemoryId, { readonly hours: number }>>;
  /**
   * MOOD-12/17 [F] food -> memory recorded per eaten unit: fineMeal -> ateFineMeal; rice / sweetPotato -> ateRawFood.
   * simpleMeal / preservedMeal / wildBerry have no entry (meal mood 0, MOOD-16).
   */
  readonly mealMemoryByItem: Readonly<Partial<Record<FoodItemId, MoodMemoryId>>>;
}

/** MOOD-02 runtime config (memory hours -> ticks). */
export interface MoodRuntimeConfig {
  readonly mood: MoodConfig;
  readonly ticksPerGameHour: number;
}

// ---------------------------------------------------------------------------
// Public API contract (implemented under ./, re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface MoodApi {
  /** MOOD-01: `{ mood: baseMood, criticalLatched: false, memoryUntilTick: every MOOD_MEMORY_IDS key null }`. */
  createMoodState(config: MoodConfig): MoodState;

  /** MOOD-02: memoryUntilTick[memoryId] !== null && tick < memoryUntilTick[memoryId]. */
  isMoodMemoryActive(memories: MoodMemories, memoryId: MoodMemoryId, tick: number): boolean;

  /**
   * MOOD-02 record (or refresh — never stacks): memoryUntilTick[memoryId] = tick + memories[memoryId].hours × tph,
   * replacing any previous end tick. Returns `state` itself when the end tick is unchanged.
   */
  recordMoodMemory(state: MoodState, memoryId: MoodMemoryId, tick: number, config: MoodRuntimeConfig): MoodState;


  /**
   * MOOD-10~16 active factors in MOOD_FACTOR_IDS order, value !== 0 only:
   * wellRested / sleptOnFloor / ateFineMeal / ateRawFood / ateWithoutTable = memory active at input.tick;
   * tired = 0 < rest < tired.restBelow; exhausted = rest === 0; wellFed = input.wellFed;
   * hungry / starving = hungerState; malnourished = malnourished[stage] (stage 'none' or value 0 -> absent);
   * climateDiscomfort / climateDisaster = temperature; pain = pain[painLevel] ('none' -> absent);
   * workPassion = workTalent 'passion'; workGenius = workTalent 'genius'.
   */
  getMoodFactors(input: MoodFactorInput, config: MoodConfig): readonly MoodFactor[];

  /** MOOD-20: clamp(baseMood + Σ factor.value, 0, 100). */
  getMoodTarget(factors: readonly MoodFactor[], config: MoodConfig): number;

  /**
   * MOOD-21 one hourly step: mood < target -> min(target, mood + risePerHour); mood > target ->
   * max(target, mood - fallPerHour); else mood. Never overshoots; result in [0, 100].
   */
  convergeMood(mood: number, target: number, config: MoodConfig): number;

  /** MOOD-22: mood >= band.goodAtOrAbove 'good'; >= band.warnAtOrAbove 'warn'; else 'critical'. */
  getMoodBand(mood: number, config: MoodConfig): MoodBand;

  /**
   * MOOD-24 one needsMood-bucket update: ① target = getMoodTarget(factors) ② mood = convergeMood ③ MOOD-23 latch:
   * !latched && mood < critical.enterBelow -> latched, criticalEntered = true; latched && mood >=
   * critical.resetAtOrAbove -> unlatched (no event) ④ every memory with until <= tick becomes null.
   * Returns `state` itself (criticalEntered false) when nothing changes. `factors` come from getMoodFactors at `tick`.
   */
  advanceMoodHour(state: MoodState, factors: readonly MoodFactor[], tick: number, config: MoodConfig): MoodHourResult;
}

/** R4-03 낮은 단계부터 순서대로. 명중 보정은 확률에 더한다. */
export interface MoraleEffect {
  readonly minimum: number;
  readonly work: number;
  readonly fireRate: number;
  readonly accuracy: number;
}
export interface MoraleEvents {
  readonly killUntilTicks: readonly number[];
  readonly commanderUntilTick: number | null;
  readonly victoryUntilTick: number | null;
  readonly downedAllies: number;
}
export interface MoraleInput {
  readonly infirmary: boolean;
  readonly concussion: boolean;
  readonly deepBurn: boolean;

  readonly events: MoraleEvents;
}
