import { describe, expect, it } from 'vitest';
import { MOOD_CONFIG } from '../../data/moodConfig';
import { NEEDS_CONFIG } from '../../data/needsConfig';
import { TEMP_CONFIG } from '../../data/tempConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import * as moodModule from './index';
import { MOOD_BANDS, MOOD_FACTOR_IDS, MOOD_MEMORY_IDS, TEMPERATURE_FEELS } from './types';
import type { MoodApi, MoodFactor, MoodFactorInput, MoodMemories, MoodRuntimeConfig, MoodState } from './types';

/** W2-4 1B: the implementation does not exist yet; ./index re-exports it in phase 2. */
const api = moodModule as unknown as MoodApi;
const cfg = MOOD_CONFIG;
const tph = WORLD_CONFIG.ticksPerGameHour;
const rt: MoodRuntimeConfig = { mood: cfg, ticksPerGameHour: tph };
const comfort = TEMP_CONFIG.comfort;
/** Every food item (needsConfig.nutrition is keyed by FoodItemId). */
const FOOD_ITEM_IDS: readonly string[] = Object.keys(NEEDS_CONFIG.nutrition);

const MOOD_API_FUNCTIONS: readonly (keyof MoodApi)[] = [
  'createMoodState',
  'isMoodMemoryActive',
  'recordMoodMemory',
  'getTemperatureFeel',
  'getMoodFactors',
  'getMoodTarget',
  'convergeMood',
  'getMoodBand',
  'advanceMoodHour',
];

const NO_MEMORIES: MoodMemories = {
  wellRested: null,
  sleptOnFloor: null,
  ateFineMeal: null,
  ateRawFood: null,
  ateWithoutTable: null,
};

/** A colonist with nothing going on: every input neutral (no factor). */
const NEUTRAL: MoodFactorInput = {
  tick: 1000,
  rest: 100,
  hungerState: 'normal',
  malnutritionStage: 'none',
  wellFed: false,
  temperature: 'comfortable',
  painLevel: 'none',
  workTalent: null,
  memoryUntilTick: NO_MEMORIES,
};
const input = (patch: Partial<MoodFactorInput>): MoodFactorInput => ({ ...NEUTRAL, ...patch });
const ids = (factors: readonly MoodFactor[]): string[] => factors.map((f) => f.id);
const moodState = (patch: Partial<MoodState>): MoodState => ({
  mood: cfg.baseMood,
  criticalLatched: false,
  memoryUntilTick: NO_MEMORIES,
  ...patch,
});

function frozen(s: MoodState): MoodState {
  Object.freeze(s.memoryUntilTick);
  return Object.freeze(s);
}

