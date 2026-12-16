/**
 * Headless health simulation — overhaul R1 single HP (HLT-40~53).
 *
 * Pure functions only: inputs are never mutated, new objects are returned.
 * Every balance number comes from the `HealthConfig` argument.
 *
 * R1 1B: minimal compile stub. Every function keeps the `HealthApi` signature and returns a neutral value
 * (the input state, zeros, `false`); the bodies are implemented in stage 2 against `health.test.ts`.
 */

import type {
  HealthConfig,
  HealthContext,
  HealthEnvironment,
  HealthHit,
  HealthState,
  HealthStatus,
  HealthTrait,
  IncapacitationCause,
  InjuryArmor,
  PainLevel,
  PhysicalSevereInjuryId,
  SevereInjuryEffect,
} from './types';
import { INCAPACITATION_CAUSES, PHYSICAL_SEVERE_INJURY_IDS } from './types';

const ZERO_EFFECT: SevereInjuryEffect = { moveSpeed: 0, workSpeed: 0, fireRate: 0, accuracy: 0, damageTaken: 0 };

/** HLT-41. */
export function createHealthState(config: HealthConfig): HealthState {
  return {
    hp: config.maxHp,
    bleedRatePerHour: 0,
    severeInjury: null,
    malnutrition: 0,
    exhaustion: 0,
    hypothermia: 0,
    heatstroke: 0,
    climateExposure: 0,
    medicineBonus: 0,
  };
}

function hpFloor(faction: HealthContext['faction'], config: HealthConfig): number {
  return faction === 'colonist' ? config.minHp : 0;
}

/** HLT-42 / HLT-43 / HLT-50. */
export function applyDamage(
  state: HealthState,
  hit: HealthHit,
  traits: readonly HealthTrait[],
  context: HealthContext,
  config: HealthConfig,
): HealthState {
  if (hit.amount <= 0) return state;
  const injuryEffect = evaluateHealth(state, traits, context, config).injuryEffect;
  const toughFactor = traits.includes('tough') ? 1 - config.traits.tough.damageReduction : 1;
  const effective = hit.amount * toughFactor * (1 + injuryEffect.damageTaken);
  const hpBefore = state.hp;
  const hpAfter = Math.max(hpFloor(context.faction, config), hpBefore - effective);

  let bleedRatePerHour = state.bleedRatePerHour;
  let medicineBonus = state.medicineBonus;
  if (hit.kind === 'physical') {
    bleedRatePerHour = Math.min(
      config.bleed.maxRatePerHour,
      state.bleedRatePerHour + effective * config.bleed.perPhysicalDamage,
    );
    medicineBonus = 0;
  }

  let severeInjury = state.severeInjury;
  if (context.faction === 'colonist' && severeInjury === null) {
    const boundary = config.maxHp * config.severeInjury.triggerHpRatio;
    const crossed = (hpBefore > boundary && hpAfter <= boundary) || (hpBefore > 0 && hpAfter <= 0);
    if (crossed) {
      severeInjury = hit.kind === 'thermal' ? 'deepBurn' : pickSevereInjury(hit.armor, hit.injuryRoll, config);
    }
  }

  return { ...state, hp: hpAfter, bleedRatePerHour, medicineBonus, severeInjury };
}

/** HLT-43. */
export function pickSevereInjury(armor: InjuryArmor, injuryRoll: number, config: HealthConfig): PhysicalSevereInjuryId {
  const cfg = config.severeInjury;
  const k = cfg.armorConstant;
  const entries = PHYSICAL_SEVERE_INJURY_IDS.map((id) => {
    const slot = cfg.armorSlot[id];
    const base = cfg.baseWeight[id];
    return { id, weight: slot === null ? base : (base * k) / (k + armor[slot]) };
  });
  const total = entries.reduce((a, e) => a + e.weight, 0);
  const t = injuryRoll * total;
  let running = 0;
  for (const e of entries) {
    running += e.weight;
    if (running > t) return e.id;
  }
  return entries[entries.length - 1]!.id;
}

/** HLT-44. */
export function tendWounds(state: HealthState, medicineLevel: number, config: HealthConfig): HealthState {
  return {
    ...state,
    bleedRatePerHour: 0,
    medicineBonus: medicineLevel * config.recovery.medicineBonusPerLevel,
  };
}

