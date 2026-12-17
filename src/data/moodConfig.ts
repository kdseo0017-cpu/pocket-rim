import type { MoodSimConfig } from '../sim/world/types';

/** 개편 R4-03. 기존 band는 2단계 UI 연결까지 유지. */
export const MOOD_CONFIG: MoodSimConfig = {
  effects: [
    { minimum: 0, work: 0.7, fireRate: 0.8, accuracy: -0.08 },
    { minimum: 20, work: 0.85, fireRate: 0.9, accuracy: 0 },
    { minimum: 40, work: 1, fireRate: 1, accuracy: 0 },
    { minimum: 60, work: 1.08, fireRate: 1.08, accuracy: 0 },
    { minimum: 80, work: 1.15, fireRate: 1.15, accuracy: 0.05 },
  ],
  infirmaryRisePerHour: 20,
  bonuses: { infirmary: 6, concussion: -10, deepBurn: -6, privateBedroom: 10 },
  combat: { heatHours: 5, kill: 1, killCap: 5, commander: 5, victory: 12, victoryHours: 24, down: -8, downCap: 2 },
  baseMood: 50,
  risePerHour: 12,
  fallPerHour: 8,
  band: { goodAtOrAbove: 60, warnAtOrAbove: 20 },
  critical: { enterBelow: 20, resetAtOrAbove: 25 },
  factors: {
    wellRested: 5,
    sleptOnFloor: -4,
    tired: { restBelow: 15, value: -4 },
    exhausted: -12,

    ateLuxuryMeal: 20,
    ateFineMeal: 5,
    ateRawFood: -4,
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
    privateBedroom: { hours: 18 },
    wellRested: { hours: 18 },
    sleptOnFloor: { hours: 18 },
    ateLuxuryMeal: { hours: 24 },
    ateFineMeal: { hours: 24 },
    ateRawFood: { hours: 24 },
  },
  mealMemoryByItem: {
    luxuryMeal: 'ateLuxuryMeal',
    fineMeal: 'ateFineMeal',
    rice: 'ateRawFood',
    sweetPotato: 'ateRawFood',
    mushroom: 'ateRawFood',
  },
};
