import type { MoodSimConfig } from '../sim/world/types';

/**
 * Mood values (MOOD, W2-4). SSOT: `docs/spec/mood.md` §6.
 *
 * [F] fixed by the director (W2-4 kickoff; OQ-102 base mood [T 50] -> [F 50]):
 * - base mood 50, rise +12 / h, fall -8 / h (never overshoots the target)
 * - ring bands: good >= 50 · warn >= 25 · critical < 25; moodCritical below 25, latch released at >= 30
 * - wellRested +5, wellFed +5 (moved from needsConfig, NDS-50), malnourished mild 0 / severe -8 / critical -14
 *   (critical revised -8 -> -14), work talent passion ★ +4 / genius ✨ +8, tired while 0 < rest < 15
 * - meal mood 0 for simpleMeal / preservedMeal / wildBerry (no mealMemoryByItem entry); fineMeal -> ateFineMeal,
 *   rice / sweetPotato -> ateRawFood
 * - overhaul R3 FOOD-56: luxuryMeal -> ateLuxuryMeal [T +20, 24 h] (SSOT Q4-2 value; 5-step morale is R4),
 *   mushroom -> ateRawFood
 * - no magic debuff (MOOD-16): emergency work, rationing, cognitive load and darkness have no factor at all
 *
 * [T] tunable initial values:
 * - director W2-2 (moved from needsConfig, W2-4 1B): hungry -4, starving -10
 * - Claude proposal (OQ-102: missing factors are one [T] table): sleptOnFloor -4, tired -4, exhausted -10,
 *   ateFineMeal +4, ateRawFood -3, climateDiscomfort -6 (overhaul R0 deletes ateWithoutTable), climateDisaster -10, pain -3 / -6 / -10,
 *   memories wellRested / sleptOnFloor 12 h, meal memories 8 h
 */
export const MOOD_CONFIG: MoodSimConfig = {
  baseMood: 50,
  risePerHour: 12,
  fallPerHour: 8,
  band: { goodAtOrAbove: 50, warnAtOrAbove: 25 },
  critical: { enterBelow: 25, resetAtOrAbove: 30 },
  factors: {
    wellRested: 5,
    sleptOnFloor: -4,
    tired: { restBelow: 15, value: -4 },
    exhausted: -10,
    wellFed: 5,
    ateLuxuryMeal: 20,
    ateFineMeal: 4,
    ateRawFood: -3,
    hungry: -4,
    starving: -10,
    malnourished: { mild: 0, severe: -8, critical: -14 },
    climateDiscomfort: -6,
    climateDisaster: -10,
    pain: { minor: -3, moderate: -6, extreme: -10 },
    workPassion: 4,
    workGenius: 8,
  },
  memories: {
    wellRested: { hours: 12 },
    sleptOnFloor: { hours: 12 },
    ateLuxuryMeal: { hours: 24 },
    ateFineMeal: { hours: 8 },
    ateRawFood: { hours: 8 },
  },
  mealMemoryByItem: {
    luxuryMeal: 'ateLuxuryMeal',
    fineMeal: 'ateFineMeal',
    rice: 'ateRawFood',
    sweetPotato: 'ateRawFood',
    mushroom: 'ateRawFood',
  },
};
