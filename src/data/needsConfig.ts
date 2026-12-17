import type { DietTier, NeedsConfig } from '../sim/needs/types';
import { BOUNDARY_SNAP_EPSILON } from './numericConfig';

/**
 * Needs values (NDS, W2-2). SSOT: `docs/spec/needs.md` §6.
 *
 * [F] fixed by the director (2026-12-03, W2-2 kickoff):
 * - gauges hunger / rest / recreation 0..100 (OQ-103 개정)
 * - hunger base burn 6.25 per hour (16 h at the light tier), tiers sleep 0.45 / rest 0.70 / light 1.00 / heavy 1.35
 * - nutrition: cooked meals and the preserved meal +80 (cap 100), wild berry / rice / sweet potato +30
 * - overhaul R3 FOOD-56: luxury meal = fine meal nutrition (+80) one diet tier above it; mushroom = raw food (+30)
 * - policies: feast <= 55 (cooked overflow >= 15 -> well-fed 14 h), standard <= 25 (hungry line < 15),
 *   ration <= 20 and 23 h since the last meal start (W2-3: sleepers wake by the AI-22 critical meal, aiConfig.preempt)
 * - well-fed: blood recovery +25%, rest burn -10%; raw / berries / preserved never grant it (its mood +5 lives in
 *   moodConfig.factors.wellFed since W2-4 1B — NDS-50 / MOOD-10 single source)
 * - malnutrition 0..1: +1 over 72 h at hunger 0, -1 over 120 h at hunger > 0 with +25% hunger burn while recovering;
 *   stages mild 0.15 (-10%) / severe 0.40 (-25%) / critical 0.70 (-50%); incap 0.85 / death 1.0 (HLT-28)
 *   (stage mood 0 / -8 / -14 lives in moodConfig.factors.malnourished — W2-4 1B)
 * - rest: -5 per hour (20 h), bed 8 h to full (12.5 per hour); sleep at <= 25, wake at 100
 * - hungry below 15 (NDS-50 getHungerState boundary; the -4 / -10 mood values live in moodConfig.factors, W2-4 1B)
 *
 * [T] tunable initial values (Claude proposal, ARCH-14 simulator tuning):
 * - floor sleep 0.7× bed, exhaustion 12 h up / 12 h down
 * - recreation 48 h to empty, +2 per hour during rest-tier activities (details week 4, OQ-103)
 * - meal: keep eating while hunger < 80, 75 ticks (12 game minutes) per unit, spoiling at freshness <= 0.20 (GDD piece 4)
 */

/** NDS-21 diet tier helpers (data only). */
const tier = (items: DietTier['items'], spoilingOnly = false): DietTier => ({ items, spoilingOnly });

/** NDS-23 standard / feast fallback when no cooked meal can come: berries > spoiling raw > raw > preserved. */
const COOKED_FALLBACK: readonly DietTier[] = [
  tier(['wildBerry']),
  tier(['rice', 'sweetPotato', 'mushroom'], true),
  tier(['rice', 'sweetPotato', 'mushroom']),
  tier(['preservedMeal']),
];

export const NEEDS_CONFIG: NeedsConfig = {
  boundarySnapEpsilon: BOUNDARY_SNAP_EPSILON,
  hunger: {
    hoursToEmpty: 16,
    tierMultiplier: { sleep: 0.45, rest: 0.7, light: 1, heavy: 1.35 },
    hungryBelow: 15,
  },
  activityTier: {
    sleep: 'sleep',
    idle: 'rest',
    eat: 'rest',
    recreation: 'rest',
    move: 'light',
    research: 'light',
    cook: 'light',
    doctor: 'light',
    craft: 'light',
    clean: 'light',
    mine: 'heavy',
    chop: 'heavy',
    construct: 'heavy',
    repair: 'heavy',
    plant: 'heavy',
    forage: 'heavy',
    haul: 'heavy',
    firefight: 'heavy',
    hunt: 'heavy',
  },
  rest: {
    hoursToEmpty: 20,
    bedHoursToFull: 8,
    floorMultiplier: 0.7,
    sleepAtOrBelow: 25,
    wakeAtOrAbove: 100,
  },
  recreation: {
    hoursToEmpty: 48,
    restRecoveryPerHour: 2,
  },
  malnutrition: {
    hoursToFull: 72,
    hoursToRecover: 120,
    recoveryBurnMultiplier: 1.25,
    stages: {
      mild: { from: 0.15, workSpeedPct: -10, moveSpeedPct: -10 },
      severe: { from: 0.4, workSpeedPct: -25, moveSpeedPct: -25 },
      critical: { from: 0.7, workSpeedPct: -50, moveSpeedPct: -50 },
    },
  },
  exhaustion: {
    hoursToFull: 12,
    hoursToRecover: 12,
  },
  wellFed: {
    durationHours: 14,
    minOverflow: 15,
    categories: ['cookedMeal'],
    bloodRecoveryMultiplier: 1.25,
    restBurnMultiplier: 0.9,
  },
  nutrition: {
    rice: 30,
    sweetPotato: 30,
    wildBerry: 30,
    mushroom: 30,
    simpleMeal: 80,
    fineMeal: 80,
    luxuryMeal: 80,
    preservedMeal: 80,
  },
  meal: {
    satisfiedBelow: 80,
    eatTicksPerUnit: 75,
    spoilingAtOrBelow: 0.2,
  },
  policies: {
    feast: {
      startAtOrBelow: 55,
      minHoursSinceLastMealStart: null,
      diet: [tier(['luxuryMeal']), tier(['fineMeal']), tier(['simpleMeal'])],
      fallback: COOKED_FALLBACK,
      wellFedOnOverflow: true,
    },
    standard: {
      startAtOrBelow: 25,
      minHoursSinceLastMealStart: null,
      diet: [tier(['luxuryMeal']), tier(['fineMeal']), tier(['simpleMeal'])],
      fallback: COOKED_FALLBACK,
      wellFedOnOverflow: false,
    },
    ration: {
      startAtOrBelow: 20,
      minHoursSinceLastMealStart: 23,
      diet: [
        tier(['luxuryMeal']),
        tier(['fineMeal']),
        tier(['simpleMeal']),
        tier(['preservedMeal']),
        tier(['wildBerry']),
        tier(['rice', 'sweetPotato', 'mushroom'], true),
        tier(['rice', 'sweetPotato', 'mushroom']),
      ],
      fallback: [],
      wellFedOnOverflow: false,
    },
  },
  defaultPolicy: 'standard',
};