describe('MOOD config spec (fixed values live only here)', () => {
  it('[F] director W2-4: base 50, +12 / -8 per hour, bands 50 / 25, critical < 25 latched until >= 30', () => {
    expect(cfg.baseMood).toBe(50);
    expect(cfg.risePerHour).toBe(12);
    expect(cfg.fallPerHour).toBe(8);
    expect(cfg.band).toEqual({ goodAtOrAbove: 50, warnAtOrAbove: 25 });
    expect(cfg.critical).toEqual({ enterBelow: 25, resetAtOrAbove: 30 });
  });

  it('[F] / [T] the 16 factor values (MOOD-10 table)', () => {
    expect(cfg.factors).toEqual({
      wellRested: 5, // [F]
      sleptOnFloor: -4, // [T -4 (-2~-6)]
      tired: { restBelow: 15, value: -4 }, // boundary [F 15], value [T -4 (-2~-8)]
      exhausted: -10, // [T -10 (-6~-14)]
      wellFed: 5, // [F] (moved from needsConfig.wellFed.mood, NDS-50)
      ateFineMeal: 4, // [T +4 (+2~+6)]
      ateRawFood: -3, // [T -3 (-2~-5)]
      ateWithoutTable: -3, // [T -3 (-2~-5)]
      hungry: -4, // [T] director W2-2 (moved from needsConfig.hunger.hungryMood)
      starving: -10, // [T] director W2-2 (moved from needsConfig.hunger.starvingMood)
      malnourished: { mild: 0, severe: -8, critical: -14 }, // [F] director W2-4 (critical -8 -> -14)
      cold: -4, // [T -4 (-2~-8)]
      hot: -4, // [T -4 (-2~-8)]
      pain: { minor: -3, moderate: -6, extreme: -10 }, // [T]
      workPassion: 4, // [F]
      workGenius: 8, // [F]
    });
  });

  it('[T] memory durations 12 h (sleep) / 8 h (meals); [F] food -> memory map; [F] dining tables (WLD-113)', () => {
    expect(cfg.memories).toEqual({
      wellRested: { hours: 12 },
      sleptOnFloor: { hours: 12 },
      ateFineMeal: { hours: 8 },
      ateRawFood: { hours: 8 },
      ateWithoutTable: { hours: 8 },
    });
    expect(cfg.mealMemoryByItem).toEqual({ fineMeal: 'ateFineMeal', rice: 'ateRawFood', sweetPotato: 'ateRawFood' });
    expect(cfg.table).toEqual({ kinds: ['table'], maxManhattan: 25 });
  });

  it('identifier lists: 16 factors and 5 memories in table order, 3 bands, 3 temperature feels', () => {
    expect(MOOD_FACTOR_IDS).toEqual([
      'wellRested',
      'sleptOnFloor',
      'tired',
      'exhausted',
      'wellFed',
      'ateFineMeal',
      'ateRawFood',
      'ateWithoutTable',
      'hungry',
      'starving',
      'malnourished',
      'cold',
      'hot',
      'pain',
      'workPassion',
      'workGenius',
    ]);
    expect(MOOD_MEMORY_IDS).toEqual(['wellRested', 'sleptOnFloor', 'ateFineMeal', 'ateRawFood', 'ateWithoutTable']);
    expect(MOOD_BANDS).toEqual(['good', 'warn', 'critical']);
    expect(TEMPERATURE_FEELS).toEqual(['cold', 'comfortable', 'hot']);
  });
});

describe('MOOD-16 no magic debuff (structural absence)', () => {
  it('no factor id, no config entry for emergency work, rationing, cognitive load, darkness or plain meals', () => {
    const banned = [
      'emergency',
      'emergencyWork',
      'ration',
      'rationing',
      'fasting',
      'cognitiveLoad',
      'dark',
      'darkness',
      'simpleMeal',
      'preservedMeal',
      'wildBerry',
      'ateSimpleMeal',
      'atePreservedMeal',
      'ateBerry',
    ];
    const factorKeys = Object.keys(cfg.factors);
    for (const name of banned) {
      expect(MOOD_FACTOR_IDS as readonly string[], name).not.toContain(name);
      expect(factorKeys, name).not.toContain(name);
      expect(MOOD_MEMORY_IDS as readonly string[], name).not.toContain(name);
    }
    // Exactly the 16 MOOD-10 factors are configured, nothing more.
    expect([...factorKeys].sort()).toEqual([...MOOD_FACTOR_IDS].sort());
    // Meal mood 0 for simple / preserved / wild berry: no memory mapping at all.
    for (const food of ['simpleMeal', 'preservedMeal', 'wildBerry'] as const) {
      expect(food in cfg.mealMemoryByItem, food).toBe(false);
    }
    // Every mapping key is a food item and every target a memory.
    for (const [food, memory] of Object.entries(cfg.mealMemoryByItem)) {
      expect(FOOD_ITEM_IDS, food).toContain(food);
      expect(MOOD_MEMORY_IDS as readonly string[], food).toContain(memory);
    }
  });

  it('NDS-50 single source: needsConfig keeps no mood value (moved to moodConfig.factors)', () => {
    expect('hungryMood' in NEEDS_CONFIG.hunger).toBe(false);
    expect('starvingMood' in NEEDS_CONFIG.hunger).toBe(false);
    expect('mood' in NEEDS_CONFIG.wellFed).toBe(false);
    for (const stage of ['mild', 'severe', 'critical'] as const) {
      expect('mood' in NEEDS_CONFIG.malnutrition.stages[stage], stage).toBe(false);
    }
    // The hungry boundary is shared (needs judges the condition, mood owns the value).
    expect(NEEDS_CONFIG.hunger.hungryBelow).toBeGreaterThan(0);
  });

  it('the factor function never reacts to anything but its inputs: a neutral colonist has no factor at all', () => {
    expect(api.getMoodFactors(NEUTRAL, cfg)).toEqual([]);
  });
});

