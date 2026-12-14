import { describe, expect, it } from 'vitest';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import { createRng } from '../rng';
import * as mapModule from './index';
import {
  blueprintKey,
  completeHarvest,
  computeRooms,
  createZone,
  designate,
  generateMap,
  getMapZone,
  getOrbitalBeamNodeFootprints,
  getRuinClusterTiles,
  isTilePassable,
  placeBlueprints,
  placeBuildingBlueprint,
  toIndex,
  toTilePos,
} from './index';
import { BUILDING_KIND_IDS, DESIGNATION_KINDS, MAP_OBJECT_IDS, MAP_ZONE_IDS, STRUCTURE_KINDS } from './types';
import type { CanyonMeta, MapApi, MapConfig, MapObjectId, MapState, MapZoneId } from './types';
import {
  ALL_DIRTY,
  STOCK,
  bboxOf,
  bcfg,
  blankRows,
  blockedObject,
  boxOf,
  centerIndex,
  chebyshev,
  chebyshevField,
  clustersOf,
  components,
  components4,
  discTiles,
  dist2,
  edgeDistance,
  footprintOf,
  hatchCenterIndex,
  inCanyonArea,
  inClearing,
  inCorridor,
  makeMap,
  manhattan,
  mcfg,
  nearMask,
  outerRockMask,
  outpostCenterOf,
  reach4,
  vegetationCandidate,
  zoneOf,
} from './testHelpers';

const SEEDS = [1, 2, 3, 7, 42, 99, 123, 2024, 31337, 65535];
const generated = SEEDS.map((seed) => ({ seed, map: generateMap(createRng(seed), mcfg).map }));

/** PR-W3-0: every generated map is a canyon map (MAP-19 F) — a legacy map fails the test that asks (RED until stage 2). */
const canyonOf = (map: MapState): CanyonMeta => {
  if (map.canyon === null) throw new Error(`expected a canyon map (MAP-19 F), got layout ${map.layout}`);
  return map.canyon;
};
const outerCache = new WeakMap<MapState, boolean[]>();
/** MAP-18 C outer rock of a generated map (cached per map). */
const outerOf = (map: MapState): boolean[] => {
  let mask = outerCache.get(map);
  if (mask === undefined) {
    mask = outerRockMask(map);
    outerCache.set(map, mask);
  }
  return mask;
};
/** Tile positions of the rows' character `ch` (hand-made maps). */
const tilesOf = (rows: readonly string[], ch: string): { x: number; y: number }[] =>
  rows.flatMap((row, y) => [...row].flatMap((c, x) => (c === ch ? [{ x, y }] : [])));

describe('map module surface', () => {
  it('implements the MapApi contract', () => {
    const api: MapApi = mapModule;
    expect(typeof api.generateMap).toBe('function');
    expect(typeof api.computeRooms).toBe('function');
    expect(typeof api.getMapZone).toBe('function');
    expect(typeof api.getRuinClusterTiles).toBe('function');
    expect(typeof api.getOrbitalBeamNodeFootprints).toBe('function');
    expect(typeof api.placeBuildingBlueprint).toBe('function');
    expect(typeof api.createZone).toBe('function');
  });
});

