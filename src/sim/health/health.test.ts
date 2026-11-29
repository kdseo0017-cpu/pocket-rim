import { describe, expect, it } from 'vitest';
import { HEALTH_CONFIG } from '../../data/healthConfig';
import * as health from './health';
import {
  advanceHealth,
  applyDamage,
  createHealthState,
  evaluateHealth,
  getBleedRatePerHour,
  getCapacities,
  getPainLevel,
  getPainPoints,
  tendWounds,
} from './health';
import type {
  BodyPartId,
  HealthApi,
  HealthContext,
  HealthState,
  HealthTrait,
} from './types';

// ---------------------------------------------------------------------------
// Test helpers (no implementation logic — only state construction)
// ---------------------------------------------------------------------------

const cfg = HEALTH_CONFIG;
const NO_TRAITS: readonly HealthTrait[] = [];
const BERSERKER: readonly HealthTrait[] = ['berserker'];
const IDLE: HealthContext = { activity: 'other', hoursSinceCombatEnded: null };
const COMBAT: HealthContext = { activity: 'combat', hoursSinceCombatEnded: null };
const NO_BED = { inBed: false } as const;
const BED = { inBed: true } as const;

/** Builds a state by specifying LOST hp per part (not current hp). */
function stateWith(opts: {
  lost?: Partial<Record<BodyPartId, number>>;
  bloodLoss?: number;
  bleedingTended?: boolean;
  hypothermia?: number;
  heatstroke?: number;
}): HealthState {
  const base = createHealthState(cfg);
  const partHp = { ...base.partHp };
  for (const [part, lost] of Object.entries(opts.lost ?? {}) as [BodyPartId, number][]) {
    partHp[part] = cfg.parts[part].maxHp - lost;
  }
  return {
    ...base,
    partHp,
    bloodLoss: opts.bloodLoss ?? base.bloodLoss,
    bleedingTended: opts.bleedingTended ?? base.bleedingTended,
    hypothermia: opts.hypothermia ?? base.hypothermia,
    heatstroke: opts.heatstroke ?? base.heatstroke,
  };
}

function deepFreeze<T extends object>(obj: T): T {
  for (const value of Object.values(obj)) {
    if (value !== null && typeof value === 'object') deepFreeze(value as object);
  }
  return Object.freeze(obj);
}

const bloodIncapAt = cfg.blood.maxBloodLoss * cfg.blood.incapacitationRatio;
const maxHp = (part: BodyPartId): number => cfg.parts[part].maxHp;

/** Lost HP split evenly over arm + leg so that total pain equals `points` (never exceeds part max HP for points <= extreme). */
function painLost(points: number): Partial<Record<BodyPartId, number>> {
  return {
    arm: points / 2 / cfg.parts.arm.painPerLostHp,
    leg: points / 2 / cfg.parts.leg.painPerLostHp,
  };
}

/** Arm + leg wounds whose combined pain is exactly the extreme threshold, without destroying either part. */
const EXTREME_PAIN_LOST = painLost(cfg.pain.thresholds.extreme) as Record<'arm' | 'leg', number>;

// ---------------------------------------------------------------------------

describe('contract & config', () => {
  it('module implements HealthApi and default config matches the confirmed spec', () => {
    const api: HealthApi = health;
    expect(typeof api.evaluateHealth).toBe('function');

    expect(cfg.blood.maxBloodLoss).toBe(1500);
    expect(bloodIncapAt).toBe(1050);
    expect({
      eye: cfg.parts.eye.bleedWeight,
      head: cfg.parts.head.bleedWeight,
      arm: cfg.parts.arm.bleedWeight,
      leg: cfg.parts.leg.bleedWeight,
      torso: cfg.parts.torso.bleedWeight,
    }).toEqual({ eye: 0, head: 0.5, arm: 1, leg: 2, torso: 3 });
    expect(cfg.parts.head.destroyedEffect).toBe('death');
    expect(cfg.parts.torso.destroyedEffect).toBe('death');
    expect(cfg.parts.eye.destroyedEffect).toBe('permanentLoss');
    expect(cfg.parts.arm.destroyedEffect).toBe('permanentLoss');
    expect(cfg.parts.leg.destroyedEffect).toBe('permanentLoss');
    expect(cfg.parts.leg.incapacitatesWhenDestroyed).toBe(true);
    expect(cfg.temperature.lethalSeverity).toBe(1);
    expect(cfg.traits.tough.damageReduction).toBe(0.25);
    expect(cfg.traits.berserker.painShockGraceHours).toBe(1.5);
  });
});

