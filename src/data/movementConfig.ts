import type { MovementConfig } from '../sim/map/types';

/**
 * Movement data. SSOT: `docs/spec/map.md` §6 (MAP-31), `docs/spec/world.md` §6 (WLD-30).
 *
 * OQ-109 (2026-11-30): one base speed for colonists (and ordinary enemies) = [T 2.5] tiles per real
 * second at 1x = 0.25 tiles per tick; everything else is a multiplier; leg capacity multiplies;
 * floor / door / reinforced barricade multipliers live in this table.
 *
 * [T] Tunable initial values: base 0.25 tiles/tick, soil & rock floor x1.0, built floor x1.1, door x0.7.
 *
 * PR-GAIT (OQ-335, director 2026-12-12, WLD-30 / WLD-142 / CMB-37): gait multipliers on the base speed —
 * stroll [T 0.8] (평시 식사·수면 이동) · walk [F 1.0] (the pre-PR speed) · run [T 1.3] (move orders, muster / draft /
 * evacuation, tend / rescue, everyone while a raid is active, every enemy movement state). 1.25 vs 1.3 is the
 * director's final call (W2 phone test + bench M2) — change this one table only.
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
  gaitMultiplier: {
    stroll: 0.8,
    walk: 1.0,
    run: 1.3,
  },
  // PR-S S2 WLD-154 (1x seconds, WORLD_CONFIG.ticksPerRealSecond1x 10; fixed ticks, not speed-scaled): inner ground →
  // rampart top [T 1 s] = 10 ticks, rampart top → inner ground [T 1 s] = 10 ticks — revamp spec Q8-1 "등반/하강 정확히
  // 10틱(1.0초) 통일" (2026-12-14 correction; the old 4 s descent to the outside is gone with that edge).
  fortification: {
    climbTicks: 10,
    descendTicks: 10,
  },
};
