import { describe, expect, it } from 'vitest';
import { HEALTH_CONFIG } from '../../data/healthConfig';
import * as health from './index';
import {
  advanceHealth,
  applyDamage,
  createHealthState,
  evaluateHealth,
  getDownRecoveryProgress,
  getPainLevel,
  pickSevereInjury,
  scaleHealthConfig,
  shouldVagrantRetreat,
  tendWounds,
} from './index';
import {
  HEALTH_DAMAGE_KINDS,
  HEALTH_REST_KINDS,
  INCAPACITATION_CAUSES,
  PHYSICAL_SEVERE_INJURY_IDS,
  SEVERE_INJURY_IDS,
} from './types';
import type {
  HealthApi,
  HealthContext,
  HealthDamageKind,
  HealthEnvironment,
  HealthHit,
  HealthState,
  HealthTrait,
  InjuryArmor,
  PhysicalSevereInjuryId,
  SevereInjuryId,
} from './types';

// ---------------------------------------------------------------------------
// Test helpers (state construction only — no rule logic)
// ---------------------------------------------------------------------------

const cfg = HEALTH_CONFIG;
const NO_TRAITS: readonly HealthTrait[] = [];
const TOUGH: readonly HealthTrait[] = ['tough'];
const BERSERKER: readonly HealthTrait[] = ['berserker'];
const IDLE: HealthContext = { faction: 'colonist', activity: 'other', hoursSinceCombatEnded: null, downed: false };
const COMBAT: HealthContext = { ...IDLE, activity: 'combat' };
const DOWNED: HealthContext = { ...IDLE, downed: true };
const ENEMY: HealthContext = { ...IDLE, faction: 'enemy' };
const NO_ARMOR: InjuryArmor = { body: 0, helmet: 0 };
const AWAKE: HealthEnvironment = { faction: 'colonist', rest: 'awake' };
const FLOOR: HealthEnvironment = { faction: 'colonist', rest: 'floor' };
const BED: HealthEnvironment = { faction: 'colonist', rest: 'bed' };
const NO_REST: HealthEnvironment = { faction: 'colonist', rest: 'none' };
const ENEMY_ENV: HealthEnvironment = { faction: 'enemy', rest: 'none' };

/** Colonist trigger boundary of HLT-43 (maxHp × triggerHpRatio). */
const BOUNDARY = cfg.maxHp * cfg.severeInjury.triggerHpRatio;

function st(over: Partial<HealthState> = {}): HealthState {
  return { ...createHealthState(cfg), ...over };
}

function hit(amount: number, kind: HealthDamageKind = 'physical', injuryRoll = 0, armor: InjuryArmor = NO_ARMOR): HealthHit {
  return { amount, kind, armor, injuryRoll };
}

/** Deep-frozen copy so any mutation attempt throws in strict mode. */
function frozen(s: HealthState): HealthState {
  return Object.freeze({ ...s });
}

/**
 * Spec oracle for HLT-43 weights (w = base × K / (K + slot armor)), written from the spec text — used only to place
 * rolls inside each band, never to compute an expected tag directly.
 */
function weights(armor: InjuryArmor): number[] {
  const K = cfg.severeInjury.armorConstant;
  return PHYSICAL_SEVERE_INJURY_IDS.map((id) => {
    const slot = cfg.severeInjury.armorSlot[id];
    const base = cfg.severeInjury.baseWeight[id];
    return slot === null ? base : (base * K) / (K + armor[slot]);
  });
}

/** Roll that lands in the middle of band `index` for `armor`. */
function midRoll(armor: InjuryArmor, index: number): number {
  const w = weights(armor);
  const total = w.reduce((a, b) => a + b, 0);
  const before = w.slice(0, index).reduce((a, b) => a + b, 0);
  return (before + (w[index] ?? 0) / 2) / total;
}

// ---------------------------------------------------------------------------
// §6 contract & config — the ONLY place confirmed values are pinned
// ---------------------------------------------------------------------------

