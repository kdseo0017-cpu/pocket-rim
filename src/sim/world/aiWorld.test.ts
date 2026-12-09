/**
 * W2-3 autonomous work AI in the world (docs/spec/ai.md AI-02 · AI-10 · AI-20~25 · AI-33/34, WLD-110 rev.).
 * Pure layer rules are pinned in src/sim/ai/ai.test.ts; these tests pin how the world applies them (AI-25).
 */
import { describe, expect, it } from 'vitest';
import type { SkillId } from '../ai/types';
import * as worldModule from './index';
import type { AiWorldApi, ColonistId, Job, SimCommand, WorldState } from './types';
import {
  W0,
  at,
  atHour,
  cfg,
  eventsOf,
  idxOf,
  must,
  nearestTree,
  run,
  runUntil,
  step,
  tileOfColonist,
  withBuildings,
  withItem,
  withNeeds,
  withSchedule,
  withSkill,
  withStorage,
  withoutRaids,
  withoutWork,
} from './testHelpers';

/** W2-3 phase-1 contract: the world gains these functions in phase 2 (the cast keeps typecheck green). */
const api = worldModule as unknown as AiWorldApi;
const tph = cfg.world.ticksPerGameHour;
const N = cfg.needs;
const P = cfg.ai.preempt;
const S = cfg.ai.schedule;
const bucketOffset = cfg.world.hourlyOffsets.needsMood;

const others = (w: WorldState, keep: ColonistId = 'c1'): ColonistId[] => w.colonistIds.filter((id) => id !== keep);
/** c1 alone at work (the others never take work jobs; their needs start full). */
const solo = (w: WorldState): WorldState => withoutWork(w, others(w));
const jobOf = (w: WorldState, id: ColonistId = 'c1'): Job | null => w.jobById[id] ?? null;
const sleepJob = (w: WorldState, id: ColonistId = 'c1'): Extract<Job, { kind: 'sleep' }> | null => {
  const job = jobOf(w, id);
  return job?.kind === 'sleep' ? job : null;
};
const isAsleep = (w: WorldState, id: ColonistId = 'c1'): boolean => sleepJob(w, id)?.stage === 'sleep';
const withHealth = (w: WorldState, id: ColonistId, patch: Partial<WorldState['healthById'][string]>): WorldState => ({
  ...w,
  healthById: { ...w.healthById, [id]: { ...must(w.healthById[id]), ...patch } },
});
/** No food anywhere (the starting storage holds preserved meals only). */
const STARVED = { preservedMeal: 0 } as const;
const chop = (): SimCommand => ({ type: 'designateHarvest', designation: 'chop', tiles: [nearestTree(W0.map)] });
const setPolicy = (policy: 'feast' | 'standard' | 'ration'): SimCommand => ({ type: 'setFoodPolicy', colonistId: 'c1', policy });

/** c1 asleep on the floor (normal sleep started at 06:00 with rest 20), then `patch` applied. */
function asleepFloor(patch: Parameters<typeof withNeeds>[1] = {}): WorldState {
  const w = runUntil(withNeeds(solo(W0), { rest: 20 }, ['c1']), (x) => isAsleep(x), 50).world;
  return withNeeds(w, patch, ['c1']);
}

/** c1 in emergencyWork at 08:00 (work slot), asleep from an emergency critical sleep (exhaustion 0.9, rest 0). */
function asleepEmergency(): WorldState {
  let w = withSchedule(atHour(solo(W0), 8), 'emergencyWork', ['c1']);
  w = withHealth(withNeeds(w, { rest: 0 }, ['c1']), 'c1', { exhaustion: 0.9 });
  return runUntil(w, (x) => isAsleep(x), 50).world;
}

/** c1 carrying 10 stone toward storage (haul toStorage, AI-23 protected); the others never haul. */
function loadedHaul(w: WorldState = solo(W0)): WorldState {
  const loaded = runUntil(withItem(w, 'stone', 10, idxOf(at(3, 0))), (x) => x.carryById.c1 !== null, 100).world;
  expect(jobOf(loaded)).toMatchObject({ kind: 'haul', stage: 'toStorage' });
  return loaded;
}