describe('createHealthState', () => {
  it('starts at full health with nothing wrong', () => {
    const s = createHealthState(cfg);
    expect(s.partHp).toEqual({
      eye: maxHp('eye'),
      head: maxHp('head'),
      torso: maxHp('torso'),
      arm: maxHp('arm'),
      leg: maxHp('leg'),
    });
    expect(s.bloodLoss).toBe(0);
    expect(s.hypothermia).toBe(0);
    expect(s.heatstroke).toBe(0);

    const st = evaluateHealth(s, NO_TRAITS, IDLE, cfg);
    expect(st.alive).toBe(true);
    expect(st.deathCauses).toEqual([]);
    expect(st.incapacitated).toBe(false);
    expect(st.incapacitationCauses).toEqual([]);
    expect(st.painPoints).toBe(0);
    expect(st.painLevel).toBe('none');
    expect(st.bleedRatePerHour).toBe(0);
    expect(st.capacities).toEqual({ sight: 1, manipulation: 1, moving: 1 });
    expect(st.permanentLosses).toEqual([]);
  });
});

describe('applyDamage', () => {
  it('reduces the target part HP and never mutates the input state', () => {
    const before = deepFreeze(createHealthState(cfg));
    const after = applyDamage(before, 'arm', 12, NO_TRAITS, cfg);
    expect(after.partHp.arm).toBe(maxHp('arm') - 12);
    expect(after.partHp.leg).toBe(maxHp('leg'));
    expect(before.partHp.arm).toBe(maxHp('arm'));
    expect(after).not.toBe(before);
  });

  it('clamps HP at 0 and treats zero/negative damage as a no-op', () => {
    const s = createHealthState(cfg);
    expect(applyDamage(s, 'leg', 999, NO_TRAITS, cfg).partHp.leg).toBe(0);
    expect(applyDamage(s, 'leg', 0, NO_TRAITS, cfg)).toEqual(s);
    expect(applyDamage(s, 'leg', -5, NO_TRAITS, cfg)).toEqual(s);
  });

  it("'tough' takes 25% less damage", () => {
    const s = createHealthState(cfg);
    expect(applyDamage(s, 'torso', 8, NO_TRAITS, cfg).partHp.torso).toBe(maxHp('torso') - 8);
    expect(applyDamage(s, 'torso', 8, ['tough'], cfg).partHp.torso).toBe(maxHp('torso') - 6);
    // reduced overkill is still clamped at 0
    expect(applyDamage(s, 'head', maxHp('head') * 2, ['tough'], cfg).partHp.head).toBe(0);
  });

  it('tending stops bleeding, and new damage reopens it', () => {
    const wounded = applyDamage(createHealthState(cfg), 'leg', 10, NO_TRAITS, cfg);
    expect(getBleedRatePerHour(wounded, cfg)).toBe(20);

    const tended = tendWounds(wounded);
    expect(tended.bleedingTended).toBe(true);
    expect(getBleedRatePerHour(tended, cfg)).toBe(0);

    const reopened = applyDamage(tended, 'arm', 1, NO_TRAITS, cfg);
    expect(reopened.bleedingTended).toBe(false);
    expect(getBleedRatePerHour(reopened, cfg)).toBe(21);
  });
});