describe('config spec values', () => {
  it('[F] confirmed values (GDD Block 1)', () => {
    expect(mcfg.minPassageWidth).toBe(3);
    expect(mcfg.orbitalBeamNodes.count).toBe(3);
    expect(mcfg.rooms.indoorRoofRatio).toBe(0.75);
  });

  it('director decisions (PR-B 2026-12-01, PR-D 2026-12-02, sync 2026-12-05): 160x120 (4:3), ~20% rock floor, 3~5 pieces per ruin cluster, one band per orbital beam node, 2x2 nodes, edge margin 12', () => {
    expect([mcfg.width, mcfg.height]).toEqual([160, 120]);
    expect(mcfg.width * 3).toBe(mcfg.height * 4);
    expect(mcfg.orbitalBeamNodes.edgeMargin).toBe(12);
    expect(mcfg.rockFloor.targetRatio).toBe(0.2);
    expect(mcfg.ruins.piecesPerCluster).toEqual({ min: 3, max: 5 });
    expect(mcfg.orbitalBeamNodes.bands.length).toBe(mcfg.orbitalBeamNodes.count);
    // Setting change 2026-12-05 (upper design doc): 2x2 orbital beam nodes, passable, no harvest.
    expect(mcfg.orbitalBeamNodes.size).toEqual({ w: 2, h: 2 });
    expect(mcfg.objects.orbitalBeamNode).toEqual({ passable: true, harvest: null });
  });

  it('[T] initial values (Claude proposal, 2026-11-30 / 2026-12-01)', () => {
    expect(mcfg.rockFloor.tolerance).toBe(0.02);
    expect([mcfg.hatch.centerRadius, mcfg.hatch.clearRadius]).toEqual([4, 6]);
    expect(mcfg.zones).toEqual({ innerRadius: 25, middleRadius: 35 });
    expect(mcfg.orbitalBeamNodes.minSpacing).toBe(16);
    expect(mcfg.orbitalBeamNodes.bands).toEqual([
      { min: 16, max: 24 },
      { min: 28, max: 34 },
      // PR-W3-0 director adjustment (2026-12-07): far band 44~56 -> 40~50 (canyon map, hatch moved west).
      { min: 40, max: 50 },
    ]);
    expect(bcfg.structures.wall.cost).toEqual({ stone: 5 });
    expect(bcfg.structures.door.cost).toEqual({ wood: 10 });
    expect(bcfg.structures.floor.cost).toEqual({ stone: 2 });
    expect(bcfg.structures.roof.cost).toEqual({});
    expect(MOVEMENT_CONFIG.structureSpeed).toEqual({ floor: 1.1, door: 0.7 });
  });

  it('director PR-W3-0 (OQ-316, 2026-12-07 /grill-me + 1A review): bedrock band 7~20, slope 3, canyon centre jitter ±6, 2 protrusions (west rockHill / east bedrock), hatch x ratio 0.41, bedrock impassable without harvest', () => {
    expect(mcfg.bedrock.thickness).toEqual({ min: 7, max: 20 });
    expect(mcfg.slope.width).toBe(3);
    expect(mcfg.canyon.centerYJitter).toBe(6);
    expect(mcfg.canyon.protrusions.count).toBe(2);
    // 1B correction (director 1A review 2026-12-07): asymmetric 1+1 — west (base side) minable, east (outer side) indestructible.
    expect(mcfg.canyon.protrusions.objects).toEqual(['rockHill', 'bedrock']);
    expect(mcfg.hatch.centerXRatio).toBe(0.41);
    expect(Math.round(mcfg.hatch.centerXRatio * mcfg.width)).toBe(66);
    // PR-R MAP-72 ③: bedrock is also a roof support (still impassable, never designated, no HP).
    expect(mcfg.objects.bedrock).toEqual({ passable: false, harvest: null, roofSupport: true });
  });

  it('[T] PR-W3-0 initial values (director [T] canyon size + 1A interpretation, 2026-12-07)', () => {
    expect(mcfg.bedrock.cornerRadius).toBe(28);
    expect(mcfg.bedrock.noise).toEqual({ cellSize: 24, octaves: 3, lacunarity: 2, gain: 0.5 });
    expect(mcfg.bedrock.warp).toEqual({ cellSize: 32, octaves: 2, strength: 10 });
    expect(mcfg.slope.veins).toEqual({ count: 8, radius: 1 });
    expect(mcfg.canyon).toMatchObject({ width: 11, length: 38, wallThickness: 8, apron: 6 });
    expect(mcfg.canyon.protrusions).toMatchObject({ length: 5, depth: 3, margin: 6 });
  });

  it('MAP-18/19 PR-W3-0 structural preconditions of the config (rounded inner corners, corridor inside the grid, passage behind a protrusion, protrusion halves, impassable protrusion objects)', () => {
    const { width: W, height: H, bedrock, slope, canyon } = mcfg;
    expect(bedrock.thickness.min).toBeGreaterThanOrEqual(1);
    expect(bedrock.thickness.min).toBeLessThan(bedrock.thickness.max);
    // Corner rounding also rounds the inner edge of the band (MAP-18 A).
    expect(bedrock.cornerRadius).toBeGreaterThan(bedrock.thickness.max);
    for (const field of [bedrock.noise, bedrock.warp]) {
      expect(field.cellSize).toBeGreaterThan(0);
      expect(Number.isInteger(field.octaves) && field.octaves >= 1).toBe(true);
    }
    expect(bedrock.noise.lacunarity).toBeGreaterThanOrEqual(1);
    expect(bedrock.noise.gain).toBeGreaterThan(0);
    expect(bedrock.noise.gain).toBeLessThanOrEqual(1);
    expect(bedrock.warp.strength).toBeGreaterThanOrEqual(0);
    expect(slope.width).toBeGreaterThanOrEqual(1);
    expect(slope.veins.count).toBeGreaterThanOrEqual(1);
    expect(slope.veins.radius).toBeGreaterThanOrEqual(0);
    // Corridor + walls inside the grid for the extreme centre rows (MAP-19 A/B).
    expect(canyon.length).toBeLessThan(W);
    for (const yc of [Math.floor(H / 2) - canyon.centerYJitter, Math.floor(H / 2) + canyon.centerYJitter]) {
      const y0 = yc - Math.floor((canyon.width - 1) / 2);
      const y1 = y0 + canyon.width - 1;
      expect(y0 - canyon.wallThickness).toBeGreaterThanOrEqual(0);
      expect(y1 + canyon.wallThickness).toBeLessThanOrEqual(H - 1);
    }
    // MAP-19 C: the open width behind a protrusion keeps more than the minimum passage.
    const p = canyon.protrusions;
    expect(canyon.width - p.depth).toBeGreaterThan(mcfg.minPassageWidth);
    const x0 = W - canyon.length;
    const a = x0 + p.margin;
    const b = W - 1 - p.margin;
    const m = Math.floor((a + b) / 2);
    expect(m - a + 1).toBeGreaterThanOrEqual(p.length);
    expect(b - m).toBeGreaterThanOrEqual(p.length);
    expect(p.objects.length).toBe(p.count);
    for (const o of p.objects) expect(mcfg.objects[o].passable, o).toBe(false);
    // MAP-19 D: the outpost centre lies in the apron (inside C, west of the corridor).
    expect(Math.floor(canyon.apron / 2)).toBeGreaterThanOrEqual(1);
    expect(Math.floor(canyon.apron / 2)).toBeLessThanOrEqual(canyon.apron);
  });

  it('MAP-05 every possible hatch tile keeps its whole start clearing inside the always-plain area A (map.md §5: never outer rock, canyon area or wall slope)', () => {
    const { width: W, height: H, bedrock, slope, canyon } = mcfg;
    const inA = (x: number, y: number): boolean =>
      edgeDistance(W, H, x, y) >= bedrock.thickness.max + 2 * slope.width &&
      x < W - canyon.length - Math.max(canyon.apron, slope.width);
    const hcx = Math.round(mcfg.hatch.centerXRatio * W);
    const hcy = Math.floor(H / 2);
    const r = mcfg.hatch.centerRadius;
    const c = mcfg.hatch.clearRadius;
    const outside: string[] = [];
    for (let hy = hcy - r; hy <= hcy + r; hy++) {
      for (let hx = hcx - r; hx <= hcx + r; hx++) {
        for (let dy = -c; dy <= c; dy++) for (let dx = -c; dx <= c; dx++) if (!inA(hx + dx, hy + dy)) outside.push(`${hx},${hy}`);
      }
    }
    expect(outside).toEqual([]);
  });

  it('MAP-06/08/10/12/14 structural preconditions of the config', () => {
    const { innerRadius, middleRadius } = mcfg.zones;
    expect(innerRadius).toBeLessThan(middleRadius);
    // The whole start clearing lies in the inner zone.
    expect(2 * mcfg.hatch.clearRadius ** 2).toBeLessThan(innerRadius ** 2);
    for (const zone of MAP_ZONE_IDS) {
      const hill = mcfg.rockHills[zone];
      expect(hill.radius.min).toBeGreaterThanOrEqual(2); // cut corners need r >= 2 (MAP-06)
      expect(hill.radius.min).toBeLessThanOrEqual(hill.radius.max);
      expect(hill.lobes.min).toBeGreaterThanOrEqual(0);
      expect(hill.count.min).toBeLessThanOrEqual(hill.count.max);
      const veg = mcfg.vegetation[zone];
      expect(veg.treeChance + veg.berryChance).toBeLessThanOrEqual(1);
      expect(mcfg.ruins.forestTreeChance + veg.berryChance).toBeLessThanOrEqual(1);
    }
    // Orbital beam node bands: increasing, disjoint, outside the start clearing; a footprint of positive size.
    expect(2 * mcfg.hatch.clearRadius ** 2).toBeLessThan((mcfg.orbitalBeamNodes.bands[0]?.min ?? 0) ** 2);
    expect(mcfg.orbitalBeamNodes.size.w).toBeGreaterThanOrEqual(1);
    expect(mcfg.orbitalBeamNodes.size.h).toBeGreaterThanOrEqual(1);
    mcfg.orbitalBeamNodes.bands.forEach((band, k) => {
      expect(band.min).toBeLessThanOrEqual(band.max);
      const next = mcfg.orbitalBeamNodes.bands[k + 1];
      if (next) expect(band.max).toBeLessThan(next.min);
    });
    // Every tile next to a ruin piece lies inside its cluster's forest (MAP-12 forest test relies on it).
    expect(2 * (mcfg.ruins.clusterRadius + mcfg.ruins.pieceSize.max) ** 2).toBeLessThanOrEqual(mcfg.ruins.forestRadius ** 2);
  });

  it('MAP-10 every band keeps 2x2 anchor candidates inside the edge margin and the always-plain area A for every possible hatch tile (3 orbital beam nodes always fit)', () => {
    const { width, height, bedrock, slope, canyon } = mcfg;
    const m = mcfg.orbitalBeamNodes.edgeMargin;
    const { w, h } = mcfg.orbitalBeamNodes.size;
    // PR-W3-0 hatch reference (round(0.41W), H/2) — MAP-05.
    const cx = Math.round(mcfg.hatch.centerXRatio * width);
    const cy = Math.floor(height / 2);
    const r = mcfg.hatch.centerRadius;
    /** map.md §5 always-plain area A: never outer rock, canyon area C or canyon-wall slope on any seed. */
    const inA = (x: number, y: number): boolean =>
      edgeDistance(width, height, x, y) >= bedrock.thickness.max + 2 * slope.width &&
      x < width - canyon.length - Math.max(canyon.apron, slope.width);
    /** Some footprint tile of the anchor (x, y) lies in the start clearing of a hatch at (hx, hy). */
    const touchesClearing = (x: number, y: number, hx: number, hy: number): boolean => {
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          if (Math.max(Math.abs(x + dx - hx), Math.abs(y + dy - hy)) <= mcfg.hatch.clearRadius) return true;
        }
      }
      return false;
    };
    const footprintInA = (x: number, y: number): boolean => {
      for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) if (!inA(x + dx, y + dy)) return false;
      return true;
    };
    for (let hy = cy - r; hy <= cy + r; hy++) {
      for (let hx = cx - r; hx <= cx + r; hx++) {
        mcfg.orbitalBeamNodes.bands.forEach((band, k) => {
          let candidates = 0;
          // Anchors whose whole footprint keeps the margin: x in [m, W - 1 - m - (w - 1)], same for y.
          for (let y = m; y <= height - 1 - m - (h - 1); y++) {
            for (let x = m; x <= width - 1 - m - (w - 1); x++) {
              if (touchesClearing(x, y, hx, hy) || !footprintInA(x, y)) continue;
              const d2 = (x - hx) ** 2 + (y - hy) ** 2;
              if (d2 >= band.min ** 2 && d2 <= band.max ** 2) candidates++;
            }
          }
          // Far more candidate tiles than any object placement could cover.
          expect(candidates, `hatch (${hx}, ${hy}) band ${k}`).toBeGreaterThan(100);
        });
      }
    }
  });

  it('OQ-109 base speed = 2.5 tiles per real second at 1x = 0.25 tiles per tick', () => {
    expect(MOVEMENT_CONFIG.baseTilesPerTick * 10).toBeCloseTo(2.5, 12);
  });

  it('GDD §1: ruins give steel more efficiently than steel veins', () => {
    const ruin = mcfg.objects.ruin.harvest;
    const vein = mcfg.objects.steelVein.harvest;
    expect((ruin?.yield.steel ?? 0) / (ruin?.workTicks ?? 1)).toBeGreaterThan(
      (vein?.yield.steel ?? 0) / (vein?.workTicks ?? 1),
    );
  });

  it('MAP-03/20 registries cover every id with structural rules', () => {
    expect(Object.keys(mcfg.objects).sort()).toEqual([...MAP_OBJECT_IDS].sort());
    expect(Object.keys(bcfg.structures).sort()).toEqual([...STRUCTURE_KINDS].sort());
    for (const id of MAP_OBJECT_IDS) {
      const h = mcfg.objects[id].harvest;
      if (h) expect(DESIGNATION_KINDS).toContain(h.designation);
    }
    expect(bcfg.structures.wall).toMatchObject({ layer: 'building', passable: false, roomBoundary: true });
    expect(bcfg.structures.door).toMatchObject({ layer: 'building', passable: true, roomBoundary: true });
    expect(bcfg.structures.floor).toMatchObject({ layer: 'floor', roomBoundary: false });
    expect(bcfg.structures.roof).toMatchObject({ layer: 'roof', roomBoundary: false });
    expect(bcfg.structures.wire).toMatchObject({ layer: 'wire', passable: true, roomBoundary: false });
    expect(Object.keys(bcfg.buildings).sort()).toEqual([...BUILDING_KIND_IDS].sort());
  });

  it('MAP-50 building registry: integer footprints, wall-embedded devices are rotatable 1x1 impassable room boundaries', () => {
    for (const id of BUILDING_KIND_IDS) {
      const b = bcfg.buildings[id];
      expect(Number.isInteger(b.size.w) && b.size.w >= 1, id).toBe(true);
      expect(Number.isInteger(b.size.h) && b.size.h >= 1, id).toBe(true);
      expect(b.workTicks, id).toBeGreaterThan(0);
      expect(b.maxPerBase === null || (Number.isInteger(b.maxPerBase) && b.maxPerBase >= 1), id).toBe(true);
      if (b.wallEmbedded) {
        expect(b.size, id).toEqual({ w: 1, h: 1 });
        expect(b, id).toMatchObject({ rotatable: true, passable: false, roomBoundary: true });
      }
      // A non-square footprint must be rotatable (it has two orientations).
      if (b.size.w !== b.size.h) expect(b.rotatable, id).toBe(true);
    }
  });

  it('director W2-0 building list (2026-12-02): sizes, one power panel per base, wall-embedded cooler / vent', () => {
    const b = bcfg.buildings;
    const sizes = Object.fromEntries(BUILDING_KIND_IDS.map((id) => [id, [b[id].size.w, b[id].size.h]]));
    expect(sizes).toEqual({
      powerPanel: [1, 1],
      woodGenerator: [2, 2],
      solarPanel: [2, 2],
      battery: [1, 2],
      cooler: [1, 1],
      heater: [1, 1],
      vent: [1, 1],
      electricStove: [2, 1],
      researchBench: [2, 1],
      lamp: [1, 1],
      bed: [1, 2],
      table: [2, 2],
      // Shared large combat locker (ORD-36): PR-W3-2A 2x4 rotatable (director 2026-12-08 — was 2x2, 1x1).
      combatLocker: [2, 4],
      // PR-W3-2A MAP-58 alarm radar.
      alarmRadar: [1, 1],
    });
    expect(b.powerPanel.maxPerBase).toBe(1);
    for (const id of ['cooler', 'vent'] as const) {
      expect(b[id]).toMatchObject({ wallEmbedded: true, roomBoundary: true, rotatable: true, conductsPower: true });
    }
    expect(BUILDING_KIND_IDS.filter((id) => b[id].wallEmbedded)).toEqual(['cooler', 'vent']);
    // PR-W3-2A MAP-58: one alarm radar per base [T 1].
    expect(BUILDING_KIND_IDS.filter((id) => b[id].maxPerBase !== null)).toEqual(['powerPanel', 'alarmRadar']);
    expect(b.alarmRadar.maxPerBase).toBe(1);
  });

  it('GDD Block 1 power table / OQ-120 / OQ-125: power deltas, conduction, research unlocks', () => {
    const b = bcfg.buildings;
    const delta = Object.fromEntries(BUILDING_KIND_IDS.map((id) => [id, b[id].powerDelta]));
    expect(delta).toEqual({
      powerPanel: 0,
      woodGenerator: 10,
      solarPanel: 16,
      battery: 0,
      cooler: -3,
      heater: -3,
      vent: 0,
      electricStove: -3,
      researchBench: 0,
      lamp: -1,
      bed: 0,
      table: 0,
      combatLocker: 0,
      // PR-W3-2A MAP-58 [T -2 (-2~-3)] (OQ-307).
      alarmRadar: -2,
    });
    // OQ-120: walls, floors, doors, wires and powered buildings conduct; roofs and furniture do not.
    // PR-W3-2A MAP-56: the defence structures do not conduct. PR-S S2 MAP-75 (OQ-336 decision 9): every rampart / gate
    // tier conducts from the wooden tier on.
    expect(STRUCTURE_KINDS.filter((k) => bcfg.structures[k].conductsPower)).toEqual(['wall', 'door', 'floor', 'wire', 'rampartWood', 'rampartStone', 'rampartSteel', 'gateWood', 'gateStone', 'gateSteel']);
    expect(BUILDING_KIND_IDS.filter((id) => !b[id].conductsPower)).toEqual(['bed', 'table', 'combatLocker']);
    // PR-W3-1: the combat locker unlocks with basicCrafting (research.md RES-05 기초 제작 → 전투 사물함).
    expect(b.combatLocker.requiredResearch).toBe('basicCrafting');
    // PR-W3-2A MAP-58: the alarm radar unlocks with warningRadar (research.md RES-05 경보 레이더).
    expect(b.alarmRadar.requiredResearch).toBe('warningRadar');
    // Tier 0 (no research) per GDD: power panel, research bench, lamp, bed, table. Battery unlocks with solar (OQ-125).
    expect(BUILDING_KIND_IDS.filter((id) => b[id].requiredResearch === null)).toEqual([
      'powerPanel',
      'researchBench',
      'lamp',
      'bed',
      'table',
    ]);
    expect(b.battery.requiredResearch).toBe(b.solarPanel.requiredResearch);
    expect(b.cooler.requiredResearch).toBe(b.heater.requiredResearch);
    expect(b.vent.requiredResearch).toBe(b.heater.requiredResearch);
  });

  it('[T] PR-W3-0.5 (director 2026-12-07): the battery costs steel 30 + parts 3 (range 3~4, act-1 battery-spam brake)', () => {
    expect(bcfg.buildings.battery.cost).toEqual({ steel: 30, parts: 3 });
  });

  it('[T] W2-0 initial values (Claude proposal 2026-12-02): wire cost / work, building passability and rotation', () => {
    expect(bcfg.structures.wire).toMatchObject({ cost: { steel: 1 }, workTicks: 20, skillHurdle: 0 });
    const b = bcfg.buildings;
    expect(BUILDING_KIND_IDS.filter((id) => b[id].passable)).toEqual(['bed']);
    expect(BUILDING_KIND_IDS.filter((id) => b[id].rotatable)).toEqual([
      'battery',
      'cooler',
      'vent',
      'electricStove',
      'researchBench',
      'bed',
      // PR-W3-2A ORD-36: the 2x4 combat locker rotates (director 2026-12-08).
      'combatLocker',
    ]);
    expect(BUILDING_KIND_IDS.every((id) => b[id].skillHurdle === 0)).toBe(true);
  });
});

