import type { MapConfig } from '../sim/map/types';

/**
 * Map generation & natural object data (GDD Block 1). SSOT: `docs/spec/map.md` §4-12 (overhaul R0) / §6.
 *
 * Overhaul R0 (docs/pocket_rim_overhaul_lock.md Q9-1 · Q11-1, 2026-12-15) — every new game is a 120×90 open plain:
 * - [F Q9-1] map 120×90 (4:3, 10,800 tiles), hatch exactly at the centre (60, 45) (MAP-90), all four edges open
 *   (MAP-91 — the canyon map, outer bedrock band and mining slope of PR-W3-0 are deleted)
 * - [F Q9-1] exactly 2 orbital beam nodes, 28~36 tiles from the hatch, on opposite sides (MAP-92)
 * - [T] "opposite" = angle between the two hatch -> node vectors >= 150° (1A interpretation)
 * - [T] ruin textile budget 20~30 spread over the ruin tiles (MAP-93); with the starting textile 20 (worldConfig) the
 *   total is 40~50 (Q11-1). Ruins no longer yield a fixed textile 2 each.
 * - [T] 120×90 rescale (Claude proposal, 1B): zone radii 20 / 30, hill / vein / ruin-cluster counts ~ x0.6 (area
 *   56%), cluster spacing 16
 *
 * [F] Confirmed spec values (do not change without a design decision):
 * - minimum passage width between natural impassable features: 3 tiles, also the edge margin (MAP-09)
 * - indoor = roofed ratio >= 0.75 (MAP-40, GDD §1)
 *
 * Director decisions kept (PR-B, 2026-12-01; PR-D, 2026-12-02): concentric inner / middle / outer zones around the
 * hatch (MAP-14), organic cut-corner rock hills + natural rock-floor spread ~20% (MAP-06, MAP-11), ruins in loose
 * clusters of 3~5 pieces inside forests (MAP-08), 2x2 orbital beam nodes with a 12-tile edge margin (MAP-10).
 *
 * [T] Tunable values: hill counts / radii / lobes, vein count, cluster counts / radius / spacing / forest,
 * per-zone vegetation, hatch clear radius, attempts, harvest work / yields. Ruin steel per work must exceed vein steel
 * per work (GDD §1). W2-2 berry bush [채집] (forage) work 100; its yield is FoodConfig.forage (FOOD-20).
 */
export const MAP_CONFIG: MapConfig = {
  width: 120,
  height: 90,
  minPassageWidth: 3,
  maxPlacementAttempts: 200,
  hatch: {
    clearRadius: 6,
  },
  zones: {
    innerRadius: 20,
    middleRadius: 30,
  },
  rockHills: {
    inner: { count: { min: 1, max: 2 }, radius: { min: 2, max: 3 }, lobes: { min: 0, max: 1 } },
    middle: { count: { min: 3, max: 4 }, radius: { min: 3, max: 5 }, lobes: { min: 1, max: 3 } },
    outer: { count: { min: 4, max: 6 }, radius: { min: 3, max: 5 }, lobes: { min: 1, max: 3 } },
  },
  steelVeins: { count: { min: 3, max: 5 }, size: { min: 2, max: 3 } },
  ruins: {
    clusters: {
      inner: { min: 2, max: 3 },
      middle: { min: 1, max: 2 },
      outer: { min: 2, max: 3 },
    },
    piecesPerCluster: { min: 3, max: 5 },
    pieceSize: { min: 1, max: 2 },
    clusterRadius: 5,
    clusterSpacing: 16,
    pieceAttempts: 30,
    forestRadius: 10,
    forestTreeChance: 0.35,
    partsChance: 0.3,
    partsAmount: { min: 1, max: 2 },
    textile: { min: 20, max: 30 },
  },
  orbitalBeamNodes: {
    count: 2,
    size: { w: 2, h: 2 },
    edgeMargin: 12,
    hatchDistance: { min: 28, max: 36 },
    minOppositeAngleDeg: 150,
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
    // PR-R MAP-72 ③: impassable rock is a roof support (interpretation e).
    rockHill: { passable: false, harvest: { designation: 'mine', workTicks: 250, yield: { stone: 20 } }, roofSupport: true },
    steelVein: { passable: false, harvest: { designation: 'mine', workTicks: 300, yield: { steel: 20 } }, roofSupport: true },
    // Overhaul R0 MAP-93: ruin textile is pre-rolled per tile (map.ruinTextile) — no fixed textile yield any more.
    ruin: { passable: false, harvest: { designation: 'deconstruct', workTicks: 300, yield: { steel: 30 } } },
    // PR-AC MAP-82 (director 2026-12-15): a blueprint may cover trees / berry bushes — they are cleared automatically.
    tree: { passable: true, harvest: { designation: 'chop', workTicks: 150, yield: { wood: 25 } }, clearForBuild: true },
    berryBush: { passable: true, harvest: { designation: 'forage', workTicks: 100, yield: {} }, clearForBuild: true },
    orbitalBeamNode: { passable: true, harvest: null },
    shelterHatch: { passable: true, harvest: null },
    // PR-W3-0 bedrock: kept in the registry (impassable, never harvested) but no longer generated (overhaul R0 MAP-90).
    bedrock: { passable: false, harvest: null, roofSupport: true },
    // PR-W3-2A MAP-57: combat debris — walkable cover, never generated. Director 2026-12-09 (OQ-317): it stays after
    // the raid and colonists clear it by hand with a deconstruct designation — no refund (yield {}), work [T 100];
    // never worked while a raid is active (WLD-131). Overhaul R3 MAP-112 (SSOT Q9-4): clearForBuild — a blueprint over
    // debris auto-designates its deconstruct and construction waits until it is gone (MAP-82).
    debris: { passable: true, harvest: { designation: 'deconstruct', workTicks: 100, yield: {} }, clearForBuild: true },
  },
  rooms: {
    indoorRoofRatio: 0.75,
  },
};
