/**
 * PR-W3-2A enemy FSM (CMB-37) · target selection (CMB-38 / BNC-22) · shot cycle (CMB-18) — 1B RED.
 * Expected values come from the config and from the already-implemented PR-W3-1 functions (stepEnemyPressure,
 * planPressureAdvance, resolveShot, applyDamage, evaluateHealth) composed in the order the spec fixes.
 */
import { describe, expect, it } from 'vitest';
import { applyDamage, createHealthState, evaluateHealth } from '../health';
import type { HealthContext, HealthState } from '../health/types';
import type { FlowField } from '../pathfinding/types';
import type { RngState } from '../rng/types';
import {
  decideEnemyState,
  getShotCycleTicks,
  planPressureAdvance,
  resolveShot,
  resolveShotCycle,
  selectTarget,
  stepEnemyPressure,
} from './index';
import { ENEMY_AI_STATES, TARGET_POLICIES } from './types';
import type {
  CombatEventDraft,
  EnemyDecisionInput,
  ShotCycleInput,
  ShotCycleResult,
  TargetCandidate,
  WeaponId,
} from './types';
import { cfg, gridFingerprint, hcfg, makeGrid, openGrid, seeds, shooter, target, tileAt } from './testHelpers';

const W = 30;
const t = (x: number, y = 0): number => tileAt(W, x, y);
const LIMIT = cfg.pressure.noTargetTicks;

// A corridor field flowing right (goal at x = 29).
const FIELD: FlowField = {
  width: W,
  height: 1,
  distance: Float32Array.from({ length: W }, (_, x) => W - 1 - x),
  nextTile: Int32Array.from({ length: W }, (_, x) => (x === W - 1 ? -1 : x + 1)),
};

const decision = (patch: Partial<EnemyDecisionInput> = {}): EnemyDecisionInput => ({
  state: 'approach',
  hasShootableTarget: false,
  pressure: { noTargetTicks: 0 },
  shouldRetreat: false,
  advancePath: [],
  tile: t(3),
  field: FIELD,
  ...patch,
});

describe('CMB-37 decideEnemyState', () => {
  it('states and policies (contract lists)', () => {
    expect(ENEMY_AI_STATES).toEqual(['approach', 'skirmish', 'assault', 'retreat']);
    expect(TARGET_POLICIES).toEqual(['nearest', 'prioritizeCommander', 'ignoreCommander']);
  });

  it('1. retreat wins over everything and is terminal', () => {
    for (const state of ENEMY_AI_STATES) {
      const got = decideEnemyState(decision({ state, shouldRetreat: true, hasShootableTarget: true, advancePath: [t(4)] }), cfg);
      expect(got.state, state).toBe('retreat');
      expect(got.advancePath).toEqual([]);
    }
    const stay = decideEnemyState(decision({ state: 'retreat', shouldRetreat: false, hasShootableTarget: true }), cfg);
    expect(stay.state).toBe('retreat');
  });

  it('2. a shootable target → skirmish, pressure reset, no path', () => {
    for (const state of ['approach', 'skirmish', 'assault'] as const) {
      const got = decideEnemyState(
        decision({ state, hasShootableTarget: true, pressure: { noTargetTicks: LIMIT - 1 }, advancePath: [t(4), t(5)] }),
        cfg,
      );
      expect(got, state).toEqual({ state: 'skirmish', pressure: { noTargetTicks: 0 }, advancePath: [] });
    }
  });

  it('3. assault with a path left keeps going (pressure untouched)', () => {
    const input = decision({ state: 'assault', advancePath: [t(4), t(5)], pressure: { noTargetTicks: 7 } });
    expect(decideEnemyState(input, cfg)).toEqual({ state: 'assault', pressure: { noTargetTicks: 7 }, advancePath: [t(4), t(5)] });
  });

  it('4. approach without a target keeps approaching (pressure untouched)', () => {
    const input = decision({ state: 'approach', pressure: { noTargetTicks: LIMIT - 1 } });
    expect(decideEnemyState(input, cfg)).toEqual({ state: 'approach', pressure: { noTargetTicks: LIMIT - 1 }, advancePath: [] });
  });

  it('개편 R8: approach at the END of its field (hatch reached / unreachable) without a target falls to the pressure rule', () => {
    // at the goal tile (x = 29, nextTile -1) the enemy no longer idles in approach forever (the raid never ended)
    const atGoal = decision({ state: 'approach', tile: t(W - 1), pressure: { noTargetTicks: 0 } });
    expect(decideEnemyState(atGoal, cfg)).toEqual({
      state: 'skirmish',
      pressure: stepEnemyPressure({ noTargetTicks: 0 }, false, cfg).state,
      advancePath: [],
    });
    // the pressure fires → assault; the approach field gives no step (the world then hunts the colonists — WLD)
    const fire = decideEnemyState(decision({ state: 'approach', tile: t(W - 1), pressure: { noTargetTicks: LIMIT - 1 } }), cfg);
    expect(fire.state).toBe('assault');
    expect(fire.advancePath).toEqual([]);
  });

  it('5. skirmish / finished assault without a target step the pressure timer', () => {
    for (const state of ['skirmish', 'assault'] as const) {
      const waiting = decideEnemyState(decision({ state, pressure: { noTargetTicks: 0 } }), cfg);
      expect(waiting, state).toEqual({ state: 'skirmish', pressure: stepEnemyPressure({ noTargetTicks: 0 }, false, cfg).state, advancePath: [] });
      const fire = decideEnemyState(decision({ state, pressure: { noTargetTicks: LIMIT - 1 } }), cfg);
      expect(fire, state).toEqual({
        state: 'assault',
        pressure: stepEnemyPressure({ noTargetTicks: LIMIT - 1 }, false, cfg).state,
        advancePath: planPressureAdvance(FIELD, t(3), cfg),
      });
      expect(fire.advancePath).toHaveLength(cfg.pressure.advanceTiles);
    }
  });

  it('is pure (frozen input)', () => {
    const input = Object.freeze(decision({ state: 'skirmish', pressure: Object.freeze({ noTargetTicks: 3 }), advancePath: Object.freeze([]) }));
    expect(() => decideEnemyState(input, cfg)).not.toThrow();
  });
});

