import { describe, expect, it } from 'vitest';
import { MOOD_MEMORY_IDS } from '../mood/types';
import type { MoodMemoryId, MoodState } from '../mood/types';
import type { NeedsState } from '../needs/types';
import * as worldModule from './index';
import { removeColonist, spawnColonist } from './index';
import type { ColonistId, Job, ResearchMoodWorldApi, SimEvent, WorldState } from './types';
import {
  HATCH,
  W0,
  at,
  centerOf,
  cfg,
  eventsOf,
  must,
  nearestTree,
  noIds,
  run,
  runUntil,
  step,
  withBuildings,
  withDemolished,
  withMood,
  withNeeds,
  withSkill,
  withStorage,
  withoutWork,
} from './testHelpers';

// W2-4 1B contracts (WLD-116, MOOD-17/24/41): red until phase 2 (the cast keeps typecheck green).
const api = worldModule as unknown as ResearchMoodWorldApi;

const M = cfg.mood;
const tph = cfg.world.ticksPerGameHour;
const BUCKET = cfg.world.hourlyOffsets.needsMood;
const N = cfg.needs;
const hoursOf = (id: MoodMemoryId): number => M.memories[id].hours * tph;
const NO_MEMORIES = Object.fromEntries(MOOD_MEMORY_IDS.map((id) => [id, null])) as MoodState['memoryUntilTick'];
/** MOOD-01 oracle from config (the mood module's createMoodState is itself tested in mood.test.ts). */
const FRESH: MoodState = { mood: M.baseMood, criticalLatched: false, memoryUntilTick: NO_MEMORIES };

const others = (w: WorldState): ColonistId[] => w.colonistIds.filter((id) => id !== 'c1');
const solo = (w: WorldState): WorldState => withoutWork(w, others(w));
const moodOf = (w: WorldState, id: ColonistId = 'c1'): MoodState => must(w.moodById[id]);
const memOf = (w: WorldState, m: MoodMemoryId, id: ColonistId = 'c1'): number | null => moodOf(w, id).memoryUntilTick[m];
const jobOf = (w: WorldState, id: ColonistId = 'c1'): Job | null => w.jobById[id] ?? null;
const withHealth = (w: WorldState, id: ColonistId, patch: Partial<WorldState['healthById'][string]>): WorldState => ({
  ...w,
  healthById: { ...w.healthById, [id]: { ...must(w.healthById[id]), ...patch } },
});
/** The world moved so that the next simulated tick is a needsMood bucket tick (WLD-17). */
const atBucket = (w: WorldState, hours = 0): WorldState => ({ ...w, tick: BUCKET + hours * tph });
const mealOf = (events: readonly SimEvent[]) => eventsOf(events, 'mealEaten')[0];

describe('WLD-21 / WLD-116 moodById table', () => {
  it('createWorld: every colonist starts at MOOD-01 (base mood, unlatched, every memory null)', () => {
    expect(Object.keys(W0.moodById).sort()).toEqual([...W0.colonistIds].sort());
    for (const id of W0.colonistIds) expect(W0.moodById[id]).toEqual(FRESH);
  });

  it('spawnColonist adds a fresh MoodState; removeColonist deletes it', () => {
    const s = spawnColonist(
      W0,
      { position: { x: HATCH.x + 0.5, y: HATCH.y + 0.5 }, skills: must(W0.skillsById.c1), health: must(W0.healthById.c1) },
      cfg,
    );
    expect(s.world.moodById[s.colonistId]).toEqual(FRESH);
    expect(removeColonist(s.world, s.colonistId).moodById[s.colonistId]).toBeUndefined();
  });
});

