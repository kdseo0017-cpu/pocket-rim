import type { SimConfig, WorldConfig } from '../sim/world/types';
import { AI_CONFIG } from './aiConfig';
import { ASSIST_CONFIG } from './assistConfig';
import { BUILD_CONFIG } from './buildConfig';
import { CARAVAN_CONFIG } from './caravanConfig';
import { COMBAT_CONFIG } from './combatConfig';
import { COMBAT_WORLD_CONFIG } from './combatWorldConfig';
import { FOOD_CONFIG } from './foodConfig';
import { HEALTH_CONFIG } from './healthConfig';
import { ITEM_CONFIG } from './itemConfig';
import { MAP_CONFIG } from './mapConfig';
import { MOVEMENT_CONFIG } from './movementConfig';
import { MOOD_CONFIG } from './moodConfig';
import { NEEDS_CONFIG } from './needsConfig';
import { POWER_CONFIG } from './powerConfig';
import { RECRUITMENT_CONFIG } from './recruitmentConfig';
import { RESEARCH_CONFIG } from './researchConfig';
import { STORYTELLER_CONFIG } from './storytellerConfig';
import { TEMP_CONFIG } from './tempConfig';
import { WEATHER_CONFIG } from './weatherConfig';
import { WORK_CONFIG } from './workConfig';

/**
 * World tick / start data. SSOT: `docs/spec/world.md` §6.
 *
 * [F] Confirmed spec values:
 * - 1 game hour = 375 ticks, 1 real second at 1x = 10 ticks (ARCH-04, GDD §6-3)
 * - 1 game day = 24 game hours (WLD-16, 2026-12-02 director decision: the calendar moves from the host to the simulation)
 * - speeds 1x / 3x / 6x / 12x (GDD §6-3; 2026-12-01 director v2 revision 10x -> 12x, WLD-15 / UX-06)
 * - 3 starting colonists (week-1 directive)
 * - W2-2 (director 2026-12-03): 15 preserved meals in the shelter at start (NDS-23 emergency food)
 * - OQ-126 (director 2026-12-02): hatch fixed priority 'low' (1), 8 virtual slots, stockpile -> stockpile haul
 *   cooldowns 15 ticks (any kind) / 60 ticks (same kind); priority ranks low 1 / normal 2 / high 3
 *
 * [T] Tunable initial values:
 * - day 1 starts at 06:00 (WLD-16 startHour, 2026-12-02 director decision)
 * - shelter storage at start: wood 20, stone 20, steel 20, parts 4 (Claude proposal, director confirmation pending)
 * - hourly bucket offsets inside the 375-tick hour (WLD-17, ARCH-04 staggered buckets, director W2-0 table):
 *   power 0, temp 75, food 150, needs & mood 225, storyteller 300
 * - event log keeps the last 200 events AND only the last 24 game hours (= 9,000 ticks) (WLD-19, director W2-0)
 */
export const WORLD_CONFIG: WorldConfig = {
  ticksPerGameHour: 375,
  hourlyOffsets: { power: 0, temp: 75, food: 150, needsMood: 225, storyteller: 300 },
  // Overhaul R0 WLD-165: 25-tick realtime buckets (interface only in R0).
  realtime: { ticksPerStep: 25, offsets: { power: 0, thermal: 5, morale: 10 } },
  eventLog: { maxEntries: 200, maxAgeHours: 24 },
  hoursPerGameDay: 24,
  startHour: 6,
  ticksPerRealSecond1x: 10,
  colonistCount: 3,
  speedOptions: [1, 3, 6, 12],
  // PR-W3-2A WLD-90 (OQ-325): shelter emergency kit = textile [T 20] + emergency personal smoke [F 3].
  startingStorage: { wood: 20, stone: 20, steel: 20, parts: 4, textile: 20, preservedMeal: 15, emergencySmoke: 3 },
  storage: {
    hatchVirtualSlots: 8,
    // Overhaul R3 WLD-191 [F] (SSOT Q2-3 물류안 A): hatch perishable 2 / non-perishable 1, ground 0; G5 cooldown 15 / 60.
    rank: { hatch: { perishable: 2, nonPerishable: 1 }, ground: { perishable: 0, nonPerishable: 0 } },
    cooldownTicks: { global: 15, perKind: 60 },
    // Overhaul R3 WLD-193 [T] freezer cold hold: fill 1 h, drain 5 h.
    cooling: { fillHours: 1, drainHours: 5 },
  },
};

/** Every config the headless world needs, bundled for injection (ARCH-03). */
export const SIM_CONFIG: SimConfig = {
  world: WORLD_CONFIG,
  map: MAP_CONFIG,
  build: BUILD_CONFIG,
  movement: MOVEMENT_CONFIG,
  work: WORK_CONFIG,
  health: HEALTH_CONFIG,
  item: ITEM_CONFIG,
  power: POWER_CONFIG,
  temp: TEMP_CONFIG,
  weather: WEATHER_CONFIG,
  needs: NEEDS_CONFIG,
  food: FOOD_CONFIG,
  ai: AI_CONFIG,
  research: RESEARCH_CONFIG,
  mood: MOOD_CONFIG,
  // PR-W3-2A WLD-139.
  combat: COMBAT_CONFIG,
  storyteller: STORYTELLER_CONFIG,
  combatWorld: COMBAT_WORLD_CONFIG,
  assist: ASSIST_CONFIG,
  recruitment: RECRUITMENT_CONFIG,
  caravan: CARAVAN_CONFIG,
};
