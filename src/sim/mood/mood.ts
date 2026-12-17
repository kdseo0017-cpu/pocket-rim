/**
 * Pure mood domain (headless, W2-4). Implements `MoodApi` (MOOD-01/02, MOOD-10~24).
 *
 * ARCH-01: imports only its own modules (`./types`). ARCH-03: pure, deterministic, inputs never mutated (the same
 * state object comes back when nothing changes) and every balance number comes from the `MoodConfig` argument.
 */
import { MOOD_FACTOR_IDS, MOOD_MEMORY_IDS } from './types';
import type {
  MoodApi,
  MoodFactor,
  MoodFactorId,
  MoodFactorInput,
  MoodMemories,
  MoodMemoryId,
  MoodState,
  MoodConfig,
  MoodHourResult,
  MoodRuntimeConfig,
  MoodBand,

} from './types';

/** MOOD-01: base mood, unlatched, every `MOOD_MEMORY_IDS` key present and inactive. */
export function createMoodState(config: MoodConfig): MoodState {
  const memoryUntilTick = MOOD_MEMORY_IDS.reduce(
    (memories, id) => ({ ...memories, [id]: null }),
    {} as Record<MoodMemoryId, number | null>,
  );
  return { mood: config.baseMood, criticalLatched: false, memoryUntilTick };
}

/** MOOD-02: memory active iff the end tick exists and `tick < until`. */
export function isMoodMemoryActive(memories: MoodMemories, memoryId: MoodMemoryId, tick: number): boolean {
  const until = memories[memoryId];
  return until !== null && tick < until;
}

/** MOOD-02: record (or replace, never stack) the memory end tick; the same state when unchanged. */
export function recordMoodMemory(state: MoodState, memoryId: MoodMemoryId, tick: number, config: MoodRuntimeConfig): MoodState {
  const until = tick + config.mood.memories[memoryId].hours * config.ticksPerGameHour;
  if (state.memoryUntilTick[memoryId] === until) return state;
  return { ...state, memoryUntilTick: { ...state.memoryUntilTick, [memoryId]: until } };
}

/** MOOD-13: felt temperature against `comfort` (both boundaries are comfortable). */


/** MOOD-10~16: active factors in `MOOD_FACTOR_IDS` order, zero-valued factors omitted. */
export function getMoodFactors(input: MoodFactorInput, config: MoodConfig): readonly MoodFactor[] {
  const f = config.factors;
  const memories = input.memoryUntilTick;
  const values: Readonly<Record<MoodFactorId, number | null>> = {
    wellRested: isMoodMemoryActive(memories, 'wellRested', input.tick) ? f.wellRested : null,
    sleptOnFloor: isMoodMemoryActive(memories, 'sleptOnFloor', input.tick) ? f.sleptOnFloor : null,
    tired: input.rest > 0 && input.rest < f.tired.restBelow ? f.tired.value : null,
    exhausted: input.rest === 0 ? f.exhausted : null,
    wellFed: input.wellFed ? f.wellFed : null,
    ateLuxuryMeal: isMoodMemoryActive(memories, 'ateLuxuryMeal', input.tick) ? f.ateLuxuryMeal : null,
    ateFineMeal: isMoodMemoryActive(memories, 'ateFineMeal', input.tick) ? f.ateFineMeal : null,
    ateRawFood: isMoodMemoryActive(memories, 'ateRawFood', input.tick) ? f.ateRawFood : null,
    hungry: input.hungerState === 'hungry' ? f.hungry : null,
    starving: input.hungerState === 'starving' ? f.starving : null,
    malnourished: input.malnutritionStage === 'none' ? null : f.malnourished[input.malnutritionStage],
    climateDiscomfort: input.temperature === 'climateDiscomfort' ? f.climateDiscomfort : null,
    climateDisaster: input.temperature === 'climateDisaster' ? f.climateDisaster : null,
    pain: input.painLevel === 'none' ? null : f.pain[input.painLevel],
    workPassion: input.workTalent === 'passion' ? f.workPassion : null,
    workGenius: input.workTalent === 'genius' ? f.workGenius : null,
  };
  const factors: MoodFactor[] = [];
  for (const id of MOOD_FACTOR_IDS) {
    const value = values[id];
    if (value !== null && value !== 0) factors.push({ id, value });
  }
  return factors;
}

/** MOOD-20: `clamp(baseMood + Σ value, 0, 100)`. */
export function getMoodTarget(factors: readonly MoodFactor[], config: MoodConfig): number {
  let target = config.baseMood;
  for (const factor of factors) target += factor.value;
  return Math.min(100, Math.max(0, target));
}

/** MOOD-21: one hourly step toward the target (asymmetric, never overshoots, result in [0, 100]). */
export function convergeMood(mood: number, target: number, config: MoodConfig): number {
  let next = mood;
  if (mood < target) next = Math.min(target, mood + config.risePerHour);
  else if (mood > target) next = Math.max(target, mood - config.fallPerHour);
  return Math.min(100, Math.max(0, next));
}

/** MOOD-22: ring band of the current mood. */
export function getMoodBand(mood: number, config: MoodConfig): MoodBand {
  if (mood >= config.band.goodAtOrAbove) return 'good';
  if (mood >= config.band.warnAtOrAbove) return 'warn';
  return 'critical';
}

/** MOOD-24: one hourly update — converge, latch (MOOD-23), expire memories; the same state when unchanged. */
export function advanceMoodHour(
  state: MoodState,
  factors: readonly MoodFactor[],
  tick: number,
  config: MoodConfig,
): MoodHourResult {
  const mood = convergeMood(state.mood, getMoodTarget(factors, config), config);

  let criticalLatched = state.criticalLatched;
  let criticalEntered = false;
  if (!criticalLatched && mood < config.critical.enterBelow) {
    criticalLatched = true;
    criticalEntered = true;
  } else if (criticalLatched && mood >= config.critical.resetAtOrAbove) {
    criticalLatched = false;
  }

  const passedIds = MOOD_MEMORY_IDS.filter((id) => {
    const until = state.memoryUntilTick[id];
    return until !== null && until <= tick;
  });
  const memoryUntilTick =
    passedIds.length === 0
      ? state.memoryUntilTick
      : MOOD_MEMORY_IDS.reduce(
          (memories, id) => ({ ...memories, [id]: passedIds.includes(id) ? null : state.memoryUntilTick[id] }),
          {} as Record<MoodMemoryId, number | null>,
        );

  if (mood === state.mood && criticalLatched === state.criticalLatched && memoryUntilTick === state.memoryUntilTick) {
    return { state, criticalEntered: false };
  }
  return { state: { mood, criticalLatched, memoryUntilTick }, criticalEntered };
}

// Compile-time conformance check: every MoodApi member is implemented with its contract signature.
const _api: MoodApi = {
  createMoodState,
  isMoodMemoryActive,
  recordMoodMemory,

  getMoodFactors,
  getMoodTarget,
  convergeMood,
  getMoodBand,
  advanceMoodHour,
};
void _api;

// R4 1B 컴파일 스텁
export function moraleCycleTicks(cycleTicks: number, _fireRateMultiplier: number): number {
  return cycleTicks;
}

export function moraleStep(mood: number, _target: number, _infirmary: boolean, _config: MoodRuntimeConfig & { readonly updateTicks: number }): number {
  return mood;
}