describe('MOOD-17 memories recorded by the world (stage 4)', () => {
  /** c1 hungry (normal meal), c1 a few tiles from the hatch, the shelter holding only `food`. */
  const hungry = (food: Partial<Record<'rice' | 'wildBerry' | 'preservedMeal' | 'fineMeal', number>>, table: boolean) => {
    let w = withStorage(solo(W0), { preservedMeal: 0, ...food });
    w = withNeeds(w, { hunger: 22 }, ['c1']);
    w = { ...w, positionById: { ...w.positionById, c1: centerOf(at(-3, 1)) } };
    if (!table) return { world: w, tableId: null };
    const b = withBuildings(w, [{ kind: 'table', pos: at(3, 3) }]);
    return { world: b.world, tableId: must(b.ids[0]) };
  };

  it('fixture: raw rice maps to ateRawFood, fine meals to ateFineMeal; berries / preserved meals to no meal memory', () => {
    expect(M.mealMemoryByItem.rice).toBe('ateRawFood');
    expect(M.mealMemoryByItem.fineMeal).toBe('ateFineMeal');
    expect(M.mealMemoryByItem.wildBerry).toBeUndefined();
    expect(M.mealMemoryByItem.preservedMeal).toBeUndefined();
  });

  it('at a table: the item memory ends hours × tph after the last unit; no ateWithoutTable', () => {
    const { world } = hungry({ rice: 6 }, true);
    const r = runUntil(world, (_x, ev) => mealOf(ev) !== undefined, 4000);
    const meal = must(mealOf(r.events));
    expect(memOf(r.world, 'ateRawFood')).toBe(meal.tick + hoursOf('ateRawFood'));
    expect(memOf(r.world, 'ateWithoutTable')).toBeNull();
  });

  it('without a table: the item memory AND ateWithoutTable (both refreshed per unit, last unit wins)', () => {
    const { world } = hungry({ rice: 6 }, false);
    const r = runUntil(world, (_x, ev) => mealOf(ev) !== undefined, 4000);
    const meal = must(mealOf(r.events));
    expect(memOf(r.world, 'ateRawFood')).toBe(meal.tick + hoursOf('ateRawFood'));
    expect(memOf(r.world, 'ateWithoutTable')).toBe(meal.tick + hoursOf('ateWithoutTable'));
  });

  it('a fine meal without a table records ateFineMeal and ateWithoutTable (MOOD 4-7 row)', () => {
    const { world } = hungry({ fineMeal: 2 }, false);
    const r = runUntil(world, (_x, ev) => mealOf(ev) !== undefined, 4000);
    const meal = must(mealOf(r.events));
    expect(memOf(r.world, 'ateFineMeal')).toBe(meal.tick + hoursOf('ateFineMeal'));
    expect(memOf(r.world, 'ateWithoutTable')).toBe(meal.tick + hoursOf('ateWithoutTable'));
  });

  it('a preserved meal or berries without a table record only ateWithoutTable (no meal memory item)', () => {
    for (const food of [{ preservedMeal: 2 }, { wildBerry: 6 }]) {
      const { world } = hungry(food, false);
      const r = runUntil(world, (_x, ev) => mealOf(ev) !== undefined, 4000);
      const meal = must(mealOf(r.events));
      expect(moodOf(r.world).memoryUntilTick).toEqual({ ...NO_MEMORIES, ateWithoutTable: meal.tick + hoursOf('ateWithoutTable') });
    }
  });

  it('the table demolished before arrival: eaten anyway, recorded as without a table (WLD-113)', () => {
    const { world, tableId } = hungry({ rice: 6 }, true);
    const carrying = runUntil(world, (x) => {
      const j = jobOf(x);
      return j?.kind === 'eat' && j.stage === 'toTable';
    }, 2000).world;
    const r = runUntil(withDemolished(carrying, must(tableId)), (_x, ev) => mealOf(ev) !== undefined, 4000);
    const meal = must(mealOf(r.events));
    expect(memOf(r.world, 'ateWithoutTable')).toBe(meal.tick + hoursOf('ateWithoutTable'));
  });

  it('a unit cancelled mid-way records nothing (the unit was not eaten)', () => {
    const { world } = hungry({ rice: 6 }, false);
    const eating = runUntil(world, (x) => {
      const j = jobOf(x);
      return j?.kind === 'eat' && j.stage === 'eat';
    }, 2000).world;
    const r = step(eating, [{ type: 'moveColonist', colonistId: 'c1', ...at(-3, 1) }]);
    expect(jobOf(r.world)?.kind).not.toBe('eat');
    expect(moodOf(r.world).memoryUntilTick).toEqual(NO_MEMORIES);
  });

  it('bed sleep ending by shouldWake (rest 100) records wellRested; a bed sleep cut short records nothing', () => {
    const b = withBuildings(solo(W0), [{ kind: 'bed', pos: at(2, -3) }]);
    const w = withNeeds(b.world, { rest: N.rest.sleepAtOrBelow - 5 }, ['c1']);
    const asleep = runUntil(w, (x) => {
      const j = jobOf(x);
      return j?.kind === 'sleep' && j.stage === 'sleep';
    }, 300).world;
    const nearlyRested = withNeeds(asleep, { rest: 99.99 }, ['c1']);
    const woke = runUntil(nearlyRested, (x) => jobOf(x)?.kind !== 'sleep', tph).world;
    expect(memOf(woke, 'wellRested')).toBe(woke.tick - 1 + hoursOf('wellRested'));
    expect(memOf(woke, 'sleptOnFloor')).toBeNull();
    const cut = step(step(asleep).world, [{ type: 'moveColonist', colonistId: 'c1', ...at(-3, 1) }]).world;
    expect(moodOf(cut).memoryUntilTick).toEqual(NO_MEMORIES);
  });

  it('floor sleep records sleptOnFloor whatever ends it (here a move order after one sleeping tick)', () => {
    const w = withNeeds(solo(W0), { rest: 20 }, ['c1']);
    const asleep = runUntil(w, (x) => {
      const j = jobOf(x);
      return j?.kind === 'sleep' && j.stage === 'sleep';
    }, 300).world;
    const slept = step(asleep).world;
    const r = step(slept, [{ type: 'moveColonist', colonistId: 'c1', ...at(-3, 1) }]).world;
    expect(memOf(r, 'sleptOnFloor')).toBe(slept.tick + hoursOf('sleptOnFloor'));
    expect(memOf(r, 'wellRested')).toBeNull();
  });
});

