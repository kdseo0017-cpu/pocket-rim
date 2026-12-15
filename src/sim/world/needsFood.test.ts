import { describe, expect, it } from 'vitest';
import * as foodModule from '../food';
import type { FoodApi, RecipeId } from '../food/types';
import { getCapacities } from '../health';
import type { ItemKindId } from '../items/types';
import { damageStructureAt, toTilePos } from '../map';
import type { TilePos } from '../map';
import * as needsModule from '../needs';
import type { NeedsApi, NeedsState } from '../needs/types';
import { createRngStreams } from '../rng';
import * as worldModule from './index';
import { createWorld, getWorkSpeed, removeColonist, spawnColonist } from './index';
import type { ColonistId, Job, NeedsFoodWorldApi, SimEvent, WorldState } from './types';
import {
  HATCH,
  SEED,
  W0,
  accessTilesOf,
  at,
  centerOf,
  cfg,
  eventsOf,
  expectReservationInvariant,
  idxOf,
  must,
  nearestTree,
  run,
  runUntil,
  step,
  tileOfColonist,
  withBuildingPatch,
  withBuildings,
  withBuilt,
  withDemolished,
  withItem,
  withNeeds,
  withPriorities,
  withSlots,
  withStockpile,
  withStorage,
  withZone,
  withoutWork,
} from './testHelpers';

// W2-2 phase-1 contracts: these modules gain their functions in phase 2 (the casts keep typecheck green).
const api = worldModule as unknown as NeedsFoodWorldApi;
const needsApi = needsModule as unknown as NeedsApi;
const foodApi = foodModule as unknown as FoodApi;

const tph = cfg.world.ticksPerGameHour;
const N = cfg.needs;
const foodOffset = cfg.world.hourlyOffsets.food;
const others = (w: WorldState, keep: ColonistId = 'c1'): ColonistId[] => w.colonistIds.filter((id) => id !== keep);
/** c1 alone at work (the others never take work jobs; their needs start full, so they stay put for hours). */
const solo = (w: WorldState): WorldState => withoutWork(w, others(w));
const jobOf = (w: WorldState, id: ColonistId = 'c1'): Job | null => w.jobById[id] ?? null;
const needsOf = (w: WorldState, id: ColonistId = 'c1'): NeedsState => must(w.needsById[id]);
const withHealth = (w: WorldState, id: ColonistId, patch: Partial<WorldState['healthById'][string]>): WorldState => ({
  ...w,
  healthById: { ...w.healthById, [id]: { ...must(w.healthById[id]), ...patch } },
});
const totalOf = (w: WorldState, kind: ItemKindId): number =>
  (w.storage[kind] ?? 0) +
  Object.values(w.items).reduce((s, it) => s + (it.itemKind === kind ? it.amount : 0), 0) +
  Object.values(w.carryById).reduce((s, c) => s + (c !== null && c.itemKind === kind ? c.amount : 0), 0);
const START_PRESERVED = must(cfg.world.startingStorage.preservedMeal);
/** No food anywhere. */
const STARVED = { preservedMeal: 0 } as const;
const row = (dx: number, dy: number, n: number): TilePos[] => Array.from({ length: n }, (_, i) => at(dx + i, dy));
const until = (w: WorldState, tick: number): { world: WorldState; events: SimEvent[] } => run(w, tick - w.tick);

describe('WLD-20/21 W2-2 world state', () => {
  it('createWorld: needs per colonist, default policies, no override / crops / bills, 15 preserved meals', () => {
    const w = createWorld(SEED, cfg);
    for (const id of w.colonistIds) {
      expect(w.needsById[id]).toEqual({ hunger: 100, rest: 100, recreation: 100, wellFedUntilTick: null, lastMealStartTick: null });
      expect(w.healthById[id]).toMatchObject({ malnutrition: 0, exhaustion: 0 });
    }
    expect(w.foodPolicyById).toEqual({});
    expect(w.rationOverride).toEqual({ mode: 'none' });
    expect(w.cropsByTile).toEqual({});
    expect(w.berryRegrowByTile).toEqual({});
    expect(w.billsByBuildingId).toEqual({});
    expect(w.nextBillSeq).toBe(1);
    expect(w.stockpileHaul).toEqual({ lastTick: null, lastTickByKind: {} });
    expect(w.storage.preservedMeal).toBe(START_PRESERVED);
    expect(w.storageFreshness.preservedMeal).toBeUndefined();
    expect(w.rng.colonist).toEqual(createRngStreams(SEED).colonist);
  });

  it('spawnColonist adds full needs; removeColonist deletes needs and policy entries', () => {
    const s = spawnColonist(
      W0,
      { position: { x: HATCH.x + 0.5, y: HATCH.y + 0.5 }, skills: must(W0.skillsById.c1), health: must(W0.healthById.c1) },
      cfg,
    );
    expect(s.world.needsById[s.colonistId]).toEqual(needsApi.createNeedsState());
    const withPolicy = step(s.world, [{ type: 'setFoodPolicy', colonistId: s.colonistId, policy: 'feast' }]).world;
    expect(withPolicy.foodPolicyById[s.colonistId]).toBe('feast');
    const removed = removeColonist(withPolicy, s.colonistId);
    expect(removed.needsById[s.colonistId]).toBeUndefined();
    expect(removed.foodPolicyById[s.colonistId]).toBeUndefined();
  });
});

describe('NDS-20 / ORD-50~52 food policy commands', () => {
  it('default = config default; personal policy; the override forces feast / ration and is lifted by none', () => {
    expect(api.getColonistFoodPolicy(W0, 'c1', cfg)).toBe(N.defaultPolicy);
    const personal = step(W0, [{ type: 'setFoodPolicy', colonistId: 'c1', policy: 'feast' }]).world;
    expect(api.getColonistFoodPolicy(personal, 'c1', cfg)).toBe('feast');
    expect(api.getColonistFoodPolicy(personal, 'c2', cfg)).toBe(N.defaultPolicy);
    const survival = step(personal, [{ type: 'setRationOverride', mode: 'survival' }]).world;
    expect(survival.rationOverride).toEqual({ mode: 'survival' });
    for (const id of survival.colonistIds) expect(api.getColonistFoodPolicy(survival, id, cfg)).toBe('ration');
    const feast = step(survival, [{ type: 'setRationOverride', mode: 'feast' }]).world;
    for (const id of feast.colonistIds) expect(api.getColonistFoodPolicy(feast, id, cfg)).toBe('feast');
    const lifted = step(feast, [{ type: 'setRationOverride', mode: 'none' }]).world;
    expect(api.getColonistFoodPolicy(lifted, 'c1', cfg)).toBe('feast');
    expect(api.getColonistFoodPolicy(lifted, 'c2', cfg)).toBe(N.defaultPolicy);
  });

  it('rejects: unknownColonist -> invalidFoodPolicy; invalidRationMode; state unchanged', () => {
    const r = step(W0, [
      { type: 'setFoodPolicy', colonistId: 'c9', policy: 'feast' },
      { type: 'setFoodPolicy', colonistId: 'c1', policy: 'gluttony' as never },
      { type: 'setRationOverride', mode: 'party' as never },
    ]);
    expect(eventsOf(r.events, 'commandRejected').map((e) => [e.payload.command, e.payload.reason])).toEqual([
      ['setFoodPolicy', 'unknownColonist'],
      ['setFoodPolicy', 'invalidFoodPolicy'],
      ['setRationOverride', 'invalidRationMode'],
    ]);
    expect(r.world.foodPolicyById).toEqual({});
    expect(r.world.rationOverride).toEqual({ mode: 'none' });
  });
});