describe('CMB-38 selectTarget', () => {
  const grid = makeGrid(['.'.repeat(W), '.'.repeat(10) + 'W' + '.'.repeat(W - 11)]);
  const me = { faction: 'colonist' as const, tile: t(0, 1), weapon: 'pistol' as WeaponId };
  const range = cfg.weapons.pistol.rangeTiles;
  const c = (id: string, x: number, patch: Partial<TargetCandidate> = {}): TargetCandidate => ({
    id,
    faction: 'enemy',
    tile: t(x, 0),
    alive: true,
    incapacitated: false,
    commander: false,
    ...patch,
  });

  it('nearest hostile, alive, standing, shootable (range + line of sight)', () => {
    const candidates = [
      c('far', 7),
      c('ally', 1, { faction: 'colonist' }),
      c('dead', 1, { alive: false }),
      c('down', 2, { incapacitated: true }),
      c('outOfRange', range + 1),
      c('behindWall', 12, { tile: t(12, 1) }),
      c('near', 4),
    ];
    expect(selectTarget(me, candidates, grid, cfg)?.id).toBe('near');
    expect(selectTarget(me, candidates.filter((x) => x.id !== 'near' && x.id !== 'far'), grid, cfg)).toBeNull();
    expect(selectTarget(me, [], grid, cfg)).toBeNull();
  });

  it('ties keep the input order; the default policy is nearest', () => {
    const square = openGrid(W, 8);
    const centre = { ...me, tile: tileAt(W, 3, 3) };
    const ab = [c('first', 0, { tile: tileAt(W, 3, 0) }), c('second', 0, { tile: tileAt(W, 6, 3) })];
    expect(selectTarget(centre, ab, square, cfg)?.id).toBe('first');
    expect(selectTarget(centre, [...ab].reverse(), square, cfg)?.id).toBe('second');
    expect(selectTarget(centre, ab, square, cfg, 'nearest')).toEqual(selectTarget(centre, ab, square, cfg));
  });

  it('prioritizeCommander: the nearest shootable commander first, else nearest', () => {
    const list = [c('grunt', 3), c('boss', 8, { commander: true })];
    expect(selectTarget(me, list, grid, cfg, 'prioritizeCommander')?.id).toBe('boss');
    expect(selectTarget(me, list, grid, cfg, 'nearest')?.id).toBe('grunt');
    const bossFar = [c('grunt', 3), c('boss', range + 2, { commander: true })];
    expect(selectTarget(me, bossFar, grid, cfg, 'prioritizeCommander')?.id).toBe('grunt');
  });

  it('ignoreCommander drops commanders from the candidates', () => {
    expect(selectTarget(me, [c('boss', 2, { commander: true }), c('grunt', 6)], grid, cfg, 'ignoreCommander')?.id).toBe('grunt');
    expect(selectTarget(me, [c('boss', 2, { commander: true })], grid, cfg, 'ignoreCommander')).toBeNull();
  });

  it('enemies target colonists the same way', () => {
    const enemy = { faction: 'enemy' as const, tile: t(0, 0), weapon: 'smg' as WeaponId };
    const list = [c('raider', 1), c('colonist', 5, { faction: 'colonist' })];
    expect(selectTarget(enemy, list, grid, cfg)?.id).toBe('colonist');
  });

  it('does not mutate the grid', () => {
    const before = gridFingerprint(grid);
    selectTarget(me, [c('near', 4)], grid, cfg);
    expect(gridFingerprint(grid)).toBe(before);
  });
});