/** HLT-45. */
export function advanceHealth(
  state: HealthState,
  hours: number,
  env: HealthEnvironment,
  config: HealthConfig,
): HealthState {
  if (hours <= 0) return state;
  const floor = hpFloor(env.faction, config);
  let hp = state.hp;
  if (state.bleedRatePerHour > 0) {
    hp = Math.max(floor, hp - state.bleedRatePerHour * hours);
  } else if (env.faction === 'colonist') {
    const rec = config.recovery;
    const activity = state.severeInjury !== null ? 0 : rec.awakePerHour;
    let rate = 0;
    if (env.rest === 'bed') rate = rec.bedPerHour;
    else if (env.rest === 'floor') rate = Math.max(activity, rec.floorSleepMinPerHour);
    else if (env.rest === 'awake') rate = activity;
    hp = Math.min(config.maxHp, hp + rate * (1 + state.medicineBonus) * hours);
  }

  for (const bound of [config.minHp, 0, config.maxHp]) {
    if (Math.abs(hp - bound) <= config.boundarySnapEpsilon) {
      hp = bound;
      break;
    }
  }

  let severeInjury = state.severeInjury;
  if (severeInjury !== null && hp >= config.severeInjury.cureHp) severeInjury = null;

  if (hp === state.hp && severeInjury === state.severeInjury) return state;
  return { ...state, hp, severeInjury };
}

/** HLT-46. */
export function getPainLevel(state: HealthState, config: HealthConfig): PainLevel {
  if (state.hp <= config.pain.extremeAtOrBelowHp) return 'extreme';
  if (state.hp <= config.pain.moderateAtOrBelowHp) return 'moderate';
  if (state.hp < config.pain.minorBelowHp) return 'minor';
  return 'none';
}

/** HLT-47 / HLT-48 / HLT-49 / HLT-51. */
export function evaluateHealth(
  state: HealthState,
  traits: readonly HealthTrait[],
  context: HealthContext,
  config: HealthConfig,
): HealthStatus {
  const painLevel = getPainLevel(state, config);
  const painSuppressed =
    traits.includes('berserker') &&
    (context.activity === 'combat' ||
      (context.hoursSinceCombatEnded !== null &&
        context.hoursSinceCombatEnded < config.traits.berserker.painGraceHours));

  if (context.faction === 'enemy') {
    return {
      alive: state.hp > 0,
      incapacitated: false,
      incapacitationCauses: [],
      painLevel,
      painSuppressed,
      bleedRatePerHour: state.bleedRatePerHour,
      severeInjury: state.severeInjury,
      injuryEffect: ZERO_EFFECT,
    };
  }

  const inc = config.incapacitation;
  const conditions: Record<IncapacitationCause, boolean> = {
    hpDepleted: state.hp <= 0,
    starvation: state.malnutrition >= inc.starvation,
    exhaustion: state.exhaustion >= inc.exhaustion,
    hypothermia: state.hypothermia >= inc.temperature,
    heatstroke: state.heatstroke >= inc.temperature,
  };
  const causes = INCAPACITATION_CAUSES.filter((c) => conditions[c]);
  let incapacitated: boolean;
  if (context.downed) {
    const woke =
      state.hp >= inc.wakeMinHp &&
      state.bleedRatePerHour === 0 &&
      state.malnutrition < inc.wakeMalnutritionBelow &&
      state.exhaustion < inc.wakeExhaustionBelow &&
      state.hypothermia < inc.temperature &&
      state.heatstroke < inc.temperature;
    incapacitated = !woke;
  } else {
    incapacitated = causes.length > 0;
  }

  const base = state.severeInjury === null ? ZERO_EFFECT : config.severeInjury.effect[state.severeInjury];
  const injuryEffect: SevereInjuryEffect = painSuppressed
    ? { moveSpeed: 0, workSpeed: base.workSpeed, fireRate: 0, accuracy: 0, damageTaken: 0 }
    : base;

  return {
    alive: true,
    incapacitated,
    incapacitationCauses: causes,
    painLevel,
    painSuppressed,
    bleedRatePerHour: state.bleedRatePerHour,
    severeInjury: state.severeInjury,
    injuryEffect,
  };
}

/** HLT-49. */
export function scaleHealthConfig(config: HealthConfig, multiplier: number): HealthConfig {
  return { ...config, maxHp: config.maxHp * multiplier };
}

/** HLT-49. */
export function shouldVagrantRetreat(state: HealthState, config: HealthConfig): boolean {
  return state.hp <= config.maxHp * (1 - config.enemyRetreat.vagrancyThresholdRatio);
}

/** HLT-52. */
export function getDownRecoveryProgress(state: HealthState, config: HealthConfig): number {
  const span = config.incapacitation.wakeMinHp - config.minHp;
  return Math.min(1, Math.max(0, (state.hp - config.minHp) / span));
}
