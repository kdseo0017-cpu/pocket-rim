/**
 * Pure mood domain (headless, W2-4). Implements `MoodApi` (MOOD-01/02, MOOD-10~24).
 *
 * ARCH-01: imports only its own modules (`./types`). ARCH-03: pure, deterministic, inputs never mutated (the same
 * state object comes back when nothing changes) and every balance number comes from the `MoodConfig` argument.
 */
import { MOOD_BANDS, MOOD_FACTOR_IDS, MOOD_MEMORY_IDS } from './types';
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
  if (memoryId === 'ateFineMeal' && isMoodMemoryActive(state.memoryUntilTick, 'ateLuxuryMeal', tick)) return state;
  const replace = memoryId === 'ateLuxuryMeal' ? 'ateFineMeal' :
    memoryId === 'wellRested' ? 'privateBedroom' : memoryId === 'privateBedroom' ? 'wellRested' : null;
  const until = tick + config.mood.memories[memoryId].hours * config.ticksPerGameHour;
  if (state.memoryUntilTick[memoryId] === until) return state;
  return { ...state, memoryUntilTick: { ...state.memoryUntilTick, ...(replace ? { [replace]: null } : {}), [memoryId]: until } };
}

/** MOOD-13: felt temperature against `comfort` (both boundaries are comfortable). */


/** MOOD-10~16: active factors in `MOOD_FACTOR_IDS` order, zero-valued factors omitted. */
export function getMoodFactors(input: MoodFactorInput, config: MoodConfig): readonly MoodFactor[] {
  const f = config.factors;
  const memories = input.memoryUntilTick;
  const context = input.morale;
  const events = context?.events;
  const combat = config.combat;
  const values: Readonly<Record<MoodFactorId, number | null>> = {
    wellRested: isMoodMemoryActive(memories, 'wellRested', input.tick) ? f.wellRested : null,
    sleptOnFloor: isMoodMemoryActive(memories, 'sleptOnFloor', input.tick) ? f.sleptOnFloor : null,
    tired: input.rest > 0 && input.rest < f.tired.restBelow ? f.tired.value : null,
    exhausted: input.rest === 0 ? f.exhausted : null,
    privateBedroom: isMoodMemoryActive(memories, 'privateBedroom', input.tick) ? config.bonuses.privateBedroom : null,
    infirmary: context?.infirmary ? config.bonuses.infirmary : null,
    concussion: context?.concussion ? config.bonuses.concussion : null,
    deepBurn: context?.deepBurn ? config.bonuses.deepBurn : null,
    heat: Math.min(events?.killUntilTicks.filter(end => end > input.tick).length ?? 0, combat.killCap) * combat.kill,
    commander: (events?.commanderUntilTick ?? 0) > input.tick ? combat.commander : null,
    victory: (events?.victoryUntilTick ?? 0) > input.tick ? combat.victory : null,
    downedAllies: Math.min(events?.downedAllies ?? 0, combat.downCap) * combat.down,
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
  const index = moraleIndex(mood, config);
  return MOOD_BANDS[MOOD_BANDS.length - 1 - index] ?? 'critical';
}

function moraleIndex(mood: number, config: MoodConfig): number {
  let index = 0;
  for (const [i, effect] of config.effects.entries()) if (mood >= effect.minimum) index = i;
  return index;
}

export function moraleEffect(mood: number, config: MoodConfig) {
  return config.effects[moraleIndex(mood, config)]!;
}

/** MOOD-24: one hourly update — converge, latch (MOOD-23), expire memories; the same state when unchanged. */
export function advanceMoodHour(
  state: MoodState,
  factors: readonly MoodFactor[],
  tick: number,
  config: MoodConfig,
): MoodHourResult {
  return settleMood(state, convergeMood(state.mood, getMoodTarget(factors, config), config), tick, config);
}

export function settleMood(state: MoodState, mood: number, tick: number, config: MoodConfig): MoodHourResult {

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


export function moraleCycleTicks(cycleTicks: number, fireRateMultiplier: number): number {
  return Math.max(1, Math.round(cycleTicks / fireRateMultiplier));
}

export function moraleStep(mood: number, target: number, infirmary: boolean, config: MoodRuntimeConfig & { readonly updateTicks: number }): number {
  const { risePerHour, fallPerHour, infirmaryRisePerHour } = config.mood;
  const hours = config.updateTicks / config.ticksPerGameHour;
  return target > mood ? Math.min(target, mood + hours * (infirmary ? infirmaryRisePerHour : risePerHour))
    : Math.max(target, mood - hours * fallPerHour);
}