describe('R1 contract & config', () => {
  it('module implements HealthApi', () => {
    const api: HealthApi = health;
    expect(typeof api.applyDamage).toBe('function');
    expect(typeof api.pickSevereInjury).toBe('function');
    expect(typeof api.getDownRecoveryProgress).toBe('function');
  });

  it('identifier lists keep the documented order', () => {
    expect(HEALTH_DAMAGE_KINDS).toEqual(['physical', 'thermal']);
    expect(SEVERE_INJURY_IDS).toEqual(['leg', 'arm', 'rib', 'vision', 'concussion', 'deepBurn']);
    expect(PHYSICAL_SEVERE_INJURY_IDS).toEqual(['leg', 'arm', 'rib', 'vision', 'concussion']);
    expect(INCAPACITATION_CAUSES).toEqual(['hpDepleted', 'starvation', 'exhaustion', 'hypothermia', 'heatstroke']);
    expect(HEALTH_REST_KINDS).toEqual(['none', 'awake', 'floor', 'bed']);
  });

  it('SSOT Q5 [F] values and the [T] defaults', () => {
    expect(cfg.maxHp).toBe(100);
    expect(cfg.minHp).toBe(-100);
    expect(cfg.bleed).toEqual({ perPhysicalDamage: 0.6, maxRatePerHour: 60 });
    expect(cfg.pain).toEqual({ minorBelowHp: 75, moderateAtOrBelowHp: 50, extremeAtOrBelowHp: 25 });
    expect(cfg.severeInjury.triggerHpRatio).toBe(0.3);
    expect(cfg.severeInjury.cureHp).toBe(80);
    expect(cfg.severeInjury.armorConstant).toBe(25);
    expect(cfg.severeInjury.baseWeight).toEqual({ leg: 1, arm: 1, rib: 1, vision: 0.5, concussion: 0.5 });
    expect(cfg.severeInjury.armorSlot).toEqual({ leg: null, arm: null, rib: 'body', vision: 'helmet', concussion: 'helmet' });
    const zero = { moveSpeed: 0, workSpeed: 0, fireRate: 0, accuracy: 0, damageTaken: 0 };
    expect(cfg.severeInjury.effect).toEqual({
      leg: { ...zero, moveSpeed: 0.25 },
      arm: { ...zero, workSpeed: 0.15, fireRate: 0.12 },
      rib: { ...zero, damageTaken: 0.2, moveSpeed: 0.1 },
      vision: { ...zero, accuracy: 0.15 },
      concussion: zero,
      deepBurn: zero,
    });
    expect(cfg.recovery).toEqual({ awakePerHour: 2, floorSleepMinPerHour: 1, bedPerHour: 4, medicineBonusPerLevel: 0.03 });
    expect(cfg.incapacitation).toEqual({
      starvation: 1,
      exhaustion: 1,
      temperature: 1,
      wakeMinHp: 30,
      wakeMalnutritionBelow: 0.7,
      wakeExhaustionBelow: 0.5,
    });
    expect(cfg.traits).toEqual({ tough: { damageReduction: 0.25 }, berserker: { painGraceHours: 1.5 } });
    expect(cfg.enemyScaling.heavyRaider).toBe(2.5);
    expect(cfg.enemyRetreat.vagrancyThresholdRatio).toBe(0.6);
    expect(cfg.boundarySnapEpsilon).toBe(1e-9);
  });

  it('the 5-part model is gone from the config (HLT-01~30 deleted)', () => {
    const keys = Object.keys(cfg);
    for (const gone of ['parts', 'blood', 'temperature', 'needs', 'stabilize']) expect(keys).not.toContain(gone);
  });
});

// ---------------------------------------------------------------------------

describe('HLT-41 createHealthState', () => {
  it('full HP, no bleeding, no injury, every gauge 0', () => {
    expect(createHealthState(cfg)).toEqual({
      hp: cfg.maxHp,
      bleedRatePerHour: 0,
      severeInjury: null,
      malnutrition: 0,
      exhaustion: 0,
      hypothermia: 0,
      heatstroke: 0,
      climateExposure: 0,
      medicineBonus: 0,
    });
  });

  it('uses the scaled maxHp of a heavy raider config', () => {
    const heavy = scaleHealthConfig(cfg, cfg.enemyScaling.heavyRaider);
    expect(createHealthState(heavy).hp).toBe(cfg.maxHp * cfg.enemyScaling.heavyRaider);
  });
});

// ---------------------------------------------------------------------------

