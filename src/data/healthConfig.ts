import type { HealthConfig } from '../sim/health/types';

/**
 * Health balance data (Block 2-4).
 *
 * Confirmed spec values (do not change without a design decision):
 * - destroyed effects: head/torso => death, eye/arm/leg => permanent loss, leg => incapacitated
 * - bleed weights: eye 0, head 0.5, arm 1, leg 2, torso 3
 * - max blood loss 1500, incapacitated at 70% (1050)
 * - temperature illness lethal at 100%
 * - tough: -25% damage taken; berserker pain-shock grace 1.5h after combat
 *
 * Tunable values (MVP placeholders): maxHp, painPerLostHp, pain thresholds, blood recovery rates.
 */
export const HEALTH_CONFIG: HealthConfig = {
  parts: {
    eye: {
      maxHp: 10,
      bleedWeight: 0,
      painPerLostHp: 1.5,
      destroyedEffect: 'permanentLoss',
      capacity: 'sight',
      incapacitatesWhenDestroyed: false,
    },
    head: {
      maxHp: 25,
      bleedWeight: 0.5,
      painPerLostHp: 1.2,
      destroyedEffect: 'death',
      capacity: null,
      incapacitatesWhenDestroyed: false,
    },
    torso: {
      maxHp: 40,
      bleedWeight: 3,
      painPerLostHp: 1,
      destroyedEffect: 'death',
      capacity: null,
      incapacitatesWhenDestroyed: false,
    },
    arm: {
      maxHp: 30,
      bleedWeight: 1,
      painPerLostHp: 1,
      destroyedEffect: 'permanentLoss',
      capacity: 'manipulation',
      incapacitatesWhenDestroyed: false,
    },
    leg: {
      maxHp: 30,
      bleedWeight: 2,
      painPerLostHp: 1,
      destroyedEffect: 'permanentLoss',
      capacity: 'moving',
      incapacitatesWhenDestroyed: true,
    },
  },
  blood: {
    maxBloodLoss: 1500,
    incapacitationRatio: 0.7,
    naturalRecoveryPerHour: 50,
    bedRestRecoveryMultiplier: 2,
  },
  pain: {
    thresholds: {
      minor: 5,
      moderate: 20,
      extreme: 40,
    },
  },
  temperature: {
    lethalSeverity: 1,
  },
  traits: {
    tough: {
      damageReduction: 0.25,
    },
    berserker: {
      painShockGraceHours: 1.5,
    },
  },
};