describe('MOOD module surface', () => {
  it('implements the MoodApi contract', () => {
    for (const name of MOOD_API_FUNCTIONS) expect(typeof (moodModule as Record<string, unknown>)[name], name).toBe('function');
  });
});

describe('MOOD-01/02 state and memories', () => {
  it('MOOD-01 createMoodState: base mood, unlatched, every memory key present and null', () => {
    const s = api.createMoodState(cfg);
    expect(s).toEqual({ mood: cfg.baseMood, criticalLatched: false, memoryUntilTick: NO_MEMORIES });
    expect(Object.keys(s.memoryUntilTick)).toEqual([...MOOD_MEMORY_IDS]);
  });

  it('MOOD-02 record: until = tick + hours × tph; re-recording replaces (never stacks); unchanged -> same object', () => {
    const s0 = frozen(moodState({}));
    const s1 = api.recordMoodMemory(s0, 'ateFineMeal', 100, rt);
    expect(s1.memoryUntilTick.ateFineMeal).toBe(100 + cfg.memories.ateFineMeal.hours * tph);
    expect(s1.memoryUntilTick.ateRawFood).toBeNull();
    expect(s1.mood).toBe(s0.mood);
    // Refresh later: replaced by the new end tick (extend only from the new tick, no sum).
    const s2 = api.recordMoodMemory(frozen(s1), 'ateFineMeal', 400, rt);
    expect(s2.memoryUntilTick.ateFineMeal).toBe(400 + cfg.memories.ateFineMeal.hours * tph);
    expect(api.recordMoodMemory(s2, 'ateFineMeal', 400, rt)).toBe(s2);
    expect(s0.memoryUntilTick.ateFineMeal).toBeNull();
  });

  it('MOOD-02 active iff until !== null && tick < until (the end tick itself is inactive)', () => {
    const m: MoodMemories = { ...NO_MEMORIES, wellRested: 500 };
    expect(api.isMoodMemoryActive(m, 'wellRested', 499)).toBe(true);
    expect(api.isMoodMemoryActive(m, 'wellRested', 500)).toBe(false);
    expect(api.isMoodMemoryActive(m, 'wellRested', 501)).toBe(false);
    expect(api.isMoodMemoryActive(m, 'sleptOnFloor', 0)).toBe(false);
  });
});

