import type { BuildConfig } from '../sim/map/types';

/**
 * Construction registry (GDD Block 3-6 tier 0: wall, door, basic floor, roof designation).
 * SSOT: `docs/spec/map.md` §6 (MAP-20, MAP-25, MAP-26).
 *
 * OQ-106 (2026-11-30): week 1 registers only these 4 structures; other items are added in their week.
 *
 * Structural rules (contract, not balance): wall/door = building layer and room boundary, only the
 * wall blocks movement, the roof needs no material ("지붕 지정").
 *
 * [T] Tunable initial values (Claude proposal, director confirmation pending):
 * - wall: stone 5, work 150 / door: wood 10, work 200 / floor: stone 2, work 60 / roof: none, work 40
 * - skill hurdle 0 for all tier-0 structures
 * - demolish: work x0.5 of the built structures, refund 50% (floored)
 */
export const BUILD_CONFIG: BuildConfig = {
  structures: {
    wall: { layer: 'building', cost: { stone: 5 }, workTicks: 150, skillHurdle: 0, passable: false, roomBoundary: true },
    door: { layer: 'building', cost: { wood: 10 }, workTicks: 200, skillHurdle: 0, passable: true, roomBoundary: true },
    floor: { layer: 'floor', cost: { stone: 2 }, workTicks: 60, skillHurdle: 0, passable: true, roomBoundary: false },
    roof: { layer: 'roof', cost: {}, workTicks: 40, skillHurdle: 0, passable: true, roomBoundary: false },
  },
  demolish: {
    workRatio: 0.5,
    refundRatio: 0.5,
  },
};