/** c1 harvesting (chop) the nearest tree, the others never take growing work. */
function harvesting(w: WorldState = solo(W0)): WorldState {
  const r = step(w, [chop()]).world;
  expect(jobOf(r)).toMatchObject({ kind: 'harvest', target: idxOf(nearestTree(W0.map)) });
  return r;
}

// ---------------------------------------------------------------------------
// AI-02 schedule getters
// ---------------------------------------------------------------------------

describe('AI-02 schedule preset and slot in the world', () => {
  it('AI-02 effective preset = schedulePresetById entry ?? defaultPreset', () => {
    for (const id of W0.colonistIds) expect(api.getColonistSchedulePreset(W0, id, cfg)).toBe(cfg.ai.defaultPreset);
    const night = withSchedule(W0, 'nightShift', ['c2']);
    expect(api.getColonistSchedulePreset(night, 'c2', cfg)).toBe('nightShift');
    expect(api.getColonistSchedulePreset(night, 'c1', cfg)).toBe(cfg.ai.defaultPreset);
  });

  it('AI-02 current slot = presets[preset][getGameTime(world.tick).hour] (tick 0 = 06:00 anything)', () => {
    expect(api.getColonistScheduleSlot(W0, 'c1', cfg)).toBe('anything');
    for (let h = 0; h < cfg.world.hoursPerGameDay; h++) {
      const w = withSchedule(atHour(W0, h), 'nightShift', ['c2']);
      expect(api.getColonistScheduleSlot(w, 'c1', cfg), `standard ${h}`).toBe(cfg.ai.presets.standard[h]);
      expect(api.getColonistScheduleSlot(w, 'c2', cfg), `nightShift ${h}`).toBe(cfg.ai.presets.nightShift[h]);
      // The last tick of the hour still belongs to it.
      const last = { ...w, tick: w.tick + tph - 1 };
      expect(api.getColonistScheduleSlot(last, 'c1', cfg), `standard ${h} last tick`).toBe(cfg.ai.presets.standard[h]);
    }
  });
});

// ---------------------------------------------------------------------------
// AI-10 / AI-33 job -> work column / skill
// ---------------------------------------------------------------------------