describe('body parts', () => {
  it('head or torso at 0 HP is instant death; at 1 HP still alive', () => {
    const alive = evaluateHealth(stateWith({ lost: { head: maxHp('head') - 1 } }), NO_TRAITS, IDLE, cfg);
    expect(alive.alive).toBe(true);

    const headDead = evaluateHealth(stateWith({ lost: { head: maxHp('head') } }), NO_TRAITS, IDLE, cfg);
    expect(headDead.alive).toBe(false);
    expect(headDead.deathCauses).toEqual(['headDestroyed']);
    expect(headDead.incapacitated).toBe(false);
    expect(headDead.incapacitationCauses).toEqual([]);

    const torsoState = applyDamage(createHealthState(cfg), 'torso', maxHp('torso'), NO_TRAITS, cfg);
    const torsoDead = evaluateHealth(torsoState, NO_TRAITS, IDLE, cfg);
    expect(torsoDead.alive).toBe(false);
    expect(torsoDead.deathCauses).toEqual(['torsoDestroyed']);

    // regression: the torso case must not depend on a literal damage amount (maxHp is a tunable value)
    const torsoAlive = applyDamage(createHealthState(cfg), 'torso', maxHp('torso') - 1, NO_TRAITS, cfg);
    expect(evaluateHealth(torsoAlive, NO_TRAITS, IDLE, cfg).alive).toBe(true);
    const torsoOverkill = applyDamage(createHealthState(cfg), 'torso', maxHp('torso') * 2, NO_TRAITS, cfg);
    expect(evaluateHealth(torsoOverkill, NO_TRAITS, IDLE, cfg).deathCauses).toEqual(['torsoDestroyed']);
  });

  it('destroyed eye/arm are permanent losses of sight/manipulation but not incapacitating by themselves', () => {
    // Checked one at a time: together their pain can stack to 'extreme' (see pain tests).
    const eye = evaluateHealth(stateWith({ lost: { eye: maxHp('eye') } }), NO_TRAITS, IDLE, cfg);
    expect(eye.alive).toBe(true);
    expect(eye.incapacitated).toBe(false);
    expect(eye.permanentLosses).toEqual(['eye']);
    expect(eye.capacities).toEqual({ sight: 0, manipulation: 1, moving: 1 });

    const arm = evaluateHealth(stateWith({ lost: { arm: maxHp('arm') } }), NO_TRAITS, IDLE, cfg);
    expect(arm.incapacitated).toBe(false);
    expect(arm.permanentLosses).toEqual(['arm']);
    expect(arm.capacities).toEqual({ sight: 1, manipulation: 0, moving: 1 });

    const both = stateWith({ lost: { eye: maxHp('eye'), arm: maxHp('arm') } });
    expect(evaluateHealth(both, NO_TRAITS, IDLE, cfg).permanentLosses).toEqual(['eye', 'arm']);
  });

  it('destroyed leg is a permanent loss of moving and incapacitates', () => {
    const s = stateWith({ lost: { leg: maxHp('leg') }, bleedingTended: true });
    const st = evaluateHealth(s, NO_TRAITS, IDLE, cfg);
    expect(st.alive).toBe(true);
    expect(st.permanentLosses).toEqual(['leg']);
    expect(st.capacities.moving).toBe(0);
    expect(st.incapacitated).toBe(true);
    expect(st.incapacitationCauses).toEqual(['legDestroyed']);
    expect(getCapacities(stateWith({ lost: { leg: maxHp('leg') / 2 } }), cfg).moving).toBe(0.5);
  });
});