describe('WLD-101/111 needs advance every tick', () => {
  it('one idle game hour (rest tier): hunger and rest burn by the formula, recreation capped at 100', () => {
    const w = withoutWork(W0, W0.colonistIds);
    const r = run(w, tph);
    const idleMult = N.hunger.tierMultiplier[N.activityTier.idle];
    for (const id of r.world.colonistIds) {
      expect(needsOf(r.world, id).hunger).toBeCloseTo(100 - (100 / N.hunger.hoursToEmpty) * idleMult, 9);
      expect(needsOf(r.world, id).rest).toBeCloseTo(100 - 100 / N.rest.hoursToEmpty, 9);
      expect(needsOf(r.world, id).recreation).toBe(100);
    }
  });

  it('getColonistActivity: idle / unknown / dead / incapacitated / sleeping in a bed / carrying / chopping', () => {
    expect(api.getColonistActivity(W0, 'c1', cfg)).toEqual({ activity: 'idle', sleepSurface: null });
    expect(api.getColonistActivity(W0, 'c9', cfg)).toBeNull();
    const dead: WorldState = { ...W0, lifeById: { ...W0.lifeById, c1: 'dead' } };
    expect(api.getColonistActivity(dead, 'c1', cfg)).toBeNull();
    const down: WorldState = { ...W0, lifeById: { ...W0.lifeById, c1: 'incapacitated' } };
    expect(api.getColonistActivity(down, 'c1', cfg)).toEqual({ activity: 'sleep', sleepSurface: 'floor' });
    const sleeping: WorldState = {
      ...W0,
      jobById: { ...W0.jobById, c1: { kind: 'sleep', reservedKey: 'bed:1', bedId: 1, target: W0.map.hatchIndex, stage: 'sleep', emergency: false } },
    };
    expect(api.getColonistActivity(sleeping, 'c1', cfg)).toEqual({ activity: 'sleep', sleepSurface: 'bed' });
    const carrying: WorldState = { ...W0, carryById: { ...W0.carryById, c1: { itemKind: 'wood', amount: 5, freshness: null } } };
    expect(api.getColonistActivity(carrying, 'c1', cfg)).toEqual({ activity: 'haul', sleepSurface: null });
    // PR-R WLD-151 / WLD-101: a structure repair at work = the building repair activity.
    const T = W0.map.hatchIndex;
    const repairing: WorldState = {
      ...W0,
      jobById: { ...W0.jobById, c1: { kind: 'repairStructure', reservedKey: `structureRepair:${T}`, key: String(T), stage: 'work' } },
    };
    const fixing: WorldState = {
      ...W0,
      jobById: { ...W0.jobById, c1: { kind: 'repair', reservedKey: 'repair:1', buildingId: 1, stage: 'work', workDone: 0 } },
    };
    expect(api.getColonistActivity(repairing, 'c1', cfg)).toEqual({ activity: 'repair', sleepSurface: null });
    expect(api.getColonistActivity(repairing, 'c1', cfg)).toEqual(api.getColonistActivity(fixing, 'c1', cfg));
    const tree = nearestTree(W0.map);
    const chopping = runUntil(
      solo(W0),
      (x) => jobOf(x)?.kind === 'harvest' && (jobOf(x) as Extract<Job, { kind: 'harvest' }>).stage === 'work',
      600,
      [{ type: 'designateHarvest', designation: 'chop', tiles: [tree] }],
    ).world;
    expect(api.getColonistActivity(chopping, 'c1', cfg)).toEqual({ activity: 'chop', sleepSurface: null });
  });
});

describe('WLD-106 eating (NDS-20~25)', () => {
  it('standard at <= 25 with only preserved meals: one unit from the hatch, meal start recorded', () => {
    const w = withNeeds(solo(W0), { hunger: N.policies.standard.startAtOrBelow - 5 }, ['c1']);
    const r = runUntil(w, (_x, ev) => eventsOf(ev, 'mealEaten').length > 0, 600);
    const meal = must(eventsOf(r.events, 'mealEaten')[0]);
    expect(meal.payload).toEqual({ colonistId: 'c1', itemKind: 'preservedMeal', units: 1 });
    expect(meal.causeKey).toBe('food');
    expect(r.world.storage.preservedMeal).toBe(START_PRESERVED - 1);
    const n = needsOf(r.world);
    expect(n.hunger).toBeGreaterThan(99);
    expect(must(n.lastMealStartTick)).toBeGreaterThanOrEqual(meal.tick - N.meal.eatTicksPerUnit);
    expect(must(n.lastMealStartTick)).toBeLessThanOrEqual(meal.tick);
    expect(n.wellFedUntilTick).toBeNull();
  });

  it('above the threshold nobody eats; with no food at all no eat job is made', () => {
    const fed = run(withNeeds(solo(W0), { hunger: N.policies.standard.startAtOrBelow + 1 }, ['c1']), 5);
    expect(eventsOf(fed.events, 'mealEaten')).toEqual([]);
    const none = run(withNeeds(withStorage(solo(W0), STARVED), { hunger: 5 }, ['c1']), 300);
    expect(none.world.jobById.c1?.kind).not.toBe('eat');
  });

  it('NDS-23 standard fallback: berries before preserved, eaten until satisfied (same stack)', () => {
    const P = row(3, 3, 1);
    let w = withStockpile(solo(W0), P).world;
    w = withItem(w, 'wildBerry', 6, idxOf(must(P[0])), 1);
    // Start at the standard threshold: one berry stays below satisfiedBelow, two clear it even after the hunger burnt
    // while walking to the stack and eating (75 ticks / unit) — the first fix assumed no burn (20 -> 50 -> 80).
    const start = N.policies.standard.startAtOrBelow;
    const berry = N.nutrition.wildBerry ?? 0;
    expect(start + berry).toBeLessThan(N.meal.satisfiedBelow);
    expect(start + 2 * berry - N.meal.satisfiedBelow).toBeGreaterThanOrEqual(5);
    w = withNeeds(w, { hunger: start }, ['c1']);
    const r = runUntil(w, (_x, ev) => eventsOf(ev, 'mealEaten').length > 0, 800);
    expect(must(eventsOf(r.events, 'mealEaten')[0]).payload).toEqual({ colonistId: 'c1', itemKind: 'wildBerry', units: 2 });
    expect(totalOf(r.world, 'wildBerry')).toBe(4);
    expect(r.world.storage.preservedMeal).toBe(START_PRESERVED);
  });

  it('NDS-21 ration (no meal yet) prefers preserved meals over berries', () => {
    const P = row(3, 3, 1);
    let w = withStockpile(solo(W0), P).world;
    w = withItem(w, 'wildBerry', 6, idxOf(must(P[0])), 1);
    w = withNeeds(w, { hunger: N.policies.ration.startAtOrBelow }, ['c1']);
    const r = runUntil(w, (_x, ev) => eventsOf(ev, 'mealEaten').length > 0, 800, [
      { type: 'setFoodPolicy', colonistId: 'c1', policy: 'ration' },
    ]);
    expect(must(eventsOf(r.events, 'mealEaten')[0]).payload.itemKind).toBe('preservedMeal');
  });

  it('NDS-22 ration waits 23 h from the last meal START', () => {
    const lastStart = -(N.policies.ration.minHoursSinceLastMealStart as number - 1) * tph; // 22 h before tick 0
    const w = withNeeds(solo(W0), { hunger: 10, lastMealStartTick: lastStart }, ['c1']);
    const r = runUntil(w, (_x, ev) => eventsOf(ev, 'mealEaten').length > 0, 3 * tph, [
      { type: 'setFoodPolicy', colonistId: 'c1', policy: 'ration' },
    ]);
    const meal = must(eventsOf(r.events, 'mealEaten')[0]);
    const firstAllowed = lastStart + (N.policies.ration.minHoursSinceLastMealStart as number) * tph;
    expect(meal.tick).toBeGreaterThanOrEqual(firstAllowed);
    expect(must(needsOf(r.world).lastMealStartTick)).toBeGreaterThanOrEqual(firstAllowed);
  });

  it('NDS-30 feast + cooked overflow >= 15: well-fed for 14 h', () => {
    const P = row(3, 3, 1);
    let w = withStockpile(solo(W0), P).world;
    w = withItem(w, 'simpleMeal', 2, idxOf(must(P[0])), 1);
    w = withNeeds(w, { hunger: 50 }, ['c1']);
    const r = runUntil(w, (_x, ev) => eventsOf(ev, 'mealEaten').length > 0, 800, [
      { type: 'setFoodPolicy', colonistId: 'c1', policy: 'feast' },
    ]);
    const meal = must(eventsOf(r.events, 'mealEaten')[0]);
    expect(meal.payload).toEqual({ colonistId: 'c1', itemKind: 'simpleMeal', units: 1 });
    const until = must(needsOf(r.world).wellFedUntilTick);
    expect(until).toBeGreaterThan(meal.tick + (N.wellFed.durationHours - 1) * tph);
    expect(until).toBeLessThanOrEqual(meal.tick + N.wellFed.durationHours * tph + 1);
    expect(needsApi.isWellFed(needsOf(r.world), r.world.tick)).toBe(true);
  });

  it('WLD-106 eating holds the unit in carryById; cancelled mid-unit it drops on the colonist tile (no nutrition, no loss)', () => {
    const w = withNeeds(solo(W0), { hunger: N.policies.standard.startAtOrBelow - 5 }, ['c1']);
    const eating = runUntil(w, (x) => jobOf(x)?.kind === 'eat' && (jobOf(x) as Extract<Job, { kind: 'eat' }>).stage === 'eat', 600).world;
    expect(eating.carryById.c1).toEqual({ itemKind: 'preservedMeal', amount: 1, freshness: null });
    expect(eating.storage.preservedMeal).toBe(START_PRESERVED - 1);
    expect(totalOf(eating, 'preservedMeal')).toBe(START_PRESERVED);
    // WLD-101: the eater holding its unit is eating, not hauling
    expect(api.getColonistActivity(eating, 'c1', cfg)).toEqual({ activity: 'eat', sleepSurface: null });
    const hungerBefore = needsOf(eating).hunger;
    const tile = tileOfColonist(eating, 'c1');
    const to = toTilePos(W0.map.width, tile);
    const r = step(eating, [{ type: 'moveColonist', colonistId: 'c1', x: to.x + 2, y: to.y }]);
    expect(eventsOf(r.events, 'mealEaten')).toEqual([]);
    expect(r.world.carryById.c1).toBeNull();
    const dropped = Object.values(r.world.items).filter((it) => it.itemKind === 'preservedMeal');
    expect(dropped.map((it) => [it.tile, it.amount, it.freshness])).toEqual([[tile, 1, null]]);
    expect(totalOf(r.world, 'preservedMeal')).toBe(START_PRESERVED);
    expect(needsOf(r.world).hunger).toBeLessThanOrEqual(hungerBefore);
  });

  it('WLD-106 / NDS-23 no fallback while a cook job runs: the hungry colonist waits for the cooked meal', () => {
    // c1 cooks at a clean (floored) powered stove; c2 gets hungry only once the cook job exists.
    const base = withBuilt(solo(W0), 'wire', [at(1, 0)], false);
    const b = withBuildings(base, [{ kind: 'electricStove', pos: at(2, 0) }]);
    const stoveId = must(b.ids[0]);
    let w = withStorage(withBuilt(b.world, 'floor', [at(2, 0), at(3, 0)], false), { rice: 10 });
    w = runUntil(w, (x) => jobOf(x)?.kind === 'cook', 300, [
      { type: 'addBill', buildingId: stoveId, recipe: 'simpleMeal', mode: 'doX', target: 1 },
    ]).world;
    w = withNeeds(w, { hunger: N.policies.standard.startAtOrBelow - 5 }, ['c2']);
    // while the cook job lasts, c2 never starts eating berries / raw food / preserved meals
    let anyEatJob = false;
    const waiting = runUntil(
      w,
      (x) => {
        if (Object.values(x.jobById).some((j) => j?.kind === 'eat')) anyEatJob = true;
        return jobOf(x)?.kind !== 'cook';
      },
      3000,
    );
    expect(anyEatJob).toBe(false);
    expect(eventsOf(waiting.events, 'mealEaten')).toEqual([]);
    expect(waiting.world.storage.preservedMeal).toBe(START_PRESERVED);
    const cooked = must(eventsOf(waiting.events, 'mealCooked')[0]);
    const r = runUntil(waiting.world, (_x, ev) => eventsOf(ev, 'mealEaten').length > 0, 600);
    const meal = must(eventsOf(r.events, 'mealEaten')[0]);
    expect(meal.payload).toEqual({ colonistId: 'c2', itemKind: 'simpleMeal', units: 1 });
    expect(meal.tick).toBeGreaterThan(cooked.tick);
    expect(r.world.storage.preservedMeal).toBe(START_PRESERVED);
  });

  it('WLD-110 a need pre-empts a work job (reservation released, designation kept)', () => {
    const tree = nearestTree(W0.map);
    let w = withNeeds(solo(W0), { hunger: N.policies.standard.startAtOrBelow + 0.2 }, ['c1']);
    w = runUntil(w, (x) => jobOf(x)?.kind === 'harvest', 50, [{ type: 'designateHarvest', designation: 'chop', tiles: [tree] }]).world;
    const r = runUntil(w, (x) => jobOf(x)?.kind === 'eat', 300);
    expect(Object.values(r.world.reservations)).not.toContain('c1');
    expect(r.world.map.designations[String(idxOf(tree))]).toBeDefined();
  });

  it('WLD-110 (interpretation) a player move order is not pre-empted: the hungry colonist arrives first, then eats', () => {
    const w0 = withNeeds(solo(W0), { hunger: N.policies.standard.startAtOrBelow - 5 }, ['c1']);
    const goal = at(-3, -3);
    const moving = run(w0, 1, [{ type: 'moveColonist', colonistId: 'c1', x: goal.x, y: goal.y }]).world;
    expect(jobOf(moving)?.kind).toBe('move');
    // Stops on the first tick the move job is gone: it must have ended by arriving, not by an eat pre-emption.
    const arrived = runUntil(moving, (x) => jobOf(x)?.kind !== 'move', 600).world;
    expect(jobOf(arrived)?.kind).not.toBe('eat');
    const p = must(arrived.positionById.c1);
    expect({ x: Math.floor(p.x), y: Math.floor(p.y) }).toEqual(goal);
    expect(jobOf(runUntil(arrived, (x) => jobOf(x)?.kind === 'eat', 5).world)?.kind).toBe('eat');
  });
});

