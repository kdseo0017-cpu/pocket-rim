import type { MapConfig } from '../sim/map/types';

/**
 * Map generation & natural object data (GDD Block 1). SSOT: `docs/spec/map.md` §6.
 *
 * [F] Confirmed spec values (do not change without a design decision):
 * - minimum passage width between natural impassable features: 3 tiles (MAP-09, GDD §1)
 * - exactly 3 late-game fixed power sites (MAP-10, GDD §1) — orbital beam nodes since the 2026-12-05 setting change
 * - indoor = roofed ratio >= 0.75 (MAP-40, GDD §1)
 *
 * Director decisions (PR-B, 2026-12-01; PR-D, 2026-12-02):
 * - map 160×120, 4:3 (MAP-01, PR-D — was 128×128), concentric inner / middle / outer zones around the hatch (MAP-14, kept)
 * - organic cut-corner rock hills + natural rock-floor spread, rock floor ~20% (MAP-06, MAP-11);
 *   the former [F] "4×4~7×7 rectangle" rule is retired
 * - ruins in loose clusters of 3~5 pieces inside forests (MAP-08), orbital beam nodes at near / mid / far bands (MAP-10)
 * - every node footprint tile keeps a 12-tile margin from the map edge (MAP-10 orbitalBeamNodes.edgeMargin [T 12], PR-D)
 *
 * Setting change (2026-12-05, upper design doc): the 1x1 fixed power site became a 2x2 orbital beam node
 * (`orbitalBeamNode`, orbitalBeamNodes.size 2x2, all 4 footprint tiles recorded, MAP-10). The late-game
 * `orbitalReceiver` building / research (MAP-17) are weeks 3~4 and have no data here yet.
 *
 * [T] Tunable initial values (Claude proposal 2026-12-01, director confirmation pending):
 * - zone radii 25 / 35, per-zone hill counts / radii / lobes, vein count, cluster counts / radius /
 *   spacing / forest, orbital beam node bands, per-zone vegetation, hatch radii, attempts
 * - harvest work / yields. Ruin steel per work must exceed vein steel per work (GDD §1).
 * - W2-2 berry bush [채집] (forage) work 100; its yield is FoodConfig.forage (wild berries, the bush stays, FOOD-20).
 */
export const MAP_CONFIG: MapConfig = {
  width: 160,
  height: 120,
  minPassageWidth: 3,
  maxPlacementAttempts: 200,
  hatch: {
    centerRadius: 4,
    clearRadius: 6,
  },
  zones: {
    innerRadius: 25,
    middleRadius: 35,
  },
  rockHills: {
    inner: { count: { min: 2, max: 3 }, radius: { min: 2, max: 3 }, lobes: { min: 0, max: 1 } },
    middle: { count: { min: 4, max: 6 }, radius: { min: 4, max: 6 }, lobes: { min: 1, max: 3 } },
    outer: { count: { min: 6, max: 9 }, radius: { min: 3, max: 6 }, lobes: { min: 1, max: 3 } },
  },
  steelVeins: { count: { min: 5, max: 8 }, size: { min: 2, max: 3 } },
  ruins: {
    clusters: {
      inner: { min: 3, max: 4 },
      middle: { min: 2, max: 3 },
      outer: { min: 3, max: 4 },
    },
    piecesPerCluster: { min: 3, max: 5 },
    pieceSize: { min: 1, max: 2 },
    clusterRadius: 5,
    clusterSpacing: 20,
    pieceAttempts: 30,
    forestRadius: 10,
    forestTreeChance: 0.35,
    partsChance: 0.3,
    partsAmount: { min: 1, max: 2 },
  },
  orbitalBeamNodes: {
    count: 3,
    size: { w: 2, h: 2 },
    minSpacing: 16,
    edgeMargin: 12,
    bands: [
      { min: 16, max: 24 },
      { min: 28, max: 34 },
      { min: 44, max: 56 },
    ],
  },
  rockFloor: {
    targetRatio: 0.2,
    tolerance: 0.02,
  },
  vegetation: {
    inner: { treeChance: 0.12, berryChance: 0.03 },
    middle: { treeChance: 0.08, berryChance: 0.01 },
    outer: { treeChance: 0.06, berryChance: 0.01 },
  },
  objects: {
    rockHill: { passable: false, harvest: { designation: 'mine', workTicks: 250, yield: { stone: 20 } } },
    steelVein: { passable: false, harvest: { designation: 'mine', workTicks: 300, yield: { steel: 20 } } },
    ruin: { passable: false, harvest: { designation: 'deconstruct', workTicks: 300, yield: { steel: 30 } } },
    tree: { passable: true, harvest: { designation: 'chop', workTicks: 150, yield: { wood: 25 } } },
    berryBush: { passable: true, harvest: { designation: 'forage', workTicks: 100, yield: {} } },
    orbitalBeamNode: { passable: true, harvest: null },
    shelterHatch: { passable: true, harvest: null },
  },
  rooms: {
    indoorRoofRatio: 0.75,
  },
};