describe('bleeding', () => {
  it('rate = sum(lost HP x weight[eye 0, head 0.5, arm 1, leg 2, torso 3])', () => {
    const s = stateWith({ lost: { eye: 5, head: 4, torso: 2, arm: 10, leg: 5 } });
    // 5*0 + 4*0.5 + 2*3 + 10*1 + 5*2 = 0 + 2 + 6 + 10 + 10
    expect(getBleedRatePerHour(s, cfg)).toBe(28);
    expect(evaluateHealth(s, NO_TRAITS, IDLE, cfg).bleedRatePerHour).toBe(28);
    // eye-only wounds never bleed
    expect(getBleedRatePerHour(stateWith({ lost: { eye: 9 } }), cfg)).toBe(0);
  });

  it('untended bleeding accumulates over time and is clamped at max blood loss', () => {
    const s = stateWith({ lost: { leg: 10 } }); // 20 / h
    expect(advanceHealth(s, 3, NO_BED, cfg).bloodLoss).toBe(60);

    const nearMax = stateWith({ lost: { leg: 10 }, bloodLoss: 1490 });
    expect(advanceHealth(nearMax, 5, NO_BED, cfg).bloodLoss).toBe(1500);
  });

  it('70% blood loss (1050) incapacitates and 100% (1500) kills — inclusive boundaries', () => {
    const at = (bloodLoss: number) =>
      evaluateHealth(stateWith({ bloodLoss, bleedingTended: true }), NO_TRAITS, IDLE, cfg);

    expect(at(1049.99).incapacitated).toBe(false);
    expect(at(1050).incapacitated).toBe(true);
    expect(at(1050).incapacitationCauses).toEqual(['bloodLoss']);
    expect(at(1499.99).alive).toBe(true);
    expect(at(1500).alive).toBe(false);
    expect(at(1500).deathCauses).toEqual(['bloodLoss']);
  });

  it('recovers naturally once tended (or nothing bleeds), faster in bed, never below 0', () => {
    const r = cfg.blood.naturalRecoveryPerHour;
    const m = cfg.blood.bedRestRecoveryMultiplier;
    const tended = stateWith({ lost: { torso: 10 }, bloodLoss: 500, bleedingTended: true });

    expect(advanceHealth(tended, 2, NO_BED, cfg).bloodLoss).toBe(500 - r * 2);
    expect(advanceHealth(tended, 2, BED, cfg).bloodLoss).toBe(500 - r * m * 2);
    expect(advanceHealth(stateWith({ bloodLoss: 30, bleedingTended: true }), 2, NO_BED, cfg).bloodLoss).toBe(0);

    // untended but no wounds => bleed rate 0 => recovers as well
    const unwounded = stateWith({ bloodLoss: 500, bleedingTended: false });
    expect(advanceHealth(unwounded, 1, NO_BED, cfg).bloodLoss).toBe(500 - r);
  });

  it('time does not advance for the dead or for non-positive hours', () => {
    const dead = stateWith({ bloodLoss: 1500, bleedingTended: true });
    expect(advanceHealth(dead, 10, BED, cfg)).toEqual(dead);

    const bleeding = stateWith({ lost: { leg: 10 }, bloodLoss: 100 });
    expect(advanceHealth(bleeding, 0, NO_BED, cfg)).toEqual(bleeding);
    expect(advanceHealth(bleeding, -1, NO_BED, cfg)).toEqual(bleeding);
  });
});

describe('pain', () => {
  it('maps pain points to levels with inclusive thresholds', () => {
    const { minor, moderate, extreme } = cfg.pain.thresholds;
    const level = (points: number) => getPainLevel(stateWith({ lost: painLost(points) }), cfg);

    expect(level(0)).toBe('none');
    expect(level(minor - 0.01)).toBe('none');
    expect(level(minor)).toBe('minor');
    expect(level(moderate - 0.01)).toBe('minor');
    expect(level(moderate)).toBe('moderate');
    expect(level(extreme - 0.01)).toBe('moderate');
    expect(level(extreme)).toBe('extreme');
  });

  it('stacks across parts; extreme pain causes pain-shock incapacitation', () => {
    const armOnly = stateWith({ lost: { arm: EXTREME_PAIN_LOST.arm } });
    const legOnly = stateWith({ lost: { leg: EXTREME_PAIN_LOST.leg } });
    const both = stateWith({ lost: EXTREME_PAIN_LOST });

    expect(getPainLevel(armOnly, cfg)).not.toBe('extreme');
    expect(getPainLevel(legOnly, cfg)).not.toBe('extreme');
    expect(getPainPoints(both, cfg)).toBe(getPainPoints(armOnly, cfg) + getPainPoints(legOnly, cfg));
    // eye pain weight is applied per lost HP
    expect(getPainPoints(stateWith({ lost: { eye: 4 } }), cfg)).toBe(4 * cfg.parts.eye.painPerLostHp);

    const st = evaluateHealth(both, NO_TRAITS, IDLE, cfg);
    expect(st.painLevel).toBe('extreme');
    expect(st.incapacitated).toBe(true);
    expect(st.incapacitationCauses).toEqual(['painShock']);

    // pain comes from lost HP, not from bleeding: tending does NOT remove pain shock
    expect(evaluateHealth(tendWounds(both), NO_TRAITS, IDLE, cfg).incapacitationCauses).toEqual(['painShock']);
  });
});