describe('WLD-107 sleeping (NDS-11)', () => {
  it('in a bed: bed:<id> reserved, activity sleep / bed, blood recovers with the bed multiplier, wakes at 100', () => {
    const b = withBuildings(solo(W0), [{ kind: 'bed', pos: at(2, -3) }]);
    const bedId = must(b.ids[0]);
    const w = withNeeds(b.world, { rest: N.rest.sleepAtOrBelow - 5 }, ['c1']);
    const asleep = runUntil(w, (x) => jobOf(x)?.kind === 'sleep' && (jobOf(x) as Extract<Job, { kind: 'sleep' }>).stage === 'sleep', 300);
    expect(jobOf(asleep.world)).toMatchObject({ kind: 'sleep', reservedKey: `bed:${bedId}`, bedId });
    expect(asleep.world.reservations[`bed:${bedId}`]).toBe('c1');
    expect(api.getColonistActivity(asleep.world, 'c1', cfg)).toEqual({ activity: 'sleep', sleepSurface: 'bed' });

    const bleeding = withHealth(asleep.world, 'c1', { bloodLoss: 10 });
    const once = step(bleeding).world;
    const per = (cfg.health.blood.naturalRecoveryPerHour * cfg.health.blood.bedRestRecoveryMultiplier) / tph;
    expect(must(once.healthById.c1).bloodLoss).toBeCloseTo(10 - per, 9);

    const woke = runUntil(asleep.world, (x) => jobOf(x)?.kind !== 'sleep', 10 * tph);
    expect(needsOf(woke.world).rest).toBeGreaterThan(99.9);
    expect(woke.world.reservations[`bed:${bedId}`]).toBeUndefined();
  });

  it('no bed: sleeps on the floor where it stands (no reservation), recovering at the floor rate', () => {
    const w = withNeeds(solo(W0), { rest: 20 }, ['c1']);
    const first = step(w).world;
    expect(jobOf(first)).toMatchObject({ kind: 'sleep', reservedKey: null, bedId: null, target: tileOfColonist(w, 'c1') });
    expect(api.getColonistActivity(first, 'c1', cfg)).toEqual({ activity: 'sleep', sleepSurface: 'floor' });
    const hour = run(w, tph).world;
    expect(needsOf(hour).rest).toBeCloseTo(20 + (100 / N.rest.bedHoursToFull) * N.rest.floorMultiplier, 1);
  });

  it('AI-22 (replaces NDS-24) a ration sleeper wakes at hunger 0, eats, and goes back to sleep (emergency flag inherited: false)', () => {
    let w = withNeeds(solo(W0), { rest: 20, hunger: N.policies.ration.startAtOrBelow + 1 }, ['c1']);
    w = step(w, [{ type: 'setFoodPolicy', colonistId: 'c1', policy: 'ration' }]).world;
    let sawResume = false;
    const r = runUntil(
      w,
      (x) => {
        const job = jobOf(x);
        if (job?.kind === 'eat' && job.resumeSleep) {
          sawResume = true;
          expect(job.resumeSleepEmergency).toBe(false);
        }
        return sawResume && job?.kind === 'sleep';
      },
      12 * tph,
    );
    expect(sawResume).toBe(true);
    expect(eventsOf(r.events, 'mealEaten').map((e) => e.payload.colonistId)).toEqual(['c1']);
    expect(needsOf(r.world).rest).toBeLessThan(100);
    expect(jobOf(r.world)).toMatchObject({ kind: 'sleep', emergency: false });
  });

  it('AI-22 a standard sleeper also wakes at hunger 0 (critical meal, every policy), eats, and goes back to sleep', () => {
    const asleep = runUntil(
      withNeeds(solo(W0), { rest: 20 }, ['c1']),
      (x) => jobOf(x)?.kind === 'sleep' && (jobOf(x) as Extract<Job, { kind: 'sleep' }>).stage === 'sleep',
      300,
    ).world;
    const hungry = withNeeds(asleep, { hunger: 0 }, ['c1']);
    const woke = step(hungry).world;
    expect(jobOf(woke)).toMatchObject({ kind: 'eat', resumeSleep: true, resumeSleepEmergency: false });
    const r = runUntil(woke, (x) => jobOf(x)?.kind === 'sleep', 2 * tph);
    expect(eventsOf(r.events, 'mealEaten').map((e) => e.payload.colonistId)).toEqual(['c1']);
  });
});

