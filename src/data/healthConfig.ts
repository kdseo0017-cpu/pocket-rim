import type { HealthConfig } from '../sim/health/types';
import { BOUNDARY_SNAP_EPSILON } from './numericConfig';

/**
 * Health balance data (Block 2-4). SSOT: `docs/spec/health.md` §6.
 *
 * [F] Confirmed spec values (do not change without a design decision):
 * - destroyed effects: head/torso => death, eye/arm/leg => permanent loss, leg => incapacitated
 * - capacities: eye => sight, head => consciousness, arm => manipulation, leg => moving
 * - bleed weights: eye 0, head 0.5, arm 1, leg 2, torso 3
 * - max blood loss 1500, incapacitated at 70% (1050)
 * - temperature illness lethal at 100%
 * - W2-2 (director 2026-12-03, HLT-28): malnutrition incapacitates at 85% and kills at 100% (starvation);
 *   exhaustion incapacitates at 100% (never lethal)
 * - tough: -25% damage taken
 * - vagrant raider retreat at 60% of the incapacitation thresholds (OQ-009)
 *
 * [T] Tunable initial values (GDD v0.9, decided 2026-11-30):
 * - part maxHp 15/40/120/60/60 (OQ-001), pain weights 2.0/1.5/1.0/0.8/0.8 (OQ-002)
 * - pain thresholds 25/50/90 (OQ-003), moderate pain penalty -10% accuracy / -10% move speed (OQ-013)
 * - hit distribution exposed/covered (OQ-006): eye 5/1, head 10/4, torso 45/55, arm 20/30, leg 20/10 (%)
 * - berserker grace 1.5h, range 1~2h (OQ-014)
 * - heavy raider health scale x2.5 (OQ-009)
 * - blood recovery 50/h, bed x2 (OQ-015, range undecided)
 *
 * Machine damage stages (HLT-26, OQ-007) are added before week 4.
 */
export const HEALTH_CONFIG: HealthConfig = {
  boundarySnapEpsilon: BOUNDARY_SNAP_EPSILON,
  parts: {
    eye: {
      maxHp: 15,
      bleedWeight: 0,
      painPerLostHp: 2.0,
      destroyedEffect: 'permanentLoss',
      capacity: 'sight',
      incapacitatesWhenDestroyed: false,
      hitWeight: { exposed: 0.05, covered: 0.01 },
    },
    head: {
      maxHp: 40,
      bleedWeight: 0.5,
      painPerLostHp: 1.5,
      destroyedEffect: 'death',
      capacity: 'consciousness',
      incapacitatesWhenDestroyed: false,
      hitWeight: { exposed: 0.1, covered: 0.04 },
    },
    torso: {
      maxHp: 120,
      bleedWeight: 3,
      painPerLostHp: 1.0,
      destroyedEffect: 'death',
      capacity: null,
      incapacitatesWhenDestroyed: false,
      hitWeight: { exposed: 0.45, covered: 0.55 },
    },
    arm: {
      maxHp: 60,
      bleedWeight: 1,
      painPerLostHp: 0.8,
      destroyedEffect: 'permanentLoss',
      capacity: 'manipulation',
      incapacitatesWhenDestroyed: false,
      hitWeight: { exposed: 0.2, covered: 0.3 },
    },
    leg: {
      maxHp: 60,
      bleedWeight: 2,
      painPerLostHp: 0.8,
      destroyedEffect: 'permanentLoss',
      capacity: 'moving',
      incapacitatesWhenDestroyed: true,
      hitWeight: { exposed: 0.2, covered: 0.1 },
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
      minor: 25,
      moderate: 50,
      extreme: 90,
    },
    moderatePenalty: {
      accuracy: 0.1,
      moveSpeed: 0.1,
    },
  },
  temperature: {
    lethalSeverity: 1,
  },
  needs: {
    starvationIncapacitation: 0.85,
    starvationLethal: 1,
    exhaustionIncapacitation: 1,
  },
  traits: {
    tough: {
      damageReduction: 0.25,
    },
    berserker: {
      painShockGraceHours: 1.5,
    },
  },
  enemyScaling: {
    heavyRaider: 2.5,
  },
  enemyRetreat: {
    vagrancyThresholdRatio: 0.6,
  },
  // PR-W3-2A HLT-27 (OQ-313): part HP recovery — director 2026-12-09 week-3 interim 0.015 / h of maxHp (was [T 0.02]),
  // bed x2 = 3% / h.
  recovery: {
    partHpRatioPerHour: 0.015,
    bedRestMultiplier: 2,
  },
  // PR-W3-2A HLT-30 (QoL #6 Stabilize Here): imminent bleed-out [T 4 game hours (range open)].
  stabilize: {
    imminentBleedOutHours: 4,
  },
};