describe('MOOD-24 hourly update in the needsMood bucket (after AI-34)', () => {
  /** Everyone idle and fed; c1 at mood 90 (above any target: no positive factor can be active at start). */
  const high = (): WorldState => withMood(solo(W0), 'c1', { mood: 90 });

  it('non-bucket ticks never touch moodById (same object); the bucket tick converges by at most fallPerHour', () => {
    const w = high();
    const before = run(w, BUCKET).world; // simulates ticks 0 .. BUCKET - 1
    expect(before.moodById).toBe(w.moodById);
    const target = must(api.getColonistMoodTarget(before, 'c1', cfg));
    expect(target).toBeLessThanOrEqual(90 - M.fallPerHour); // fixture guard: fall is not capped by the target
    const after = step(before).world; // simulates tick BUCKET
    expect(moodOf(after).mood).toBe(90 - M.fallPerHour);
    const between = run(after, tph - 1).world;
    expect(between.moodById).toBe(after.moodById);
    expect(moodOf(step(between).world).mood).toBe(Math.max(target, 90 - 2 * M.fallPerHour));
  });

  it('MOOD-21 no overshoot: 3 below the target rises by 3 only', () => {
    const w = atBucket(solo(W0));
    const target = must(api.getColonistMoodTarget(w, 'c1', cfg));
    const r = step(withMood(w, 'c1', { mood: target - 3 })).world;
    expect(moodOf(r).mood).toBe(target);
  });

  it('expired memories are cleared to null at the bucket (until <= tick); active ones are kept', () => {
    const w = atBucket(solo(W0));
    const memories = { ...NO_MEMORIES, sleptOnFloor: w.tick, ateRawFood: w.tick + 1 };
    const r = step(withMood(w, 'c1', { memoryUntilTick: memories })).world;
    expect(moodOf(r).memoryUntilTick).toEqual({ ...NO_MEMORIES, ateRawFood: w.tick + 1 });
  });

  /** Target < critical.enterBelow: starving, severe malnutrition and three negative memories, nothing positive. */
  const grim = (mood: number, criticalLatched: boolean): WorldState => {
    let w = atBucket(withStorage(solo(W0), { preservedMeal: 0 }));
    w = withNeeds(w, { hunger: 0 } satisfies Partial<NeedsState>, ['c1']);
    w = withHealth(w, 'c1', { malnutrition: N.malnutrition.stages.severe.from + 0.05 });
    const far = w.tick + 100 * tph;
    return withMood(w, 'c1', {
      mood,
      criticalLatched,
      memoryUntilTick: { ...NO_MEMORIES, sleptOnFloor: far, ateRawFood: far, ateWithoutTable: far },
    });
  };

  it('MOOD-23 entering critical: moodCritical { colonistId, mood } once (cause mood) and the latch is set', () => {
    const w = grim(M.critical.enterBelow + 1, false);
    expect(must(api.getColonistMoodTarget(w, 'c1', cfg))).toBeLessThan(M.critical.enterBelow); // fixture guard
    const r = step(w);
    const mood = moodOf(r.world);
    expect(mood.mood).toBeLessThan(M.critical.enterBelow);
    expect(mood.criticalLatched).toBe(true);
    expect(noIds(eventsOf(r.events, 'moodCritical'))).toEqual([
      { tick: w.tick, kind: 'moodCritical', causeKey: 'mood', payload: { colonistId: 'c1', mood: mood.mood } },
    ]);
    // the next bucket: still critical, latched -> no second event
    const next = run(r.world, tph);
    expect(eventsOf(next.events, 'moodCritical')).toEqual([]);
    expect(moodOf(next.world).criticalLatched).toBe(true);
  });

  it('MOOD-23 hysteresis: latched below resetAtOrAbove stays latched (no event); reaching it unlatches silently', () => {
    const stay = step(grim(M.critical.resetAtOrAbove - 1, true));
    expect(eventsOf(stay.events, 'moodCritical')).toEqual([]);
    expect(moodOf(stay.world).criticalLatched).toBe(true);
    // good conditions: the target is far above, the mood rises past resetAtOrAbove -> unlatched, no event
    const good = withMood(atBucket(solo(W0)), 'c1', { mood: M.critical.enterBelow + 1, criticalLatched: true });
    const up = step(good);
    expect(moodOf(up.world).mood).toBeGreaterThanOrEqual(M.critical.resetAtOrAbove);
    expect(moodOf(up.world).criticalLatched).toBe(false);
    expect(eventsOf(up.events, 'moodCritical')).toEqual([]);
  });

  it('MOOD-24 an incapacitated colonist is still updated (no work talent)', () => {
    let w = atBucket(solo(W0));
    w = withHealth(w, 'c1', { malnutrition: 0.99 });
    w = withMood(w, 'c1', { mood: 90 });
    const r = step(w).world;
    expect(moodOf(r).mood).toBeLessThan(90);
  });
});