describe('MOOD-10 factor table', () => {
  const f = cfg.factors;

  it('MOOD-13 getTemperatureFeel: below min cold, above max hot, both boundaries comfortable', () => {
    expect(api.getTemperatureFeel(comfort.min - 0.01, comfort)).toBe('cold');
    expect(api.getTemperatureFeel(comfort.min, comfort)).toBe('comfortable');
    expect(api.getTemperatureFeel(comfort.max, comfort)).toBe('comfortable');
    expect(api.getTemperatureFeel(comfort.max + 0.01, comfort)).toBe('hot');
  });

  it('every factor at once comes out in MOOD_FACTOR_IDS order (exclusive pairs: one of each)', () => {
    const t = 1000;
    const allMemories: MoodMemories = {
      wellRested: t + 1,
      sleptOnFloor: t + 1,
      ateFineMeal: t + 1,
      ateRawFood: t + 1,
      ateWithoutTable: t + 1,
    };
    const out = api.getMoodFactors(
      input({
        tick: t,
        rest: 0,
        hungerState: 'starving',
        malnutritionStage: 'critical',
        wellFed: true,
        temperature: 'hot',
        painLevel: 'extreme',
        workTalent: 'genius',
        memoryUntilTick: allMemories,
      }),
      cfg,
    );
    expect(out).toEqual([
      { id: 'wellRested', value: f.wellRested },
      { id: 'sleptOnFloor', value: f.sleptOnFloor },
      { id: 'exhausted', value: f.exhausted },
      { id: 'wellFed', value: f.wellFed },
      { id: 'ateFineMeal', value: f.ateFineMeal },
      { id: 'ateRawFood', value: f.ateRawFood },
      { id: 'ateWithoutTable', value: f.ateWithoutTable },
      { id: 'starving', value: f.starving },
      { id: 'malnourished', value: f.malnourished.critical },
      { id: 'hot', value: f.hot },
      { id: 'pain', value: f.pain.extreme },
      { id: 'workGenius', value: f.workGenius },
    ]);
    // The other side of each exclusive pair.
    expect(
      ids(api.getMoodFactors(input({ rest: 1, hungerState: 'hungry', temperature: 'cold', workTalent: 'passion' }), cfg)),
    ).toEqual(['tired', 'hungry', 'cold', 'workPassion']);
  });

  it('MOOD-11 rest boundaries: 0 -> exhausted only; 0 < rest < restBelow -> tired only; restBelow -> none', () => {
    const below = f.tired.restBelow;
    expect(api.getMoodFactors(input({ rest: 0 }), cfg)).toEqual([{ id: 'exhausted', value: f.exhausted }]);
    expect(api.getMoodFactors(input({ rest: 0.01 }), cfg)).toEqual([{ id: 'tired', value: f.tired.value }]);
    expect(api.getMoodFactors(input({ rest: below - 0.01 }), cfg)).toEqual([{ id: 'tired', value: f.tired.value }]);
    expect(api.getMoodFactors(input({ rest: below }), cfg)).toEqual([]);
  });

  it('MOOD-12 hunger state, malnutrition stage (mild = 0 -> absent), well-fed', () => {
    expect(api.getMoodFactors(input({ hungerState: 'hungry' }), cfg)).toEqual([{ id: 'hungry', value: f.hungry }]);
    expect(api.getMoodFactors(input({ hungerState: 'starving' }), cfg)).toEqual([{ id: 'starving', value: f.starving }]);
    expect(api.getMoodFactors(input({ malnutritionStage: 'mild' }), cfg)).toEqual([]);
    expect(api.getMoodFactors(input({ malnutritionStage: 'severe' }), cfg)).toEqual([
      { id: 'malnourished', value: f.malnourished.severe },
    ]);
    expect(api.getMoodFactors(input({ malnutritionStage: 'critical' }), cfg)).toEqual([
      { id: 'malnourished', value: f.malnourished.critical },
    ]);
    expect(api.getMoodFactors(input({ wellFed: true }), cfg)).toEqual([{ id: 'wellFed', value: f.wellFed }]);
  });

  it('MOOD-14 pain levels and MOOD-15 work talent (none -> absent)', () => {
    for (const level of ['minor', 'moderate', 'extreme'] as const) {
      expect(api.getMoodFactors(input({ painLevel: level }), cfg), level).toEqual([{ id: 'pain', value: f.pain[level] }]);
    }
    expect(api.getMoodFactors(input({ workTalent: 'none' }), cfg)).toEqual([]);
    expect(api.getMoodFactors(input({ workTalent: 'passion' }), cfg)).toEqual([{ id: 'workPassion', value: f.workPassion }]);
    expect(api.getMoodFactors(input({ workTalent: 'genius' }), cfg)).toEqual([{ id: 'workGenius', value: f.workGenius }]);
  });

  it('memory factors follow MOOD-02 activity at input.tick (an end tick equal to the tick is gone)', () => {
    const m: MoodMemories = { ...NO_MEMORIES, ateRawFood: 2000, ateWithoutTable: 1000 };
    expect(api.getMoodFactors(input({ tick: 1000, memoryUntilTick: m }), cfg)).toEqual([{ id: 'ateRawFood', value: f.ateRawFood }]);
    expect(api.getMoodFactors(input({ tick: 999, memoryUntilTick: m }), cfg)).toEqual([
      { id: 'ateRawFood', value: f.ateRawFood },
      { id: 'ateWithoutTable', value: f.ateWithoutTable },
    ]);
  });

  it('a zero-valued factor is never listed (config tuned to 0)', () => {
    const zero = { ...cfg, factors: { ...cfg.factors, cold: 0, workPassion: 0 } };
    expect(api.getMoodFactors(input({ temperature: 'cold', workTalent: 'passion' }), zero)).toEqual([]);
  });
});