describe('HLT-42 applyDamage', () => {
  it('physical: HP drops by the damage and the bleed rate grows by damage × perPhysicalDamage', () => {
    const r = applyDamage(st(), hit(20), NO_TRAITS, IDLE, cfg);
    expect(r.hp).toBeCloseTo(cfg.maxHp - 20, 9);
    expect(r.bleedRatePerHour).toBeCloseTo(20 * cfg.bleed.perPhysicalDamage, 9);
  });

  it('bleeding stacks over hits and is capped at maxRatePerHour', () => {
    const nearCap = st({ hp: 90, bleedRatePerHour: cfg.bleed.maxRatePerHour - 1 });
    const r = applyDamage(nearCap, hit(10), NO_TRAITS, IDLE, cfg);
    expect(r.bleedRatePerHour).toBe(cfg.bleed.maxRatePerHour);
    const a = applyDamage(st(), hit(10), NO_TRAITS, IDLE, cfg);
    const b = applyDamage(a, hit(10), NO_TRAITS, IDLE, cfg);
    expect(b.bleedRatePerHour).toBeCloseTo(20 * cfg.bleed.perPhysicalDamage, 9);
  });

  it('thermal: same HP loss, bleed rate unchanged (DAG invariant ②)', () => {
    const s = st({ bleedRatePerHour: 7 });
    const r = applyDamage(s, hit(20, 'thermal'), NO_TRAITS, IDLE, cfg);
    expect(r.hp).toBeCloseTo(cfg.maxHp - 20, 9);
    expect(r.bleedRatePerHour).toBe(7);
  });

  it('colonist HP floors at minHp, enemy HP floors at 0 (no negative enemy HP)', () => {
    const huge = cfg.maxHp * 10;
    expect(applyDamage(st(), hit(huge), NO_TRAITS, IDLE, cfg).hp).toBe(cfg.minHp);
    expect(applyDamage(st({ hp: cfg.minHp + 5 }), hit(huge, 'thermal'), NO_TRAITS, IDLE, cfg).hp).toBe(cfg.minHp);
    expect(applyDamage(st(), hit(huge), NO_TRAITS, ENEMY, cfg).hp).toBe(0);
  });

  it('amount <= 0 returns the same object', () => {
    const s = st({ hp: 60, bleedRatePerHour: 3 });
    expect(applyDamage(s, hit(0), NO_TRAITS, IDLE, cfg)).toBe(s);
    expect(applyDamage(s, hit(-5), NO_TRAITS, IDLE, cfg)).toBe(s);
  });

  it('a physical hit resets medicineBonus; a thermal hit keeps it', () => {
    const treated = st({ hp: 90, medicineBonus: 0.3 });
    expect(applyDamage(treated, hit(5), NO_TRAITS, IDLE, cfg).medicineBonus).toBe(0);
    expect(applyDamage(treated, hit(5, 'thermal'), NO_TRAITS, IDLE, cfg).medicineBonus).toBe(0.3);
  });

  it('HLT-50 tough removes damageReduction of the damage — bleeding and HP use the reduced amount', () => {
    const r = applyDamage(st(), hit(20), TOUGH, IDLE, cfg);
    const eff = 20 * (1 - cfg.traits.tough.damageReduction);
    expect(r.hp).toBeCloseTo(cfg.maxHp - eff, 9);
    expect(r.bleedRatePerHour).toBeCloseTo(eff * cfg.bleed.perPhysicalDamage, 9);
  });

  it('a rib injury increases damage taken by its damageTaken effect', () => {
    const r = applyDamage(st({ hp: 90, severeInjury: 'rib' }), hit(10), NO_TRAITS, IDLE, cfg);
    const eff = 10 * (1 + cfg.severeInjury.effect.rib.damageTaken);
    expect(r.hp).toBeCloseTo(90 - eff, 9);
    expect(r.bleedRatePerHour).toBeCloseTo(eff * cfg.bleed.perPhysicalDamage, 9);
  });

  it('HLT-47 a berserker in combat ignores the rib damage increase', () => {
    const r = applyDamage(st({ hp: 90, severeInjury: 'rib' }), hit(10), BERSERKER, COMBAT, cfg);
    expect(r.hp).toBeCloseTo(80, 9);
  });

  it('progress gauges are copied unchanged and the input is never mutated', () => {
    const s = frozen(st({ malnutrition: 0.4, exhaustion: 0.3, hypothermia: 0.2, heatstroke: 0.1, climateExposure: 0.05 }));
    const r = applyDamage(s, hit(15), NO_TRAITS, IDLE, cfg);
    expect(r).not.toBe(s);
    expect([r.malnutrition, r.exhaustion, r.hypothermia, r.heatstroke, r.climateExposure]).toEqual([0.4, 0.3, 0.2, 0.1, 0.05]);
    expect(s.hp).toBe(cfg.maxHp);
  });
});

// ---------------------------------------------------------------------------