describe('MOOD-41 world mood queries', () => {
  it('unknown colonist: no input, no factors, no target', () => {
    expect(api.getColonistMoodFactorInput(W0, 'nobody', cfg)).toBeNull();
    expect(api.getColonistMoodFactors(W0, 'nobody', cfg)).toEqual([]);
    expect(api.getColonistMoodTarget(W0, 'nobody', cfg)).toBeNull();
  });

  it('WLD-116 input: tick, rest and the stored memories are read from the world; idle -> workTalent null', () => {
    const memories = { ...NO_MEMORIES, ateRawFood: W0.tick + 10 };
    const w = withNeeds(withMood(W0, 'c1', { memoryUntilTick: memories }), { rest: 42 }, ['c1']);
    const input = must(api.getColonistMoodFactorInput(w, 'c1', cfg));
    expect(input.tick).toBe(w.tick);
    expect(input.rest).toBe(42);
    expect(input.memoryUntilTick).toEqual(memories);
    expect(input.workTalent).toBeNull();
    expect(api.getColonistWorkTalent(w, 'c1', cfg)).toBeNull();
  });

  it('MOOD-15 the talent of the current job skill (travel included): a passionate chopper gets workPassion', () => {
    const tree = nearestTree(W0.map);
    const w = withSkill(solo(W0), 'c1', 'plants', { talent: 'passion' });
    const r = runUntil(w, (x) => jobOf(x)?.kind === 'harvest', 50, [{ type: 'designateHarvest', designation: 'chop', tiles: [tree] }]);
    expect(api.getColonistWorkTalent(r.world, 'c1', cfg)).toBe('passion');
    expect(api.getColonistMoodFactors(r.world, 'c1', cfg)).toContainEqual({ id: 'workPassion', value: M.factors.workPassion });
  });
});