describe('temperature illness', () => {
  it('hypothermia or heatstroke at 100% is death; just below is alive', () => {
    const ev = (s: HealthState) => evaluateHealth(s, NO_TRAITS, IDLE, cfg);

    expect(ev(stateWith({ hypothermia: 0.999 })).alive).toBe(true);
    expect(ev(stateWith({ hypothermia: 1 })).deathCauses).toEqual(['hypothermia']);
    expect(ev(stateWith({ heatstroke: 0.999 })).alive).toBe(true);
    expect(ev(stateWith({ heatstroke: 1 })).deathCauses).toEqual(['heatstroke']);
    expect(ev(stateWith({ hypothermia: 1, lost: { head: maxHp('head') } })).deathCauses).toEqual([
      'headDestroyed',
      'hypothermia',
    ]);
  });
});

describe("'berserker'", () => {
  const extreme = stateWith({ lost: EXTREME_PAIN_LOST });

  it('ignores pain shock in combat but keeps capacity loss and other incapacitation; others do not', () => {
    const b = evaluateHealth(extreme, BERSERKER, COMBAT, cfg);
    expect(b.painLevel).toBe('extreme');
    expect(b.painShockSuppressed).toBe(true);
    expect(b.incapacitated).toBe(false);
    expect(b.capacities.manipulation).toBeLessThan(1);
    expect(b.capacities.moving).toBeLessThan(1);
    expect(b.capacities).toEqual(getCapacities(extreme, cfg));

    const normal = evaluateHealth(extreme, NO_TRAITS, COMBAT, cfg);
    expect(normal.painShockSuppressed).toBe(false);
    expect(normal.incapacitationCauses).toEqual(['painShock']);

    // destroyed leg + heavy blood loss + extreme pain: berserker only drops painShock
    const wrecked = stateWith({ lost: { arm: EXTREME_PAIN_LOST.arm, leg: maxHp('leg') }, bloodLoss: 1100 });
    expect(evaluateHealth(wrecked, BERSERKER, COMBAT, cfg).incapacitationCauses).toEqual([
      'legDestroyed',
      'bloodLoss',
    ]);
    expect(evaluateHealth(wrecked, NO_TRAITS, COMBAT, cfg).incapacitationCauses).toEqual([
      'legDestroyed',
      'bloodLoss',
      'painShock',
    ]);
  });

  it('does not apply while hunting, even inside the post-combat grace period', () => {
    const hunting: HealthContext = { activity: 'hunting', hoursSinceCombatEnded: 0.1 };
    const st = evaluateHealth(extreme, BERSERKER, hunting, cfg);
    expect(st.painShockSuppressed).toBe(false);
    expect(st.incapacitationCauses).toEqual(['painShock']);
  });

  it('keeps suppressing pain shock until the grace period after combat has fully elapsed', () => {
    const grace = cfg.traits.berserker.painShockGraceHours;
    const after = (h: number | null) =>
      evaluateHealth(extreme, BERSERKER, { activity: 'other', hoursSinceCombatEnded: h }, cfg);

    expect(after(0).incapacitated).toBe(false);
    expect(after(grace - 0.01).incapacitated).toBe(false);
    expect(after(grace - 0.01).painShockSuppressed).toBe(true);
    expect(after(grace).painShockSuppressed).toBe(false);
    expect(after(grace).incapacitationCauses).toEqual(['painShock']);
    expect(after(null).incapacitationCauses).toEqual(['painShock']);
  });
});