describe('HLT-43 severe injury (DAG invariant ③)', () => {
  it('the first hit that crosses the 30% boundary adds exactly one tag', () => {
    const above = st({ hp: BOUNDARY + 10 });
    const r = applyDamage(above, hit(15), NO_TRAITS, IDLE, cfg);
    expect(r.hp).toBeLessThanOrEqual(BOUNDARY);
    expect(r.severeInjury).not.toBeNull();
  });

  it('landing exactly on the boundary counts (<=)', () => {
    const r = applyDamage(st({ hp: BOUNDARY + 1 }), hit(1), NO_TRAITS, IDLE, cfg);
    expect(r.hp).toBeCloseTo(BOUNDARY, 9);
    expect(r.severeInjury).not.toBeNull();
  });

  it('no tag while staying above the boundary, or when already at/below it without crossing 0', () => {
    expect(applyDamage(st(), hit(cfg.maxHp - BOUNDARY - 1), NO_TRAITS, IDLE, cfg).severeInjury).toBeNull();
    expect(applyDamage(st({ hp: BOUNDARY }), hit(5), NO_TRAITS, IDLE, cfg).severeInjury).toBeNull();
    expect(applyDamage(st({ hp: 0 }), hit(5), NO_TRAITS, IDLE, cfg).severeInjury).toBeNull();
  });

  it('the down hit (hp > 0 → hp <= 0) adds a tag even below the boundary', () => {
    const r = applyDamage(st({ hp: BOUNDARY - 5 }), hit(BOUNDARY), NO_TRAITS, IDLE, cfg);
    expect(r.hp).toBeLessThanOrEqual(0);
    expect(r.severeInjury).not.toBeNull();
  });

  it('one hit crossing both the boundary and 0 still adds one tag', () => {
    const r = applyDamage(st({ hp: 50 }), hit(80), NO_TRAITS, IDLE, cfg);
    expect(SEVERE_INJURY_IDS).toContain(r.severeInjury);
  });

  it('an existing tag is never replaced (thermal crossing 0 on a leg injury keeps leg)', () => {
    const r = applyDamage(st({ hp: 10, severeInjury: 'leg' }), hit(20, 'thermal'), NO_TRAITS, IDLE, cfg);
    expect(r.hp).toBeLessThanOrEqual(0);
    expect(r.severeInjury).toBe('leg');
    const r2 = applyDamage(st({ hp: BOUNDARY + 5, severeInjury: 'vision' }), hit(10, 'physical', 0), NO_TRAITS, IDLE, cfg);
    expect(r2.severeInjury).toBe('vision');
  });

  it('thermal damage always yields deepBurn (no roll)', () => {
    for (const roll of [0, 0.5, 0.999]) {
      const r = applyDamage(st({ hp: BOUNDARY + 5 }), hit(10, 'thermal', roll), NO_TRAITS, IDLE, cfg);
      expect(r.severeInjury).toBe('deepBurn');
    }
  });

  it('physical damage uses pickSevereInjury(hit.armor, hit.injuryRoll)', () => {
    const armor: InjuryArmor = { body: 25, helmet: 0 };
    for (const roll of [0, 0.3, 0.6, 0.85, 0.999]) {
      const r = applyDamage(st({ hp: BOUNDARY + 5 }), hit(10, 'physical', roll, armor), NO_TRAITS, IDLE, cfg);
      expect(r.severeInjury).toBe(pickSevereInjury(armor, roll, cfg));
    }
  });

  it('enemies never get a tag', () => {
    const r = applyDamage(st({ hp: BOUNDARY + 5 }), hit(10), NO_TRAITS, ENEMY, cfg);
    expect(r.severeInjury).toBeNull();
  });

  it('bleeding DoT crossing the boundary and 0 adds no tag', () => {
    let s = st({ hp: BOUNDARY + 5, bleedRatePerHour: 30 });
    s = advanceHealth(s, 2, AWAKE, cfg);
    expect(s.hp).toBeLessThanOrEqual(0);
    expect(s.severeInjury).toBeNull();
  });

  it('after a cure, crossing the boundary again rolls again', () => {
    const cured = st({ hp: cfg.severeInjury.cureHp, severeInjury: null });
    const r = applyDamage(cured, hit(cfg.severeInjury.cureHp - BOUNDARY), NO_TRAITS, IDLE, cfg);
    expect(r.severeInjury).not.toBeNull();
  });

  describe('pickSevereInjury weighted pick', () => {
    it('with no armor each band maps to its tag in leg, arm, rib, vision, concussion order', () => {
      PHYSICAL_SEVERE_INJURY_IDS.forEach((id, i) => {
        expect(pickSevereInjury(NO_ARMOR, midRoll(NO_ARMOR, i), cfg)).toBe(id);
      });
    });

    it('literal bands without armor: total 4 → leg [0,.25) arm [.25,.5) rib [.5,.75) vision [.75,.875) concussion', () => {
      const cases: [number, PhysicalSevereInjuryId][] = [
        [0, 'leg'],
        [0.2499, 'leg'],
        [0.25, 'arm'],
        [0.5, 'rib'],
        [0.75, 'vision'],
        [0.875, 'concussion'],
        [0.9999999, 'concussion'],
      ];
      for (const [roll, id] of cases) expect(pickSevereInjury(NO_ARMOR, roll, cfg)).toBe(id);
    });

    it('slot armor equal to K halves that slot weights (body → rib, helmet → vision · concussion)', () => {
      const K = cfg.severeInjury.armorConstant;
      // body = K: weights 1, 1, 0.5, 0.5, 0.5 → total 3.5; rib band = [2/3.5, 2.5/3.5)
      const body: InjuryArmor = { body: K, helmet: 0 };
      expect(pickSevereInjury(body, 2 / 3.5 + 1e-9, cfg)).toBe('rib');
      expect(pickSevereInjury(body, 2.5 / 3.5 + 1e-9, cfg)).toBe('vision');
      // helmet = K: weights 1, 1, 1, 0.25, 0.25 → total 3.5; vision band = [3/3.5, 3.25/3.5)
      const helmet: InjuryArmor = { body: 0, helmet: K };
      expect(pickSevereInjury(helmet, 3 / 3.5 + 1e-9, cfg)).toBe('vision');
      expect(pickSevereInjury(helmet, 3.25 / 3.5 + 1e-9, cfg)).toBe('concussion');
      expect(pickSevereInjury(helmet, 2.99 / 3.5, cfg)).toBe('rib');
    });

    it('leg and arm are never softened by armor', () => {
      const heavy: InjuryArmor = { body: 1000, helmet: 1000 };
      // leg + arm keep weight 1 each; rib / vision / concussion shrink to ≈ 0.05 together → total ≈ 2.05
      expect(pickSevereInjury(heavy, 0.45, cfg)).toBe('leg');
      expect(pickSevereInjury(heavy, 0.55, cfg)).toBe('arm');
      expect(pickSevereInjury(heavy, 0.9, cfg)).toBe('arm');
    });

    it('every band is reachable with armor too', () => {
      const armor: InjuryArmor = { body: 25, helmet: 50 };
      PHYSICAL_SEVERE_INJURY_IDS.forEach((id, i) => {
        expect(pickSevereInjury(armor, midRoll(armor, i), cfg)).toBe(id);
      });
    });
  });
});