describe('NDS-40~44 / HLT-28 starvation and exhaustion in the world', () => {
  it('hunger 0 with no food: malnutrition stored on health grows 1/72 per hour', () => {
    const w = withNeeds(withStorage(solo(W0), STARVED), { hunger: 0 }, ['c1']);
    const r = run(w, tph);
    expect(must(r.world.healthById.c1).malnutrition).toBeCloseTo(1 / N.malnutrition.hoursToFull, 6);
  });

  it('malnutrition reaching 0.85 incapacitates (causeKey food); reaching 1 kills (starvation)', () => {
    const base = withNeeds(withStorage(solo(W0), STARVED), { hunger: 0 }, ['c1']);
    const incap = runUntil(
      withHealth(base, 'c1', { malnutrition: cfg.health.needs.starvationIncapacitation - 1e-4 }),
      (_x, ev) => eventsOf(ev, 'colonistIncapacitated').length > 0,
      20,
    );
    const e = must(eventsOf(incap.events, 'colonistIncapacitated')[0]);
    expect(e.causeKey).toBe('food');
    expect(e.payload).toEqual({ colonistId: 'c1', causes: ['starvation'] });

    const died = runUntil(
      withHealth(base, 'c1', { malnutrition: cfg.health.needs.starvationLethal - 1e-4 }),
      (_x, ev) => eventsOf(ev, 'colonistDied').length > 0,
      20,
    );
    const d = must(eventsOf(died.events, 'colonistDied')[0]);
    expect(d.causeKey).toBe('food');
    expect(d.payload.causes).toEqual(['starvation']);
  });

  it('exhaustion 1 at rest 0 incapacitates (causeKey injury)', () => {
    const w = withHealth(withNeeds(solo(W0), { rest: 0 }, ['c1']), 'c1', { exhaustion: cfg.health.needs.exhaustionIncapacitation });
    const r = step(w);
    const e = must(eventsOf(r.events, 'colonistIncapacitated')[0]);
    expect(e.causeKey).toBe('injury');
    expect(e.payload).toEqual({ colonistId: 'c1', causes: ['exhaustion'] });
  });

  it('ARCH-11 malnutrition stage slows work (WLD-46 % sum)', () => {
    const tree = nearestTree(W0.map);
    const severe = N.malnutrition.stages.severe;
    const w = withHealth(solo(W0), 'c1', { malnutrition: severe.from + 0.01 });
    const working = runUntil(
      w,
      (x) => jobOf(x)?.kind === 'harvest' && (jobOf(x) as Extract<Job, { kind: 'harvest' }>).stage === 'work',
      600,
      [{ type: 'designateHarvest', designation: 'chop', tiles: [tree] }],
    ).world;
    const key = String(idxOf(tree));
    const before = must(working.map.designations[key]).workDone;
    const after = must(step(working).world.map.designations[key]).workDone;
    const caps = getCapacities(must(working.healthById.c1), cfg.health);
    const base = getWorkSpeed(must(working.skillsById.c1).plants, caps, cfg.work);
    expect(after - before).toBeCloseTo(Math.max(cfg.work.minWorkSpeed, base * (1 + severe.workSpeedPct / 100)), 9);
  });
});

describe('FOOD-20 forage [채집]', () => {
  const bushTile = (): number => {
    let best = -1;
    W0.map.objects.forEach((o, i) => {
      if (o !== 'berryBush') return;
      const p = toTilePos(W0.map.width, i);
      const q = best < 0 ? null : toTilePos(W0.map.width, best);
      const d = Math.abs(p.x - HATCH.x) + Math.abs(p.y - HATCH.y);
      if (q === null || d < Math.abs(q.x - HATCH.x) + Math.abs(q.y - HATCH.y)) best = i;
    });
    return best;
  };

  it('forage drops wild berries, keeps the bush, and records the regrow tick; re-designation -> regrowing', () => {
    const tile = bushTile();
    const pos = toTilePos(W0.map.width, tile);
    const r = runUntil(solo(W0), (_x, ev) => eventsOf(ev, 'harvestCompleted').length > 0, 3000, [
      { type: 'designateHarvest', designation: 'forage', tiles: [pos] },
    ]);
    const done = must(eventsOf(r.events, 'harvestCompleted')[0]);
    expect(done.payload.designation).toBe('forage');
    expect(r.world.map.objects[tile]).toBe('berryBush');
    expect(totalOf(r.world, cfg.food.forage.item)).toBe(cfg.food.forage.amount);
    expect(r.world.berryRegrowByTile[String(tile)]).toBe(done.tick + cfg.food.forage.regrowHours * tph);
    const again = step(r.world, [{ type: 'designateHarvest', designation: 'forage', tiles: [pos] }]);
    expect(eventsOf(again.events, 'designationRejected').map((e) => e.payload.reason)).toEqual(['regrowing']);
  });

  it('the food bucket removes passed regrow entries; then the bush can be designated again', () => {
    const tile = bushTile();
    const pos = toTilePos(W0.map.width, tile);
    const w: WorldState = { ...withoutWork(W0, W0.colonistIds), berryRegrowByTile: { [String(tile)]: 100 } };
    const early = until(w, 50).world;
    expect(eventsOf(step(early, [{ type: 'designateHarvest', designation: 'forage', tiles: [pos] }]).events, 'designationRejected')).toHaveLength(1);
    const after = until(w, foodOffset + 1).world;
    expect(after.berryRegrowByTile).toEqual({});
    expect(eventsOf(step(after, [{ type: 'designateHarvest', designation: 'forage', tiles: [pos] }]).events, 'designationRejected')).toEqual([]);
  });
});

describe('FOOD-10~14 growing zones', () => {
  const FIELD = row(-4, -3, 2);

  it('sow: the zone crop goes on every empty soil tile (cropSown, growth 0, frost 0)', () => {
    const { world } = withZone(solo(W0), { kind: 'growing', crop: 'rice' }, FIELD);
    const r = runUntil(world, (x) => Object.keys(x.cropsByTile).length === FIELD.length, 2000);
    expect(eventsOf(r.events, 'cropSown').map((e) => [e.payload.x, e.payload.y, e.payload.crop])).toEqual(
      expect.arrayContaining(FIELD.map((p) => [p.x, p.y, 'rice'])),
    );
    for (const p of FIELD) expect(r.world.cropsByTile[String(idxOf(p))]).toMatchObject({ crop: 'rice', frost: 0 });
  });

  it('the food bucket grows a crop by advanceCropHour at the tile climate', () => {
    const { world } = withZone(withoutWork(W0, W0.colonistIds), { kind: 'growing', crop: 'rice' }, FIELD);
    const tile = idxOf(must(FIELD[0]));
    const w: WorldState = { ...world, cropsByTile: { [String(tile)]: { crop: 'rice', growth: 0.5, frost: 0 } } };
    const before = until(w, foodOffset).world;
    const climate = api.getTileFoodClimate(before, tile, cfg);
    const expected = foodApi.advanceCropHour({ crop: 'rice', growth: 0.5, frost: 0 }, climate.tempC, cfg.food);
    const after = step(before).world;
    expect(after.cropsByTile[String(tile)]).toEqual(expected.crop);
  });

  it('a mature crop is harvested (yield dropped on its tile) and the tile is sown again', () => {
    const { world } = withZone(solo(W0), { kind: 'growing', crop: 'rice' }, FIELD.slice(0, 1));
    const tile = idxOf(must(FIELD[0]));
    const mature = { crop: 'rice' as const, growth: 1, frost: 0 };
    const w: WorldState = { ...world, cropsByTile: { [String(tile)]: mature } };
    const r = runUntil(w, (_x, ev) => eventsOf(ev, 'cropSown').length > 0, 3000);
    const harvested = must(eventsOf(r.events, 'cropHarvested')[0]);
    expect(harvested.payload).toMatchObject({ crop: 'rice', amount: foodApi.getHarvestYield(mature, cfg.food) });
    expect(totalOf(r.world, 'rice')).toBe(foodApi.getHarvestYield(mature, cfg.food));
    expect(r.world.cropsByTile[String(tile)]).toMatchObject({ crop: 'rice', growth: 0 });
  });
});