describe('MOOD-20/21 target and asymmetric convergence', () => {
  it('MOOD-20 target = clamp(base + Σ value, 0, 100); no factor = base', () => {
    expect(api.getMoodTarget([], cfg)).toBe(cfg.baseMood);
    expect(api.getMoodTarget([{ id: 'hungry', value: -4 }, { id: 'wellFed', value: 5 }], cfg)).toBe(cfg.baseMood + 1);
    const worst: MoodFactor[] = [{ id: 'starving', value: -40 }, { id: 'pain', value: -20 }];
    expect(api.getMoodTarget(worst, cfg)).toBe(0);
    const best: MoodFactor[] = [{ id: 'workGenius', value: 30 }, { id: 'wellRested', value: 30 }];
    expect(api.getMoodTarget(best, cfg)).toBe(100);
  });

  it('MOOD-21 rises by risePerHour, falls by fallPerHour, never overshoots, stays in [0, 100]', () => {
    expect(api.convergeMood(50, 100, cfg)).toBe(50 + cfg.risePerHour);
    expect(api.convergeMood(50, 0, cfg)).toBe(50 - cfg.fallPerHour);
    expect(api.convergeMood(50, 53, cfg)).toBe(53);
    expect(api.convergeMood(50, 47, cfg)).toBe(47);
    expect(api.convergeMood(50, 50, cfg)).toBe(50);
    expect(api.convergeMood(100 - cfg.risePerHour / 2, 100, cfg)).toBe(100);
    expect(api.convergeMood(cfg.fallPerHour / 2, 0, cfg)).toBe(0);
  });

  it('mood.md §5 example: malnourished critical + starving + slept on floor -> target 22, 50 -> 42 -> 34 -> 26 -> 22', () => {
    const f = cfg.factors;
    const factors: MoodFactor[] = [
      { id: 'sleptOnFloor', value: f.sleptOnFloor },
      { id: 'starving', value: f.starving },
      { id: 'malnourished', value: f.malnourished.critical },
    ];
    const target = api.getMoodTarget(factors, cfg);
    expect(target).toBe(cfg.baseMood + f.sleptOnFloor + f.starving + f.malnourished.critical);
    const path: number[] = [];
    let mood = cfg.baseMood;
    while (mood !== target) {
      mood = api.convergeMood(mood, target, cfg);
      path.push(mood);
    }
    const expected: number[] = [];
    for (let m = cfg.baseMood; m !== target; ) {
      m = Math.max(target, m - cfg.fallPerHour);
      expected.push(m);
    }
    expect(path).toEqual(expected);
  });
});

