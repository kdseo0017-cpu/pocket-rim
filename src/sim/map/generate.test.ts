import { describe, expect, it } from 'vitest';
import { MOVEMENT_CONFIG } from '../../data/movementConfig';
import { createRng } from '../rng';
import * as mapModule from './index';
import {
  blueprintKey,
  completeHarvest,
  designate,
  generateMap,
  getMapZone,
  getRuinClusterTiles,
  isTilePassable,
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
  inClearing,
  makeMap,
  manhattan,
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
    expect(typeof api.placeBuildingBlueprint).toBe('function');
    expect(typeof api.createZone).toBe('function');
  });
});

describe('config spec values', () => {
  it('[F] confirmed values (GDD Block 1)', () => {
    expect(mcfg.minPassageWidth).toBe(3);
    expect(mcfg.geysers.count).toBe(3);
    expect(mcfg.rooms.indoorRoofRatio).toBe(0.75);
  });

  it('director decisions (PR-B 2026-12-01, PR-D 2026-12-02): 160x120 (4:3), ~20% rock floor, 3~5 pieces per ruin cluster, one band per geyser, geyser edge margin 12', () => {
    expect([mcfg.width, mcfg.height]).toEqual([160, 120]);
    expect(mcfg.width * 3).toBe(mcfg.height * 4);
    expect(mcfg.geysers.edgeMargin).toBe(12);
    expect(mcfg.rockFloor.targetRatio).toBe(0.2);
    expect(mcfg.ruins.piecesPerCluster).toEqual({ min: 3, max: 5 });
    expect(mcfg.geysers.bands.length).toBe(mcfg.geysers.count);
  });

  it('[T] initial values (Claude proposal, 2026-11-30 / 2026-12-01)', () => {
    expect(mcfg.rockFloor.tolerance).toBe(0.02);
    expect(mcfg.hatch).toEqual({ centerRadius: 4, clearRadius: 6 });
    expect(mcfg.zones).toEqual({ innerRadius: 25, middleRadius: 35 });
    expect(mcfg.geysers.minSpacing).toBe(16);
    expect(mcfg.geysers.bands).toEqual([
      { min: 16, max: 24 },
      { min: 28, max: 34 },
      { min: 44, max: 56 },
    ]);
    expect(bcfg.structures.wall.cost).toEqual({ stone: 5 });
    expect(bcfg.structures.door.cost).toEqual({ wood: 10 });
    expect(bcfg.structures.floor.cost).toEqual({ stone: 2 });
    expect(bcfg.structures.roof.cost).toEqual({});
    expect(MOVEMENT_CONFIG.structureSpeed).toEqual({ floor: 1.1, door: 0.7 });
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
    // Geyser bands: increasing, disjoint, outside the start clearing.
    expect(2 * mcfg.hatch.clearRadius ** 2).toBeLessThan((mcfg.geysers.bands[0]?.min ?? 0) ** 2);
    mcfg.geysers.bands.forEach((band, k) => {
      expect(band.min).toBeLessThanOrEqual(band.max);
      const next = mcfg.geysers.bands[k + 1];
      if (next) expect(band.max).toBeLessThan(next.min);
    });
    // Every tile next to a ruin piece lies inside its cluster's forest (MAP-12 forest test relies on it).
    expect(2 * (mcfg.ruins.clusterRadius + mcfg.ruins.pieceSize.max) ** 2).toBeLessThanOrEqual(mcfg.ruins.forestRadius ** 2);
  });

  it('MAP-10 every geyser band keeps candidate tiles inside the edge margin for every possible hatch tile (3 geysers always fit)', () => {
    const { width, height } = mcfg;
    const m = mcfg.geysers.edgeMargin;
    const cx = Math.floor(width / 2);
    const cy = Math.floor(height / 2);
    const r = mcfg.hatch.centerRadius;
    for (let hy = cy - r; hy <= cy + r; hy++) {
      for (let hx = cx - r; hx <= cx + r; hx++) {
        mcfg.geysers.bands.forEach((band, k) => {
          let candidates = 0;
          for (let y = m; y <= height - 1 - m; y++) {
            for (let x = m; x <= width - 1 - m; x++) {
              if (Math.max(Math.abs(x - hx), Math.abs(y - hy)) <= mcfg.hatch.clearRadius) continue;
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
    });
    expect(b.powerPanel.maxPerBase).toBe(1);
    for (const id of ['cooler', 'vent'] as const) {
      expect(b[id]).toMatchObject({ wallEmbedded: true, roomBoundary: true, rotatable: true, conductsPower: true });
    }
    expect(BUILDING_KIND_IDS.filter((id) => b[id].wallEmbedded)).toEqual(['cooler', 'vent']);
    expect(BUILDING_KIND_IDS.filter((id) => b[id].maxPerBase !== null)).toEqual(['powerPanel']);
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
    });
    // OQ-120: walls, floors, doors, wires and powered buildings conduct; roofs and furniture do not.
    expect(STRUCTURE_KINDS.filter((k) => bcfg.structures[k].conductsPower)).toEqual(['wall', 'door', 'floor', 'wire']);
    expect(BUILDING_KIND_IDS.filter((id) => !b[id].conductsPower)).toEqual(['bed', 'table']);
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

describe('MAP-05~15 generation invariants (10 seeds, 160x120)', () => {
  it('MAP-05 exactly one shelter hatch near the centre and an object-free start clearing', () => {
    for (const { map } of generated) {
      const hatches = map.objects.flatMap((o, i) => (o === 'shelterHatch' ? [i] : []));
      expect(hatches).toEqual([map.hatchIndex]);
      expect(chebyshev(map.hatchIndex, centerIndex(map), map.width)).toBeLessThanOrEqual(mcfg.hatch.centerRadius);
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

  it('MAP-10 exactly 3 geysers in near / mid / far bands, spaced apart, outside the start clearing, on soil', () => {
    for (const { map } of generated) {
      expect(map.geyserIndices.length).toBe(mcfg.geysers.count);
      expect(map.objects.filter((o) => o === 'geyser').length).toBe(mcfg.geysers.count);
      map.geyserIndices.forEach((g, k) => {
        const band = mcfg.geysers.bands[k] ?? { min: 0, max: -1 };
        const d2 = dist2(g, map.hatchIndex, map.width);
        expect(d2).toBeGreaterThanOrEqual(band.min ** 2);
        expect(d2).toBeLessThanOrEqual(band.max ** 2);
        expect(map.objects[g]).toBe('geyser');
        expect(map.terrain[g]).toBe('soil');
        expect(inClearing(map, g)).toBe(false);
        // PR-D edge margin: at least edgeMargin tiles to every map edge.
        const { x, y } = toTilePos(map.width, g);
        const m = mcfg.geysers.edgeMargin;
        expect(Math.min(x, y, map.width - 1 - x, map.height - 1 - y)).toBeGreaterThanOrEqual(m);
      });
      for (let a = 0; a < map.geyserIndices.length; a++) {
        for (let b = a + 1; b < map.geyserIndices.length; b++) {
          expect(
            manhattan(map.geyserIndices[a] ?? 0, map.geyserIndices[b] ?? 0, map.width),
          ).toBeGreaterThanOrEqual(mcfg.geysers.minSpacing);
        }
      }
    }
  });

  it('MAP-10 fallbacks keep the edge margin: row-major first valid tile, then the same without the spacing rule', () => {
    const m = mcfg.geysers.edgeMargin;
    const inMargin = (map: MapState, i: number): boolean => {
      const { x, y } = toTilePos(map.width, i);
      return x >= m && y >= m && x <= map.width - 1 - m && y <= map.height - 1 - m;
    };
    /** Row-major first tile of band k (objects at geyser time = hatch + earlier geysers: no attempts place hills / ruins). */
    const expectedFallback = (map: MapState, k: number, spacing: boolean): number => {
      const band = mcfg.geysers.bands[k] ?? { min: 0, max: -1 };
      const earlier = map.geyserIndices.slice(0, k);
      for (let i = 0; i < map.width * map.height; i++) {
        if (i === map.hatchIndex || earlier.includes(i) || inClearing(map, i) || !inMargin(map, i)) continue;
        const d2 = dist2(i, map.hatchIndex, map.width);
        if (d2 < band.min ** 2 || d2 > band.max ** 2) continue;
        if (spacing && earlier.some((g) => manhattan(g, i, map.width) < mcfg.geysers.minSpacing)) continue;
        return i;
      }
      return -1;
    };

    // No random attempts at all -> every geyser comes from the first (spacing-checked) fallback.
    const noAttempts: MapConfig = { ...mcfg, maxPlacementAttempts: 0 };
    const a = generateMap(createRng(3), noAttempts).map;
    expect(a.geyserIndices).toHaveLength(mcfg.geysers.count);
    a.geyserIndices.forEach((g, k) => {
      expect(g).toBe(expectedFallback(a, k, true));
      expect(inMargin(a, g)).toBe(true);
    });

    // Spacing impossible -> geysers after the first come from the second fallback (spacing dropped, margin kept).
    const noSpacing: MapConfig = { ...noAttempts, geysers: { ...mcfg.geysers, minSpacing: 10_000 } };
    const b = generateMap(createRng(3), noSpacing).map;
    expect(b.geyserIndices).toHaveLength(mcfg.geysers.count);
    b.geyserIndices.forEach((g, k) => {
      expect(g).toBe(expectedFallback(b, k, k === 0));
      expect(inMargin(b, g)).toBe(true);
    });
  });

  it('MAP-11 rock floor ~20%: every rock-floor patch touches a hill or vein; clearing, ruins, geysers, hatch stay soil', () => {
    for (const { map } of generated) {
      const ratio = map.terrain.filter((t) => t === 'rockFloor').length / map.terrain.length;
      expect(Math.abs(ratio - mcfg.rockFloor.targetRatio)).toBeLessThanOrEqual(mcfg.rockFloor.tolerance);
      for (const patch of components4(map, (i) => map.terrain[i] === 'rockFloor')) {
        expect(patch.some((t) => map.objects[t] === 'rockHill' || map.objects[t] === 'steelVein')).toBe(true);
      }
      map.terrain.forEach((terrain, i) => {
        const o = map.objects[i];
        if (inClearing(map, i) || o === 'ruin' || o === 'geyser' || o === 'shelterHatch') expect(terrain).toBe('soil');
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

  it('MAP-13 all passable tiles form one 4-connected region', () => {
    for (const { map } of generated) {
      const n = map.width * map.height;
      const passable = (i: number): boolean => isTilePassable(map, i, mcfg, bcfg);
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

