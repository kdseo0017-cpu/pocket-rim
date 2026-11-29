import type { HealthConfig } from '../sim/health/types';
import combat from '../../data/combat_constants.json';

/**
 * Health balance data (Block 2-4).
 *
 * Numbers come from the single source of truth `data/combat_constants.json` (bodyParts, pain, blood).
 * The Python balance simulator (`tools/sim/pocketrim_combat_sim.py`) reads the same file.
 * Change numbers there, not here, then run `npm run balance && npm test && npm run typecheck`.
 *
 * Structural values that are NOT tunable numbers stay in this file:
 * - destroyed effects: head/torso => death, eye/arm/leg => permanent loss, leg => incapacitated
 * - capacities: eye => sight, arm => manipulation, leg => moving
 * - temperature illness lethal at 100%
 * - tough: -25% damage taken; berserker pain-shock grace 1.5h after combat
 * (`src/data/combatConstants.test.ts` checks that the structural values agree with the JSON.)
 */
const P = combat.bodyParts;

export const HEALTH_CONFIG: HealthConfig = {
  parts: {
    eye: {
      maxHp: P.eye.maxHp,
      bleedWeight: P.eye.bleedWeight,
      painPerLostHp: P.eye.painPerLostHp,
      destroyedEffect: 'permanentLoss',
      capacity: 'sight',
      incapacitatesWhenDestroyed: false,
    },
    head: {
      maxHp: P.head.maxHp,
      bleedWeight: P.head.bleedWeight,
      painPerLostHp: P.head.painPerLostHp,
      destroyedEffect: 'death',
      capacity: null,
      incapacitatesWhenDestroyed: false,
    },
    torso: {
      maxHp: P.torso.maxHp,
      bleedWeight: P.torso.bleedWeight,
      painPerLostHp: P.torso.painPerLostHp,
      destroyedEffect: 'death',
      capacity: null,
      incapacitatesWhenDestroyed: false,
    },
    arm: {
      maxHp: P.arm.maxHp,
      bleedWeight: P.arm.bleedWeight,
      painPerLostHp: P.arm.painPerLostHp,
      destroyedEffect: 'permanentLoss',
      capacity: 'manipulation',
      incapacitatesWhenDestroyed: false,
    },
    leg: {
      maxHp: P.leg.maxHp,
      bleedWeight: P.leg.bleedWeight,
      painPerLostHp: P.leg.painPerLostHp,
      destroyedEffect: 'permanentLoss',
      capacity: 'moving',
      incapacitatesWhenDestroyed: true,
    },
  },
  blood: {
    maxBloodLoss: combat.blood.maxBloodLoss,
    incapacitationRatio: combat.blood.incapacitationRatio,
    naturalRecoveryPerHour: combat.blood.naturalRecoveryPerHour,
    bedRestRecoveryMultiplier: combat.blood.bedRestRecoveryMultiplier,
  },
  pain: {
    thresholds: {
      minor: combat.pain.thresholds.minor,
      moderate: combat.pain.thresholds.moderate,
      extreme: combat.pain.thresholds.extreme,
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