describe('FOOD-30~36 stove bills and cooking', () => {
  /** A stove east of the hatch, wired to it (shelter battery net), on bare soil (dirty). */
  const stoveWorld = (wired = true): { world: WorldState; stoveId: number } => {
    const base = wired ? withBuilt(solo(W0), 'wire', [at(1, 0)], false) : solo(W0);
    const b = withBuildings(base, [{ kind: 'electricStove', pos: at(2, 0) }]);
    return { world: b.world, stoveId: must(b.ids[0]) };
  };

  it('bill commands: add / retarget / remove and their rejections', () => {
    const { world, stoveId } = stoveWorld();
    const bed = withBuildings(world, [{ kind: 'bed', pos: at(-3, -3) }]);
    const bedId = must(bed.ids[0]);
    const r = step(bed.world, [
      { type: 'addBill', buildingId: 999, recipe: 'simpleMeal', mode: 'doX', target: 1 },
      { type: 'addBill', buildingId: bedId, recipe: 'simpleMeal', mode: 'doX', target: 1 },
      { type: 'addBill', buildingId: stoveId, recipe: 'simpleMeal', mode: 'doX', target: 0 },
      { type: 'addBill', buildingId: stoveId, recipe: 'fineMeal', mode: 'doUntilX', target: 5 },
      { type: 'setBillTarget', buildingId: stoveId, billId: 7, target: 3 },
      { type: 'setBillTarget', buildingId: stoveId, billId: 1, target: 0 },
      { type: 'setBillTarget', buildingId: stoveId, billId: 1, target: 8 },
      { type: 'removeBill', buildingId: stoveId, billId: 7 },
    ]);
    expect(eventsOf(r.events, 'commandRejected').map((e) => [e.payload.command, e.payload.reason])).toEqual([
      ['addBill', 'unknownBuilding'],
      ['addBill', 'notApplicable'],
      ['addBill', 'invalidBill'],
      ['setBillTarget', 'unknownBill'],
      ['setBillTarget', 'invalidBill'],
      ['removeBill', 'unknownBill'],
    ]);
    expect(r.world.billsByBuildingId[String(stoveId)]).toEqual([{ id: 1, recipe: 'fineMeal', mode: 'doUntilX', target: 8, done: 0 }]);
    expect(r.world.nextBillSeq).toBe(2);
    const removed = step(r.world, [{ type: 'removeBill', buildingId: stoveId, billId: 1 }]).world;
    expect(removed.billsByBuildingId[String(stoveId)] ?? []).toEqual([]);
  });

  it('tooManyBills past the stove maxBills', () => {
    const { world, stoveId } = stoveWorld();
    const max = must(cfg.food.stoves.electricStove).maxBills;
    const adds = Array.from({ length: max + 1 }, () => ({
      type: 'addBill' as const,
      buildingId: stoveId,
      recipe: 'simpleMeal' as const,
      mode: 'forever' as const,
      target: 0,
    }));
    const r = step(withoutWork(world, ['c1']), adds);
    expect(r.world.billsByBuildingId[String(stoveId)]).toHaveLength(max);
    expect(eventsOf(r.events, 'commandRejected').map((e) => e.payload.reason)).toEqual(['tooManyBills']);
  });

  it('doX 2 at a powered dirty stove: two products, failures consume ingredients and draw the food stream', () => {
    const { world, stoveId } = stoveWorld();
    const w = withStorage(world, { rice: 10 });
    const r = runUntil(
      w,
      (x) => (x.billsByBuildingId[String(stoveId)]?.[0]?.done ?? 0) === 2 && jobOf(x)?.kind !== 'cook',
      6000,
      [{ type: 'addBill', buildingId: stoveId, recipe: 'simpleMeal', mode: 'doX', target: 2 }],
    );
    const cooked = eventsOf(r.events, 'mealCooked');
    const failed = eventsOf(r.events, 'cookingFailed');
    expect(cooked.map((e) => [e.payload.recipe, e.payload.product, e.payload.amount])).toEqual([
      ['simpleMeal', 'simpleMeal', cfg.food.recipes.simpleMeal.productAmount],
      ['simpleMeal', 'simpleMeal', cfg.food.recipes.simpleMeal.productAmount],
    ]);
    expect(totalOf(r.world, 'simpleMeal')).toBe(2 * cfg.food.recipes.simpleMeal.productAmount);
    expect(totalOf(r.world, 'rice')).toBe(10 - (2 + failed.length) * cfg.food.recipes.simpleMeal.ingredients.count);
    expect(r.world.rng.colonist).not.toEqual(w.rng.colonist);
    // inactive bill: nothing more is cooked
    const later = run(r.world, 600);
    expect(eventsOf(later.events, 'mealCooked')).toEqual([]);
  });

  it('a floored (clean) stove never fails and never draws the food stream', () => {
    const { world, stoveId } = stoveWorld();
    const w = withStorage(withBuilt(world, 'floor', [at(2, 0), at(3, 0)], false), { rice: 10 });
    const r = runUntil(w, (_x, ev) => eventsOf(ev, 'mealCooked').length > 0, 3000, [
      { type: 'addBill', buildingId: stoveId, recipe: 'simpleMeal', mode: 'doX', target: 1 },
    ]);
    expect(eventsOf(r.events, 'cookingFailed')).toEqual([]);
    expect(r.world.rng.colonist).toEqual(w.rng.colonist);
  });

  it('an unpowered stove gets no cook job', () => {
    const { world, stoveId } = stoveWorld(false);
    const r = run(withStorage(world, { rice: 10 }), 600, [
      { type: 'addBill', buildingId: stoveId, recipe: 'simpleMeal', mode: 'forever', target: 0 },
    ]);
    expect(eventsOf(r.events, 'mealCooked')).toEqual([]);
    expect(Object.values(r.world.reservations)).toEqual([]);
    expectReservationInvariant(r.world);
  });
});

describe('FOOD-40~42 spoilage (food bucket)', () => {
  it('a ground stack loses spoilagePerHour at its tile climate once per hour', () => {
    const tile = idxOf(at(-3, -3));
    const w = withItem(withoutWork(W0, W0.colonistIds), 'rice', 10, tile, 1);
    const id = `i${W0.nextItemSeq}`;
    const before = until(w, foodOffset).world;
    const climate = api.getTileFoodClimate(before, tile, cfg);
    expect(climate.exposure).toBe('outdoor');
    const after = step(before).world;
    expect(must(after.items[id]).freshness).toBeCloseTo(
      1 - foodApi.spoilagePerHour('rice', climate.tempC, 'outdoor', { food: cfg.food, item: cfg.item }),
      12,
    );
  });

  it('freshness <= 0 removes the stack: foodSpoiled ground / storage (causeKey food); preserved meals never spoil', () => {
    const tile = idxOf(at(-3, -3));
    let w = withItem(withoutWork(W0, W0.colonistIds), 'simpleMeal', 3, tile, 1e-9);
    w = withStorage(w, { fineMeal: 4 });
    w = { ...w, storageFreshness: { ...w.storageFreshness, fineMeal: 1e-9 } };
    const r = until(w, foodOffset + 1);
    const spoiled = eventsOf(r.events, 'foodSpoiled');
    expect(spoiled.map((e) => e.causeKey)).toEqual(['food', 'food']);
    expect(spoiled.map((e) => e.payload)).toEqual(
      expect.arrayContaining([
        { itemKind: 'simpleMeal', amount: 3, where: 'ground', x: at(-3, -3).x, y: at(-3, -3).y },
        { itemKind: 'fineMeal', amount: 4, where: 'storage', x: HATCH.x, y: HATCH.y },
      ]),
    );
    expect(Object.values(r.world.items)).toEqual([]);
    expect(r.world.storage.fineMeal ?? 0).toBe(0);
    expect(r.world.storageFreshness.fineMeal).toBeUndefined();
    expect(r.world.storage.preservedMeal).toBe(START_PRESERVED);
  });

  it('WLD-112 carried food that spoils cancels its job at once: a haul to slot:<tile> releases the slot and stops walking (PR #19 review)', () => {
    // c1 carries rice from beside the hatch to a single far stockpile slot, so the stack is still in hand at the first
    // food bucket, where it spoils (freshness 1e-9). Without the cancel the haul kept slot:<tile> and walked on empty-handed.
    const FAR = at(-40, 0);
    const slot = `slot:${idxOf(FAR)}`;
    // PR-W3-2A: the shelter kit's textile / emergency smoke are emptied too (WLD-90) so no unload job competes.
    const empty = withStorage(W0, { wood: 0, stone: 0, steel: 0, parts: 0, textile: 0, emergencySmoke: 0, preservedMeal: 0 });
    const { world: zoned } = withStockpile(withoutWork(empty, others(empty)), [FAR]);
    const before = until(withItem(zoned, 'rice', 10, idxOf(at(1, 1)), 1e-9), foodOffset).world;
    // Premise: mid-haul toward the slot with the rice in hand when the bucket runs.
    expect(jobOf(before)).toMatchObject({ kind: 'haul', stage: 'toStorage', slotKey: slot });
    expect(before.carryById.c1).toMatchObject({ itemKind: 'rice', amount: 10 });
    expect(before.reservations[slot]).toBe('c1');
    expect(must(before.movementById.c1).path.length).toBeGreaterThan(0);

    const r = step(before);
    expect(eventsOf(r.events, 'foodSpoiled').map((e) => e.payload)).toEqual([
      expect.objectContaining({ itemKind: 'rice', amount: 10, where: 'carried' }),
    ]);
    expect(r.world.carryById.c1).toBeNull();
    expect(jobOf(r.world)).toBeNull();
    expect(Object.keys(r.world.reservations).filter((k) => k.startsWith('slot:'))).toEqual([]);
    expect(must(r.world.movementById.c1).path).toEqual([]);
    expect(Object.values(r.world.items)).toEqual([]); // the spoiled stack is gone, nothing dropped
    expectReservationInvariant(r.world);
  });
});

