import type { AiConfig, ScheduleSlot } from '../sim/ai/types';

/**
 * Autonomous work AI data. SSOT: `docs/spec/ai.md` §6 (AI-01~05, AI-20~25, AI-30~34).
 *
 * [F] Confirmed spec values:
 * - default preset 'standard' (OQ-113)
 * - critical meal: malnutrition >= 0.40 AND hunger < 15 (or hunger 0); warning meal: hunger < 15 (director W2-3)
 * - emergencyWork critical sleep: exhaustion >= 0.85; emergency wake: rest >= 25 AND exhaustion < 0.85
 *   (director W2-3 + 2026-12-04 1A review decision)
 * - skills 0..12, talents none ×1 / cap 6 · passion ×2 / cap 9 · genius ×4 / cap 12, decay from level 8 / 10,
 *   decay floor 0.9 of the level below (OQ-104 final v3, director 2026-12-04)
 * - genius flaw slot id 'pending_genius_flaw' (no effect until traits exist)
 *
 * [T] Tunable initial values (director confirmed, change = director approval):
 * - AI-01 4 presets × 24 slots (director 2026-12-04 time layout)
 * - sleep slot bedtime rest < 75, recreation slot resume >= 90 / pre-empt < 85 (dual threshold, 2026-12-04)
 * - XP: 100 / game hour of work, xpToNext 12 steps, decay passion 30 / genius 60 XP per hour (OQ-104 v3)
 * - generation: 8 buckets weight 10, main 4~6 / sub 2~4, others 0:45% 1:30% 2:15% 3:10%; prodigy main 1~2,
 *   others 0:50% 1:35% 2:15%; first talent min level 2 / 2 candidates / genius 8%; prodigy ✨✨ 6% / ✨ 30%;
 *   extra passion min(0.85, L² × 0.035) for L >= 2 (OQ-104 v3)
 *
 * [R] age 21~48 integer uniform, same stream (flavour, no ageing).
 */

/** One character per clock hour 00..23: S sleep · A anything · W work · R recreation. */
function slots(code: string): readonly ScheduleSlot[] {
  const byChar: Readonly<Record<string, ScheduleSlot>> = { S: 'sleep', A: 'anything', W: 'work', R: 'recreation' };
  return [...code].map((c) => {
    const slot = byChar[c];
    if (slot === undefined) throw new Error(`aiConfig: bad slot code ${c}`);
    return slot;
  });
}

export const AI_CONFIG: AiConfig = {
  defaultPreset: 'standard',
  presets: {
    //                    00        06        12        18    23
    //                    |         |         |         |     |
    // standard: sleep 22~05, anything 06 / 12, work 07~11 / 13~18, recreation 19~21
    standard: slots('SSSSSSAWWWWWAWWWWWWRRRSS'),
    // nightShift: sleep 10~17, anything 18 / 00, work 19~23 / 01~06, recreation 07~09
    nightShift: slots('AWWWWWWRRRSSSSSSSSAWWWWW'),
    // conserve: sleep 21~06, anything 07 / 11~12 / 16, work 08~10 / 13~15, recreation 17~20
    conserve: slots('SSSSSSSAWWWAAWWWARRRRSSS'),
    // emergencyWork: sleep 01~04, work 05~00
    emergencyWork: slots('WSSSSWWWWWWWWWWWWWWWWWWW'),
  },
  schedule: {
    sleepSlotStartBelow: 75,
    recreationSlotResumeAtOrAbove: 90,
    recreationSlotPreemptBelow: 85,
  },
  preempt: {
    criticalMalnutritionAtOrAbove: 0.4,
    criticalHungerBelow: 15,
    warningHungerBelow: 15,
    emergencyExhaustionAtOrAbove: 0.85,
    emergencyWakeRestAtOrAbove: 25,
  },
  skill: {
    maxLevel: 12,
    xpToNext: [1000, 2600, 5200, 8800, 13000, 16000, 19000, 22000, 27000, 33000, 46000, 68000],
    baseXpPerHour: 100,
    decayFloorRatio: 0.9,
    talents: {
      none: { xpMultiplier: 1, levelCap: 6, decay: null },
      passion: { xpMultiplier: 2, levelCap: 9, decay: { fromLevel: 8, xpPerHour: 30 } },
      genius: { xpMultiplier: 4, levelCap: 12, decay: { fromLevel: 10, xpPerHour: 60 } },
    },
  },
  generation: {
    buckets: {
      constCraft: {
        kind: 'general',
        weight: 10,
        main: 'construction',
        sub: 'crafting',
        occupationKeys: ['siteForeman', 'carpenter', 'shipWelder', 'facilityRepairer'],
      },
      craftRes: {
        kind: 'general',
        weight: 10,
        main: 'crafting',
        sub: 'research',
        occupationKeys: ['mechanic', 'precisionTechnician', 'gearModder', 'ironworksMaster'],
      },
      resMed: {
        kind: 'general',
        weight: 10,
        main: 'research',
        sub: 'medicine',
        occupationKeys: ['ecologySurveyor', 'fieldResearcher', 'geologist', 'soilAnalyst'],
      },
      medShoot: {
        kind: 'general',
        weight: 10,
        main: 'medicine',
        sub: 'shooting',
        occupationKeys: ['fieldMedic', 'rescuer', 'countryDoctor', 'erNurse'],
      },
      shootCook: {
        kind: 'general',
        weight: 10,
        main: 'shooting',
        sub: 'cooking',
        occupationKeys: ['hunter', 'forestRanger', 'poachingWarden', 'campKeeper'],
      },
      cookPlant: {
        kind: 'general',
        weight: 10,
        main: 'cooking',
        sub: 'plants',
        occupationKeys: ['headChef', 'cafeteriaCook', 'baker', 'lodgeKeeper'],
      },
      plantConst: {
        kind: 'general',
        weight: 10,
        main: 'plants',
        sub: 'construction',
        occupationKeys: ['farmhand', 'lumberjack', 'greenhouseKeeper', 'orchardKeeper'],
      },
      prodigy: {
        kind: 'prodigy',
        weight: 10,
        occupationKeys: ['autodidact', 'unknownApprentice', 'wanderingTrainee', 'frontierMigrant'],
      },
    },
    ageRange: { min: 21, max: 48 },
    general: {
      mainLevel: { min: 4, max: 6 },
      subLevel: { min: 2, max: 4 },
      otherLevelWeights: [0.45, 0.3, 0.15, 0.1],
      firstTalentMinLevel: 2,
      firstTalentCandidates: 2,
      geniusChance: 0.08,
    },
    prodigy: {
      mainLevel: { min: 1, max: 2 },
      otherLevelWeights: [0.5, 0.35, 0.15],
      doubleGeniusChance: 0.06,
      geniusChance: 0.3,
    },
    extraPassion: { minLevel: 2, coefficient: 0.035, max: 0.85 },
    geniusFlawTraitId: 'pending_genius_flaw',
  },
};