describe('MAP-01 grid & coordinates', () => {
  it('MAP-01 row-major index round trip and blueprint key format', () => {
    expect(toIndex(128, 3, 2)).toBe(259);
    expect(toTilePos(128, 259)).toEqual({ x: 3, y: 2 });
    expect(blueprintKey('building', 259)).toBe('building:259');
    expect(blueprintKey('roof', 0)).toBe('roof:0');
  });
});

describe('MAP-04 deterministic generation', () => {
  it('MAP-04 same seed -> deeply equal map and rng; different seeds differ', () => {
    const a = generateMap(createRng(5), mcfg);
    const b = generateMap(createRng(5), mcfg);
    expect(a).toEqual(b);
    expect(a.rng).not.toEqual(createRng(5));
    expect(generateMap(createRng(6), mcfg).map).not.toEqual(a.map);
  });

  it('MAP-04 initial bookkeeping and layer sizes', () => {
    for (const { map } of generated) {
      const n = map.width * map.height;
      expect(map.width).toBe(mcfg.width);
      expect(map.height).toBe(mcfg.height);
      // PR-W3-0: a new game is always the mountainEast canyon map (MAP-04 / MAP-19 F).
      expect(map.layout).toBe('mountainEast');
      expect(map.canyon).not.toBeNull();
      expect(map.terrain.length).toBe(n);
      expect(map.objects.length).toBe(n);
      expect(map.structures.building.every((s) => s === null)).toBe(true);
      expect(map.structures.floor.every((s) => s === null)).toBe(true);
      expect(map.structures.roof.every((s) => s === null)).toBe(true);
      expect(map.structures.wire.length).toBe(n);
      expect(map.structures.wire.every((s) => s === null)).toBe(true);
      expect(map.blueprints).toEqual({});
      expect(map.designations).toEqual({});
      expect(map.lastPlacement).toEqual([]);
      expect(map.dirtyFlags).toEqual(ALL_DIRTY);
      expect(map.buildingsById).toEqual({});
      expect(map.nextBuildingSeq).toBe(1);
      expect(map.zonesById).toEqual({});
      expect(map.nextZoneSeq).toBe(1);
      expect(map.buildingIdByTile).toBeInstanceOf(Int32Array);
      expect(map.buildingIdByTile.length).toBe(n);
      expect(map.buildingIdByTile.every((b) => b === -1)).toBe(true);
      expect(map.roomIdByTile).toBeInstanceOf(Int32Array);
      expect(map.roomIdByTile.length).toBe(n);
      expect(map.roomIdByTile.every((r) => r === -1)).toBe(true);
      expect(map.rooms).toEqual([]);
    }
  });

  it('MAP-04/42 the saved map fields are plain JSON (derived TypedArray caches excluded)', () => {
    const { map } = generated[0] as { map: MapState };
    const { roomIdByTile: _rooms, buildingIdByTile: _buildings, ...saved } = map;
    expect(JSON.parse(JSON.stringify(saved))).toEqual(saved);
  });

  it('MAP-04 does not mutate the input rng state', () => {
    const rng = Object.freeze(createRng(11));
    generateMap(rng, mcfg);
    expect(rng).toEqual(createRng(11));
  });
});

