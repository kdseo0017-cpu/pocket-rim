import type { SimConfig, WorldConfig } from '../sim/world/types';
import { BUILD_CONFIG } from './buildConfig';
import { HEALTH_CONFIG } from './healthConfig';
import { MAP_CONFIG } from './mapConfig';
import { MOVEMENT_CONFIG } from './movementConfig';
import { WORK_CONFIG } from './workConfig';

/**
 * World tick / start data. SSOT: `docs/spec/world.md` §6.
 *
 * [F] Confirmed spec values:
 * - 1 game hour = 375 ticks, 1 real second at 1x = 10 ticks (ARCH-04, GDD §6-3)
 * - 1 game day = 24 game hours (WLD-16, 2026-12-02 director decision: the calendar moves from the host to the simulation)
 * - speeds 1x / 3x / 6x / 12x (GDD §6-3; 2026-12-01 director v2 revision 10x -> 12x, WLD-15 / UX-06)
 * - 3 starting colonists (week-1 directive)
 *
 * [T] Tunable initial values:
 * - day 1 starts at 06:00 (WLD-16 startHour, 2026-12-02 director decision)
 * - shelter storage at start: wood 20, stone 20, steel 20, parts 4 (Claude proposal, director confirmation pending)
 */
export const WORLD_CONFIG: WorldConfig = {
  ticksPerGameHour: 375,
  hoursPerGameDay: 24,
  startHour: 6,
  ticksPerRealSecond1x: 10,
  colonistCount: 3,
  speedOptions: [1, 3, 6, 12],
  startingStorage: { wood: 20, stone: 20, steel: 20, parts: 4 },
};

/** Every config the headless world needs, bundled for injection (ARCH-03). */
export const SIM_CONFIG: SimConfig = {
  world: WORLD_CONFIG,
  map: MAP_CONFIG,
  build: BUILD_CONFIG,
  movement: MOVEMENT_CONFIG,
  work: WORK_CONFIG,
  health: HEALTH_CONFIG,
};
