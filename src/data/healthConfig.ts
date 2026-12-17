import type { HealthConfig, SevereInjuryEffect } from '../sim/health/types';
import { BOUNDARY_SNAP_EPSILON } from './numericConfig';

/**
 * Health balance data — overhaul R1 single HP. SSOT: `docs/spec/health.md` §6 (HLT-40~53), source text
 * `docs/pocket_rim_overhaul_lock.md` global principle 5 · Q3-3 · Q5.
 *
 * [F] Confirmed (SSOT Q5):
 * - HP floor −100 for colonists (enemies floor at 0, no negative HP)
 * - bleed += effective physical damage × 0.6 per hour, cap 60/h; thermal damage never bleeds
 * - pain: hp < 75 minor · <= 50 moderate · <= 25 extreme (morale only)
 * - severe injury on the first hit that crosses 30% of maxHp (or drops it to <= 0): weight × 25 / (25 + slot armor),
 *   leg 1.0 · arm 1.0 (no softening) · rib 1.0 (body armor) · vision 0.5 · concussion 0.5 (helmet); thermal = deep burn
 * - effects: leg move −25% · arm work −15% & fire rate −12% · rib damage taken +20% & move −10% · vision accuracy −15%p;
 *   concussion (morale −10, sleep drain +40%) and deep burn (morale −6, exposure ×2) wait for R4 / R2 → 0 here
 * - recovery while not bleeding: awake +2/h (0 with a severe injury) · floor sleep >= +1/h · bed +4/h · medicine +3%/Lv
 * - severe injury cured at hp >= 80; wake needs hp >= 30 ∧ no bleeding ∧ malnutrition < 0.70 ∧ exhaustion < 0.50
 * - starvation / exhaustion at 1.0 → incapacitated, never death (global principle 5)
 * - tough −25% damage taken (old HLT-04, moved onto single HP — HLT-50 interpretation)
 * - vagrant raider retreats after losing 60% of its HP (old OQ-009 ratio on single HP)
 *
 * [T] Tunable:
 * - maxHp 100 (SSOT "HP ∈ [−100, 100]"; human enemies use the same base)
 * - berserker grace 1.5h, range 1~2h (old OQ-014)
 * - heavy raider maxHp ×2.5 (old OQ-009)
 *
 * Machine damage stages (HLT-26, OQ-007) are added with the act-2 purifier machines.
 */
const NO_EFFECT: SevereInjuryEffect = { moveSpeed: 0, workSpeed: 0, fireRate: 0, accuracy: 0, damageTaken: 0 };

export const HEALTH_CONFIG: HealthConfig = {
  boundarySnapEpsilon: BOUNDARY_SNAP_EPSILON,
  maxHp: 100,
  minHp: -100,
  bleed: {
    perPhysicalDamage: 0.6,
    maxRatePerHour: 60,
  },
  pain: {
    minorBelowHp: 75,
    moderateAtOrBelowHp: 50,
    extremeAtOrBelowHp: 25,
  },
  severeInjury: {
    triggerHpRatio: 0.3,
    cureHp: 80,
    armorConstant: 25,
    baseWeight: { leg: 1.0, arm: 1.0, rib: 1.0, vision: 0.5, concussion: 0.5 },
    armorSlot: { leg: null, arm: null, rib: 'body', vision: 'helmet', concussion: 'helmet' },
    effect: {
      leg: { ...NO_EFFECT, moveSpeed: 0.25 },
      arm: { ...NO_EFFECT, workSpeed: 0.15, fireRate: 0.12 },
      rib: { ...NO_EFFECT, damageTaken: 0.2, moveSpeed: 0.1 },
      vision: { ...NO_EFFECT, accuracy: 0.15 },
      concussion: NO_EFFECT,
      deepBurn: NO_EFFECT,
    },
  },
  recovery: {
    awakePerHour: 2,
    floorSleepMinPerHour: 1,
    bedPerHour: 4,
    medicalBedPerHour: 5,
    infirmaryPerHour: 8,
    medicineBonusPerLevel: 0.03,
  },
  incapacitation: {
    starvation: 1,
    exhaustion: 1,
    wakeMinHp: 30,
    wakeMalnutritionBelow: 0.7,
    wakeExhaustionBelow: 0.5,
  },
  traits: {
    tough: {
      damageReduction: 0.25,
    },
    berserker: {
      painGraceHours: 1.5,
    },
  },
  enemyScaling: {
    heavyRaider: 2.5,
  },
  enemyRetreat: {
    vagrancyThresholdRatio: 0.6,
  },
};