describe('MAP-18/19 canyon map (10 seeds, 160x120)', () => {
  const isBedrock = (map: MapState, i: number): boolean => map.objects[i] === 'bedrock';

  it('MAP-18 bedrock band: e < thickness.min is always bedrock and e >= thickness.max never (outside the canyon); one 4-connected mass; no enclosed plain holes west of the canyon; rock floor under it', () => {
    const { min, max } = mcfg.bedrock.thickness;
    const wt = mcfg.canyon.wallThickness;
    for (const { seed, map } of generated) {
      const c = canyonOf(map);
      const bad: string[] = [];
      for (let i = 0; i < map.width * map.height; i++) {
        const { x, y } = toTilePos(map.width, i);
        if (isBedrock(map, i) && map.terrain[i] !== 'rockFloor') bad.push(`terrain ${x},${y}`);
        // Corridor + walls are re-cut by MAP-19 (checked there).
        if (x >= c.x0 && y >= c.y0 - wt && y <= c.y1 + wt) continue;
        const e = edgeDistance(map.width, map.height, x, y);
        if (e < min && !isBedrock(map, i)) bad.push(`thin ${x},${y}`);
        if (e >= max && isBedrock(map, i)) bad.push(`thick ${x},${y}`);
      }
      expect(bad, `seed ${seed}`).toEqual([]);
      // Island removal + walls / protrusion attached: one 4-connected bedrock mass (touching every edge).
      expect(components4(map, (i) => isBedrock(map, i)).length, `seed ${seed}`).toBe(1);
      // Hole filling: every non-bedrock tile west of the corridor reaches the map centre through non-bedrock tiles.
      const open = reach4(map, [centerIndex(map)], (i) => !isBedrock(map, i));
      const holes: number[] = [];
      for (let i = 0; i < map.width * map.height; i++) {
        if (i % map.width < c.x0 && !isBedrock(map, i) && !open[i]) holes.push(i);
      }
      expect(holes, `seed ${seed}`).toEqual([]);
    }
  });

  it('MAP-18 slope: every tile outside C within Chebyshev slope.width of bedrock is rockHill / steelVein on rock floor; the outer rock is only bedrock / rockHill / steelVein on rock floor; slope veins only on slope tiles; no enclosed pocket', () => {
    const s = mcfg.slope;
    const slopeKinds: readonly (MapObjectId | null)[] = ['rockHill', 'steelVein'];
    const outerKinds: readonly (MapObjectId | null)[] = ['bedrock', 'rockHill', 'steelVein'];
    for (const { seed, map } of generated) {
      canyonOf(map);
      const outer = outerOf(map);
      const near = chebyshevField(map, (i) => isBedrock(map, i));
      const bad: string[] = [];
      let slopeVeins = 0;
      for (let i = 0; i < map.width * map.height; i++) {
        const o = map.objects[i] ?? null;
        const where = `${i % map.width},${Math.floor(i / map.width)} ${String(o)}`;
        if (!isBedrock(map, i) && !inCanyonArea(map, i) && (near[i] ?? 0) <= s.width) {
          if (!slopeKinds.includes(o) || map.terrain[i] !== 'rockFloor') bad.push(`slope ${where}`);
        }
        if (outer[i]) {
          if (!outerKinds.includes(o) || map.terrain[i] !== 'rockFloor') bad.push(`outer ${where}`);
          if (o === 'steelVein') {
            slopeVeins++;
            if ((near[i] ?? 0) > s.width || inCanyonArea(map, i)) bad.push(`vein ${where}`);
          }
        }
      }
      expect(bad, `seed ${seed}`).toEqual([]);
      // slope.veins.count patches of radius r, each centred on a slope tile (overlaps allowed).
      expect(slopeVeins, `seed ${seed}`).toBeGreaterThanOrEqual(1);
      expect(slopeVeins, `seed ${seed}`).toBeLessThanOrEqual(s.veins.count * (2 * s.veins.radius + 1) ** 2);
      // Pocket filling: every tile outside the outer rock reaches the map centre without crossing the outer rock.
      const open = reach4(map, [centerIndex(map)], (i) => !outer[i]);
      const pockets: number[] = [];
      for (let i = 0; i < map.width * map.height; i++) if (!outer[i] && !open[i]) pockets.push(i);
      expect(pockets, `seed ${seed}`).toEqual([]);
    }
  });

  it('MAP-03/18 bedrock is data-driven: impassable, no harvest (designate -> invalidTarget), blueprints / buildings -> naturalObject, zones -> impassable, a room boundary', () => {
    // PR-R MAP-72 ③: bedrock is also a roof support (still impassable, never designated, no HP).
    expect(mcfg.objects.bedrock).toEqual({ passable: false, harvest: null, roofSupport: true });
    //            0123456
    const rows = ['.......', // 0
      '.XXXXX.', //            1
      '.X...X.', //            2  bedrock ring around a 3x2 pocket
      '.X.H.X.', //            3
      '.XXXXX.', //            4
      '.......']; //           5
    const map = makeMap(rows);
    const rock = tilesOf(rows, 'X');
    const at = (p: { x: number; y: number }): number => toIndex(map.width, p.x, p.y);
    expect(rock.map((p) => map.terrain[at(p)])).toEqual(rock.map(() => 'rockFloor'));
    for (const p of rock) expect(isTilePassable(map, at(p), mcfg, bcfg)).toBe(false);
    for (const kind of DESIGNATION_KINDS) {
      const r = designate(map, kind, rock, mcfg);
      expect(r.added, kind).toEqual([]);
      expect(r.rejected.map((x) => x.reason), kind).toEqual(rock.map(() => 'invalidTarget'));
      expect(r.map.designations, kind).toEqual({});
    }
    for (const kind of STRUCTURE_KINDS.filter((k) => bcfg.structures[k].upgradeOf === undefined)) {
      const r = placeBlueprints(map, kind, rock, mcfg, bcfg);
      expect(r.placed, kind).toEqual([]);
      expect(r.rejected.map((x) => x.reason), kind).toEqual(rock.map(() => 'naturalObject'));
    }
    for (const p of rock) expect(placeBuildingBlueprint(map, 'lamp', p, 0, mcfg, bcfg).rejected).toBe('naturalObject');
    const zone = createZone(map, STOCK, rock, mcfg, bcfg);
    expect(zone.zoneId).toBeNull();
    expect(zone.rejected.map((x) => x.reason)).toEqual(rock.map(() => 'impassable'));
    // A natural room boundary: the ring encloses a 6-tile room (not roofed -> not indoor).
    const rooms = computeRooms(map, mcfg, bcfg);
    expect(rooms.rooms).toEqual([{ id: 0, tileCount: 6, roofedCount: 0, indoor: false }]);
    for (const p of rock) expect(rooms.roomIdByTile[at(p)]).toBe(-1);
  });

  it('MAP-19 canyon corridor: width x length on the east edge, centre y = H/2 ± jitter, bedrock walls, rock-floor bottom, open at x = W - 1', () => {
    const { width: w, length: L, centerYJitter: jitter, wallThickness: wt } = mcfg.canyon;
    const corridorKinds: readonly (MapObjectId | null)[] = [null, 'ruin', ...mcfg.canyon.protrusions.objects];
    const centres = new Set<number>();
    for (const { seed, map } of generated) {
      expect(map.layout).toBe('mountainEast');
      const c = canyonOf(map);
      expect(c.entry).toBe('east');
      expect([c.x0, c.x1]).toEqual([map.width - L, map.width - 1]);
      expect(c.y1 - c.y0 + 1).toBe(w);
      const yc = c.y0 + Math.floor((w - 1) / 2);
      expect(Math.abs(yc - Math.floor(map.height / 2))).toBeLessThanOrEqual(jitter);
      centres.add(yc);
      const bad: string[] = [];
      for (let x = c.x0; x <= c.x1; x++) {
        for (let y = c.y0 - wt; y <= c.y1 + wt; y++) {
          const i = toIndex(map.width, x, y);
          const o = map.objects[i] ?? null;
          if (map.terrain[i] !== 'rockFloor') bad.push(`terrain ${x},${y}`);
          if (y < c.y0 || y > c.y1) {
            if (o !== 'bedrock') bad.push(`wall ${x},${y} ${String(o)}`);
          } else if (!corridorKinds.includes(o)) {
            bad.push(`corridor ${x},${y} ${String(o)}`);
          }
        }
      }
      expect(bad, `seed ${seed}`).toEqual([]);
      for (const t of c.entranceTiles) expect(isTilePassable(map, t, mcfg, bcfg), `seed ${seed} entrance ${t}`).toBe(true);
    }
    // The centre row is drawn per seed (mapGen), not fixed.
    expect(centres.size).toBeGreaterThan(1);
  });

  it('MAP-19 two protrusions (1B: west rockHill / east bedrock) on opposite walls in the west / east halves; open width >= width - depth in every column; the west one belongs to the outer rock', () => {
    const p = mcfg.canyon.protrusions;
    const w = mcfg.canyon.width;
    for (const { seed, map } of generated) {
      const c = canyonOf(map);
      const outer = outerOf(map);
      const a = c.x0 + p.margin;
      const b = c.x1 - p.margin;
      const mid = Math.floor((a + b) / 2);
      const halves: readonly (readonly [number, number])[] = [
        [a, mid],
        [mid + 1, b],
      ];
      const isProtrusion = (i: number): boolean => inCorridor(map, i) && p.objects.includes(map.objects[i] as MapObjectId);
      const sides: string[] = [];
      halves.forEach(([lo, hi], k) => {
        const kind = p.objects[k];
        const tiles: number[] = [];
        for (let i = 0; i < map.width * map.height; i++) {
          const x = i % map.width;
          if (isProtrusion(i) && x >= lo && x <= hi && map.objects[i] === kind) tiles.push(i);
        }
        // One solid length x depth rectangle on rock floor, attached to exactly one wall.
        expect(tiles.length, `seed ${seed} protrusion ${k}`).toBe(p.length * p.depth);
        const box = bboxOf(tiles, map.width);
        expect([box.x1 - box.x0 + 1, box.y1 - box.y0 + 1], `seed ${seed} protrusion ${k}`).toEqual([p.length, p.depth]);
        const top = box.y0 === c.y0;
        const bottom = box.y1 === c.y1;
        expect(top !== bottom, `seed ${seed} protrusion ${k} attached to one wall`).toBe(true);
        sides.push(top ? 'top' : 'bottom');
        for (const t of tiles) expect(map.terrain[t]).toBe('rockFloor');
        // The west (base-side) protrusion is minable rock fused to the wall -> part of the outer rock (MAP-18 C).
        if (k === 0) for (const t of tiles) expect(outer[t], `seed ${seed} west protrusion`).toBe(true);
      });
      expect(sides[0], `seed ${seed} opposite walls`).not.toBe(sides[1]);
      // Nothing else in the corridor is a protrusion object, and every column keeps >= w - depth open rows.
      let total = 0;
      for (let x = c.x0; x <= c.x1; x++) {
        let blocked = 0;
        for (let y = c.y0; y <= c.y1; y++) if (isProtrusion(toIndex(map.width, x, y))) blocked++;
        total += blocked;
        expect(w - blocked, `seed ${seed} column ${x}`).toBeGreaterThanOrEqual(w - p.depth);
      }
      expect(total, `seed ${seed}`).toBe(p.count * p.length * p.depth);
    }
  });

  it('MAP-19/24/26 (1B) the west protrusion is mined like a rock hill and opens rock-floor canyon bottom; the east protrusion rejects every designation (invalidTarget)', () => {
    const p = mcfg.canyon.protrusions;
    const { map } = generated[0] as { map: MapState };
    const c = canyonOf(map);
    const mid = Math.floor((c.x0 + p.margin + c.x1 - p.margin) / 2);
    const corridorTiles = (pred: (i: number) => boolean): number[] => {
      const tiles: number[] = [];
      for (let i = 0; i < map.width * map.height; i++) if (inCorridor(map, i) && pred(i)) tiles.push(i);
      return tiles;
    };
    const west = corridorTiles((i) => i % map.width <= mid && map.objects[i] === p.objects[0]);
    const east = corridorTiles((i) => i % map.width > mid && map.objects[i] === p.objects[1]);
    expect(west.length).toBe(p.length * p.depth);
    expect(east.length).toBe(p.length * p.depth);
    const pos = (t: number): { x: number; y: number } => toTilePos(map.width, t);
    const mined = designate(map, 'mine', west.map(pos), mcfg);
    expect(mined.added).toEqual(west);
    const first = west[0] as number;
    const done = completeHarvest(mined.map, first, mcfg, bcfg);
    expect(done.yields).toEqual(mcfg.objects.rockHill.harvest?.yield);
    expect(done.map.objects[first]).toBeNull();
    expect(done.map.terrain[first]).toBe('rockFloor');
    expect(isTilePassable(done.map, first, mcfg, bcfg)).toBe(true);
    for (const kind of DESIGNATION_KINDS) {
      const r = designate(map, kind, east.map(pos), mcfg);
      expect(r.added, kind).toEqual([]);
      expect(r.rejected.map((x) => x.reason), kind).toEqual(east.map(() => 'invalidTarget'));
    }
  });

  it('MAP-19 outpost ruin cluster id 0 around the outpost centre (x0 - floor(apron/2), yc) (3~5 pieces, pre-rolled parts); no slope, hill, vein, zone ruin or orbital beam node inside C', () => {
    const r = mcfg.ruins;
    const corridorKinds: readonly (MapObjectId | null)[] = [null, 'ruin', ...mcfg.canyon.protrusions.objects];
    const apronKinds: readonly (MapObjectId | null)[] = [null, 'tree', 'berryBush', 'ruin'];
    let outpostParts = 0;
    for (const { seed, map } of generated) {
      const c = canyonOf(map);
      const centre = outpostCenterOf(map);
      // 1B correction: the placement centre is 3 tiles into the apron; the meta keeps mouthTile = (x0, yc).
      expect(centre.x).toBe(c.x0 - Math.floor(mcfg.canyon.apron / 2));
      expect(inCanyonArea(map, toIndex(map.width, centre.x, centre.y))).toBe(true);
      const tiles = clustersOf(map).get(0) ?? [];
      const pieces = components(map, (i) => map.ruinClusterByTile[String(i)] === 0);
      expect(pieces.length, `seed ${seed} outpost pieces`).toBeGreaterThanOrEqual(r.piecesPerCluster.min);
      expect(pieces.length, `seed ${seed} outpost pieces`).toBeLessThanOrEqual(r.piecesPerCluster.max);
      for (const t of tiles) {
        const { x, y } = toTilePos(map.width, t);
        expect(x - centre.x, `seed ${seed}`).toBeGreaterThanOrEqual(-r.clusterRadius);
        expect(x - centre.x, `seed ${seed}`).toBeLessThanOrEqual(r.clusterRadius + r.pieceSize.max - 1);
        expect(y - centre.y, `seed ${seed}`).toBeGreaterThanOrEqual(-r.clusterRadius);
        expect(y - centre.y, `seed ${seed}`).toBeLessThanOrEqual(r.clusterRadius + r.pieceSize.max - 1);
        // The outpost does not change the terrain: canyon bottom inside the corridor, apron soil outside.
        expect(map.terrain[t], `seed ${seed}`).toBe(x >= c.x0 ? 'rockFloor' : 'soil');
        if (map.ruinParts[String(t)] !== undefined) outpostParts++;
      }
      const bad: string[] = [];
      for (let i = 0; i < map.width * map.height; i++) {
        if (!inCanyonArea(map, i)) continue;
        const o = map.objects[i] ?? null;
        const kinds = inCorridor(map, i) ? corridorKinds : apronKinds;
        if (!kinds.includes(o)) bad.push(`${i % map.width},${Math.floor(i / map.width)} ${String(o)}`);
        if (o === 'ruin' && map.ruinClusterByTile[String(i)] !== 0) bad.push(`zone ruin ${i}`);
      }
      expect(bad, `seed ${seed}`).toEqual([]);
    }
    expect(outpostParts).toBeGreaterThan(0);
  });

  it('MAP-19 canyon meta: entry east, corridor bounds, mouthTile, entranceTiles = the corridor tiles of column W - 1 (plain JSON)', () => {
    for (const { map } of generated) {
      const c = canyonOf(map);
      const yc = c.y0 + Math.floor((mcfg.canyon.width - 1) / 2);
      expect(c.mouthTile).toBe(toIndex(map.width, c.x0, yc));
      const rows = Array.from({ length: c.y1 - c.y0 + 1 }, (_, k) => c.y0 + k);
      expect(c.entranceTiles).toEqual(rows.map((y) => toIndex(map.width, map.width - 1, y)));
      expect(JSON.parse(JSON.stringify(c))).toEqual(c);
    }
  });
});