describe('MOOD-22 band', () => {
  it('good >= goodAtOrAbove, warn >= warnAtOrAbove, critical below (current mood)', () => {
    const { goodAtOrAbove: good, warnAtOrAbove: warn } = cfg.band;
    expect(api.getMoodBand(100, cfg)).toBe('good');
    expect(api.getMoodBand(good, cfg)).toBe('good');
    expect(api.getMoodBand(good - 0.01, cfg)).toBe('warn');
    expect(api.getMoodBand(warn, cfg)).toBe('warn');
    expect(api.getMoodBand(warn - 0.01, cfg)).toBe('critical');
    expect(api.getMoodBand(0, cfg)).toBe('critical');
  });
});

describe('MOOD-23 critical latch and MOOD-24 hourly update (pure)', () => {
  const { enterBelow, resetAtOrAbove } = cfg.critical;
  /** One hourly update toward an exact target (one synthetic factor). */
  const toward = (s: MoodState, target: number, tick = 1000) =>
    api.advanceMoodHour(s, target === cfg.baseMood ? [] : [{ id: 'pain', value: target - cfg.baseMood }], tick, cfg);

  it('entering below enterBelow latches once; staying low or between enter and reset never re-emits', () => {
    const r1 = toward(frozen(moodState({ mood: enterBelow + 1 })), enterBelow - 3);
    expect(r1.state.mood).toBe(enterBelow - 3);
    expect(r1.criticalEntered).toBe(true);
    expect(r1.state.criticalLatched).toBe(true);
    const r2 = toward(frozen(r1.state), enterBelow - 3);
    expect(r2.criticalEntered).toBe(false);
    expect(r2.state).toBe(r1.state);
    const r3 = toward(frozen(r2.state), resetAtOrAbove - 1);
    expect(r3.state.mood).toBe(resetAtOrAbove - 1);
    expect(r3.criticalEntered).toBe(false);
    expect(r3.state.criticalLatched).toBe(true);
  });

  it('mood exactly enterBelow never warns; reaching resetAtOrAbove releases silently; the next dip warns again', () => {
    const at = toward(frozen(moodState({ mood: enterBelow + 2 })), enterBelow);
    expect(at.state.mood).toBe(enterBelow);
    expect(at.criticalEntered).toBe(false);
    expect(at.state.criticalLatched).toBe(false);
    // mood.md §4-7: 30 -> 22 (warn) -> 24 -> 29 -> 30 (release) -> 24 (warn again).
    let s = moodState({ mood: resetAtOrAbove });
    const seen: boolean[] = [];
    for (const target of [enterBelow - 3, enterBelow - 1, resetAtOrAbove - 1, resetAtOrAbove, enterBelow - 1]) {
      const r = toward(s, target);
      seen.push(r.criticalEntered);
      s = r.state;
    }
    expect(seen).toEqual([true, false, false, false, true]);
  });

  it('expired memories (until <= tick) become null in the same update; an unchanged state is returned as is', () => {
    const tick = 3000;
    const s = frozen(moodState({ memoryUntilTick: { ...NO_MEMORIES, ateRawFood: tick, ateFineMeal: tick + 1 } }));
    const r = api.advanceMoodHour(s, [], tick, cfg);
    expect(r.state.memoryUntilTick).toEqual({ ...NO_MEMORIES, ateRawFood: null, ateFineMeal: tick + 1 });
    expect(r.state.mood).toBe(cfg.baseMood);
    const again = api.advanceMoodHour(r.state, [], tick, cfg);
    expect(again.state).toBe(r.state);
    expect(again.criticalEntered).toBe(false);
  });

  it('a mood held at the clamp edge does not move (target 0 from 0, target 100 from 100)', () => {
    const low = frozen(moodState({ mood: 0, criticalLatched: true }));
    expect(toward(low, 0).state).toBe(low);
    const high = frozen(moodState({ mood: 100 }));
    expect(toward(high, 100).state).toBe(high);
  });
});
