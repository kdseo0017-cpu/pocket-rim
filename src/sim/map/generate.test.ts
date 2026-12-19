import { describe, expect, it } from 'vitest';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { createRng } from '../rng';
import * as mapModule from './index';
import {
  blueprintKey,
  completeHarvest,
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
import type { MapApi, MapConfig, MapState, MapZoneId } from './types';
import {
  ALL_DIRTY,
  bboxOf,
  bcfg,
  blankRows,
  boxOf,
  centerIndex,
  chebyshev,
  clustersOf,
  components,
  components4,
  discTiles,
  dist2,
  footprintOf,
  inClearing,
  makeMap,
  mcfg,
  nearMask,
  vegetationCandidate,
  zoneOf,
} from './testHelpers';

const SEEDS = [1, 2, 3, 7, 42, 99, 123, 2024, 31337, 65535];
const generated = SEEDS.map((seed) => ({ seed, map: generateMap(createRng(seed), mcfg).map }));

describe('map module surface', () => {
  it('implements the MapApi contract', () => {
    const api: MapApi = mapModule;
    expect(typeof api.generateMap).toBe('function');
    expect(typeof api.computeRooms).toBe('function');
    expect(typeof api.getMapZone).toBe('function');
    expect(typeof api.getRuinClusterTiles).toBe('function');
    expect(typeof api.getOrbitalBeamNodeFootprints).toBe('function');
    expect(typeof api.placeBuildingBlueprint).toBe('function');
    // Overhaul R0 (MAP-60~62 deleted): no player zone API.
    expect('createZone' in mapModule).toBe(false);
  });
});

describe('config spec values', () => {
  it('[F] confirmed values (GDD Block 1)', () => {
    expect(mcfg.minPassageWidth).toBe(3);
    expect(mcfg.rooms.indoorRoofRatio).toBe(0.75);
  });

  it('[F] overhaul R0 Q9-1 (MAP-90 / MAP-92): 120x90 (4:3), exactly 2 orbital beam nodes 28~36 tiles from the hatch', () => {
    expect([mcfg.width, mcfg.height]).toEqual([120, 90]);
    expect(mcfg.width * 3).toBe(mcfg.height * 4);
    expect(mcfg.orbitalBeamNodes.count).toBe(2);
    expect(mcfg.orbitalBeamNodes.hatchDistance).toEqual({ min: 28, max: 36 });
  });

  it('director decisions kept (PR-B / PR-D / sync 2026-12-05): ~20% rock floor, 3~5 pieces per ruin cluster, 2x2 nodes, edge margin 12', () => {
    expect(mcfg.orbitalBeamNodes.edgeMargin).toBe(12);
    expect(mcfg.rockFloor.targetRatio).toBe(0.2);
    expect(mcfg.ruins.piecesPerCluster).toEqual({ min: 3, max: 5 });
    expect(mcfg.orbitalBeamNodes.size).toEqual({ w: 2, h: 2 });
    expect(mcfg.objects.orbitalBeamNode).toEqual({ passable: true, harvest: null });
    // PR-R MAP-72 ③: bedrock stays in the registry (impassable, never designated, roof support) — no longer generated.
    expect(mcfg.objects.bedrock).toEqual({ passable: false, harvest: null, roofSupport: true });
  });

  it('[T] values (overhaul R0 1B: opposite angle 150°, ruin textile 20~30, 120x90 rescale)', () => {
    expect(mcfg.orbitalBeamNodes.minOppositeAngleDeg).toBe(150);
    expect(mcfg.ruins.textile).toEqual({ min: 20, max: 30 });
    expect(mcfg.rockFloor.tolerance).toBe(0.02);
    expect(mcfg.hatch.clearRadius).toBe(6);
    expect(mcfg.zones).toEqual({ innerRadius: 20, middleRadius: 30 });
    expect(bcfg.structures.wall.cost).toEqual({ stone: 5 });
    expect(bcfg.structures.door.cost).toEqual({ wood: 10 });
    expect(bcfg.structures.floor.cost).toEqual({ stone: 2 });
    expect(bcfg.structures.roof.cost).toEqual({});
    expect(MOVEMENT_CONFIG.structureSpeed).toEqual({ floor: 1.1, door: 0.7 });
  });

  it('MAP-93 Q11-1: starting textile + ruin textile budget stays inside 40~50; ruins have no fixed textile yield', () => {
    const start = WORLD_CONFIG.startingStorage.textile ?? 0;
    expect(start + mcfg.ruins.textile.min).toBeGreaterThanOrEqual(40);
    expect(start + mcfg.ruins.textile.max).toBeLessThanOrEqual(50);
    expect(mcfg.ruins.textile.min).toBeLessThanOrEqual(mcfg.ruins.textile.max);
    expect(mcfg.objects.ruin.harvest?.yield.textile ?? 0).toBe(0);
  });

  it('MAP-06/08/12/14 structural preconditions of the config', () => {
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
    // The node distance band lies outside the start clearing.
    expect(2 * mcfg.hatch.clearRadius ** 2).toBeLessThan(mcfg.orbitalBeamNodes.hatchDistance.min ** 2);
    // Every tile next to a ruin piece lies inside its cluster's forest (MAP-12 forest test relies on it).
    expect(2 * (mcfg.ruins.clusterRadius + mcfg.ruins.pieceSize.max) ** 2).toBeLessThanOrEqual(mcfg.ruins.forestRadius ** 2);
  });

  it('MAP-92 the band keeps 2x2 anchor candidates inside the edge margin all around the centre hatch, and an opposite one for every first node', () => {
    const { width, height } = mcfg;
    const { edgeMargin: m, size, hatchDistance, minOppositeAngleDeg } = mcfg.orbitalBeamNodes;
    const hx = Math.floor(width / 2);
    const hy = Math.floor(height / 2);
    const candidates: { x: number; y: number; vx: number; vy: number }[] = [];
    for (let y = m; y <= height - 1 - m - (size.h - 1); y++) {
      for (let x = m; x <= width - 1 - m - (size.w - 1); x++) {
        const vx = x + (size.w - 1) / 2 - hx;
        const vy = y + (size.h - 1) / 2 - hy;
        const d = Math.hypot(vx, vy);
        if (d >= hatchDistance.min && d <= hatchDistance.max) candidates.push({ x, y, vx, vy });
      }
    }
    expect(candidates.length).toBeGreaterThan(500);
    const cosMax = Math.cos((minOppositeAngleDeg * Math.PI) / 180);
    for (const a of candidates) {
      const opposite = candidates.filter((b) => (a.vx * b.vx + a.vy * b.vy) / (Math.hypot(a.vx, a.vy) * Math.hypot(b.vx, b.vy)) <= cosMax + 1e-9);
      expect(opposite.length, `first node (${a.x}, ${a.y})`).toBeGreaterThan(10);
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

  it('MAP-50 building registry: integer footprints, no embedded devices', () => {
    for (const id of BUILDING_KIND_IDS) {
      const b = bcfg.buildings[id];
      expect(Number.isInteger(b.size.w) && b.size.w >= 1, id).toBe(true);
      expect(Number.isInteger(b.size.h) && b.size.h >= 1, id).toBe(true);
      expect(b.workTicks, id).toBeGreaterThan(0);
      expect(b.maxPerBase === null || (Number.isInteger(b.maxPerBase) && b.maxPerBase >= 1), id).toBe(true);
      expect(b).not.toHaveProperty('wallEmbedded');
      // A non-square footprint must be rotatable (it has two orientations).
      if (b.size.w !== b.size.h) expect(b.rotatable, id).toBe(true);
    }
  });

  it('director W2-0 building list (2026-12-02): sizes, one power panel per base, floor hvac', () => {
    const b = bcfg.buildings;
    const sizes = Object.fromEntries(BUILDING_KIND_IDS.map((id) => [id, [b[id].size.w, b[id].size.h]]));
    expect(sizes).toEqual({
      powerPanel: [1, 1],
      woodGenerator: [2, 2],
      solarPanel: [2, 2],
      battery: [1, 2],
      hvac: [1, 1],
      electricStove: [2, 1],
      researchBench: [2, 1],
      bed: [1, 2],
      medicalBed: [1, 2],
      // Shared large combat locker (ORD-36): PR-W3-2A 2x4 rotatable (director 2026-12-08 — was 2x2, 1x1).
      combatLocker: [2, 4],
      // PR-W3-2A MAP-58 alarm radar.
      alarmRadar: [1, 1],
      // 개편 R7 MAP-127 [T] old-world relay.
      oldWorldRelay: [2, 2],
    });
    expect(b.powerPanel.maxPerBase).toBe(1);
    expect(b.hvac).toMatchObject({ requiresIndoorFloor: true, roomBoundary: false, rotatable: false, conductsPower: true });
    // PR-W3-2A MAP-58: one alarm radar per base [T 1].
    // 개편 R5 MAP-120: one combat locker per base (the hub; [이설] ignores maxPerBase — MAP-123).
    expect(BUILDING_KIND_IDS.filter((id) => b[id].maxPerBase !== null)).toEqual(['powerPanel', 'combatLocker', 'alarmRadar', 'oldWorldRelay']);
    // 개편 R7 MAP-127 / 128: one relay per base, the only activation-latch kind.
    expect(b.oldWorldRelay.maxPerBase).toBe(1);
    expect(BUILDING_KIND_IDS.filter((id) => b[id].latchActivation === true)).toEqual(['oldWorldRelay']);
    expect(b.combatLocker.maxPerBase).toBe(1);
    expect(b.alarmRadar.maxPerBase).toBe(1);
  });

  it('GDD Block 1 power table / OQ-120 / OQ-125: power deltas, conduction, research unlocks', () => {
    const b = bcfg.buildings;
    const delta = Object.fromEntries(BUILDING_KIND_IDS.map((id) => [id, b[id].powerDelta]));
    expect(delta).toEqual({
      powerPanel: 0,
      woodGenerator: 100,
      solarPanel: 160,
      battery: 0,
      hvac: 0,
      electricStove: -30,
      researchBench: -20,
      bed: 0,
      medicalBed: 0,
      combatLocker: 0,
      // PR-W3-2A MAP-58 [T -2 (-2~-3)] (OQ-307).
      alarmRadar: -20,
      // 개편 R7 MAP-127 / PWR-90 [F] SSOT Q10-1 "가동 중 ⚡100".
      oldWorldRelay: -100,
    });
    // OQ-120: walls, floors, doors, wires and powered buildings conduct; roofs and furniture do not.
    // PR-W3-2A MAP-56: the defence structures do not conduct. PR-S S2 MAP-75 (OQ-336 decision 9): every rampart / gate
    // tier conducts from the wooden tier on.
    expect(STRUCTURE_KINDS.filter((k) => bcfg.structures[k].conductsPower)).toEqual(['wall', 'door', 'floor', 'wire', 'rampartWood', 'rampartStone', 'rampartSteel', 'gateWood', 'gateStone', 'gateSteel', 'freezerRack', 'mushroomRack']);
    // Overhaul R3 MAP-110 [F]: fields and the storage rack do not conduct; the freezer / mushroom racks do (tilePower).
    // 개편 R5 PWR-72: the combat locker conducts (a dynamic-load consumer from tier 2).
    expect(BUILDING_KIND_IDS.filter((id) => !b[id].conductsPower)).toEqual(['bed', 'medicalBed']);
    expect(b.combatLocker.requiredResearch).toBeNull();
    // PR-W3-2A MAP-58: the alarm radar unlocks with warningRadar (research.md RES-05 경보 레이더).
    expect(b.alarmRadar.requiredResearch).toBe('warningRadar');
    // 개편 R7 MAP-127: the relay unlocks with the oldWorldRelay node (SSOT Q10-1).
    expect(b.oldWorldRelay.requiredResearch).toBe('oldWorldRelay');
    expect(BUILDING_KIND_IDS.filter((id) => b[id].requiredResearch === null)).toEqual(['researchBench', 'bed', 'medicalBed', 'combatLocker']);
    expect(BUILDING_KIND_IDS).not.toContain('lamp' as never);
    expect(BUILDING_KIND_IDS).not.toContain('table' as never);
    expect(b.battery.requiredResearch).toBe(b.woodGenerator.requiredResearch);
  });

  it('[T] PR-W3-0.5 (director 2026-12-07): the battery costs steel 30 + parts 3 (range 3~4, act-1 battery-spam brake)', () => {
    expect(bcfg.buildings.battery.cost).toEqual({ steel: 30, parts: 3 });
  });

  it('[T] W2-0 initial values (Claude proposal 2026-12-02): wire cost / work, building passability and rotation', () => {
    expect(bcfg.structures.wire).toMatchObject({ cost: { steel: 1 }, workTicks: 20, skillHurdle: 0 });
    const b = bcfg.buildings;
    expect(BUILDING_KIND_IDS.filter((id) => b[id].passable)).toEqual(['bed', 'medicalBed']);
    expect(BUILDING_KIND_IDS.filter((id) => b[id].rotatable)).toEqual([
      'battery',
      'electricStove',
      'researchBench',
      'bed',
      'medicalBed',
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
      expect('zonesById' in map).toBe(false);
      expect(map.buildingIdByTile).toBeInstanceOf(Int32Array);
      expect(map.buildingIdByTile.length).toBe(n);
      expect(map.buildingIdByTile.every((b) => b === -1)).toBe(true);
      expect(map.roomIdByTile).toBeInstanceOf(Int32Array);
      expect(map.roomIdByTile.length).toBe(n);
      expect(map.roomIdByTile.every((r) => r === -1)).toBe(true);
      expect(map.rooms).toEqual([]);
      expect(map.structureHp).toEqual({});
      expect(map.facingByTile).toEqual({});
      // Overhaul R0 MAP-90: no layout / canyon meta any more.
      expect('layout' in map).toBe(false);
      expect('canyon' in map).toBe(false);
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

describe('MAP-05~15 / overhaul R0 MAP-90~93 generation invariants (10 seeds, 120x90)', () => {
  it('MAP-90 exactly one shelter hatch at the exact centre (60, 45) and an object-free start clearing', () => {
    for (const { map } of generated) {
      const hatches = map.objects.flatMap((o, i) => (o === 'shelterHatch' ? [i] : []));
      expect(hatches).toEqual([map.hatchIndex]);
      expect(map.hatchIndex).toBe(centerIndex(map));
      expect(toTilePos(map.width, map.hatchIndex)).toEqual({ x: 60, y: 45 });
      expect(map.terrain[map.hatchIndex]).toBe('soil');
      map.objects.forEach((o, i) => {
        if (i !== map.hatchIndex && inClearing(map, i)) expect(o).toBeNull();
      });
    }
  });

  it('MAP-06/14 rock hills: organic cut-corner blobs on rock floor, zone-bound, per-zone counts and sizes', () => {
    for (const { map } of generated) {
      const hills = components(map, (i) => map.objects[i] === 'rockHill');
      const perZone: Record<MapZoneId, number> = { inner: 0, middle: 0, outer: 0 };
      for (const hill of hills) {
        for (const t of hill) expect(map.terrain[t]).toBe('rockFloor');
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

  it('MAP-07 steel veins are solid rectangles on rock floor outside the inner zone, count within range', () => {
    for (const { map } of generated) {
      const veins = components(map, (i) => map.objects[i] === 'steelVein');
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
        }
      }
    }
  });

  it('MAP-08 ruins form clusters of 3~5 loose rectangular pieces; ruinClusterByTile covers exactly the ruin tiles', () => {
    const r = mcfg.ruins;
    const totalMin = MAP_ZONE_IDS.reduce((s, z) => s + r.clusters[z].min, 0);
    const totalMax = MAP_ZONE_IDS.reduce((s, z) => s + r.clusters[z].max, 0);
    for (const { map } of generated) {
      const ruinTiles = map.objects.flatMap((o, i) => (o === 'ruin' ? [i] : []));
      expect(Object.keys(map.ruinClusterByTile).map(Number).sort((a, b) => a - b)).toEqual(ruinTiles);
      const clusters = clustersOf(map);
      const ids = [...clusters.keys()].sort((a, b) => a - b);
      expect(ids).toEqual(ids.map((_, k) => k));
      expect(ids.length).toBeGreaterThanOrEqual(totalMin);
      expect(ids.length).toBeLessThanOrEqual(totalMax);
      for (const [id, tiles] of clusters) {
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

  it('MAP-08 clusters keep their spacing and ruins are denser in the inner zone', () => {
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
      map.objects.forEach((o, i) => {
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

  it('MAP-93 ruin textile: the budget (20~30) is spread evenly over the ruin tiles in row-major order (floor(B / c), the first B mod c tiles +1, zero entries omitted)', () => {
    const budgets = new Set<number>();
    for (const { seed, map } of generated) {
      const ruinTiles = map.objects.flatMap((o, i) => (o === 'ruin' ? [i] : []));
      expect(ruinTiles.length, `seed ${seed}`).toBeGreaterThan(0);
      const entries = Object.entries(map.ruinTextile);
      const budget = entries.reduce((sum, [, v]) => sum + v, 0);
      expect(budget, `seed ${seed}`).toBeGreaterThanOrEqual(mcfg.ruins.textile.min);
      expect(budget, `seed ${seed}`).toBeLessThanOrEqual(mcfg.ruins.textile.max);
      budgets.add(budget);
      const c = ruinTiles.length;
      const expected: Record<string, number> = {};
      ruinTiles.forEach((tile, k) => {
        const v = Math.floor(budget / c) + (k < budget % c ? 1 : 0);
        if (v > 0) expected[String(tile)] = v;
      });
      expect(map.ruinTextile, `seed ${seed}`).toEqual(expected);
      // Q11-1: starting textile + ruin textile = 40~50.
      const total = (WORLD_CONFIG.startingStorage.textile ?? 0) + budget;
      expect(total).toBeGreaterThanOrEqual(40);
      expect(total).toBeLessThanOrEqual(50);
    }
    expect(budgets.size).toBeGreaterThan(1);
  });

  it('MAP-93 / MAP-26 deconstructing a ruin yields its pre-rolled textile (and parts) and removes the entries', () => {
    const { map } = generated[0] as { map: MapState };
    const [key, textile] = Object.entries(map.ruinTextile)[0] as [string, number];
    const tile = Number(key);
    const pos = toTilePos(map.width, tile);
    const designated = designate(map, 'deconstruct', [pos], mcfg).map;
    const done = completeHarvest(designated, tile, mcfg, bcfg);
    expect(done.yields.textile).toBe(textile);
    expect(done.yields.steel).toBe(mcfg.objects.ruin.harvest?.yield.steel);
    expect(done.yields.parts ?? 0).toBe(map.ruinParts[key] ?? 0);
    expect(key in done.map.ruinTextile).toBe(false);
    expect(key in map.ruinTextile).toBe(true);
  });

  it('MAP-09 passages between impassable natural features are at least 3 tiles wide; 3-tile edge margin', () => {
    const gap = mcfg.minPassageWidth;
    for (const { map } of generated) {
      const blocked = (i: number): boolean => {
        const o = map.objects[i];
        return o !== null && o !== undefined && !mcfg.objects[o].passable;
      };
      const label = new Array<number>(map.width * map.height).fill(-1);
      const comps = components(map, blocked);
      comps.forEach((comp, k) => comp.forEach((t) => (label[t] = k)));
      expect(comps.length).toBeGreaterThan(0);
      const violations: string[] = [];
      for (const comp of comps) {
        for (const t of comp) {
          const x = t % map.width;
          const y = (t - x) / map.width;
          if (x < gap || y < gap || x > map.width - 1 - gap || y > map.height - 1 - gap) violations.push(`edge ${x},${y}`);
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

  it('MAP-92 exactly 2 orbital beam nodes: 2x2 footprints 28~36 tiles from the hatch (footprint centre), on opposite sides (angle >= 150°), inside the edge margin, outside the start clearing, on soil', () => {
    const nodes = mcfg.orbitalBeamNodes;
    const m = nodes.edgeMargin;
    const cosMax = Math.cos((nodes.minOppositeAngleDeg * Math.PI) / 180);
    for (const { seed, map } of generated) {
      expect(map.orbitalBeamNodeAnchors.length, `seed ${seed}`).toBe(nodes.count);
      const hatch = toTilePos(map.width, map.hatchIndex);
      const vectors: { vx: number; vy: number }[] = [];
      const covered = new Set<number>();
      for (const a of map.orbitalBeamNodeAnchors) {
        const { x: ax, y: ay } = toTilePos(map.width, a);
        const vx = ax + (nodes.size.w - 1) / 2 - hatch.x;
        const vy = ay + (nodes.size.h - 1) / 2 - hatch.y;
        const d = Math.hypot(vx, vy);
        expect(d, `seed ${seed} distance`).toBeGreaterThanOrEqual(nodes.hatchDistance.min);
        expect(d, `seed ${seed} distance`).toBeLessThanOrEqual(nodes.hatchDistance.max);
        vectors.push({ vx, vy });
        for (const t of footprintOf(map, a)) {
          expect(covered.has(t), `footprints overlap at ${t}`).toBe(false);
          covered.add(t);
          expect(map.objects[t]).toBe('orbitalBeamNode');
          expect(map.terrain[t]).toBe('soil');
          expect(inClearing(map, t)).toBe(false);
          const { x, y } = toTilePos(map.width, t);
          expect(Math.min(x, y, map.width - 1 - x, map.height - 1 - y)).toBeGreaterThanOrEqual(m);
        }
      }
      const [p, q] = vectors as [{ vx: number; vy: number }, { vx: number; vy: number }];
      const cos = (p.vx * q.vx + p.vy * q.vy) / (Math.hypot(p.vx, p.vy) * Math.hypot(q.vx, q.vy));
      expect(cos, `seed ${seed} angle`).toBeLessThanOrEqual(cosMax + 1e-9);
      const nodeTiles = map.objects.flatMap((o, i) => (o === 'orbitalBeamNode' ? [i] : []));
      expect(nodeTiles.length).toBe(nodes.count * nodes.size.w * nodes.size.h);
      expect(new Set(nodeTiles)).toEqual(covered);
    }
  });

  it('MAP-92 the nodes vary with the seed (both anchors are drawn, not fixed)', () => {
    const firsts = new Set(generated.map(({ map }) => map.orbitalBeamNodeAnchors[0]));
    const seconds = new Set(generated.map(({ map }) => map.orbitalBeamNodeAnchors[1]));
    expect(firsts.size).toBeGreaterThan(5);
    expect(seconds.size).toBeGreaterThan(5);
  });

  it('MAP-92 an impossible band throws RangeError instead of returning fewer nodes', () => {
    const tight: MapConfig = { ...mcfg, orbitalBeamNodes: { ...mcfg.orbitalBeamNodes, hatchDistance: { min: 200, max: 210 } } };
    expect(() => generateMap(createRng(1), tight)).toThrow(RangeError);
  });

  it('MAP-03/21/53 every footprint tile of a generated node is passable, has no harvest and rejects blueprints and buildings (naturalObject)', () => {
    for (const { map } of generated.slice(0, 3)) {
      for (const anchor of map.orbitalBeamNodeAnchors) {
        const tiles = footprintOf(map, anchor);
        const positions = tiles.map((t) => toTilePos(map.width, t));
        for (const t of tiles) expect(isTilePassable(map, t, mcfg, bcfg)).toBe(true);
        for (const kind of STRUCTURE_KINDS) {
          const r = placeBlueprints(map, kind, positions, mcfg, bcfg);
          expect(r.placed, kind).toEqual([]);
          // S2 MAP-78: an upgrade tier (upgradeOf set) is placed only over its lower tier — rejected first as notUpgradable.
          const reason = bcfg.structures[kind].upgradeOf !== undefined ? 'notUpgradable' : 'naturalObject';
          expect(r.rejected.map((x) => x.reason), kind).toEqual(positions.map(() => reason));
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

  it('MAP-11 rock floor ~20%: every rock-floor patch touches a hill or vein; clearing, ruins, orbital beam nodes (all footprint tiles), hatch stay soil', () => {
    for (const { map } of generated) {
      const ratio = map.terrain.filter((t) => t === 'rockFloor').length / map.terrain.length;
      expect(Math.abs(ratio - mcfg.rockFloor.targetRatio)).toBeLessThanOrEqual(mcfg.rockFloor.tolerance);
      for (const patch of components4(map, (i) => map.terrain[i] === 'rockFloor')) {
        expect(patch.some((t) => map.objects[t] === 'rockHill' || map.objects[t] === 'steelVein')).toBe(true);
      }
      map.terrain.forEach((terrain, i) => {
        const o = map.objects[i];
        if (inClearing(map, i) || o === 'ruin' || o === 'orbitalBeamNode' || o === 'shelterHatch') expect(terrain).toBe('soil');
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

  it('MAP-91 open on all four sides: every edge tile is passable and every passable tile is 4-connected to the hatch', () => {
    for (const { seed, map } of generated) {
      const n = map.width * map.height;
      const passable = (i: number): boolean => isTilePassable(map, i, mcfg, bcfg);
      for (let x = 0; x < map.width; x++) {
        expect(passable(x), `seed ${seed} top ${x}`).toBe(true);
        expect(passable((map.height - 1) * map.width + x), `seed ${seed} bottom ${x}`).toBe(true);
      }
      for (let y = 0; y < map.height; y++) {
        expect(passable(y * map.width), `seed ${seed} left ${y}`).toBe(true);
        expect(passable(y * map.width + map.width - 1), `seed ${seed} right ${y}`).toBe(true);
      }
      expect(map.objects.includes('bedrock')).toBe(false);
      const seen = new Array<boolean>(n).fill(false);
      const queue = [map.hatchIndex];
      seen[map.hatchIndex] = true;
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
