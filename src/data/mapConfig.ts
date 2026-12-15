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
 *
 * PR-W3-0 (OQ-316 + director 2026-12-07 /grill-me, map.md MAP-18 / MAP-19) — every new game is the 160x120
 * `mountain x east` canyon map:
 * - director [F]: bedrock band thickness 7~20, slope width 3, canyon centre jitter +-6 (y = 60 +- 6), 2 protrusions,
 *   hatch x ratio 0.41 (x = 66), `bedrock` passable false / harvest null; 1B correction (1A review 2026-12-07):
 *   protrusion objects asymmetric 1+1 = west (base side) mineable rockHill / east (outer side) indestructible bedrock
 * - director [T]: canyon width 11 (9~13), length 38 (36~40); far orbital beam node band 40~50 (was 44~56)
 * - [T] Claude proposal (1A interpretation, confirmed in the 1A review; values tuned after the 10-seed tests and an
 *   in-game look): noise 24 / 3 / 2 / 0.5, warp 32 / 2 / 10, corner radius 28, slope veins 8 x radius 1,
 *   canyon walls 8, protrusion 5 x 3 with end margin 6, apron 6
 */
export const MAP_CONFIG: MapConfig = {
  width: 160,
  height: 120,
  minPassageWidth: 3,
  maxPlacementAttempts: 200,
  hatch: {
    centerXRatio: 0.41,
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
      { min: 40, max: 50 },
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
  bedrock: {
    thickness: { min: 7, max: 20 },
    cornerRadius: 28,
    noise: { cellSize: 24, octaves: 3, lacunarity: 2, gain: 0.5 },
    warp: { cellSize: 32, octaves: 2, strength: 10 },
  },
  slope: {
    width: 3,
    veins: { count: 8, radius: 1 },
  },
  canyon: {
    width: 11,
    length: 38,
    centerYJitter: 6,
    wallThickness: 8,
    protrusions: {
      count: 2,
      length: 5,
      depth: 3,
      margin: 6,
      objects: ['rockHill', 'bedrock'],
    },
    apron: 6,
  },
  objects: {
    // PR-R MAP-72 ③: impassable rock is a roof support (interpretation e).
    rockHill: { passable: false, harvest: { designation: 'mine', workTicks: 250, yield: { stone: 20 } }, roofSupport: true },
    steelVein: { passable: false, harvest: { designation: 'mine', workTicks: 300, yield: { steel: 20 } }, roofSupport: true },
    // PR-W3-2A MAP-26 (OQ-325): ruins also yield textile [T 2] (fixed — no roll).
    ruin: { passable: false, harvest: { designation: 'deconstruct', workTicks: 300, yield: { steel: 30, textile: 2 } } },
    // PR-AC MAP-82 (director 2026-12-15): a blueprint may cover trees / berry bushes — they are cleared automatically.
    tree: { passable: true, harvest: { designation: 'chop', workTicks: 150, yield: { wood: 25 } }, clearForBuild: true },
    berryBush: { passable: true, harvest: { designation: 'forage', workTicks: 100, yield: {} }, clearForBuild: true },
    orbitalBeamNode: { passable: true, harvest: null },
    shelterHatch: { passable: true, harvest: null },
    bedrock: { passable: false, harvest: null, roofSupport: true },
    // PR-W3-2A MAP-57: combat debris — walkable cover, never generated. Director 2026-12-09 (OQ-317): it stays after
    // the raid and colonists clear it by hand with a deconstruct designation — no refund (yield {}), work [T 100];
    // never worked while a raid is active (WLD-131).
    debris: { passable: true, harvest: { designation: 'deconstruct', workTicks: 100, yield: {} } },
  },
  rooms: {
    indoorRoofRatio: 0.75,
  },
};