// ---------------------------------------------------------------------------
// W2-4.5 ③ cookWork stove guard + fetched-ingredient spoilage, ⑥ freshness boundary snap. Red until phase 2.
// ---------------------------------------------------------------------------

describe('W2-4.5 ③ cook guard and fetched-ingredient spoilage (WLD-109 / WLD-112)', () => {
  const COOKING = cfg.work.cooking.workType;
  const rt = { food: cfg.food, item: cfg.item };
  type CookJob = Extract<Job, { kind: 'cook' }>;
  const cookJob = (w: WorldState, id: ColonistId = 'c1'): CookJob | null => {
    const j = w.jobById[id];
    return j !== null && j !== undefined && j.kind === 'cook' ? j : null;
  };
  /** c1 cooks and does nothing else (a dropped ingredient stays where it fell); a wired stove on bare soil. */
  const kitchen = (storage: Readonly<Partial<Record<ItemKindId, number>>>, recipe: RecipeId): { world: WorldState; stoveId: number } => {
    let w = withPriorities(withoutWork(W0, W0.colonistIds), { [COOKING]: 1 }, ['c1']);
    w = withBuilt(w, 'wire', [at(1, 0)], false);
    const b = withBuildings(w, [{ kind: 'electricStove', pos: at(2, 0) }]);
    const stoveId = must(b.ids[0]);
    const cooking = runUntil(withStorage(b.world, { preservedMeal: 0, ...storage }), (x) => cookJob(x)?.stage === 'work', 3000, [
      { type: 'addBill', buildingId: stoveId, recipe, mode: 'forever', target: 0 },
    ]).world;
    return { world: cooking, stoveId };
  };
  /** The tick moved forward to the next food bucket (< 1 h), so the next step runs it. */
  const atFoodBucket = (w: WorldState): WorldState => ({ ...w, tick: w.tick + ((foodOffset - (w.tick % tph) + tph) % tph) });
  const withCook = (w: WorldState, job: CookJob): WorldState => ({ ...w, jobById: { ...w.jobById, c1: job } });
  const groundOf = (w: WorldState, kind: ItemKindId): [number, number, number | null][] =>
    Object.values(w.items)
      .filter((it) => it.itemKind === kind)
      .map((it) => [it.tile, it.amount, it.freshness]);

  it('WLD-109 cookWork guard: unpowered / switched off / broken stove -> cancelled at once, no product, fetched rice dropped', () => {
    const { world, stoveId } = kitchen({ rice: 1 }, 'simpleMeal');
    const job = must(cookJob(world));
    expect(job.fetched).toBe(job.ingredients.length); // premise: everything is in hand
    // one work tick from completion: without the guard this very tick would cook the meal
    const ready = withCook(world, { ...job, workDone: cfg.food.recipes.simpleMeal.workTicks - 1e-6 });
    expect(ready.tick % tph).not.toBe(cfg.world.hourlyOffsets.power); // premise: the power bucket keeps the patched slots
    expect(ready.tick % tph).not.toBe(foodOffset); // premise: no spoilage this tick
    const tile = tileOfColonist(ready, 'c1');
    const fresh = must(job.ingredients[0]).freshness;
    for (const stopped of [
      withSlots(ready, stoveId, { powered: false }),
      withBuildingPatch(ready, stoveId, { enabled: false }),
      withSlots(ready, stoveId, { broken: true }),
    ]) {
      const r = step(stopped);
      expect(eventsOf(r.events, 'mealCooked')).toEqual([]);
      expect(eventsOf(r.events, 'cookingFailed')).toEqual([]);
      expect(cookJob(r.world)).toBeNull();
      expect(r.world.reservations[`stove:${stoveId}`]).toBeUndefined();
      expect(groundOf(r.world, 'rice')).toEqual([[tile, 1, fresh]]); // WLD-109: dropped, never lost
      expect(totalOf(r.world, 'simpleMeal')).toBe(0);
      expectReservationInvariant(r.world);
    }
    // control: the same tick on a working stove completes the meal
    expect(eventsOf(step(ready).events, 'mealCooked')).toHaveLength(1);
  });

  it('WLD-112 the food bucket also ages a running cook job\'s fetched ingredients at the stove tile climate (job kept)', () => {
    const { world, stoveId } = kitchen({ rice: 1, sweetPotato: 1 }, 'fineMeal');
    const job = must(cookJob(world));
    expect(job.fetched).toBe(2);
    const w = withCook(atFoodBucket(world), { ...job, workDone: 0 });
    const climate = api.getTileFoodClimate(w, must(w.map.buildingsById[stoveId]).anchorTile, cfg);
    const r = step(w);
    const after = must(cookJob(r.world));
    expect(after.fetched).toBe(2);
    expect(after.stage).toBe('work');
    after.ingredients.forEach((ing, i) => {
      const loss = foodApi.spoilagePerHour(ing.itemKind, climate.tempC, climate.exposure, rt);
      expect(loss).toBeGreaterThan(0);
      expect(must(ing.freshness)).toBeCloseTo(must(must(job.ingredients[i]).freshness) - loss, 12);
    });
    expect(eventsOf(r.events, 'foodSpoiled')).toEqual([]);
  });

  it('WLD-112 a fetched ingredient that spoils is destroyed (foodSpoiled, carried) and cancels the cook; the rest drops intact', () => {
    const { world, stoveId } = kitchen({ rice: 1, sweetPotato: 1 }, 'fineMeal');
    const job = must(cookJob(world));
    const [gone, kept] = [must(job.ingredients[0]), must(job.ingredients[1])];
    const base = atFoodBucket(world);
    const climate = api.getTileFoodClimate(base, must(base.map.buildingsById[stoveId]).anchorTile, cfg);
    const lossOf = (k: ItemKindId): number => foodApi.spoilagePerHour(k, climate.tempC, climate.exposure, rt);
    const w = withCook(base, {
      ...job,
      workDone: 0,
      ingredients: [
        { ...gone, freshness: lossOf(gone.itemKind) / 2 },
        { ...kept, freshness: 1 },
      ],
    });
    const tile = tileOfColonist(w, 'c1');
    const pos = toTilePos(W0.map.width, tile);
    const r = step(w);
    expect(eventsOf(r.events, 'foodSpoiled').map((e) => [e.causeKey, e.payload])).toEqual([
      ['food', { itemKind: gone.itemKind, amount: gone.amount, where: 'carried', x: pos.x, y: pos.y }],
    ]);
    expect(cookJob(r.world)).toBeNull(); // only the kept kind is left: no new fineMeal job either
    expect(r.world.reservations[`stove:${stoveId}`]).toBeUndefined();
    expect(totalOf(r.world, gone.itemKind)).toBe(0); // destroyed, not dropped
    const dropped = groundOf(r.world, kept.itemKind);
    expect(dropped.map(([t, n]) => [t, n])).toEqual([[tile, kept.amount]]);
    expect(must(dropped[0])[2]).toBeCloseTo(1 - lossOf(kept.itemKind), 12);
    expect(eventsOf(r.events, 'mealCooked')).toEqual([]);
    expectReservationInvariant(r.world);
  });
});