describe('CMB-18 resolveShotCycle', () => {
  const grid = openGrid(W, 1);
  const ENEMY: HealthContext = { faction: 'enemy', activity: 'combat', hoursSinceCombatEnded: null, downed: false };
  const COLONIST: HealthContext = { faction: 'colonist', activity: 'other', hoursSinceCombatEnded: null, downed: false };
  const cycle = (weapon: WeaponId, patch: Partial<ShotCycleInput> = {}, health?: HealthState): ShotCycleInput => ({
    tick: 100,
    nextShotTick: 100,
    shot: { shooter: shooter({ tile: t(0), weapon }), grid, smokeAreas: [], tick: 100, prdEnabled: true },
    target: {
      target: target({ tile: t(4) }),
      health: health ?? createHealthState(hcfg),
      healthConfig: hcfg,
      traits: [],
      context: ENEMY,
    },
    ...patch,
  });

  /** CMB-18 oracle: resolveShot up to shotsPerCycle on the same target, damage applied at once, stop when down / blocked. */
  const oracle = (input: ShotCycleInput, rng: RngState): ShotCycleResult => {
    if (input.tick < input.nextShotTick) {
      return {
        shotsFired: 0,
        nextShotTick: input.nextShotTick,
        prdStreak: input.shot.shooter.prdStreak,
        targetHealth: input.target.health,
        targetHit: false,
        rng,
        events: [],
      };
    }
    const tg = input.target;
    let health = tg.health;
    let r = rng;
    let prd = input.shot.shooter.prdStreak;
    let fired = 0;
    let hit = false;
    const events: CombatEventDraft[] = [];
    for (let k = 0; k < cfg.weapons[input.shot.shooter.weapon].shotsPerCycle; k++) {
      const status = evaluateHealth(health, tg.traits, tg.context, tg.healthConfig);
      if (!status.alive || status.incapacitated) break;
      const res = resolveShot({ ...input.shot, shooter: { ...input.shot.shooter, prdStreak: prd }, target: tg.target }, r, cfg);
      if (!res.fired) break;
      fired += 1;
      r = res.rng;
      prd = res.prdStreak;
      events.push(res.event);
      if (res.hit) hit = true;
      if (res.damage !== null && res.damage.healthKind !== null) {
        health = applyDamage(
          health,
          { amount: res.damage.amount, kind: res.damage.healthKind, armor: tg.target.armor.slotPhysical, injuryRoll: res.damage.injuryRoll },
          tg.traits,
          tg.context,
          tg.healthConfig,
        );
      }
    }
    return {
      shotsFired: fired,
      nextShotTick:
        fired > 0
          ? input.tick + getShotCycleTicks(input.shot.shooter.weapon, input.shot.shooter.fireRatePenalty, cfg)
          : input.nextShotTick,
      prdStreak: prd,
      targetHealth: health,
      targetHit: hit,
      rng: r,
      events,
    };
  };

  it('before nextShotTick: nothing happens (no draw)', () => {
    const input = cycle('pistol', { nextShotTick: 101 });
    const rng = seeds(1)[0]!;
    expect(resolveShotCycle(input, rng, cfg)).toEqual(oracle(input, rng));
    expect(resolveShotCycle(input, rng, cfg).rng).toEqual(rng);
  });

  it('pistol: one shot per cycle, nextShotTick = tick + cycleTicks', () => {
    for (const rng of seeds(40)) {
      const input = cycle('pistol');
      const got = resolveShotCycle(input, rng, cfg);
      expect(got).toEqual(oracle(input, rng));
      expect(got.shotsFired).toBe(1);
      expect(got.nextShotTick).toBe(100 + cfg.weapons.pistol.cycleTicks);
    }
  });

  it('carbine burst: shotsPerCycle shots back to back, prd streak carried between shots', () => {
    let fullBursts = 0;
    for (const rng of seeds(40)) {
      const input = cycle('carbine');
      const got = resolveShotCycle(input, rng, cfg);
      expect(got).toEqual(oracle(input, rng));
      expect(got.events).toHaveLength(got.shotsFired);
      expect(got.shotsFired).toBeGreaterThanOrEqual(1);
      if (got.shotsFired === cfg.weapons.carbine.shotsPerCycle) fullBursts += 1;
    }
    expect(fullBursts).toBeGreaterThan(0);
  });

  it('a target that goes down mid-burst gets no further shots', () => {
    // overhaul R1: an enemy at 1 HP dies on any hit, so every burst whose first hit lands stops early
    const fragile: HealthState = { ...createHealthState(hcfg), hp: 1 };
    const status = evaluateHealth(fragile, [], ENEMY, hcfg);
    expect(status.alive && !status.incapacitated).toBe(true);
    let early = 0;
    for (const rng of seeds(120)) {
      const input = cycle('carbine', {}, fragile);
      const got = resolveShotCycle(input, rng, cfg);
      expect(got).toEqual(oracle(input, rng));
      expect(got.shotsFired).toBeGreaterThanOrEqual(1);
      if (got.shotsFired < cfg.weapons.carbine.shotsPerCycle) early += 1;
    }
    expect(early).toBeGreaterThan(0);
  });

  it('blocked first shot: nothing fired, nextShotTick unchanged, no draw', () => {
    const input = cycle('pistol', {
      target: { ...cycle('pistol').target, target: target({ tile: t(cfg.weapons.pistol.rangeTiles + 1) }) },
    });
    const rng = seeds(1)[0]!;
    const got = resolveShotCycle(input, rng, cfg);
    expect(got).toEqual({ shotsFired: 0, nextShotTick: 100, prdStreak: 0, targetHealth: input.target.health, targetHit: false, rng, events: [] });
  });

  it('an already incapacitated or dead target draws nothing', () => {
    const dead: HealthState = { ...createHealthState(hcfg), hp: 0 };
    const rng = seeds(1)[0]!;
    const got = resolveShotCycle(cycle('pistol', {}, dead), rng, cfg);
    expect(got.shotsFired).toBe(0);
    expect(got.rng).toEqual(rng);
    expect(got.nextShotTick).toBe(100);
    // overhaul R1: a downed colonist (latched, still below the wake line) is not shot either
    const downed = cycle('pistol', {}, { ...createHealthState(hcfg), hp: 20 });
    const latched = resolveShotCycle({ ...downed, target: { ...downed.target, context: { ...COLONIST, downed: true } } }, rng, cfg);
    expect(latched.shotsFired).toBe(0);
    expect(latched.rng).toEqual(rng);
  });

  it('overhaul R1: a colonist target that drops to hp <= 0 mid-burst is incapacitated — the burst stops, HP floors at minHp', () => {
    const base = cycle('carbine', {}, { ...createHealthState(hcfg), hp: 1 });
    const input: ShotCycleInput = { ...base, target: { ...base.target, context: COLONIST } };
    let early = 0;
    for (const rng of seeds(80)) {
      const got = resolveShotCycle(input, rng, cfg);
      expect(got).toEqual(oracle(input, rng));
      expect(got.targetHealth.hp).toBeGreaterThanOrEqual(hcfg.minHp);
      if (got.targetHit) {
        expect(evaluateHealth(got.targetHealth, [], COLONIST, hcfg).alive).toBe(true);
        expect(got.shotsFired).toBeLessThanOrEqual(cfg.weapons.carbine.shotsPerCycle);
      }
      if (got.shotsFired < cfg.weapons.carbine.shotsPerCycle) early += 1;
    }
    expect(early).toBeGreaterThan(0);
  });

  it('overhaul R1: the hit passes the target slot armour and the shot injury roll to applyDamage', () => {
    const armor = { defense: { physical: 50, heat: 20 }, slotPhysical: { body: 25, helmet: 25 } };
    const base = cycle('pistol', {}, { ...createHealthState(hcfg), hp: 35 });
    const input: ShotCycleInput = { ...base, target: { ...base.target, target: target({ tile: t(4), armor }), context: COLONIST } };
    for (const rng of seeds(60)) expect(resolveShotCycle(input, rng, cfg)).toEqual(oracle(input, rng));
  });

  it('overhaul R1: an arm-fractured shooter waits getShotCycleTicks(weapon, fireRatePenalty)', () => {
    const pen = hcfg.severeInjury.effect.arm.fireRate;
    const base = cycle('pistol');
    const input: ShotCycleInput = { ...base, shot: { ...base.shot, shooter: shooter({ tile: t(0), weapon: 'pistol', fireRatePenalty: pen }) } };
    const got = resolveShotCycle(input, seeds(1)[0]!, cfg);
    expect(got.shotsFired).toBe(1);
    expect(got.nextShotTick).toBe(100 + getShotCycleTicks('pistol', pen, cfg));
    expect(got.nextShotTick).toBeGreaterThan(100 + cfg.weapons.pistol.cycleTicks);
  });
});
