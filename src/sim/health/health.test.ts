import { describe, expect, it } from 'vitest';
import { HEALTH_CONFIG } from '../../data/healthConfig';
import * as health from './index';
import {
  advanceHealth,
  applyDamage,
  createHealthState,
  evaluateHealth,
  getBleedRatePerHour,
  getCapacities,
  getPainLevel,
  getPainPoints,
  scaleHealthConfig,
  shouldVagrantRetreat,
  tendWounds,
} from './index';
import { BODY_PART_IDS } from './types';
import type {
  BodyPartId,
  HealthApi,
  HealthConfig,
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
const IDLE: HealthContext = { faction: 'colonist', activity: 'other', hoursSinceCombatEnded: null };
const COMBAT: HealthContext = { faction: 'colonist', activity: 'combat', hoursSinceCombatEnded: null };
const ENEMY_IDLE: HealthContext = { ...IDLE, faction: 'enemy' };
const ENEMY_COMBAT: HealthContext = { ...COMBAT, faction: 'enemy' };
const NO_BED = { inBed: false } as const;
const BED = { inBed: true } as const;
const NO_PENALTY = { accuracy: 0, moveSpeed: 0 } as const;
const FULL_CAPACITIES = { sight: 1, consciousness: 1, manipulation: 1, moving: 1 } as const;

/** Builds a state by specifying LOST hp per part (not current hp). */
function stateWith(
  opts: {
    lost?: Partial<Record<BodyPartId, number>>;
    bloodLoss?: number;
    bleedingTended?: boolean;
    hypothermia?: number;
    heatstroke?: number;
  },
  config: HealthConfig = cfg,
): HealthState {
  const base = createHealthState(config);
  const partHp = { ...base.partHp };
  for (const [part, lost] of Object.entries(opts.lost ?? {}) as [BodyPartId, number][]) {
    partHp[part] = config.parts[part].maxHp - lost;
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

/** Structured deep copy for plain JSON data (configs/states). */
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const bloodIncapAt = cfg.blood.maxBloodLoss * cfg.blood.incapacitationRatio;
const maxHp = (part: BodyPartId): number => cfg.parts[part].maxHp;
const moderatePenalty = cfg.pain.moderatePenalty;

/** Lost HP split evenly over arm + leg so that total pain equals `points` (never exceeds part max HP for points <= extreme). */
function painLost(points: number, config: HealthConfig = cfg): Partial<Record<BodyPartId, number>> {
  return {
    arm: points / 2 / config.parts.arm.painPerLostHp,
    leg: points / 2 / config.parts.leg.painPerLostHp,
  };
}

/** Arm + leg wounds whose combined pain is exactly the extreme threshold, without destroying either part. */
const EXTREME_PAIN_LOST = painLost(cfg.pain.thresholds.extreme) as Record<'arm' | 'leg', number>;
/** Arm + leg wounds whose combined pain is exactly the moderate threshold. */
const MODERATE_PAIN_LOST = painLost(cfg.pain.thresholds.moderate) as Record<'arm' | 'leg', number>;

// ---------------------------------------------------------------------------

describe('contract & config', () => {
  it('module implements HealthApi and default config matches the confirmed [F] spec', () => {
    const api: HealthApi = health;
    expect(typeof api.evaluateHealth).toBe('function');
    expect(typeof api.scaleHealthConfig).toBe('function');
    expect(typeof api.shouldVagrantRetreat).toBe('function');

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
    expect({
      eye: cfg.parts.eye.capacity,
      head: cfg.parts.head.capacity,
      torso: cfg.parts.torso.capacity,
      arm: cfg.parts.arm.capacity,
      leg: cfg.parts.leg.capacity,
    }).toEqual({ eye: 'sight', head: 'consciousness', torso: null, arm: 'manipulation', leg: 'moving' });
    expect(cfg.temperature.lethalSeverity).toBe(1);
    expect(cfg.traits.tough.damageReduction).toBe(0.25);
    expect(cfg.enemyRetreat.vagrancyThresholdRatio).toBe(0.6);
  });

  it('[T] initial values follow GDD v0.9 (tuning a value only updates this test)', () => {
    const per = <K extends 'maxHp' | 'painPerLostHp'>(key: K) =>
      BODY_PART_IDS.map((part) => cfg.parts[part][key]);
    // order: eye, head, torso, arm, leg
    expect(per('maxHp')).toEqual([15, 40, 120, 60, 60]);
    expect(per('painPerLostHp')).toEqual([2.0, 1.5, 1.0, 0.8, 0.8]);
    expect(cfg.pain.thresholds).toEqual({ minor: 25, moderate: 50, extreme: 90 });
    expect(cfg.pain.moderatePenalty).toEqual({ accuracy: 0.1, moveSpeed: 0.1 });
    expect(BODY_PART_IDS.map((part) => cfg.parts[part].hitWeight)).toEqual([
      { exposed: 0.05, covered: 0.01 },
      { exposed: 0.1, covered: 0.04 },
      { exposed: 0.45, covered: 0.55 },
      { exposed: 0.2, covered: 0.3 },
      { exposed: 0.2, covered: 0.1 },
    ]);
    expect(cfg.enemyScaling.heavyRaider).toBe(2.5);
    expect(cfg.blood.naturalRecoveryPerHour).toBe(50);
    expect(cfg.blood.bedRestRecoveryMultiplier).toBe(2);
    // berserker grace: [T 1.5 (1~2)] game hours
    expect(cfg.traits.berserker.painShockGraceHours).toBe(1.5);
    expect(cfg.traits.berserker.painShockGraceHours).toBeGreaterThanOrEqual(1);
    expect(cfg.traits.berserker.painShockGraceHours).toBeLessThanOrEqual(2);
  });

  it('hit distribution: each column (exposed / covered) sums to 100%', () => {
    const sum = (col: 'exposed' | 'covered') =>
      BODY_PART_IDS.reduce((acc, part) => acc + cfg.parts[part].hitWeight[col], 0);
    expect(sum('exposed')).toBeCloseTo(1, 10);
    expect(sum('covered')).toBeCloseTo(1, 10);
  });

  it('GDD v0.9 regression: eye + arm destroyed together = 78 pain (moderate, no shock)', () => {
    const s = stateWith({ lost: { eye: maxHp('eye'), arm: maxHp('arm') } });
    expect(getPainPoints(s, cfg)).toBe(78);
    const st = evaluateHealth(s, NO_TRAITS, IDLE, cfg);
    expect(st.painLevel).toBe('moderate');
    expect(st.incapacitated).toBe(false);
    expect(st.incapacitationCauses).toEqual([]);
    expect(st.painPenalty).toEqual(moderatePenalty);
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
    expect(s.bleedingTended).toBe(false);
    expect(s.hypothermia).toBe(0);
    expect(s.heatstroke).toBe(0);

    const st = evaluateHealth(s, NO_TRAITS, IDLE, cfg);
    expect(st.alive).toBe(true);
    expect(st.deathCauses).toEqual([]);
    expect(st.incapacitated).toBe(false);
    expect(st.incapacitationCauses).toEqual([]);
    expect(st.painPoints).toBe(0);
    expect(st.painLevel).toBe('none');
    expect(st.painShockSuppressed).toBe(false);
    expect(st.painPenalty).toEqual(NO_PENALTY);
    expect(st.bleedRatePerHour).toBe(0);
    expect(st.capacities).toEqual(FULL_CAPACITIES);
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
    expect(applyDamage(s, 'head', 0, NO_TRAITS, cfg)).toEqual(s);
    expect(applyDamage(s, 'head', -5, NO_TRAITS, cfg)).toEqual(s);
  });

  it("'tough' takes 25% less damage", () => {
    const s = createHealthState(cfg);
    expect(applyDamage(s, 'torso', 8, NO_TRAITS, cfg).partHp.torso).toBe(maxHp('torso') - 8);
    expect(applyDamage(s, 'torso', 8, ['tough'], cfg).partHp.torso).toBe(maxHp('torso') - 6);
    // reduced overkill is still clamped at 0 (on a non-head part)
    expect(applyDamage(s, 'leg', maxHp('leg') * 2, ['tough'], cfg).partHp.leg).toBe(0);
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

describe('head two-hit guarantee (HLT-22)', () => {
  const head = maxHp('head');
  const torso = maxHp('torso');
  /** Torso HP after a guarded head hit of `effective` damage: overflow = effective - (head max - 1). */
  const torsoAfter = (effective: number) => Math.max(0, torso - (effective - (head - 1)));

  it('a lethal hit on a full-HP head stops at 1 HP and the overflow goes to the torso', () => {
    const s = createHealthState(cfg);
    const big = head + 20;
    const hit = applyDamage(s, 'head', big, NO_TRAITS, cfg);
    expect(hit.partHp.head).toBe(1);
    expect(hit.partHp.torso).toBe(torsoAfter(big));
    expect(hit.partHp.torso).toBe(torso - 21);
    expect(evaluateHealth(hit, NO_TRAITS, IDLE, cfg).alive).toBe(true);

    // boundary: exactly max HP of damage => head 1, overflow 1
    const exact = applyDamage(s, 'head', head, NO_TRAITS, cfg);
    expect(exact.partHp.head).toBe(1);
    expect(exact.partHp.torso).toBe(torso - 1);

    // non-lethal hit: no transfer at all
    const small = applyDamage(s, 'head', head - 1, NO_TRAITS, cfg);
    expect(small.partHp.head).toBe(1);
    expect(small.partHp.torso).toBe(torso);
  });

  it('the second hit kills: the guarantee only applies while the head is at full HP', () => {
    const first = applyDamage(createHealthState(cfg), 'head', head * 3, NO_TRAITS, cfg);
    expect(first.partHp.head).toBe(1);

    const second = applyDamage(first, 'head', 1, NO_TRAITS, cfg);
    expect(second.partHp.head).toBe(0);
    expect(second.partHp.torso).toBe(first.partHp.torso); // no transfer on the second hit
    const st = evaluateHealth(second, NO_TRAITS, IDLE, cfg);
    expect(st.alive).toBe(false);
    expect(st.deathCauses).toEqual(['headDestroyed']);

    // a head that is even slightly below max is not protected
    const scratched = stateWith({ lost: { head: 0.5 } });
    const killed = applyDamage(scratched, 'head', head * 3, NO_TRAITS, cfg);
    expect(killed.partHp.head).toBe(0);
    expect(killed.partHp.torso).toBe(torso);
  });

  it('overflow is clamped at 0 on the torso: a huge hit kills through the torso, head stays at 1', () => {
    const hit = applyDamage(createHealthState(cfg), 'head', head + torso * 2, NO_TRAITS, cfg);
    expect(hit.partHp.head).toBe(1);
    expect(hit.partHp.torso).toBe(0);
    expect(evaluateHealth(hit, NO_TRAITS, IDLE, cfg).deathCauses).toEqual(['torsoDestroyed']);
  });

  it("is judged after 'tough' reduction", () => {
    const s = createHealthState(cfg);
    const keep = 1 - cfg.traits.tough.damageReduction;

    // raw damage that would be lethal without tough but is not after the reduction
    const raw = head / keep - 4; // effective = head - 4 * keep < head
    const soft = applyDamage(s, 'head', raw, ['tough'], cfg);
    expect(soft.partHp.head).toBeCloseTo(head - raw * keep, 10);
    expect(soft.partHp.head).toBeGreaterThan(1);
    expect(soft.partHp.torso).toBe(torso);

    // lethal even after reduction: the overflow uses the reduced amount
    const big = 100;
    const hard = applyDamage(s, 'head', big, ['tough'], cfg);
    expect(hard.partHp.head).toBe(1);
    expect(hard.partHp.torso).toBe(torsoAfter(big * keep));
    expect(hard.partHp.torso).toBe(torso - 36);
  });

  it('a guarded hit reopens bleeding and does not mutate the input', () => {
    const tended = deepFreeze(tendWounds(createHealthState(cfg)));
    const hit = applyDamage(tended, 'head', head * 2, NO_TRAITS, cfg);
    expect(hit.bleedingTended).toBe(false);
    expect(tended.partHp.head).toBe(head);
    expect(tended.partHp.torso).toBe(torso);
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
  });

  it('destroyed eye/arm are permanent losses of sight/manipulation but not incapacitating by themselves', () => {
    const eye = evaluateHealth(stateWith({ lost: { eye: maxHp('eye') } }), NO_TRAITS, IDLE, cfg);
    expect(eye.alive).toBe(true);
    expect(eye.incapacitated).toBe(false);
    expect(eye.permanentLosses).toEqual(['eye']);
    expect(eye.capacities).toEqual({ ...FULL_CAPACITIES, sight: 0 });

    const arm = evaluateHealth(stateWith({ lost: { arm: maxHp('arm') } }), NO_TRAITS, IDLE, cfg);
    expect(arm.incapacitated).toBe(false);
    expect(arm.permanentLosses).toEqual(['arm']);
    expect(arm.capacities).toEqual({ ...FULL_CAPACITIES, manipulation: 0 });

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

  it('consciousness = head HP / max HP (HLT-23), unaffected by bleeding or pain', () => {
    expect(getCapacities(createHealthState(cfg), cfg)).toEqual(FULL_CAPACITIES);
    expect(getCapacities(stateWith({ lost: { head: maxHp('head') / 2 } }), cfg)).toEqual({
      ...FULL_CAPACITIES,
      consciousness: 0.5,
    });

    const guarded = applyDamage(createHealthState(cfg), 'head', maxHp('head') * 2, NO_TRAITS, cfg);
    expect(getCapacities(guarded, cfg).consciousness).toBe(1 / maxHp('head'));

    // heavy bleeding and extreme pain elsewhere do not touch consciousness
    const wrecked = stateWith({ lost: EXTREME_PAIN_LOST, bloodLoss: bloodIncapAt });
    expect(evaluateHealth(wrecked, NO_TRAITS, IDLE, cfg).capacities.consciousness).toBe(1);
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

  it('moderate pain (>= moderate threshold) costs accuracy and move speed; minor pain costs nothing (HLT-25)', () => {
    const { moderate } = cfg.pain.thresholds;
    const penaltyAt = (points: number) =>
      evaluateHealth(stateWith({ lost: painLost(points) }), NO_TRAITS, IDLE, cfg).painPenalty;

    expect(penaltyAt(0)).toEqual(NO_PENALTY);
    expect(penaltyAt(cfg.pain.thresholds.minor)).toEqual(NO_PENALTY);
    expect(penaltyAt(moderate - 0.01)).toEqual(NO_PENALTY);
    expect(penaltyAt(moderate)).toEqual(moderatePenalty);
    // extreme is above the moderate threshold: the penalty still applies (on top of pain shock)
    const extreme = evaluateHealth(stateWith({ lost: EXTREME_PAIN_LOST }), NO_TRAITS, IDLE, cfg);
    expect(extreme.painPenalty).toEqual(moderatePenalty);
    expect(extreme.incapacitationCauses).toEqual(['painShock']);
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
  const moderate = stateWith({ lost: MODERATE_PAIN_LOST });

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
    expect(getPainLevel(wrecked, cfg)).toBe('extreme');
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

  it('ignores the moderate pain penalty too while pain is ignored (HLT-19, OQ-013)', () => {
    const b = evaluateHealth(moderate, BERSERKER, COMBAT, cfg);
    expect(b.painLevel).toBe('moderate');
    expect(b.painShockSuppressed).toBe(true);
    expect(b.painPenalty).toEqual(NO_PENALTY);
    // capacity loss from the wounds stays
    expect(b.capacities).toEqual(getCapacities(moderate, cfg));
    expect(b.capacities.manipulation).toBeLessThan(1);

    // extreme pain in combat: no shock and no penalty
    expect(evaluateHealth(extreme, BERSERKER, COMBAT, cfg).painPenalty).toEqual(NO_PENALTY);

    // a non-berserker in combat pays the penalty
    expect(evaluateHealth(moderate, NO_TRAITS, COMBAT, cfg).painPenalty).toEqual(moderatePenalty);
  });

  it('does not apply while hunting, even inside the post-combat grace period', () => {
    const hunting: HealthContext = { faction: 'colonist', activity: 'hunting', hoursSinceCombatEnded: 0.1 };
    const st = evaluateHealth(extreme, BERSERKER, hunting, cfg);
    expect(st.painShockSuppressed).toBe(false);
    expect(st.incapacitationCauses).toEqual(['painShock']);
    expect(evaluateHealth(moderate, BERSERKER, hunting, cfg).painPenalty).toEqual(moderatePenalty);
  });

  it('keeps ignoring pain until the grace period after combat has fully elapsed', () => {
    const grace = cfg.traits.berserker.painShockGraceHours;
    const after = (s: HealthState, h: number | null) =>
      evaluateHealth(s, BERSERKER, { faction: 'colonist', activity: 'other', hoursSinceCombatEnded: h }, cfg);

    expect(after(extreme, 0).incapacitated).toBe(false);
    expect(after(extreme, grace - 0.01).incapacitated).toBe(false);
    expect(after(extreme, grace - 0.01).painShockSuppressed).toBe(true);
    expect(after(extreme, grace).painShockSuppressed).toBe(false);
    expect(after(extreme, grace).incapacitationCauses).toEqual(['painShock']);
    expect(after(extreme, null).incapacitationCauses).toEqual(['painShock']);

    expect(after(moderate, grace - 0.01).painPenalty).toEqual(NO_PENALTY);
    expect(after(moderate, grace).painPenalty).toEqual(moderatePenalty);
    expect(after(moderate, null).painPenalty).toEqual(moderatePenalty);
  });

  it('reports pain as ignored in combat even with no pain at all', () => {
    const st = evaluateHealth(createHealthState(cfg), BERSERKER, COMBAT, cfg);
    expect(st.painShockSuppressed).toBe(true);
    expect(st.painPenalty).toEqual(NO_PENALTY);
  });
});

describe('human enemies (HLT-21)', () => {
  it('an incapacitation condition kills an enemy immediately; the same state only incapacitates a colonist', () => {
    const leg = stateWith({ lost: { leg: maxHp('leg') }, bleedingTended: true });
    const enemy = evaluateHealth(leg, NO_TRAITS, ENEMY_IDLE, cfg);
    expect(enemy.alive).toBe(false);
    expect(enemy.deathCauses).toEqual(['legDestroyed']);
    expect(enemy.incapacitated).toBe(false);
    expect(enemy.incapacitationCauses).toEqual([]);

    const colonist = evaluateHealth(leg, NO_TRAITS, IDLE, cfg);
    expect(colonist.alive).toBe(true);
    expect(colonist.incapacitationCauses).toEqual(['legDestroyed']);
  });

  it('blood loss kills an enemy at the incapacitation threshold (inclusive) and is listed once', () => {
    const at = (bloodLoss: number) =>
      evaluateHealth(stateWith({ bloodLoss, bleedingTended: true }), NO_TRAITS, ENEMY_IDLE, cfg);
    expect(at(bloodIncapAt - 0.01).alive).toBe(true);
    expect(at(bloodIncapAt).alive).toBe(false);
    expect(at(bloodIncapAt).deathCauses).toEqual(['bloodLoss']);
    expect(at(cfg.blood.maxBloodLoss).deathCauses).toEqual(['bloodLoss']);
  });

  it('extreme pain kills an enemy unless a berserker ignores it', () => {
    const extreme = stateWith({ lost: EXTREME_PAIN_LOST });
    expect(evaluateHealth(extreme, NO_TRAITS, ENEMY_COMBAT, cfg).deathCauses).toEqual(['painShock']);

    const berserker = evaluateHealth(extreme, BERSERKER, ENEMY_COMBAT, cfg);
    expect(berserker.alive).toBe(true);
    expect(berserker.incapacitated).toBe(false);
    expect(berserker.painShockSuppressed).toBe(true);
  });

  it('death causes: HLT-17 causes first, then the incapacitation conditions not already listed', () => {
    // leg alone is below extreme pain; hypothermia is an HLT-17 cause
    const s = stateWith({ lost: { leg: maxHp('leg') }, bloodLoss: 1100, hypothermia: 1 });
    expect(getPainLevel(s, cfg)).not.toBe('extreme');
    expect(evaluateHealth(s, NO_TRAITS, ENEMY_IDLE, cfg).deathCauses).toEqual([
      'hypothermia',
      'legDestroyed',
      'bloodLoss',
    ]);
    // a colonist with the same state reports only the HLT-17 cause
    expect(evaluateHealth(s, NO_TRAITS, IDLE, cfg).deathCauses).toEqual(['hypothermia']);

    const all = stateWith({ lost: { ...EXTREME_PAIN_LOST, leg: maxHp('leg') }, bloodLoss: cfg.blood.maxBloodLoss, hypothermia: 1 });
    expect(evaluateHealth(all, NO_TRAITS, ENEMY_IDLE, cfg).deathCauses).toEqual([
      'bloodLoss',
      'hypothermia',
      'legDestroyed',
      'painShock',
    ]);
  });

  it('wounds below every incapacitation condition leave an enemy alive (same pain penalty as colonists)', () => {
    const s = stateWith({ lost: { eye: maxHp('eye'), arm: maxHp('arm') } });
    const st = evaluateHealth(s, NO_TRAITS, ENEMY_IDLE, cfg);
    expect(st.alive).toBe(true);
    expect(st.deathCauses).toEqual([]);
    expect(st.permanentLosses).toEqual(['eye', 'arm']);
    expect(st.painPenalty).toEqual(moderatePenalty);
  });
});

describe('heavy raider scaling (HLT-21)', () => {
  const k = cfg.enemyScaling.heavyRaider;

  it('multiplies every part max HP and every pain threshold; everything else is unchanged', () => {
    const heavy = scaleHealthConfig(cfg, k);
    for (const part of BODY_PART_IDS) {
      expect(heavy.parts[part]).toEqual({ ...cfg.parts[part], maxHp: cfg.parts[part].maxHp * k });
    }
    expect(heavy.pain.thresholds).toEqual({
      minor: cfg.pain.thresholds.minor * k,
      moderate: cfg.pain.thresholds.moderate * k,
      extreme: cfg.pain.thresholds.extreme * k,
    });
    expect(heavy.pain.moderatePenalty).toEqual(cfg.pain.moderatePenalty);
    expect(heavy.blood).toEqual(cfg.blood);
    expect(heavy.temperature).toEqual(cfg.temperature);
    expect(heavy.traits).toEqual(cfg.traits);
    expect(heavy.enemyScaling).toEqual(cfg.enemyScaling);
    expect(heavy.enemyRetreat).toEqual(cfg.enemyRetreat);
  });

  it('does not mutate the input config; multiplier 1 is an equal copy', () => {
    const frozen = deepFreeze(clone(cfg));
    expect(() => scaleHealthConfig(frozen, k)).not.toThrow();
    expect(frozen).toEqual(cfg);
    expect(scaleHealthConfig(cfg, 1)).toEqual(cfg);
  });

  it('a heavy raider shrugs off wounds that would kill a normal raider', () => {
    const heavy = scaleHealthConfig(cfg, k);
    const s = createHealthState(heavy);
    expect(s.partHp.torso).toBe(cfg.parts.torso.maxHp * k);

    // leg damage that destroys a normal leg
    const normal = applyDamage(createHealthState(cfg), 'leg', maxHp('leg'), NO_TRAITS, cfg);
    expect(evaluateHealth(normal, NO_TRAITS, ENEMY_COMBAT, cfg).alive).toBe(false);
    const tough = applyDamage(s, 'leg', maxHp('leg'), NO_TRAITS, heavy);
    expect(evaluateHealth(tough, NO_TRAITS, ENEMY_COMBAT, heavy).alive).toBe(true);

    // the same wounds: extreme pain for a normal raider, not for a heavy one (scaled thresholds)
    const extreme = cfg.pain.thresholds.extreme;
    expect(getPainLevel(stateWith({ lost: painLost(extreme) }), cfg)).toBe('extreme');
    const hurt = stateWith({ lost: painLost(extreme) }, heavy);
    expect(getPainPoints(hurt, heavy)).toBe(extreme);
    expect(getPainLevel(hurt, heavy)).not.toBe('extreme');
  });
});

describe('vagrant raider retreat (HLT-21)', () => {
  const r = cfg.enemyRetreat.vagrancyThresholdRatio;
  const painAt = cfg.pain.thresholds.extreme * r;
  const bloodAt = cfg.blood.maxBloodLoss * cfg.blood.incapacitationRatio * r;

  it('retreats once pain reaches 60% of the extreme threshold (inclusive)', () => {
    expect(shouldVagrantRetreat(createHealthState(cfg), cfg)).toBe(false);
    expect(shouldVagrantRetreat(stateWith({ lost: painLost(painAt - 0.01) }), cfg)).toBe(false);
    expect(shouldVagrantRetreat(stateWith({ lost: painLost(painAt) }), cfg)).toBe(true);
  });

  it('retreats once blood loss reaches 60% of the incapacitation threshold (inclusive)', () => {
    expect(shouldVagrantRetreat(stateWith({ bloodLoss: bloodAt - 0.01 }), cfg)).toBe(false);
    expect(shouldVagrantRetreat(stateWith({ bloodLoss: bloodAt }), cfg)).toBe(true);
  });

  it('either condition alone is enough; uses the thresholds of the given (scaled) config', () => {
    const both = stateWith({ lost: painLost(painAt - 0.01), bloodLoss: bloodAt - 0.01 });
    expect(shouldVagrantRetreat(both, cfg)).toBe(false);

    const heavy = scaleHealthConfig(cfg, cfg.enemyScaling.heavyRaider);
    const hurt = stateWith({ lost: painLost(painAt) }, heavy);
    expect(shouldVagrantRetreat(hurt, heavy)).toBe(false);
  });

  it('does not mutate the input state', () => {
    const s = deepFreeze(stateWith({ lost: painLost(painAt), bloodLoss: 10 }));
    expect(() => shouldVagrantRetreat(s, cfg)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// W2-2 HLT-28 need-driven severities (malnutrition / exhaustion) + HLT-15 recovery multiplier
// ---------------------------------------------------------------------------

describe('HLT-28 starvation / exhaustion (W2-2)', () => {
  const needs = cfg.needs;
  const withNeeds = (malnutrition: number, exhaustion: number): HealthState => ({
    ...createHealthState(cfg),
    malnutrition,
    exhaustion,
  });

  it('[F] config: starvation incapacitates at 0.85 and kills at 1; exhaustion incapacitates at 1', () => {
    expect(needs).toEqual({ starvationIncapacitation: 0.85, starvationLethal: 1, exhaustionIncapacitation: 1 });
  });

  it('createHealthState: malnutrition 0, exhaustion 0', () => {
    const s = createHealthState(cfg);
    expect(s.malnutrition).toBe(0);
    expect(s.exhaustion).toBe(0);
  });

  it('malnutrition below the incapacitation threshold: fine; at it (inclusive): incapacitated by starvation', () => {
    const below = evaluateHealth(withNeeds(needs.starvationIncapacitation - 1e-9, 0), NO_TRAITS, IDLE, cfg);
    expect(below.incapacitated).toBe(false);
    const at = evaluateHealth(withNeeds(needs.starvationIncapacitation, 0), NO_TRAITS, IDLE, cfg);
    expect(at.alive).toBe(true);
    expect(at.incapacitated).toBe(true);
    expect(at.incapacitationCauses).toEqual(['starvation']);
  });

  it('malnutrition at the lethal threshold: dead by starvation (HLT-17 order: after heatstroke)', () => {
    const st = evaluateHealth(withNeeds(needs.starvationLethal, 0), NO_TRAITS, IDLE, cfg);
    expect(st.alive).toBe(false);
    expect(st.deathCauses).toEqual(['starvation']);
    const both = evaluateHealth({ ...withNeeds(needs.starvationLethal, 0), heatstroke: 1 }, NO_TRAITS, IDLE, cfg);
    expect(both.deathCauses).toEqual(['heatstroke', 'starvation']);
  });

  it('exhaustion at the threshold: incapacitated (a colonist never dies of it); order with starvation', () => {
    const ex = evaluateHealth(withNeeds(0, needs.exhaustionIncapacitation), NO_TRAITS, IDLE, cfg);
    expect(ex.alive).toBe(true);
    expect(ex.incapacitationCauses).toEqual(['exhaustion']);
    const both = evaluateHealth(withNeeds(needs.starvationIncapacitation, needs.exhaustionIncapacitation), NO_TRAITS, IDLE, cfg);
    expect(both.incapacitationCauses).toEqual(['starvation', 'exhaustion']);
    expect(evaluateHealth(withNeeds(0, needs.exhaustionIncapacitation - 1e-9), NO_TRAITS, IDLE, cfg).incapacitated).toBe(false);
  });

  it('HLT-21 enemy: starvation / exhaustion incapacitation kills (appended in IncapacitationCause order)', () => {
    const st = evaluateHealth(withNeeds(needs.starvationIncapacitation, needs.exhaustionIncapacitation), NO_TRAITS, ENEMY_IDLE, cfg);
    expect(st.alive).toBe(false);
    expect(st.deathCauses).toEqual(['starvation', 'exhaustion']);
  });

  it('advanceHealth: a starved-dead creature is unchanged; need severities are never changed by time', () => {
    const dead = withNeeds(needs.starvationLethal, 0.3);
    expect(advanceHealth({ ...dead, bloodLoss: 10 }, 1, NO_BED, cfg)).toEqual({ ...dead, bloodLoss: 10 });
    const alive = { ...withNeeds(0.5, 0.25), bloodLoss: 10 };
    const next = advanceHealth(alive, 0.1, NO_BED, cfg);
    expect(next.malnutrition).toBe(0.5);
    expect(next.exhaustion).toBe(0.25);
  });

  it('HLT-15 recoveryMultiplier scales natural blood recovery (default 1); bed multiplier stacks', () => {
    const s: HealthState = { ...createHealthState(cfg), bloodLoss: 50 };
    const per = cfg.blood.naturalRecoveryPerHour;
    const h = 10 / per; // small enough not to clamp at 0
    expect(advanceHealth(s, h, NO_BED, cfg).bloodLoss).toBeCloseTo(50 - per * h, 9);
    expect(advanceHealth(s, h, { inBed: false, recoveryMultiplier: 1.25 }, cfg).bloodLoss).toBeCloseTo(50 - per * 1.25 * h, 9);
    expect(advanceHealth(s, h / 4, { inBed: true, recoveryMultiplier: 1.25 }, cfg).bloodLoss).toBeCloseTo(
      50 - per * cfg.blood.bedRestRecoveryMultiplier * 1.25 * (h / 4),
      9,
    );
  });
});

// ---------------------------------------------------------------------------
// W2-4.5 ⑥ IEEE 754 boundary snap (HealthConfig.boundarySnapEpsilon): bloodLoss reaching maxBloodLoss / 0 through
// repeated 0.1 steps (the hours are chosen so rate × hours is the double 0.1). Red until phase 2.
// ---------------------------------------------------------------------------

describe('W2-4.5 ⑥ HLT-15 bloodLoss boundary snap (0, maxBloodLoss)', () => {
  const max = cfg.blood.maxBloodLoss;

  it('untended bleeding adding 0.1 three times from max − 0.3 reaches exactly max and kills (HLT-15 inclusive)', () => {
    const s = stateWith({ lost: { leg: 10 }, bloodLoss: max - 0.3 });
    const rate = getBleedRatePerHour(s, cfg);
    const hours = 0.1 / rate;
    let raw = s.bloodLoss;
    for (let i = 0; i < 3; i++) raw = Math.min(max, raw + rate * hours);
    expect(raw).toBeLessThan(max); // premise: max − 2.27e-13 without the snap
    expect(max - raw).toBeLessThanOrEqual(cfg.boundarySnapEpsilon);

    let state = s;
    for (let i = 0; i < 3; i++) state = advanceHealth(state, hours, NO_BED, cfg);
    expect(state.bloodLoss).toBe(max);
    expect(evaluateHealth(state, NO_TRAITS, IDLE, cfg).deathCauses).toContain('bloodLoss');
  });

  it('natural recovery removing 0.1 ten times from 1 reaches exactly 0', () => {
    const s = stateWith({ bloodLoss: 1, bleedingTended: true });
    const hours = 0.1 / cfg.blood.naturalRecoveryPerHour;
    let raw = 1;
    for (let i = 0; i < 10; i++) raw = Math.max(0, raw - cfg.blood.naturalRecoveryPerHour * hours);
    expect(raw).toBeGreaterThan(0); // premise: 1.3877787807814457e-16

    let state = s;
    for (let i = 0; i < 10; i++) state = advanceHealth(state, hours, NO_BED, cfg);
    expect(state.bloodLoss).toBe(0);
  });

  it('bloodLoss farther than epsilon from a boundary is left untouched', () => {
    const eps = cfg.boundarySnapEpsilon;
    const s = stateWith({ lost: { leg: 10 }, bloodLoss: max - 1 - 10 * eps });
    const rate = getBleedRatePerHour(s, cfg);
    expect(advanceHealth(s, 1 / rate, NO_BED, cfg).bloodLoss).toBeLessThan(max);
  });
});