describe('W2-4.5 ⑥ FOOD-40 freshness boundary snap (food bucket)', () => {
  it('a ground stack / shelter stock left within epsilon above 0 by the hourly loss spoils on that bucket', () => {
    const rt = { food: cfg.food, item: cfg.item };
    const eps = cfg.food.boundarySnapEpsilon;
    const tile = idxOf(at(-3, -3));
    const id = `i${W0.nextItemSeq}`;
    let w = withItem(withoutWork(W0, W0.colonistIds), 'rice', 10, tile, 1);
    w = withStorage(w, { sweetPotato: 4 });
    const before = until(w, foodOffset).world;
    const climate = api.getTileFoodClimate(before, tile, cfg);
    const groundLoss = foodApi.spoilagePerHour('rice', climate.tempC, climate.exposure, rt);
    const shelterLoss = foodApi.spoilagePerHour('sweetPotato', 0, 'shelter', rt);
    const primed: WorldState = {
      ...before,
      items: { ...before.items, [id]: { ...must(before.items[id]), freshness: groundLoss + eps / 4 } },
      storageFreshness: { ...before.storageFreshness, sweetPotato: shelterLoss + eps / 4 },
    };
    // premise: the naive subtraction leaves a positive residue (> 0 -> no spoilage for another hour)
    expect(groundLoss + eps / 4 - groundLoss).toBeGreaterThan(0);
    expect(shelterLoss + eps / 4 - shelterLoss).toBeGreaterThan(0);
    const r = step(primed);
    expect(eventsOf(r.events, 'foodSpoiled').map((e) => [e.payload.itemKind, e.payload.where])).toEqual(
      expect.arrayContaining([
        ['rice', 'ground'],
        ['sweetPotato', 'storage'],
      ]),
    );
    expect(r.world.items[id]).toBeUndefined();
    expect(r.world.storage.sweetPotato ?? 0).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// W2-4 WLD-113 dining tables (non-exclusive, 25 tiles, 1-2 exception, path-blocked fallback). Red until phase 2.
// ---------------------------------------------------------------------------

describe('WLD-113 dining tables (W2-4)', () => {
  const MAXD = cfg.mood.table.maxManhattan;
  const BERRY = N.nutrition.wildBerry ?? 0;
  const { warningHungerBelow } = cfg.ai.preempt;
  type EatJob = Extract<Job, { kind: 'eat' }>;
  const eatJob = (w: WorldState, id: ColonistId = 'c1'): EatJob | null => {
    const j = w.jobById[id];
    return j !== null && j !== undefined && j.kind === 'eat' ? j : null;
  };
  /**
   * c1 (and `alsoHungry`) hungry, 6 berries in the shelter (source = hatch tile), a 2×2 table south-east of the hatch
   * (anchor dx 3, dy 3; its nearest access tile to the hatch is derived by eatTileOf).
   */
  const dining = (
    hunger: number,
    alsoHungry: readonly ColonistId[] = [],
    berries = 6,
  ): { world: WorldState; tableId: number } => {
    let w = withStorage(solo(W0), { preservedMeal: 0, wildBerry: berries });
    w = withNeeds(w, { hunger }, ['c1', ...alsoHungry]);
    // c1 starts a few tiles west of the hatch, so the `travel` stage lasts several ticks
    w = { ...w, positionById: { ...w.positionById, c1: centerOf(at(-3, 1)) } };
    const b = withBuildings(w, [{ kind: 'table', pos: at(3, 3) }]);
    return { world: b.world, tableId: must(b.ids[0]) };
  };
  /** WLD-113 eat tile oracle: same-region access tile nearest (Manhattan) to the source, ties lowest index. */
  const eatTileOf = (w: WorldState, tableId: number, source: number): { tile: number; d: number } => {
    const region = w.nav.regionByTile[source];
    const cands = accessTilesOf(w, tableId).filter((t) => w.nav.regionByTile[t] === region);
    const ds = cands.map((t) => ({ tile: t, d: manhattanOf(t, source) }));
    ds.sort((a, b) => a.d - b.d || a.tile - b.tile);
    return must(ds[0]);
  };
  const manhattanOf = (a: number, b: number): number => {
    const pa = toTilePos(W0.map.width, a);
    const pb = toTilePos(W0.map.width, b);
    return Math.abs(pa.x - pb.x) + Math.abs(pa.y - pb.y);
  };
  /** WLD-113 plannedUnits oracle at `hunger` (available, carry and stack limits from config). */
  const planned = (hunger: number, available: number, c = cfg): number =>
    Math.min(
      available,
      Math.max(1, Math.ceil((N.meal.satisfiedBelow - hunger) / BERRY)),
      c.work.carryCapacity,
      c.item.items.wildBerry.maxStack,
    );
  const firstEat = (w: WorldState, id: ColonistId = 'c1', c = cfg): WorldState => {
    let x = w;
    for (let i = 0; i < 20; i++) {
      x = worldModule.stepWorld(x, [], c).world;
      if (eatJob(x, id) !== null) return x;
    }
    throw new Error('no eat job within 20 ticks');
  };

  it('WLD-113 fixture: hunger 22 and 10 give a stable ceil (no integer boundary within one tick of burn)', () => {
    for (const h of [22, 10]) {
      const v = (N.meal.satisfiedBelow - h) / BERRY;
      expect(Math.abs(v - Math.round(v))).toBeGreaterThan(0.05);
    }
    expect(22).toBeLessThanOrEqual(N.policies.standard.startAtOrBelow);
    expect(22).toBeGreaterThanOrEqual(warningHungerBelow);
    expect(10).toBeLessThan(warningHungerBelow);
  });

  it('WLD-113 2-2 normal and 2-1 warning meals pick the table: { buildingId, tile } and plannedUnits (config clamp)', () => {
    for (const h of [22, 10]) {
      const { world, tableId } = dining(h);
      const job = must(eatJob(firstEat(world)));
      const { tile } = eatTileOf(world, tableId, world.map.hatchIndex);
      expect(job.table).toEqual({ buildingId: tableId, tile });
      expect(job.plannedUnits).toBe(planned(h, 6));
      expect(job.stage).toBe('travel');
    }
  });

  it('WLD-113 1-2 critical meal ignores a table within range: table null, eaten at the source unit by unit', () => {
    const { world } = dining(0);
    const job = must(eatJob(firstEat(world)));
    expect(job.table).toBeNull();
    expect(job.plannedUnits).toBe(1);
  });

  it('WLD-113 non-exclusive: two colonists take the same table and tile, and no reservation key names the table', () => {
    const { world, tableId } = dining(22, ['c2']);
    let x = world;
    for (let i = 0; i < 20 && (eatJob(x, 'c1') === null || eatJob(x, 'c2') === null); i++) x = step(x).world;
    const j1 = must(eatJob(x, 'c1'));
    const j2 = must(eatJob(x, 'c2'));
    expect(j1.table?.buildingId).toBe(tableId);
    expect(j2.table).toEqual(j1.table);
    expect(Object.keys(x.reservations).filter((k) => k.startsWith('table:') || k === `bench:${tableId}`)).toEqual([]);
    expectReservationInvariant(x);
  });

  it(`WLD-113 distance: the nearest access tile at Manhattan ${'maxManhattan'} is a candidate; one more is not`, () => {
    // Source = one berry stack on a stockpile tile chosen at an exact distance from the table (shelter emptied).
    const base = withBuildings(withNeeds(withStorage(solo(W0), { preservedMeal: 0 }), { hunger: 22 }, ['c1']), [
      { kind: 'table', pos: at(3, 3) },
    ]);
    const tableId = must(base.ids[0]);
    const hatchRegion = base.world.nav.regionByTile[base.world.map.hatchIndex];
    const at25 = (target: number): number => {
      const n = base.world.map.width * base.world.map.height;
      for (let i = 0; i < n; i++) {
        if (base.world.nav.passable[i] !== 1 || base.world.map.objects[i] !== null) continue;
        if (base.world.map.terrain[i] !== 'soil' || base.world.nav.regionByTile[i] !== hatchRegion) continue;
        if (base.world.map.buildingIdByTile[i] !== undefined && base.world.map.buildingIdByTile[i] !== -1) continue;
        if (eatTileOf(base.world, tableId, i).d === target) return i;
      }
      throw new Error(`no tile at distance ${target}`);
    };
    for (const [d, chosen] of [
      [MAXD, true],
      [MAXD + 1, false],
    ] as const) {
      const s = at25(d);
      const zoned = withStockpile(base.world, [toTilePos(W0.map.width, s)]).world;
      const w = withItem(zoned, 'wildBerry', 6, s, 1);
      const job = must(eatJob(firstEat(w)));
      expect(job.table === null ? null : job.table.buildingId).toBe(chosen ? tableId : null);
    }
  });

  it('WLD-113 flow: travel -> plannedUnits picked at once -> toTable -> eat at the table tile; mealEaten units', () => {
    const { world, tableId } = dining(10);
    const plan = planned(10, 6);
    const { tile } = eatTileOf(world, tableId, world.map.hatchIndex);
    let x = world;
    let sawToTable = false;
    let mealTick = -1;
    let units = 0;
    for (let i = 0; i < 4000 && mealTick < 0; i++) {
      const r = step(x);
      x = r.world;
      const j = eatJob(x);
      if (j?.stage === 'toTable') {
        sawToTable = true;
        expect(x.carryById.c1).toMatchObject({ itemKind: 'wildBerry', amount: plan });
        expect(x.storage.wildBerry ?? 0).toBe(6 - plan);
      }
      const meal = eventsOf(r.events, 'mealEaten')[0];
      if (meal !== undefined) {
        mealTick = meal.tick;
        units = meal.payload.units;
        expect(tileOfColonist(x, 'c1')).toBe(tile);
      }
    }
    expect(sawToTable).toBe(true);
    expect(units).toBe(plan); // 10 + 3 × 30 >= satisfiedBelow only after the third unit
    expect(totalOf(x, 'wildBerry')).toBe(6 - units);
    expect(x.carryById.c1 ?? null).toBeNull();
  });

  it('WLD-113 leftovers: units still carried when the colonist stops eating are dropped on the eat tile (WLD-93)', () => {
    const { world, tableId } = dining(10);
    const assigned = firstEat(world);
    const job = must(eatJob(assigned));
    const padded: WorldState = { ...assigned, jobById: { ...assigned.jobById, c1: { ...job, plannedUnits: 5 } } };
    const r = runUntil(padded, (_x, ev) => eventsOf(ev, 'mealEaten').length > 0, 4000);
    const eaten = must(eventsOf(r.events, 'mealEaten')[0]).payload.units;
    const { tile } = eatTileOf(world, tableId, world.map.hatchIndex);
    const ground = Object.values(r.world.items).filter((it) => it.itemKind === 'wildBerry');
    expect(ground.map((it) => [it.tile, it.amount])).toEqual([[tile, 5 - eaten]]);
    expect(totalOf(r.world, 'wildBerry')).toBe(6 - eaten);
  });

  it('WLD-113 1B clamp: plannedUnits never exceeds work.carryCapacity nor the item maxStack', () => {
    const tightStack = { ...cfg, item: { ...cfg.item, items: { ...cfg.item.items, wildBerry: { ...cfg.item.items.wildBerry, maxStack: 2 } } } };
    const tightCarry = { ...cfg, work: { ...cfg.work, carryCapacity: 1 } };
    for (const c of [tightStack, tightCarry]) {
      const { world } = dining(10);
      const job = must(eatJob(firstEat(world, 'c1', c)));
      expect(job.plannedUnits).toBe(planned(10, 6, c));
      expect(job.plannedUnits).toBeLessThan(planned(10, 6));
    }
  });

  it('WLD-113 the table demolished before arrival: eaten on the eat tile anyway (recorded as without a table, WLD-116)', () => {
    const { world, tableId } = dining(10);
    const carrying = runUntil(world, (x) => eatJob(x)?.stage === 'toTable', 2000).world;
    const r = runUntil(withDemolished(carrying, tableId), (_x, ev) => eventsOf(ev, 'mealEaten').length > 0, 4000);
    expect(must(eventsOf(r.events, 'mealEaten')[0]).payload.units).toBeGreaterThanOrEqual(1);
  });

  it('PR-R WLD-150 the table DESTROYED (MAP-71, debris) while carrying to it: the meal is not cancelled and is eaten without the table', () => {
    const { world, tableId } = dining(10);
    const carrying = runUntil(world, (x) => eatJob(x)?.stage === 'toTable', 2000).world;
    const anchor = must(carrying.map.buildingsById[tableId]).anchorTile;
    // The destruction as the enemy structure attack leaves it (no reservation on a table — the eat job is untouched).
    const broken = damageStructureAt(carrying.map, anchor, 1e9, cfg.map, cfg.build);
    expect(broken.destroyed?.kind).toBe('table');
    const next = step({ ...carrying, map: broken.map }).world;
    expect(next.map.buildingsById[tableId]).toBeUndefined();
    expect(eatJob(next)?.kind).toBe('eat');
    const r = runUntil(next, (_x, ev) => eventsOf(ev, 'mealEaten').length > 0, 4000);
    expect(must(eventsOf(r.events, 'mealEaten')[0]).payload.units).toBeGreaterThanOrEqual(1);
  });

  /** Walls on the eat tile and its free 4-neighbours (dirty: nav rebuilt in stage 2, WLD-32 re-path on contact). */
  const sealEatTile = (w: WorldState, eatTile: number): WorldState => {
    const p = toTilePos(W0.map.width, eatTile);
    const tiles = [p, { x: p.x + 1, y: p.y }, { x: p.x - 1, y: p.y }, { x: p.x, y: p.y + 1 }, { x: p.x, y: p.y - 1 }].filter(
      (q) => (w.map.buildingIdByTile[idxOf(q)] ?? -1) === -1 && idxOf(q) !== w.map.hatchIndex,
    );
    return withBuilt(w, 'wall', tiles, true);
  };
  const untilStageLeaves = (w: WorldState, stage: EatJob['stage']): WorldState =>
    runUntil(w, (x) => eatJob(x)?.stage !== stage, 2000).world;

  it('WLD-113 1B path-blocked fallback at the source: no path to the eat tile -> eat there at once (stage eat, table null)', () => {
    const { world } = dining(10);
    const assigned = firstEat(world);
    const job = must(eatJob(assigned));
    expect(job.stage).toBe('travel');
    const sealed = sealEatTile(assigned, must(job.table).tile);
    const left = untilStageLeaves(sealed, 'travel');
    const j = must(eatJob(left));
    expect(j.stage).toBe('eat');
    expect(j.table).toBeNull();
    expect(tileOfColonist(left, 'c1')).toBe(left.map.hatchIndex);
    expect(left.carryById.c1?.itemKind).toBe('wildBerry');
    const r = runUntil(left, (_x, ev) => eventsOf(ev, 'mealEaten').length > 0, 2000);
    const eaten = must(eventsOf(r.events, 'mealEaten')[0]).payload.units;
    expect(eaten).toBeGreaterThanOrEqual(1);
    expect(totalOf(r.world, 'wildBerry')).toBe(6 - eaten);
    expect(tileOfColonist(r.world, 'c1')).toBe(left.map.hatchIndex);
  });

  it('WLD-113 1B path-blocked fallback on the way (toTable re-path fails): eat in place, the load is never dropped', () => {
    const { world } = dining(10);
    const carrying = runUntil(world, (x) => eatJob(x)?.stage === 'toTable', 2000).world;
    const job = must(eatJob(carrying));
    const sealed = sealEatTile(carrying, must(job.table).tile);
    const left = untilStageLeaves(sealed, 'toTable');
    const j = must(eatJob(left));
    expect(j.stage).toBe('eat');
    expect(j.table).toBeNull();
    expect(left.carryById.c1).toMatchObject({ itemKind: 'wildBerry' });
    expect(Object.values(left.items).filter((it) => it.itemKind === 'wildBerry')).toEqual([]);
    const here = tileOfColonist(left, 'c1');
    const r = runUntil(left, (_x, ev) => eventsOf(ev, 'mealEaten').length > 0, 2000);
    expect(tileOfColonist(r.world, 'c1')).toBe(here);
    const eaten = must(eventsOf(r.events, 'mealEaten')[0]).payload.units;
    expect(totalOf(r.world, 'wildBerry')).toBe(6 - eaten);
  });

  it('W2-4.5 ⑦ a table meal of plannedUnits 1 that fell back to table null away from its source never eats remotely from it', () => {
    // One berry available at assignment caps plannedUnits to 1 although c1 is hungry enough for three (WLD-113 clamp).
    const { world, tableId } = dining(10, [], 1);
    const carrying = runUntil(world, (x) => eatJob(x)?.stage === 'toTable', 2000).world;
    expect(must(eatJob(carrying)).plannedUnits).toBe(1);
    // The table is demolished on the way (-> table null on arrival, WLD-113) and the shelter is restocked meanwhile.
    const restocked = withStorage(withDemolished(carrying, tableId), { wildBerry: 5 });
    let x = restocked;
    let meal: SimEvent | undefined;
    for (let i = 0; i < 4000 && meal === undefined; i++) {
      const r = step(x);
      x = r.world;
      expectReservationInvariant(x);
      const j = eatJob(x);
      if (j !== null && j.table === null && j.stage === 'eat') {
        // eating away from the hatch: never a second unit taken out of the shelter
        expect(tileOfColonist(x, 'c1')).not.toBe(x.map.hatchIndex);
        expect(x.storage.wildBerry ?? 0).toBe(5);
      }
      meal = eventsOf(r.events, 'mealEaten')[0];
    }
    const eaten = must(meal as Extract<SimEvent, { kind: 'mealEaten' }> | undefined);
    expect(eaten.payload).toEqual({ colonistId: 'c1', itemKind: 'wildBerry', units: 1 });
    expect(x.storage.wildBerry ?? 0).toBe(5);
    expect(needsOf(x).hunger).toBeLessThan(N.meal.satisfiedBelow); // premise: continueEating was still true
  });

  it('W2-4.5 ⑦ control: a table-null meal standing on its source tile keeps taking units from it (W2-2 flow unchanged)', () => {
    const { world } = dining(0); // 1-2 critical meal: table null, eaten at the hatch unit by unit
    const r = runUntil(world, (_x, ev) => eventsOf(ev, 'mealEaten').length > 0, 4000);
    expect(must(eventsOf(r.events, 'mealEaten')[0]).payload.units).toBeGreaterThan(1);
  });
});