describe('AI-10 / AI-33 getJobWorkType · getJobSkill', () => {
  it('AI-10/33 non-designation jobs map through workConfig; eat / sleep / move have no column and no skill', () => {
    const W = cfg.work;
    const cases: ReadonlyArray<readonly [Job, string | null, SkillId | null]> = [
      [{ kind: 'build', reservedKey: 'k', blueprintKey: 'b', target: 1, stage: 'work' }, W.construction.workType, W.construction.skill],
      [
        { kind: 'deliver', reservedKey: 'k', blueprintKey: 'b', target: 1, resource: 'stone', amount: 1, source: { kind: 'storage' }, stage: 'toSite' },
        W.construction.workType,
        null,
      ],
      [{ kind: 'repair', reservedKey: 'k', buildingId: 1, stage: 'work', workDone: 0 }, W.construction.workType, W.construction.skill],
      [{ kind: 'haul', reservedKey: null, itemId: 'i1', destination: { kind: 'storage' }, slotKey: null, stage: 'toItem' }, W.hauling.workType, null],
      [{ kind: 'unload', reservedKey: 'k', itemKind: 'wood', amount: 1, tile: 1, stage: 'toStorage' }, W.hauling.workType, null],
      [{ kind: 'refuel', reservedKey: 'k', buildingId: 1, amount: 1, source: { kind: 'storage' }, stage: 'toStorage' }, W.hauling.workType, null],
      [{ kind: 'sow', reservedKey: 'k', target: 1, crop: 'rice', stage: 'work', workDone: 0 }, W.growing.workType, W.growing.skill],
      [{ kind: 'harvestCrop', reservedKey: 'k', target: 1, stage: 'work', workDone: 0 }, W.growing.workType, W.growing.skill],
      [
        { kind: 'cook', reservedKey: 'k', buildingId: 1, billId: 1, recipe: 'simpleMeal', ingredients: [], fetched: 0, stage: 'fetch', workDone: 0 },
        W.cooking.workType,
        W.cooking.skill,
      ],
      // W2-4 RES-25 / AI-33: research trains the research skill on the research work column (workConfig.research).
      [{ kind: 'research', reservedKey: 'bench:1', benchId: 1, stage: 'work', sessionTicks: 0 }, W.research.workType, W.research.skill],
      [
        {
          kind: 'eat',
          reservedKey: null,
          source: { kind: 'storage' },
          itemKind: 'preservedMeal',
          stage: 'eat',
          progress: 0,
          unitsEaten: 0,
          resumeSleep: false,
          resumeSleepEmergency: false,
          table: null,
          plannedUnits: 1,
        },
        null,
        null,
      ],
      [{ kind: 'sleep', reservedKey: null, bedId: null, target: 1, stage: 'sleep', emergency: false }, null, null],
      [{ kind: 'move', reservedKey: null, goal: 1 }, null, null],
    ];
    for (const [job, workType, skill] of cases) {
      expect(api.getJobWorkType(W0, job, cfg), job.kind).toBe(workType);
      expect(api.getJobSkill(W0, job, cfg), job.kind).toBe(skill);
    }
  });

  it('AI-10/33 harvest -> designationWork[designation kind]; null once the designation is gone', () => {
    const w = harvesting();
    const job = must(jobOf(w));
    expect(api.getJobWorkType(w, job, cfg)).toBe(cfg.work.designationWork.chop.workType);
    expect(api.getJobSkill(w, job, cfg)).toBe(cfg.work.designationWork.chop.skill);
    const gone: WorldState = { ...w, map: { ...w.map, designations: {} } };
    expect(api.getJobWorkType(gone, job, cfg)).toBeNull();
    expect(api.getJobSkill(gone, job, cfg)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// AI-03 / AI-04 / AI-21 sleep and the schedule
// ---------------------------------------------------------------------------

describe('AI-03/04/21 sleep and the schedule', () => {
  it('AI-04 work slot: rest <= 25 does not start a normal sleep (idle); rest 0 starts a critical sleep (emergency false)', () => {
    const work = atHour(solo(W0), 8);
    expect(cfg.ai.presets.standard[8]).toBe('work');
    const tired = step(withNeeds(work, { rest: N.rest.sleepAtOrBelow - 5 }, ['c1'])).world;
    expect(jobOf(tired)).toBeNull();
    const spent = step(withNeeds(work, { rest: 0 }, ['c1'])).world;
    expect(sleepJob(spent)).toMatchObject({ kind: 'sleep', emergency: false });
  });

  it('AI-03 sleep slot: bedtime when rest < 75; rest 75 stays awake', () => {
    const night = atHour(solo(W0), 22);
    expect(cfg.ai.presets.standard[22]).toBe('sleep');
    expect(sleepJob(step(withNeeds(night, { rest: S.sleepSlotStartBelow - 1 }, ['c1'])).world)).toMatchObject({ emergency: false });
    expect(jobOf(step(withNeeds(night, { rest: S.sleepSlotStartBelow }, ['c1'])).world)).toBeNull();
    // The others (rest 100) stay up.
    expect(jobOf(step(night).world, 'c2')).toBeNull();
  });

  it('AI-21 a sleeper keeps sleeping into the work slot until rest 100 (full-rest lock)', () => {
    // PR-W3-2A: 05:00 is day 2 — the first-raid window (STY-10); a calm storyteller keeps the sleep test raid-free.
    const w = withNeeds(atHour(solo(withoutRaids(W0)), 5), { rest: 50 }, ['c1']);
    const asleep = runUntil(w, (x) => isAsleep(x), 50).world;
    const workHour = run(asleep, 3 * tph).world; // 08:xx, work slot
    expect(api.getColonistScheduleSlot(workHour, 'c1', cfg)).toBe('work');
    expect(isAsleep(workHour)).toBe(true);
    expect(must(workHour.needsById.c1).rest).toBeLessThan(N.rest.wakeAtOrAbove);
    const woke = runUntil(workHour, (x) => !isAsleep(x), 10 * tph).world;
    expect(must(woke.needsById.c1).rest).toBeGreaterThan(99.9);
  });

  it('AI-04/25 a sleep travel started before the work slot keeps going after 07:00 (no new rule cancels it)', () => {
    const b = withBuildings(solo(W0), [{ kind: 'bed', pos: at(2, -3) }]);
    const seven = atHour(b.world, 7);
    const w = withNeeds({ ...seven, tick: seven.tick - 1 }, { rest: 20 }, ['c1']);
    const first = step(w).world;
    expect(sleepJob(first)).toMatchObject({ stage: 'travel', bedId: must(b.ids[0]), emergency: false });
    const inWork = step(first).world;
    expect(api.getColonistScheduleSlot(inWork, 'c1', cfg)).toBe('work');
    expect(sleepJob(inWork)).toMatchObject({ bedId: must(b.ids[0]) });
    expect(runUntil(inWork, (x) => isAsleep(x), 300).world.reservations[`bed:${must(b.ids[0])}`]).toBe('c1');
  });

  it('AI-21 emergencyWork: rest 0 alone keeps working; exhaustion >= 0.85 starts an emergency sleep', () => {
    let w = withSchedule(atHour(solo(W0), 8), 'emergencyWork', ['c1']);
    w = withNeeds(w, { rest: 0 }, ['c1']);
    expect(jobOf(step(withHealth(w, 'c1', { exhaustion: 0.8 })).world)).toBeNull();
    expect(sleepJob(step(withHealth(w, 'c1', { exhaustion: 0.9 })).world)).toMatchObject({ kind: 'sleep', emergency: true });
  });

  it('AI-21 emergency sleep ends outside the sleep slot at rest >= 25 AND exhaustion < 0.85', () => {
    const asleep = asleepEmergency();
    expect(sleepJob(asleep)).toMatchObject({ emergency: true, stage: 'sleep' });
    const ready = withHealth(withNeeds(asleep, { rest: P.emergencyWakeRestAtOrAbove }, ['c1']), 'c1', { exhaustion: 0.5 });
    expect(jobOf(step(ready).world)?.kind).not.toBe('sleep');
    // Still tired, still exhausted, or in the sleep slot -> keeps sleeping.
    const lowRest = withHealth(withNeeds(asleep, { rest: P.emergencyWakeRestAtOrAbove - 1 }, ['c1']), 'c1', { exhaustion: 0.5 });
    expect(isAsleep(step(lowRest).world)).toBe(true);
    const exhausted = withHealth(withNeeds(asleep, { rest: 60 }, ['c1']), 'c1', { exhaustion: 0.9 });
    expect(isAsleep(step(exhausted).world)).toBe(true);
    const sleepSlot = { ...ready, tick: atHour(ready, 2).tick };
    expect(cfg.ai.presets.emergencyWork[2]).toBe('sleep');
    expect(isAsleep(step(sleepSlot).world)).toBe(true);
  });

  it('AI-21 a normal (non-emergency) sleep never ends early: rest 60 in the work slot keeps sleeping', () => {
    const asleep = withNeeds(asleepFloor(), { rest: 60 }, ['c1']);
    const work = { ...asleep, tick: atHour(asleep, 8).tick };
    expect(isAsleep(step(work).world)).toBe(true);
  });

  it('AI-21 the emergency flag is kept when the preset changes after the sleep started', () => {
    const asleep = asleepEmergency();
    const r = step(asleep, [{ type: 'setSchedulePreset', colonistId: 'c1', preset: 'standard' }]).world;
    expect(sleepJob(r)).toMatchObject({ emergency: true });
  });
});

// ---------------------------------------------------------------------------
// AI-22 critical meal wakes sleepers
// ---------------------------------------------------------------------------

describe('AI-22 critical meal wakes a sleeper (every policy)', () => {
  it('AI-22 feast / standard / ration sleepers at hunger 0 wake and eat (resumeSleep, emergency false)', () => {
    for (const policy of ['feast', 'standard', 'ration'] as const) {
      const r = step(asleepFloor({ hunger: 0 }), [setPolicy(policy)]).world;
      expect(jobOf(r), policy).toMatchObject({ kind: 'eat', resumeSleep: true, resumeSleepEmergency: false });
    }
  });

  it('AI-22 / NDS-22 a ration sleeper within 23 h of the last meal start keeps sleeping at hunger 0', () => {
    const asleep = asleepFloor({ hunger: 0 });
    const recent = withNeeds(asleep, { lastMealStartTick: asleep.tick - 1 }, ['c1']);
    expect(isAsleep(step(recent, [setPolicy('ration')]).world)).toBe(true);
  });

  it('AI-22 the malnutrition branch wakes (malnutrition >= 0.40 AND hunger < 15); a warning meal alone does not', () => {
    const warning = asleepFloor({ hunger: P.warningHungerBelow - 5 });
    expect(isAsleep(run(warning, 3).world)).toBe(true);
    const critical = withHealth(warning, 'c1', { malnutrition: 0.5 });
    expect(jobOf(step(critical).world)).toMatchObject({ kind: 'eat', resumeSleep: true });
  });

  it('AI-22 / AI-24 no food: the sleeper keeps sleeping at hunger 0', () => {
    const r = step(withStorage(asleepFloor({ hunger: 0 }), STARVED)).world;
    expect(isAsleep(r)).toBe(true);
  });

  it('AI-22 the resumed sleep inherits the emergency flag (resumeSleepEmergency)', () => {
    const hungry = withNeeds(asleepEmergency(), { hunger: 0 }, ['c1']);
    const woke = step(hungry).world;
    expect(jobOf(woke)).toMatchObject({ kind: 'eat', resumeSleep: true, resumeSleepEmergency: true });
    const back = runUntil(woke, (x) => jobOf(x)?.kind === 'sleep', 2 * tph);
    expect(eventsOf(back.events, 'mealEaten').map((e) => e.payload.colonistId)).toEqual(['c1']);
    expect(sleepJob(back.world)).toMatchObject({ emergency: true });
  });
});

// ---------------------------------------------------------------------------
// AI-20 / AI-23 / AI-25 forced vs soft pre-emption
// ---------------------------------------------------------------------------

describe('AI-20/23/25 pre-emption of work jobs', () => {
  it('AI-23 a soft normal meal leaves a protected haul (toStorage) alone; a forced warning meal cancels it (load dropped)', () => {
    const loaded = loadedHaul();
    const soft = step(withNeeds(loaded, { hunger: N.policies.standard.startAtOrBelow - 5 }, ['c1'])).world;
    expect(jobOf(soft)).toMatchObject({ kind: 'haul', stage: 'toStorage' });
    expect(soft.carryById.c1).not.toBeNull();
    const forced = step(withNeeds(loaded, { hunger: P.warningHungerBelow - 5 }, ['c1'])).world;
    expect(jobOf(forced)).toMatchObject({ kind: 'eat', resumeSleep: false });
    expect(forced.carryById.c1).toBeNull();
    const here = tileOfColonist(forced, 'c1');
    expect(Object.values(forced.items).filter((i) => i.tile === here && i.itemKind === 'stone').map((i) => i.amount)).toEqual([10]);
  });

  it('AI-23 a soft normal meal cancels an unprotected harvest (designation kept) and an empty-handed haul (toItem)', () => {
    const w = harvesting();
    const r = step(withNeeds(w, { hunger: N.policies.standard.startAtOrBelow - 5 }, ['c1'])).world;
    expect(jobOf(r)).toMatchObject({ kind: 'eat' });
    expect(Object.keys(r.map.designations)).toEqual(Object.keys(w.map.designations));
    const toItem = step(withItem(solo(W0), 'stone', 10, idxOf(at(6, 0)))).world;
    expect(jobOf(toItem)).toMatchObject({ kind: 'haul', stage: 'toItem' });
    expect(jobOf(step(withNeeds(toItem, { hunger: N.policies.standard.startAtOrBelow - 5 }, ['c1'])).world)).toMatchObject({ kind: 'eat' });
  });

  it('AI-25 an eat job is never pre-empted (rest 0 waits for the meal to end); a move command is never pre-empted', () => {
    const hungry = withNeeds(solo(W0), { hunger: N.policies.standard.startAtOrBelow - 5 }, ['c1']);
    const eating = runUntil(hungry, (x) => jobOf(x)?.kind === 'eat' && (jobOf(x) as Extract<Job, { kind: 'eat' }>).stage === 'eat', 300).world;
    expect(jobOf(step(withNeeds(eating, { rest: 0 }, ['c1'])).world)?.kind).toBe('eat');
    const goal = at(8, 0);
    const moving = step(solo(W0), [{ type: 'moveColonist', colonistId: 'c1', ...goal }]).world;
    expect(jobOf(moving)?.kind).toBe('move');
    expect(jobOf(step(withNeeds(moving, { hunger: 0 }, ['c1'])).world)?.kind).toBe('move');
  });

  it('AI-25 sleep travel: a higher meal layer cancels it; a lower one does not', () => {
    const b = withBuildings(solo(W0), [{ kind: 'bed', pos: at(2, -3) }]);
    // Normal sleep travel (2-3) vs a normal meal (2-2, above) -> eat.
    const normal = step(withNeeds(b.world, { rest: 20 }, ['c1'])).world;
    expect(sleepJob(normal)).toMatchObject({ stage: 'travel' });
    expect(jobOf(step(withNeeds(normal, { hunger: N.policies.standard.startAtOrBelow - 5 }, ['c1'])).world)).toMatchObject({ kind: 'eat' });
    // Critical sleep travel (1-3, rest 0) vs a warning meal (2-1, below) -> keeps going; vs a critical meal (1-2) -> eat.
    const critical = step(withNeeds(b.world, { rest: 0 }, ['c1'])).world;
    expect(sleepJob(critical)).toMatchObject({ stage: 'travel' });
    expect(sleepJob(step(withNeeds(critical, { hunger: P.warningHungerBelow - 5 }, ['c1'])).world)).toMatchObject({ stage: 'travel' });
    expect(jobOf(step(withNeeds(critical, { hunger: 0 }, ['c1'])).world)).toMatchObject({ kind: 'eat' });
  });

  it('AI-24 no food: the meal layers fall through in the same tick (critical sleep at rest 0, else work); food back -> meal next tick', () => {
    const starved = withStorage(solo(W0), STARVED);
    const sleepy = step(withNeeds(starved, { hunger: 0, rest: 0 }, ['c1'])).world;
    expect(sleepJob(sleepy)).toMatchObject({ emergency: false });
    const working = step(withNeeds(starved, { hunger: 0 }, ['c1']), [chop()]).world;
    expect(jobOf(working)).toMatchObject({ kind: 'harvest' });
    // No "no food" memory: food appears -> the forced critical meal cancels the harvest on the next tick.
    const fed = step(withStorage(working, { preservedMeal: 5 })).world;
    expect(jobOf(fed)).toMatchObject({ kind: 'eat' });
  });
});

// ---------------------------------------------------------------------------
// AI-05 recreation slot (dual threshold)
// ---------------------------------------------------------------------------

describe('AI-05 recreation slot (resume 90 / pre-empt 85)', () => {
  const evening = (): WorldState => atHour(solo(W0), 19);

  it('AI-05 recreation < 90 takes no new work (idle); >= 90 works like a free slot', () => {
    expect(cfg.ai.presets.standard[19]).toBe('recreation');
    const low = step(withNeeds(evening(), { recreation: 70 }, ['c1']), [chop()]).world;
    expect(jobOf(low)).toBeNull();
    const band = step(withNeeds(evening(), { recreation: (S.recreationSlotPreemptBelow + S.recreationSlotResumeAtOrAbove) / 2 }, ['c1']), [
      chop(),
    ]).world;
    expect(jobOf(band)).toBeNull();
    const rested = step(withNeeds(evening(), { recreation: S.recreationSlotResumeAtOrAbove + 1 }, ['c1']), [chop()]).world;
    expect(jobOf(rested)).toMatchObject({ kind: 'harvest' });
  });

  it('AI-05 a running harvest: recreation 87 (85~90 band) keeps working; recreation 70 cancels it (designation kept)', () => {
    const w = harvesting(withNeeds(evening(), { recreation: 95 }, ['c1']));
    const band = step(withNeeds(w, { recreation: 87 }, ['c1'])).world;
    expect(jobOf(band)).toMatchObject({ kind: 'harvest' });
    const low = step(withNeeds(w, { recreation: 70 }, ['c1'])).world;
    expect(jobOf(low)).toBeNull();
    expect(Object.keys(low.map.designations)).toEqual(Object.keys(w.map.designations));
  });

  it('AI-05/23 recreation 70 leaves a protected haul (toStorage) alone', () => {
    const loaded = loadedHaul(withNeeds(evening(), { recreation: 95 }, ['c1']));
    const r = step(withNeeds(loaded, { recreation: 70 }, ['c1'])).world;
    expect(jobOf(r)).toMatchObject({ kind: 'haul', stage: 'toStorage' });
  });
});

// ---------------------------------------------------------------------------
// AI-33 XP in the world · AI-34 hourly decay
// ---------------------------------------------------------------------------

describe('AI-33 work XP in the world', () => {
  /** c1 in the harvest work stage at 08:xx (far from the needsMood bucket). */
  function working(w: WorldState): WorldState {
    return runUntil(harvesting(w), (x) => jobOf(x)?.kind === 'harvest' && (jobOf(x) as Extract<Job, { kind: 'harvest' }>).stage === 'work', 300)
      .world;
  }
  const gainOf = (w: WorldState, skill: SkillId): number =>
    (cfg.ai.skill.baseXpPerHour / tph) * cfg.ai.skill.talents[must(w.skillTalentsById.c1)[skill]].xpMultiplier;

  it('AI-33 each work-stage progress tick adds base / tph × multiplier XP to the job skill and marks it worked', () => {
    const skill = cfg.work.designationWork.chop.skill;
    const w = working(withSkill(atHour(solo(W0), 8), 'c1', skill, { level: 2, xp: 0, talent: 'passion' }));
    const next = step(w).world;
    expect(jobOf(next)).toMatchObject({ kind: 'harvest', stage: 'work' });
    expect(must(next.skillXpById.c1)[skill] - must(w.skillXpById.c1)[skill]).toBeCloseTo(gainOf(next, skill), 9);
    expect(next.workedSkillsById.c1).toEqual([skill]);
    // Only the job's skill.
    for (const s of Object.keys(must(next.skillXpById.c1)) as SkillId[]) {
      if (s !== skill) expect(must(next.skillXpById.c1)[s], s).toBe(must(w.skillXpById.c1)[s]);
    }
  });

  it('AI-33 a work tick that crosses xpToNext levels the skill up in the world', () => {
    const skill = cfg.work.designationWork.chop.skill;
    const need = cfg.ai.skill.xpToNext[2] ?? NaN;
    const w = working(withSkill(atHour(solo(W0), 8), 'c1', skill, { level: 2, xp: 0, talent: 'none' }));
    const edge = withSkill(w, 'c1', skill, { xp: need - gainOf(w, skill) / 2 });
    const next = step(edge).world;
    expect(must(next.skillsById.c1)[skill]).toBe(3);
    expect(must(next.skillXpById.c1)[skill]).toBeCloseTo(gainOf(w, skill) / 2, 9);
  });

  it('AI-33 hauling trains no skill and marks nothing worked', () => {
    const loaded = loadedHaul(atHour(solo(W0), 8));
    const next = step(loaded).world;
    expect(next.skillXpById.c1).toEqual(loaded.skillXpById.c1);
    expect(next.workedSkillsById.c1).toEqual([]);
  });
});

describe('AI-34 hourly skill decay at the needsMood bucket', () => {
  /** c1 idle with passion plants 8 / 100 XP; tick = the needsMood bucket of the second hour minus `before`. */
  function decaying(before: number): WorldState {
    const w = withSkill(solo(W0), 'c1', 'plants', { level: 8, xp: 100, talent: 'passion' });
    return { ...w, tick: tph + bucketOffset - before };
  }
  const decay = must(cfg.ai.skill.talents.passion.decay);

  it('AI-34 only the needsMood bucket tick decays (xp -= xpPerHour)', () => {
    const off = step(decaying(1)).world;
    expect(must(off.skillXpById.c1).plants).toBe(100);
    const on = step(off).world;
    expect(must(on.skillXpById.c1).plants).toBe(100 - decay.xpPerHour);
    expect(must(on.skillsById.c1).plants).toBe(8);
  });

  it('AI-34 a skill worked since the last bucket is exempt; every workedSkillsById list is emptied by the bucket', () => {
    const w = decaying(0);
    const worked = { ...w, workedSkillsById: { ...w.workedSkillsById, c1: ['plants'] as const, c2: ['cooking'] as const } };
    const r = step(worked).world;
    expect(must(r.skillXpById.c1).plants).toBe(100);
    for (const id of r.colonistIds) expect(r.workedSkillsById[id], id).toEqual([]);
    // Off the bucket the lists are kept.
    const off = step({ ...worked, tick: worked.tick + 1 }).world;
    expect(off.workedSkillsById.c1).toEqual(['plants']);
  });

  it('AI-34 a dead colonist never decays; an incapacitated one does', () => {
    const w = decaying(0);
    // A real death (WLD-61 re-derives the life state from health every tick, so a bare lifeById 'dead' label with
    // healthy parts is not a dead colonist): torso destroyed in stage 1, dead in stage 5, then the bucket skips it.
    const killed = step(w, [{ type: 'debugDamageColonist', colonistId: 'c1', part: 'torso', amount: 1000 }]);
    expect(killed.world.lifeById.c1).toBe('dead');
    expect(must(killed.world.skillXpById.c1).plants).toBe(100);
    // Regression (W2-3 phase 2): still no decay one game hour later (the next needsMood bucket).
    const later = run(killed.world, tph).world;
    expect(later.lifeById.c1).toBe('dead');
    expect(must(later.skillXpById.c1).plants).toBe(100);
    // Exhaustion 100 % with rest 0 (no recovery) incapacitates (HLT-28).
    const down = step(withHealth(withNeeds(w, { rest: 0 }, ['c1']), 'c1', { exhaustion: 1 })).world;
    expect(down.lifeById.c1).toBe('incapacitated');
    expect(must(down.skillXpById.c1).plants).toBe(100 - decay.xpPerHour);
  });

  it('AI-34 dropping below fromLevel stops at the 90 % floor in the world', () => {
    const w = withSkill(decaying(0), 'c1', 'plants', { xp: 0 });
    const r = step(w).world;
    expect(must(r.skillsById.c1).plants).toBe(decay.fromLevel - 1);
    expect(must(r.skillXpById.c1).plants).toBe(Math.floor((cfg.ai.skill.xpToNext[decay.fromLevel - 1] ?? NaN) * cfg.ai.skill.decayFloorRatio));
  });
});
