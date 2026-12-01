import type { MovementConfig } from '../sim/map/types';

/**
 * Movement data. SSOT: `docs/spec/map.md` §6 (MAP-31), `docs/spec/world.md` §6 (WLD-30).
 *
 * OQ-109 (2026-11-30): one base speed for colonists (and ordinary enemies) = [T 2.5] tiles per real
 * second at 1x = 0.25 tiles per tick; everything else is a multiplier; leg capacity multiplies;
 * floor / door / reinforced barricade multipliers live in this table.
 *
 * [T] Tunable initial values: base 0.25 tiles/tick, soil & rock floor x1.0, built floor x1.1, door x0.7.
 */
export const MOVEMENT_CONFIG: MovementConfig = {
  baseTilesPerTick: 0.25,
  terrainSpeed: {
    soil: 1.0,
    rockFloor: 1.0,
  },
  structureSpeed: {
    floor: 1.1,
    door: 0.7,
  },
};