describe('MAP-05~15 generation invariants (10 seeds, 160x120)', () => {
  it('MAP-05 exactly one shelter hatch near (round(0.41W), H/2) and an object-free start clearing outside the outer rock and the canyon area', () => {
    for (const { map } of generated) {
      const hatches = map.objects.flatMap((o, i) => (o === 'shelterHatch' ? [i] : []));
      expect(hatches).toEqual([map.hatchIndex]);
      // PR-W3-0 hatch reference (66, 60) on 160x120 — west of the map centre, away from the east canyon.
      expect(chebyshev(map.hatchIndex, hatchCenterIndex(map), map.width)).toBeLessThanOrEqual(mcfg.hatch.centerRadius);
      const outer = outerOf(map);
      map.objects.forEach((o, i) => {
        if (!inClearing(map, i)) return;
        if (i !== map.hatchIndex) expect(o).toBeNull();
        expect(outer[i]).toBe(false);
        expect(inCanyonArea(map, i)).toBe(false);
      });
    }
  });

  it('MAP-06/14 rock hills (outside the outer rock): organic cut-corner blobs on rock floor, zone-bound, outside C, per-zone counts and sizes', () => {
    for (const { map } of generated) {
      const outer = outerOf(map);
      // Slope rockHill (MAP-18 B) and the west protrusion (MAP-19 C) are outer rock, not MAP-06 hills.
      const hills = components(map, (i) => map.objects[i] === 'rockHill' && !outer[i]);
      const perZone: Record<MapZoneId, number> = { inner: 0, middle: 0, outer: 0 };
      for (const hill of hills) {
        for (const t of hill) {
          expect(map.terrain[t]).toBe('rockFloor');
          expect(inCanyonArea(map, t)).toBe(false);
        }
        // Zone of a hill = zone of its tile closest to the hatch.
        const zone = zoneOf(map, hill.reduce((best, t) => (dist2(t, map.hatchIndex, map.width) < dist2(best, map.hatchIndex, map.width) ? t : best)));
        perZone[zone]++;
        // Inner outcrops never leave the inner zone (middle / outer hills never enter inner / middle by the zone rule).
        if (zone === 'inner') for (const t of hill) expect(zoneOf(map, t)).toBe('inner');
        const spec = mcfg.rockHills[zone];
        expect(hill.length).toBeGreaterThanOrEqual(discTiles(spec.radius.min));
        const box = bboxOf(hill, map.width);
        expect(box.x1 - box.x0 + 1).toBeLessThanOrEqual(4 * spec.radius.max - 1);
        expect(box.y1 - box.y0 + 1).toBeLessThanOrEqual(4 * spec.radius.max - 1);
        // Cut corners: no bounding-box corner tile belongs to the hill (never a solid rectangle).
        const set = new Set(hill);
        for (const [x, y] of [
          [box.x0, box.y0],
          [box.x1, box.y0],
          [box.x0, box.y1],
          [box.x1, box.y1],
        ] as const) {
          expect(set.has(y * map.width + x)).toBe(false);
        }
      }
      for (const zone of MAP_ZONE_IDS) {
        expect(perZone[zone]).toBeGreaterThanOrEqual(mcfg.rockHills[zone].count.min);
        expect(perZone[zone]).toBeLessThanOrEqual(mcfg.rockHills[zone].count.max);
      }
    }
  });

  it('MAP-07 steel veins (outside the outer rock) are solid rectangles on rock floor outside the inner zone and C, count within range', () => {
    for (const { map } of generated) {
      const outer = outerOf(map);
      const veins = components(map, (i) => map.objects[i] === 'steelVein' && !outer[i]);
      expect(veins.length).toBeGreaterThanOrEqual(mcfg.steelVeins.count.min);
      expect(veins.length).toBeLessThanOrEqual(mcfg.steelVeins.count.max);
      for (const vein of veins) {
        const box = boxOf(vein, map.width);
        expect(box.filled).toBe(true);
        for (const side of [box.w, box.h]) {
          expect(side).toBeGreaterThanOrEqual(mcfg.steelVeins.size.min);
          expect(side).toBeLessThanOrEqual(mcfg.steelVeins.size.max);
        }
        for (const t of vein) {
          expect(map.terrain[t]).toBe('rockFloor');
          expect(zoneOf(map, t)).not.toBe('inner');
          expect(inCanyonArea(map, t)).toBe(false);
        }
      }
    }
  });

  it('MAP-08 ruins form clusters of 3~5 loose rectangular pieces (outpost id 0, zone clusters from 1, outside C); ruinClusterByTile covers exactly the ruin tiles', () => {
    const r = mcfg.ruins;
    const totalMin = MAP_ZONE_IDS.reduce((s, z) => s + r.clusters[z].min, 0);
    const totalMax = MAP_ZONE_IDS.reduce((s, z) => s + r.clusters[z].max, 0);
    for (const { map } of generated) {
      const ruinTiles = map.objects.flatMap((o, i) => (o === 'ruin' ? [i] : []));
      expect(Object.keys(map.ruinClusterByTile).map(Number).sort((a, b) => a - b)).toEqual(ruinTiles);
      const clusters = clustersOf(map);
      const ids = [...clusters.keys()].sort((a, b) => a - b);
      expect(ids).toEqual(ids.map((_, k) => k));
      // PR-W3-0: id 0 = canyon outpost (MAP-19 D), zone clusters 1, 2, ... (MAP-08 4).
      expect(ids.length).toBeGreaterThanOrEqual(totalMin + 1);
      expect(ids.length).toBeLessThanOrEqual(totalMax + 1);
      for (const [id, tiles] of clusters) {
        if (id !== 0) for (const t of tiles) expect(inCanyonArea(map, t), `zone cluster ${id}`).toBe(false);
        const pieces = components(map, (i) => map.ruinClusterByTile[String(i)] === id);
        expect(pieces.length).toBeGreaterThanOrEqual(r.piecesPerCluster.min);
        expect(pieces.length).toBeLessThanOrEqual(r.piecesPerCluster.max);
        for (const piece of pieces) {
          const box = boxOf(piece, map.width);
          expect(box.filled).toBe(true);
          for (const side of [box.w, box.h]) {
            expect(side).toBeGreaterThanOrEqual(r.pieceSize.min);
            expect(side).toBeLessThanOrEqual(r.pieceSize.max);
          }
        }
        const box = bboxOf(tiles, map.width);
        expect(box.x1 - box.x0 + 1).toBeLessThanOrEqual(2 * r.clusterRadius + r.pieceSize.max);
        expect(box.y1 - box.y0 + 1).toBeLessThanOrEqual(2 * r.clusterRadius + r.pieceSize.max);
      }
      // A connected ruin piece never mixes two clusters.
      for (const piece of components(map, (i) => map.objects[i] === 'ruin')) {
        expect(new Set(piece.map((t) => map.ruinClusterByTile[String(t)])).size).toBe(1);
      }
    }
  });

  it('MAP-08 clusters (outpost included) keep their spacing and ruins are denser in the inner zone (per playable tile)', () => {
    const r = mcfg.ruins;
    const minGap = r.clusterSpacing - 2 * (r.clusterRadius + r.pieceSize.max - 1);
    const ruinCount: Record<MapZoneId, number> = { inner: 0, middle: 0, outer: 0 };
    const area: Record<MapZoneId, number> = { inner: 0, middle: 0, outer: 0 };
    for (const { map } of generated) {
      const clusters = [...clustersOf(map).values()];
      for (let a = 0; a < clusters.length; a++) {
        for (let b = a + 1; b < clusters.length; b++) {
          let min = Number.POSITIVE_INFINITY;
          for (const ta of clusters[a] ?? []) for (const tb of clusters[b] ?? []) min = Math.min(min, chebyshev(ta, tb, map.width));
          expect(min).toBeGreaterThanOrEqual(minGap);
        }
      }
      const outer = outerOf(map);
      map.objects.forEach((o, i) => {
        if (outer[i]) return;
        const zone = zoneOf(map, i);
        area[zone]++;
        if (o === 'ruin') ruinCount[zone]++;
      });
    }
    expect(ruinCount.inner / area.inner).toBeGreaterThan(ruinCount.outer / area.outer);
  });

  it('MAP-08 pre-rolled parts only on ruin tiles', () => {
    let anyParts = false;
    for (const { map } of generated) {
      for (const [key, parts] of Object.entries(map.ruinParts)) {
        anyParts = true;
        expect(map.objects[Number(key)]).toBe('ruin');
        expect(parts).toBeGreaterThanOrEqual(mcfg.ruins.partsAmount.min);
        expect(parts).toBeLessThanOrEqual(mcfg.ruins.partsAmount.max);
      }
    }
    expect(anyParts).toBe(true);
  });

  it('MAP-09 passages between impassable natural features are at least 3 tiles wide (the outer rock is one feature); 3-tile edge margin for interior features', () => {
    const gap = mcfg.minPassageWidth;
    for (const { map } of generated) {
      const label = new Array<number>(map.width * map.height).fill(-1);
      const comps = components(map, (i) => blockedObject(map, i));
      comps.forEach((comp, k) => comp.forEach((t) => (label[t] = k)));
      expect(comps.length).toBeGreaterThan(0);
      // PR-W3-0: the whole outer rock (bedrock band, walls, protrusions, slope) is exactly one 8-connected feature.
      expect(comps.filter((comp) => comp.some((t) => map.objects[t] === 'bedrock')).length).toBe(1);
      const outer = outerOf(map);
      const violations: string[] = [];
      for (const comp of comps) {
        for (const t of comp) {
          const x = t % map.width;
          const y = (t - x) / map.width;
          if (!outer[t] && (x < gap || y < gap || x > map.width - 1 - gap || y > map.height - 1 - gap)) violations.push(`edge ${x},${y}`);
          for (let yy = Math.max(0, y - gap); yy <= Math.min(map.height - 1, y + gap); yy++) {
            for (let xx = Math.max(0, x - gap); xx <= Math.min(map.width - 1, x + gap); xx++) {
              const u = yy * map.width + xx;
              if (label[u] !== -1 && label[u] !== label[t]) violations.push(`gap ${x},${y} - ${xx},${yy}`);
            }
          }
        }
      }
      expect(violations).toEqual([]);
    }
  });

  it('MAP-10 exactly 3 orbital beam nodes: 2x2 footprints anchored in near / mid / far bands, spaced apart, inside the edge margin, outside the start clearing and C, on soil', () => {
    const nodes = mcfg.orbitalBeamNodes;
    const m = nodes.edgeMargin;
    for (const { map } of generated) {
      expect(map.orbitalBeamNodeAnchors.length).toBe(nodes.count);
      const covered = new Set<number>();
      map.orbitalBeamNodeAnchors.forEach((a, k) => {
        const band = nodes.bands[k] ?? { min: 0, max: -1 };
        // Band distance is measured from the anchor tile.
        const d2 = dist2(a, map.hatchIndex, map.width);
        expect(d2).toBeGreaterThanOrEqual(band.min ** 2);
        expect(d2).toBeLessThanOrEqual(band.max ** 2);
        for (const t of footprintOf(map, a)) {
          expect(covered.has(t), `footprints overlap at ${t}`).toBe(false);
          covered.add(t);
          expect(map.objects[t]).toBe('orbitalBeamNode');
          expect(map.terrain[t]).toBe('soil');
          expect(inClearing(map, t)).toBe(false);
          expect(inCanyonArea(map, t)).toBe(false);
          // PR-D edge margin on every footprint tile.
          const { x, y } = toTilePos(map.width, t);
          expect(Math.min(x, y, map.width - 1 - x, map.height - 1 - y)).toBeGreaterThanOrEqual(m);
        }
      });
      // Exactly the footprint tiles hold the node (4 per node, never fewer: no 1x1 node on a generated map).
      const nodeTiles = map.objects.flatMap((o, i) => (o === 'orbitalBeamNode' ? [i] : []));
      expect(nodeTiles.length).toBe(nodes.count * nodes.size.w * nodes.size.h);
      expect(new Set(nodeTiles)).toEqual(covered);
      for (let a = 0; a < map.orbitalBeamNodeAnchors.length; a++) {
        for (let b = a + 1; b < map.orbitalBeamNodeAnchors.length; b++) {
          expect(
            manhattan(map.orbitalBeamNodeAnchors[a] ?? 0, map.orbitalBeamNodeAnchors[b] ?? 0, map.width),
          ).toBeGreaterThanOrEqual(nodes.minSpacing);
        }
      }
    }
  });

  it('MAP-10 fallbacks keep the edge margin, the 2x2 footprint and C: row-major first valid anchor, then the same without the spacing rule', () => {
    const nodes = mcfg.orbitalBeamNodes;
    const m = nodes.edgeMargin;
    const inMargin = (map: MapState, i: number): boolean => {
      const { x, y } = toTilePos(map.width, i);
      return x >= m && y >= m && x <= map.width - 1 - m && y <= map.height - 1 - m;
    };
    /** Generated before the nodes (MAP-04 ② ~ ⑨) = every object except vegetation (⑫) and the nodes themselves. */
    const placedBeforeNodes = (map: MapState, t: number): boolean => {
      const o = map.objects[t] ?? null;
      return o !== null && o !== 'tree' && o !== 'berryBush' && o !== 'orbitalBeamNode';
    };
    /**
     * Row-major first anchor of band k (objects at node time = bedrock band, walls, protrusions, slope, hatch + earlier
     * node footprints: no attempts place the outpost / hills / veins / zone ruins). Every footprint tile: inside the grid
     * and the margin, outside the clearing and C, no earlier object, not an earlier node tile; the anchor in the band;
     * anchors spaced (when `spacing`).
     */
    const expectedFallback = (map: MapState, k: number, spacing: boolean): number => {
      const band = nodes.bands[k] ?? { min: 0, max: -1 };
      const earlier = map.orbitalBeamNodeAnchors.slice(0, k);
      const taken = new Set(earlier.flatMap((a) => footprintOf(map, a)));
      for (let i = 0; i < map.width * map.height; i++) {
        const { x, y } = toTilePos(map.width, i);
        if (x + nodes.size.w > map.width || y + nodes.size.h > map.height) continue;
        const fp = footprintOf(map, i);
        if (
          fp.some(
            (t) => placedBeforeNodes(map, t) || taken.has(t) || inClearing(map, t) || !inMargin(map, t) || inCanyonArea(map, t),
          )
        ) {
          continue;
        }
        const d2 = dist2(i, map.hatchIndex, map.width);
        if (d2 < band.min ** 2 || d2 > band.max ** 2) continue;
        if (spacing && earlier.some((a) => manhattan(a, i, map.width) < nodes.minSpacing)) continue;
        return i;
      }
      return -1;
    };
    const expectWhole2x2 = (map: MapState, a: number): void => {
      for (const t of footprintOf(map, a)) {
        expect(map.objects[t]).toBe('orbitalBeamNode');
        expect(inMargin(map, t)).toBe(true);
      }
    };

    // No random attempts at all -> every node comes from the first (spacing-checked) fallback.
    const noAttempts: MapConfig = { ...mcfg, maxPlacementAttempts: 0 };
    const a = generateMap(createRng(3), noAttempts).map;
    canyonOf(a);
    expect(a.orbitalBeamNodeAnchors).toHaveLength(nodes.count);
    a.orbitalBeamNodeAnchors.forEach((anchor, k) => {
      expect(anchor).toBe(expectedFallback(a, k, true));
      expectWhole2x2(a, anchor);
    });

    // Spacing impossible -> nodes after the first come from the second fallback (spacing dropped, margin and 2x2 kept).
    const noSpacing: MapConfig = { ...noAttempts, orbitalBeamNodes: { ...nodes, minSpacing: 10_000 } };
    const b = generateMap(createRng(3), noSpacing).map;
    expect(b.orbitalBeamNodeAnchors).toHaveLength(nodes.count);
    b.orbitalBeamNodeAnchors.forEach((anchor, k) => {
      expect(anchor).toBe(expectedFallback(b, k, k === 0));
      expectWhole2x2(b, anchor);
    });
    // The second fallback still never overlaps an earlier footprint.
    expect(b.objects.filter((o) => o === 'orbitalBeamNode').length).toBe(nodes.count * nodes.size.w * nodes.size.h);
  });

  it('MAP-03/21/53 every footprint tile of a generated node is passable, has no harvest and rejects blueprints and buildings (naturalObject)', () => {
    for (const { map } of generated.slice(0, 3)) {
      for (const anchor of map.orbitalBeamNodeAnchors) {
        const tiles = footprintOf(map, anchor);
        const positions = tiles.map((t) => toTilePos(map.width, t));
        for (const t of tiles) expect(isTilePassable(map, t, mcfg, bcfg)).toBe(true);
        for (const kind of STRUCTURE_KINDS.filter((k) => bcfg.structures[k].upgradeOf === undefined)) {
          const r = placeBlueprints(map, kind, positions, mcfg, bcfg);
          expect(r.placed, kind).toEqual([]);
          expect(r.rejected.map((x) => x.reason), kind).toEqual(positions.map(() => 'naturalObject'));
        }
        for (const p of positions) {
          expect(placeBuildingBlueprint(map, 'powerPanel', p, 0, mcfg, bcfg).rejected).toBe('naturalObject');
        }
        for (const kind of DESIGNATION_KINDS) {
          const r = designate(map, kind, positions, mcfg);
          expect(r.added, kind).toEqual([]);
        }
      }
    }
  });

  it('MAP-11 rock floor ~20% of the playable plain P (outer rock excluded): every rock-floor patch touches a hill, vein or bedrock; clearing, zone ruins, orbital beam nodes (all footprint tiles), hatch stay soil', () => {
    for (const { seed, map } of generated) {
      canyonOf(map);
      const outer = outerOf(map);
      let plain = 0;
      let rock = 0;
      map.terrain.forEach((terrain, i) => {
        if (outer[i]) return;
        plain++;
        if (terrain === 'rockFloor') rock++;
      });
      expect(Math.abs(rock / plain - mcfg.rockFloor.targetRatio), `seed ${seed}`).toBeLessThanOrEqual(mcfg.rockFloor.tolerance);
      for (const patch of components4(map, (i) => map.terrain[i] === 'rockFloor')) {
        expect(patch.some((t) => map.objects[t] === 'rockHill' || map.objects[t] === 'steelVein' || map.objects[t] === 'bedrock')).toBe(true);
      }
      map.terrain.forEach((terrain, i) => {
        const o = map.objects[i];
        // The outpost (cluster 0) keeps the terrain under it (canyon bottom rock floor) — MAP-19 D.
        const zoneRuin = o === 'ruin' && map.ruinClusterByTile[String(i)] !== 0;
        if (inClearing(map, i) || zoneRuin || o === 'orbitalBeamNode' || o === 'shelterHatch') expect(terrain).toBe('soil');
      });
    }
  });

  it('MAP-12 vegetation only on soil outside the clearing; berry density per zone follows config', () => {
    const candidates: Record<MapZoneId, number> = { inner: 0, middle: 0, outer: 0 };
    const berries: Record<MapZoneId, number> = { inner: 0, middle: 0, outer: 0 };
    for (const { map } of generated) {
      let trees = 0;
      map.objects.forEach((o, i) => {
        if (o === 'tree' || o === 'berryBush') {
          expect(map.terrain[i]).toBe('soil');
          expect(inClearing(map, i)).toBe(false);
        }
        if (o === 'tree') trees++;
        if (vegetationCandidate(map, i)) {
          candidates[zoneOf(map, i)]++;
          if (o === 'berryBush') berries[zoneOf(map, i)]++;
        }
      });
      expect(trees).toBeGreaterThan(0);
    }
    for (const zone of MAP_ZONE_IDS) {
      expect(Math.abs(berries[zone] / candidates[zone] - mcfg.vegetation[zone].berryChance)).toBeLessThanOrEqual(0.01);
    }
  });

  it('MAP-12 ruin forests: trees next to ruins follow forestTreeChance; outer zone far from ruins follows its treeChance', () => {
    const r = mcfg.ruins;
    const farFromForest = r.clusterRadius + r.pieceSize.max - 1 + r.forestRadius;
    let nearCandidates = 0;
    let nearTrees = 0;
    let farCandidates = 0;
    let farTrees = 0;
    for (const { map } of generated) {
      const isRuin = (i: number): boolean => map.objects[i] === 'ruin';
      const near = nearMask(map, isRuin, 1);
      const forestReach = nearMask(map, isRuin, farFromForest);
      map.objects.forEach((o, i) => {
        if (!vegetationCandidate(map, i)) return;
        if (near[i]) {
          nearCandidates++;
          if (o === 'tree') nearTrees++;
        } else if (!forestReach[i] && zoneOf(map, i) === 'outer') {
          farCandidates++;
          if (o === 'tree') farTrees++;
        }
      });
    }
    expect(nearCandidates).toBeGreaterThan(0);
    expect(Math.abs(nearTrees / nearCandidates - r.forestTreeChance)).toBeLessThanOrEqual(0.05);
    expect(farCandidates).toBeGreaterThan(0);
    expect(Math.abs(farTrees / farCandidates - mcfg.vegetation.outer.treeChance)).toBeLessThanOrEqual(0.02);
  });

  it('MAP-13 all passable tiles form one 4-connected region reached from the canyon entrance; the only passable edge tiles are the entrance tiles', () => {
    for (const { map } of generated) {
      const n = map.width * map.height;
      const c = canyonOf(map);
      const passable = (i: number): boolean => isTilePassable(map, i, mcfg, bcfg);
      const edge: number[] = [];
      for (let i = 0; i < n; i++) {
        const { x, y } = toTilePos(map.width, i);
        if ((x === 0 || y === 0 || x === map.width - 1 || y === map.height - 1) && passable(i)) edge.push(i);
      }
      expect(edge).toEqual([...c.entranceTiles]);
      const seen = new Array<boolean>(n).fill(false);
      const queue = [...c.entranceTiles];
      for (const t of queue) seen[t] = true;
      for (let head = 0; head < queue.length; head++) {
        const t = queue[head] as number;
        const x = t % map.width;
        const y = (t - x) / map.width;
        const nbrs = [
          y > 0 ? t - map.width : -1,
          x > 0 ? t - 1 : -1,
          x < map.width - 1 ? t + 1 : -1,
          y < map.height - 1 ? t + map.width : -1,
        ];
        for (const j of nbrs) {
          if (j >= 0 && !seen[j] && passable(j)) {
            seen[j] = true;
            queue.push(j);
          }
        }
      }
      let total = 0;
      for (let i = 0; i < n; i++) if (passable(i)) total++;
      expect(queue.length).toBe(total);
      expect(seen[map.hatchIndex]).toBe(true);
    }
  });

  it('MAP-14 getMapZone matches the squared-distance rule on generated maps', () => {
    for (const { map } of generated.slice(0, 3)) {
      for (let i = 0; i < map.width * map.height; i += 7) expect(getMapZone(map, i, mcfg)).toBe(zoneOf(map, i));
    }
  });

  it('MAP-14 zone boundaries are inclusive on the inner side (d = radius belongs to the inner zone)', () => {
    const { innerRadius: r1, middleRadius: r2 } = mcfg.zones;
    const rows = blankRows(r2 + 2, 2).map((row, y) => (y === 0 ? 'H' + row.slice(1) : row));
    const m = makeMap(rows);
    expect(getMapZone(m, toIndex(m.width, 0, 0), mcfg)).toBe('inner');
    expect(getMapZone(m, toIndex(m.width, r1, 0), mcfg)).toBe('inner');
    expect(getMapZone(m, toIndex(m.width, r1, 1), mcfg)).toBe('middle');
    expect(getMapZone(m, toIndex(m.width, r2, 0), mcfg)).toBe('middle');
    expect(getMapZone(m, toIndex(m.width, r2, 1), mcfg)).toBe('outer');
  });

  it('MAP-15 getRuinClusterTiles returns the whole cluster (ascending) from any of its tiles, [] elsewhere', () => {
    for (const { map } of generated) {
      for (const tiles of clustersOf(map).values()) {
        for (const t of tiles) expect(getRuinClusterTiles(map, t)).toEqual(tiles);
      }
      expect(getRuinClusterTiles(map, map.hatchIndex)).toEqual([]);
      expect(getRuinClusterTiles(map, -1)).toEqual([]);
      expect(getRuinClusterTiles(map, map.width * map.height)).toEqual([]);
    }
  });

  it('MAP-15/26 a deconstructed ruin leaves its cluster; the rest keeps the id', () => {
    const map = (generated[0] as { map: MapState }).map;
    const tiles = clustersOf(map).get(0) ?? [];
    expect(tiles.length).toBeGreaterThan(1);
    const first = tiles[0] as number;
    const designated = designate(map, 'deconstruct', [toTilePos(map.width, first)], mcfg).map;
    const done = completeHarvest(designated, first, mcfg, bcfg).map;
    expect(done.ruinClusterByTile[String(first)]).toBeUndefined();
    expect(getRuinClusterTiles(done, first)).toEqual([]);
    expect(getRuinClusterTiles(done, tiles[1] as number)).toEqual(tiles.slice(1));
    expect(map.ruinClusterByTile[String(first)]).toBe(0);
  });
});