// ---------------------------------------------------------------------------

describe('HLT-44 tendWounds', () => {
  it('stops the bleeding, records the tender bonus, leaves HP alone', () => {
    const s = frozen(st({ hp: 40, bleedRatePerHour: 18 }));
    const r = tendWounds(s, 10, cfg);
    expect(r.bleedRatePerHour).toBe(0);
    expect(r.medicineBonus).toBeCloseTo(10 * cfg.recovery.medicineBonusPerLevel, 9);
    expect(r.hp).toBe(40);
    expect(s.bleedRatePerHour).toBe(18);
  });

  it('medicine level 0 gives no bonus', () => {
    expect(tendWounds(st({ bleedRatePerHour: 5 }), 0, cfg).medicineBonus).toBe(0);
  });
});

// ---------------------------------------------------------------------------

describe('HLT-45 advanceHealth (DAG invariant ②)', () => {
  it('hours <= 0 returns the same object', () => {
    const s = st({ hp: 50, bleedRatePerHour: 10 });
    expect(advanceHealth(s, 0, AWAKE, cfg)).toBe(s);
    expect(advanceHealth(s, -1, AWAKE, cfg)).toBe(s);
  });

  it('bleeding drains bleed × hours and the bleed rate stays', () => {
    const r = advanceHealth(st({ hp: 80, bleedRatePerHour: 12 }), 0.5, AWAKE, cfg);
    expect(r.hp).toBeCloseTo(80 - 6, 9);
    expect(r.bleedRatePerHour).toBe(12);
  });

  it('while bleeding natural recovery is exactly 0 — in bed, treated, every rest kind', () => {
    for (const env of [AWAKE, FLOOR, BED, NO_REST]) {
      for (const bleed of [1e-6, 0.5, 60]) {
        const s = st({ hp: 20, bleedRatePerHour: bleed, medicineBonus: 0.36 });
        const r = advanceHealth(s, 1, env, cfg);
        expect(r.hp).toBeCloseTo(20 - bleed, 9);
      }
    }
  });

  it('a downed colonist keeps worsening to minHp and stops there', () => {
    const r = advanceHealth(st({ hp: -90, bleedRatePerHour: 60 }), 1, FLOOR, cfg);
    expect(r.hp).toBe(cfg.minHp);
  });

  it('an enemy bleeds down to 0, never below', () => {
    const r = advanceHealth(st({ hp: 5, bleedRatePerHour: 60 }), 1, ENEMY_ENV, cfg);
    expect(r.hp).toBe(0);
  });

  it('recovery rates by rest kind without an injury', () => {
    const h = 0.5;
    const base = st({ hp: 50 });
    expect(advanceHealth(base, h, AWAKE, cfg).hp).toBeCloseTo(50 + cfg.recovery.awakePerHour * h, 9);
    expect(advanceHealth(base, h, FLOOR, cfg).hp).toBeCloseTo(
      50 + Math.max(cfg.recovery.awakePerHour, cfg.recovery.floorSleepMinPerHour) * h,
      9,
    );
    expect(advanceHealth(base, h, BED, cfg).hp).toBeCloseTo(50 + cfg.recovery.bedPerHour * h, 9);
    expect(advanceHealth(base, h, NO_REST, cfg)).toBe(base);
  });

  it('with a severe injury: awake 0, floor the minimum, bed unchanged', () => {
    const h = 0.5;
    const hurt = st({ hp: 50, severeInjury: 'arm' });
    expect(advanceHealth(hurt, h, AWAKE, cfg).hp).toBe(50);
    expect(advanceHealth(hurt, h, FLOOR, cfg).hp).toBeCloseTo(50 + cfg.recovery.floorSleepMinPerHour * h, 9);
    expect(advanceHealth(hurt, h, BED, cfg).hp).toBeCloseTo(50 + cfg.recovery.bedPerHour * h, 9);
  });

  it('the tender medicine bonus multiplies recovery', () => {
    const r = advanceHealth(st({ hp: 50, medicineBonus: 0.3 }), 1, BED, cfg);
    expect(r.hp).toBeCloseTo(50 + cfg.recovery.bedPerHour * 1.3, 9);
  });

  it('recovery is capped at maxHp; a full colonist is returned as the same object', () => {
    expect(advanceHealth(st({ hp: cfg.maxHp - 0.1 }), 10, BED, cfg).hp).toBe(cfg.maxHp);
    const full = st();
    expect(advanceHealth(full, 1, BED, cfg)).toBe(full);
  });

  it('enemies never recover', () => {
    const s = st({ hp: 30 });
    expect(advanceHealth(s, 5, ENEMY_ENV, cfg)).toBe(s);
    expect(advanceHealth(s, 5, { faction: 'enemy', rest: 'bed' }, cfg).hp).toBe(30);
  });

  it('a downed colonist below 0 recovers once the bleeding stops', () => {
    const r = advanceHealth(st({ hp: -50 }), 1, FLOOR, cfg);
    expect(r.hp).toBeGreaterThan(-50);
  });

  it('the severe injury is cured once hp reaches cureHp', () => {
    const cure = cfg.severeInjury.cureHp;
    const h = 1 / cfg.recovery.bedPerHour; // +1 HP in bed
    expect(advanceHealth(st({ hp: cure - 1, severeInjury: 'leg' }), h, BED, cfg).severeInjury).toBeNull();
    expect(advanceHealth(st({ hp: cure - 1.01, severeInjury: 'leg' }), h, BED, cfg).severeInjury).toBe('leg');
  });

  it('an injury above cureHp (no recovery needed) is cleared as well', () => {
    const r = advanceHealth(st({ hp: cfg.maxHp, severeInjury: 'rib' }), 0.1, AWAKE, cfg);
    expect(r.severeInjury).toBeNull();
  });

  it('boundary snap: a residue within ε of 0 / minHp / maxHp is written exactly', () => {
    const r = advanceHealth(st({ hp: 0.5, bleedRatePerHour: 60 }), 0.5 / 60, AWAKE, cfg);
    expect(r.hp).toBe(0);
    const r2 = advanceHealth(st({ hp: cfg.minHp + 1e-12, bleedRatePerHour: 1e-3 }), 1e-12, AWAKE, cfg);
    expect(r2.hp).toBe(cfg.minHp);
  });

  it('gauges, the bleed rate and medicineBonus are unchanged; the input is not mutated', () => {
    const s = frozen(st({ hp: 40, malnutrition: 0.5, exhaustion: 0.2, hypothermia: 0.1, medicineBonus: 0.12 }));
    const r = advanceHealth(s, 1, BED, cfg);
    expect([r.malnutrition, r.exhaustion, r.hypothermia, r.bleedRatePerHour, r.medicineBonus]).toEqual([0.5, 0.2, 0.1, 0, 0.12]);
    expect(s.hp).toBe(40);
  });
});

