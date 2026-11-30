import type { MapConfig } from '../sim/map/types';

/**
 * Map generation & natural object data (GDD Block 1). SSOT: `docs/spec/map.md` §6.
 *
 * [F] Confirmed spec values (do not change without a design decision):
 * - minimum passage width between natural impassable features: 3 tiles (MAP-09, GDD §1)
 * - rock hill size 4~7 tiles per side (MAP-06, GDD §1 "4×4~7×7")
 * - exactly 3 geothermal geysers (MAP-10, GDD §1)
 * - indoor = roofed ratio >= 0.75 (MAP-40, GDD §1)
 *
 * [T] Tunable initial values (Claude proposal 2026-11-30, director confirmation pending):
 * - map 56×56 (GDD: "start at 56×56, adjust during MVP tests")
 * - rock floor ~20% (GDD "약 20%") ± 2%p, patch 20~60 tiles
 * - feature counts / sizes, hatch radii, geyser spacing, vegetation density
 * - harvest work / yields. Ruin steel per work must exceed vein steel per work (GDD §1).
 */
export const MAP_CONFIG: MapConfig = {
  width: 56,
  height: 56,
  minPassageWidth: 3,
  maxPlacementAttempts: 200,
  hatch: {
    centerRadius: 4,
    clearRadius: 6,
  },
  rockHills: { count: { min: 8, max: 12 }, size: { min: 4, max: 7 } },
  steelVeins: { count: { min: 3, max: 5 }, size: { min: 2, max: 3 } },
  ruins: {
    count: { min: 6, max: 10 },
    size: { min: 1, max: 2 },
    partsChance: 0.3,
    partsAmount: { min: 1, max: 2 },
  },
  geysers: {
    count: 3,
    minSpacing: 16,
  },
  rockFloor: {
    targetRatio: 0.2,
    tolerance: 0.02,
    patchSize: { min: 20, max: 60 },
  },
  vegetation: {
    treeChance: 0.1,
    berryChance: 0.01,
  },
  objects: {
    rockHill: { passable: false, harvest: { designation: 'mine', workTicks: 250, yield: { stone: 20 } } },
    steelVein: { passable: false, harvest: { designation: 'mine', workTicks: 300, yield: { steel: 20 } } },
    ruin: { passable: false, harvest: { designation: 'deconstruct', workTicks: 300, yield: { steel: 30 } } },
    tree: { passable: true, harvest: { designation: 'chop', workTicks: 150, yield: { wood: 25 } } },
    berryBush: { passable: true, harvest: null },
    geyser: { passable: true, harvest: null },
    shelterHatch: { passable: true, harvest: null },
  },
  rooms: {
    indoorRoofRatio: 0.75,
  },
};