describe('MAP-16 orbital beam node footprints', () => {
  const size = mcfg.orbitalBeamNodes.size;

  it('MAP-16 generated maps: one config-size footprint per anchor, in anchor order', () => {
    for (const { map } of generated) {
      expect(getOrbitalBeamNodeFootprints(map, mcfg)).toEqual(
        map.orbitalBeamNodeAnchors.map((anchor) => ({ anchor, w: size.w, h: size.h })),
      );
    }
  });

  it('MAP-16 a legacy single node tile (WLD-88) or a footprint leaving the grid is reported 1x1; the input is not mutated', () => {
    //               0123456
    const rows = ['OO.....', // 0  2x2 node anchored at (0, 0)
      'OO.O...', //                 1  lone legacy node at (3, 1)
      '.....OO', //                 2  'OO' at the right edge: only 1 row tall (L / bar shapes are not 2x2)
      '......O', //                 3  ... and a node tile under its right end -> anchor (5, 2) is not a full 2x2
      '......O']; //                4  lone tile at the right edge: anchor (6, 4), the 2x2 would leave the grid
    const map = makeMap(rows);
    const at = (x: number, y: number): number => toIndex(map.width, x, y);
    expect(map.orbitalBeamNodeAnchors).toEqual([at(0, 0), at(3, 1), at(5, 2)]);
    const custom = makeMap(rows, { orbitalBeamNodeAnchors: [at(6, 4), at(3, 1), at(0, 0), at(5, 2)] });
    const before = JSON.stringify(custom);
    expect(getOrbitalBeamNodeFootprints(custom, mcfg)).toEqual([
      { anchor: at(6, 4), w: 1, h: 1 },
      { anchor: at(3, 1), w: 1, h: 1 },
      { anchor: at(0, 0), w: size.w, h: size.h },
      { anchor: at(5, 2), w: 1, h: 1 },
    ]);
    expect(JSON.stringify(custom)).toBe(before);
    expect(getOrbitalBeamNodeFootprints(makeMap(['....']), mcfg)).toEqual([]);
  });
});