// ---------------------------------------------------------------------------

describe('HLT-46 pain level', () => {
  it('bands on single HP: < 75 minor, <= 50 moderate, <= 25 extreme (negative HP included)', () => {
    const P = cfg.pain;
    const cases: [number, string][] = [
      [cfg.maxHp, 'none'],
      [P.minorBelowHp, 'none'],
      [P.minorBelowHp - 0.01, 'minor'],
      [P.moderateAtOrBelowHp + 0.01, 'minor'],
      [P.moderateAtOrBelowHp, 'moderate'],
      [P.extremeAtOrBelowHp + 0.01, 'moderate'],
      [P.extremeAtOrBelowHp, 'extreme'],
      [0, 'extreme'],
      [cfg.minHp, 'extreme'],
    ];
    for (const [hp, level] of cases) expect(getPainLevel(st({ hp }), cfg)).toBe(level);
  });

  it('evaluateHealth reports the same pain level', () => {
    expect(evaluateHealth(st({ hp: 40 }), NO_TRAITS, IDLE, cfg).painLevel).toBe('moderate');
  });
});

// ---------------------------------------------------------------------------

describe('HLT-47 berserker', () => {
  const G = cfg.traits.berserker.painGraceHours;

  it('suppressed in combat and within the grace hours after it; not otherwise', () => {
    const s = st({ hp: 20 });
    expect(evaluateHealth(s, BERSERKER, COMBAT, cfg).painSuppressed).toBe(true);
    expect(evaluateHealth(s, BERSERKER, { ...IDLE, hoursSinceCombatEnded: G - 0.01 }, cfg).painSuppressed).toBe(true);
    expect(evaluateHealth(s, BERSERKER, { ...IDLE, hoursSinceCombatEnded: G }, cfg).painSuppressed).toBe(false);
    expect(evaluateHealth(s, BERSERKER, IDLE, cfg).painSuppressed).toBe(false);
    expect(evaluateHealth(s, NO_TRAITS, COMBAT, cfg).painSuppressed).toBe(false);
  });

  it('pain level is still reported while suppressed', () => {
    expect(evaluateHealth(st({ hp: 20 }), BERSERKER, COMBAT, cfg).painLevel).toBe('extreme');
  });

  it('combat effect fields are zeroed while suppressed; workSpeed stays', () => {
    const arm = evaluateHealth(st({ hp: 50, severeInjury: 'arm' }), BERSERKER, COMBAT, cfg).injuryEffect;
    expect(arm).toEqual({ moveSpeed: 0, workSpeed: cfg.severeInjury.effect.arm.workSpeed, fireRate: 0, accuracy: 0, damageTaken: 0 });
    const rib = evaluateHealth(st({ hp: 50, severeInjury: 'rib' }), BERSERKER, COMBAT, cfg).injuryEffect;
    expect(rib.moveSpeed).toBe(0);
    expect(rib.damageTaken).toBe(0);
  });

  it('a berserker still goes down at hp <= 0', () => {
    expect(evaluateHealth(st({ hp: 0 }), BERSERKER, COMBAT, cfg).incapacitated).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe('HLT-48 incapacitation latch (DAG invariant ①)', () => {
  it('active colonist: hp 1 and malnutrition 0.99 are not down yet', () => {
    const r = evaluateHealth(st({ hp: 1, malnutrition: 0.99 }), NO_TRAITS, IDLE, cfg);
    expect(r.incapacitated).toBe(false);
    expect(r.incapacitationCauses).toEqual([]);
  });

  it('each down condition alone, with its cause', () => {
    const I = cfg.incapacitation;
    const cases: [Partial<HealthState>, string][] = [
      [{ hp: 0 }, 'hpDepleted'],
      [{ hp: cfg.minHp }, 'hpDepleted'],
      [{ malnutrition: I.starvation }, 'starvation'],
      [{ exhaustion: I.exhaustion }, 'exhaustion'],
      [{ hypothermia: I.temperature }, 'hypothermia'],
      [{ heatstroke: I.temperature }, 'heatstroke'],
    ];
    for (const [over, cause] of cases) {
      const r = evaluateHealth(st(over), NO_TRAITS, IDLE, cfg);
      expect(r.incapacitated).toBe(true);
      expect(r.incapacitationCauses).toEqual([cause]);
      expect(r.alive).toBe(true);
    }
  });

  it('several causes are reported in INCAPACITATION_CAUSES order', () => {
    const r = evaluateHealth(st({ hp: -5, heatstroke: 1, malnutrition: 1, exhaustion: 1, hypothermia: 1 }), NO_TRAITS, IDLE, cfg);
    expect(r.incapacitationCauses).toEqual(['hpDepleted', 'starvation', 'exhaustion', 'hypothermia', 'heatstroke']);
  });

  it('downed: wakes only when every wake condition holds', () => {
    const I = cfg.incapacitation;
    const ready = st({
      hp: I.wakeMinHp,
      bleedRatePerHour: 0,
      malnutrition: I.wakeMalnutritionBelow - 0.01,
      exhaustion: I.wakeExhaustionBelow - 0.01,
    });
    expect(evaluateHealth(ready, NO_TRAITS, DOWNED, cfg).incapacitated).toBe(false);
    const blockers: Partial<HealthState>[] = [
      { hp: I.wakeMinHp - 0.01 },
      { bleedRatePerHour: 0.1 },
      { malnutrition: I.wakeMalnutritionBelow },
      { exhaustion: I.wakeExhaustionBelow },
      { hypothermia: I.temperature },
      { heatstroke: I.temperature },
    ];
    for (const b of blockers) {
      expect(evaluateHealth({ ...ready, ...b }, NO_TRAITS, DOWNED, cfg).incapacitated).toBe(true);
    }
  });

  it('downed and recovering above 0: still incapacitated with no current cause', () => {
    const r = evaluateHealth(st({ hp: 10 }), NO_TRAITS, DOWNED, cfg);
    expect(r.incapacitated).toBe(true);
    expect(r.incapacitationCauses).toEqual([]);
  });

  it('hysteresis: hp 20 is active when not downed and incapacitated when downed', () => {
    const s = st({ hp: 20 });
    expect(evaluateHealth(s, NO_TRAITS, IDLE, cfg).incapacitated).toBe(false);
    expect(evaluateHealth(s, NO_TRAITS, DOWNED, cfg).incapacitated).toBe(true);
  });

  it('no damage, bleeding, starvation or temperature ever kills a colonist', () => {
    let s = st();
    const rolls = [0, 0.3, 0.6, 0.9];
    for (let i = 0; i < 40; i++) {
      s = applyDamage(s, hit(37, i % 3 === 0 ? 'thermal' : 'physical', rolls[i % 4]), NO_TRAITS, IDLE, cfg);
      s = advanceHealth(s, 3, FLOOR, cfg);
    }
    s = { ...s, malnutrition: 1, exhaustion: 1, hypothermia: 1, heatstroke: 1 };
    expect(s.hp).toBe(cfg.minHp);
    const r = evaluateHealth(s, NO_TRAITS, DOWNED, cfg);
    expect(r.alive).toBe(true);
    expect(r.incapacitated).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe('HLT-49 human enemies', () => {
  it('alive iff hp > 0, never incapacitated, no causes, zero injury effect', () => {
    const zero = { moveSpeed: 0, workSpeed: 0, fireRate: 0, accuracy: 0, damageTaken: 0 };
    const alive = evaluateHealth(st({ hp: 0.01, malnutrition: 1 }), NO_TRAITS, ENEMY, cfg);
    expect(alive.alive).toBe(true);
    expect(alive.incapacitated).toBe(false);
    expect(alive.incapacitationCauses).toEqual([]);
    expect(alive.injuryEffect).toEqual(zero);
    const dead = evaluateHealth(st({ hp: 0 }), NO_TRAITS, { ...ENEMY, downed: true }, cfg);
    expect(dead.alive).toBe(false);
    expect(dead.incapacitated).toBe(false);
  });

  it('an enemy killed by damage sits at hp 0 with no tag', () => {
    const r = applyDamage(st({ hp: 10 }), hit(500), NO_TRAITS, ENEMY, cfg);
    expect(r.hp).toBe(0);
    expect(r.severeInjury).toBeNull();
    expect(evaluateHealth(r, NO_TRAITS, ENEMY, cfg).alive).toBe(false);
  });

  it('scaleHealthConfig multiplies maxHp only and does not mutate the input', () => {
    const k = cfg.enemyScaling.heavyRaider;
    const before = JSON.stringify(cfg);
    const heavy = scaleHealthConfig(cfg, k);
    expect(heavy.maxHp).toBe(cfg.maxHp * k);
    expect({ ...heavy, maxHp: cfg.maxHp }).toEqual(cfg);
    expect(JSON.stringify(cfg)).toBe(before);
  });

  it('vagrant retreat once hp <= maxHp × (1 − ratio), inclusive; scaled config scales the line', () => {
    const line = cfg.maxHp * (1 - cfg.enemyRetreat.vagrancyThresholdRatio);
    expect(shouldVagrantRetreat(st({ hp: line + 0.01 }), cfg)).toBe(false);
    expect(shouldVagrantRetreat(st({ hp: line }), cfg)).toBe(true);
    const heavy = scaleHealthConfig(cfg, cfg.enemyScaling.heavyRaider);
    expect(shouldVagrantRetreat(st({ hp: line }), heavy)).toBe(true);
    expect(shouldVagrantRetreat(st({ hp: line + 1 }), heavy)).toBe(true);
    expect(shouldVagrantRetreat(st({ hp: heavy.maxHp * (1 - cfg.enemyRetreat.vagrancyThresholdRatio) + 1 }), heavy)).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe('HLT-51 injury effects', () => {
  it('each tag reports its config effect; no tag reports zeros', () => {
    for (const id of SEVERE_INJURY_IDS) {
      const r = evaluateHealth(st({ hp: 50, severeInjury: id as SevereInjuryId }), NO_TRAITS, IDLE, cfg);
      expect(r.severeInjury).toBe(id);
      expect(r.injuryEffect).toEqual(cfg.severeInjury.effect[id]);
    }
    expect(evaluateHealth(st(), NO_TRAITS, IDLE, cfg).injuryEffect).toEqual({
      moveSpeed: 0,
      workSpeed: 0,
      fireRate: 0,
      accuracy: 0,
      damageTaken: 0,
    });
  });

  it('evaluateHealth mirrors the bleed rate', () => {
    expect(evaluateHealth(st({ bleedRatePerHour: 9 }), NO_TRAITS, IDLE, cfg).bleedRatePerHour).toBe(9);
  });
});

// ---------------------------------------------------------------------------

describe('HLT-52 down recovery progress', () => {
  it('linear from minHp (0) to wakeMinHp (1), clamped', () => {
    const lo = cfg.minHp;
    const hi = cfg.incapacitation.wakeMinHp;
    expect(getDownRecoveryProgress(st({ hp: lo }), cfg)).toBe(0);
    expect(getDownRecoveryProgress(st({ hp: hi }), cfg)).toBe(1);
    expect(getDownRecoveryProgress(st({ hp: cfg.maxHp }), cfg)).toBe(1);
    expect(getDownRecoveryProgress(st({ hp: (lo + hi) / 2 }), cfg)).toBeCloseTo(0.5, 9);
  });
});
