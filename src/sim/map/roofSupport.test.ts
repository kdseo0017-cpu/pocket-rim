/**
 * PR-R roof support (docs/spec/map.md MAP-72 / 73, MAP-21): support tiles, the Euclidean support mask, the
 * `roofUnsupported` placement rejection and the collapse of unsupported roofs / roof blueprints.
 * The range comes from buildConfig.roofSupport.rangeTiles ([T 6], pinned in structureHealth.test.ts).
 */
import { describe, expect, it } from 'vitest';
import {
  collapseUnsupportedRoofs,
  computeRoofSupportMask,
  damageStructureAt,
  isRoofSupported,
  placeBlueprints,
} from './index';
import { bcfg, blankRows, CLEAN, deepFreeze, makeMap, mcfg, withBuilding, withStructures } from './testHelpers';
import type { MapState, StructureKind } from './types';

// ---------------------------------------------------------------------------
// Fixtures (state construction only)
// ---------------------------------------------------------------------------

const R = bcfg.roofSupport.rangeTiles;
const W = 2 * R + 12;
const H = 2 * R + 6;
const ix = (x: number, y: number): number => y * W + x;
const BLANK = makeMap(blankRows(W, H));
const CY = R + 2;
/** One support tile at (3, CY). */
const SX = 3;

/** Oracle: supported iff some support tile s has (dx² + dy²) ≤ R² (tile centres, inclusive). */
function oracleMask(map: MapState, supports: readonly number[]): number[] {
  return Array.from({ length: map.width * map.height }, (_, t) => {
    const tx = t % map.width;
    const ty = (t - tx) / map.width;
    return supports.some((s) => {
      const sx = s % map.width;
      const sy = (s - sx) / map.width;
      return (sx - tx) ** 2 + (sy - ty) ** 2 <= R * R;
    })
      ? 1
      : 0;
  });
}

const withOne = (kind: StructureKind): MapState => withStructures(BLANK, [[kind, SX, CY]]);
const roofsAt = (map: MapState, tiles: readonly [number, number][]): MapState =>
  withStructures(
    map,
    tiles.map(([x, y]) => ['roof', x, y] as [StructureKind, number, number]),
  );

// ---------------------------------------------------------------------------

describe('MAP-72 computeRoofSupportMask / isRoofSupported', () => {
  it('a wall supports every tile within rangeTiles (Euclidean between tile centres, boundary included), itself too', () => {
    const map = withOne('wall');
    const mask = computeRoofSupportMask(map, mcfg, bcfg);
    expect(mask).toBeInstanceOf(Uint8Array);
    expect(mask.length).toBe(W * H);
    expect(Array.from(mask)).toEqual(oracleMask(map, [ix(SX, CY)]));
    expect(isRoofSupported(mask, ix(SX, CY))).toBe(true);
    expect(isRoofSupported(mask, ix(SX + R, CY))).toBe(true); // exactly R away
    expect(isRoofSupported(mask, ix(SX + R + 1, CY))).toBe(false);
    expect(isRoofSupported(mask, ix(SX, CY - R))).toBe(true);
    expect(isRoofSupported(mask, ix(SX, CY - R - 1))).toBe(false);
    expect(isRoofSupported(mask, -1)).toBe(false);
    expect(isRoofSupported(mask, W * H)).toBe(false);
  });

  it('supports: wall · door · every rampart / gate tier (PR-S S2 MAP-72 / 75) · cooler / vent footprint · rockHill · steelVein · bedrock', () => {
    for (const kind of ['wall', 'door', 'rampartWood', 'rampartStone', 'rampartSteel', 'gateWood', 'gateStone', 'gateSteel'] as const) {
      const map = withOne(kind);
      expect(Array.from(computeRoofSupportMask(map, mcfg, bcfg)), kind).toEqual(oracleMask(map, [ix(SX, CY)]));
    }
    for (const kind of ['cooler', 'vent'] as const) {
      const map = withBuilding(BLANK, kind, SX, CY);
      const footprint = Array.from(map.buildingIdByTile).flatMap((id, i) => (id >= 0 ? [i] : []));
      expect(footprint.length, kind).toBeGreaterThan(0);
      expect(Array.from(computeRoofSupportMask(map, mcfg, bcfg)), kind).toEqual(oracleMask(map, footprint));
    }
    for (const ch of ['R', 'V', 'X'] as const) {
      const rows = blankRows(W, H);
      rows[CY] = `${'.'.repeat(SX)}${ch}${'.'.repeat(W - SX - 1)}`;
      const map = makeMap(rows);
      expect(Array.from(computeRoofSupportMask(map, mcfg, bcfg)), ch).toEqual(oracleMask(map, [ix(SX, CY)]));
    }
  });

  it('not supports: sandbag · barricade · floor · roof · wire · other buildings · trees · ruins · blueprints', () => {
    const none = new Array<number>(W * H).fill(0);
    for (const kind of ['sandbag', 'barricade', 'floor', 'roof', 'wire'] as const) {
      expect(Array.from(computeRoofSupportMask(withOne(kind), mcfg, bcfg)), kind).toEqual(none);
    }
    for (const kind of ['battery', 'heater', 'bed', 'researchBench'] as const) {
      expect(Array.from(computeRoofSupportMask(withBuilding(BLANK, kind, SX, CY), mcfg, bcfg)), kind).toEqual(none);
    }
    for (const ch of ['T', 'U', 'B'] as const) {
      const rows = blankRows(W, H);
      rows[CY] = `${'.'.repeat(SX)}${ch}${'.'.repeat(W - SX - 1)}`;
      expect(Array.from(computeRoofSupportMask(makeMap(rows), mcfg, bcfg)), ch).toEqual(none);
    }
    const bp = placeBlueprints(BLANK, 'wall', [{ x: SX, y: CY }], mcfg, bcfg).map;
    expect(Array.from(computeRoofSupportMask(bp, mcfg, bcfg))).toEqual(none);
  });

  it('several supports: the union of their discs; a new array on every call; the input is not mutated', () => {
    const map = withStructures(BLANK, [
      ['wall', SX, CY],
      ['door', W - 4, 2],
    ]);
    const a = computeRoofSupportMask(map, mcfg, bcfg);
    expect(Array.from(a)).toEqual(oracleMask(map, [ix(SX, CY), ix(W - 4, 2)]));
    const b = computeRoofSupportMask(map, mcfg, bcfg);
    expect(b).not.toBe(a);
    expect(b).toEqual(a);
  });
});

describe('MAP-73 / MAP-21 roof placement — roofUnsupported (completed supports only, checked last)', () => {
  it('roof tiles inside the range are placed, outside are rejected roofUnsupported; other kinds are never affected', () => {
    const map = withOne('wall');
    const r = placeBlueprints(
      map,
      'roof',
      [
        { x: SX + 1, y: CY },
        { x: SX + R, y: CY },
        { x: SX + R + 1, y: CY },
      ],
      mcfg,
      bcfg,
    );
    expect(r.placed).toEqual([`roof:${ix(SX + 1, CY)}`, `roof:${ix(SX + R, CY)}`]);
    expect(r.rejected).toEqual([{ tile: { x: SX + R + 1, y: CY }, reason: 'roofUnsupported' }]);
    // Nothing completed anywhere: every roof tile is unsupported; floors / walls still go anywhere.
    expect(placeBlueprints(BLANK, 'roof', [{ x: 5, y: 5 }], mcfg, bcfg).rejected).toEqual([{ tile: { x: 5, y: 5 }, reason: 'roofUnsupported' }]);
    expect(placeBlueprints(BLANK, 'floor', [{ x: 5, y: 5 }], mcfg, bcfg).rejected).toEqual([]);
    expect(placeBlueprints(BLANK, 'wall', [{ x: 5, y: 5 }], mcfg, bcfg).rejected).toEqual([]);
  });

  it('a wall blueprint does not support a roof (build the wall first)', () => {
    const bp = placeBlueprints(BLANK, 'wall', [{ x: SX, y: CY }], mcfg, bcfg).map;
    expect(placeBlueprints(bp, 'roof', [{ x: SX + 1, y: CY }], mcfg, bcfg).rejected).toEqual([
      { tile: { x: SX + 1, y: CY }, reason: 'roofUnsupported' },
    ]);
  });

  it('the earlier MAP-21 reasons win: outOfBounds / naturalObject / layerOccupied / blueprintExists before roofUnsupported', () => {
    const far = { x: W - 1, y: H - 1 };
    // A ruin (not a roof support) on an unsupported tile: naturalObject (2nd), not roofUnsupported (last).
    // PR-AC MAP-82: a tree is no longer a naturalObject example (blueprints are accepted over it).
    const treed = deepFreeze({ ...BLANK, objects: BLANK.objects.map((o, i) => (i === ix(far.x, far.y) ? ('ruin' as const) : o)) });
    expect(placeBlueprints(treed, 'roof', [far], mcfg, bcfg).rejected).toEqual([{ tile: { x: far.x, y: far.y }, reason: 'naturalObject' }]);
    const withRoof = withStructures(BLANK, [['roof', far.x, far.y]]);
    expect(placeBlueprints(withRoof, 'roof', [far], mcfg, bcfg).rejected).toEqual([{ tile: { x: far.x, y: far.y }, reason: 'layerOccupied' }]);
    expect(placeBlueprints(BLANK, 'roof', [{ x: W, y: 0 }], mcfg, bcfg).rejected.map((x) => x.reason)).toEqual(['outOfBounds']);
    // A roof blueprint left from an old save out of range: blueprintExists, not roofUnsupported.
    const oldBp = deepFreeze({
      ...BLANK,
      blueprints: { [`roof:${ix(far.x, far.y)}`]: { kind: 'roof' as const, tile: ix(far.x, far.y), rotation: 0 as const, delivered: {}, workDone: 0 } },
    });
    expect(placeBlueprints(oldBp, 'roof', [far], mcfg, bcfg).rejected).toEqual([{ tile: { x: far.x, y: far.y }, reason: 'blueprintExists' }]);
  });
});

describe('MAP-73 collapseUnsupportedRoofs', () => {
  const near: [number, number] = [SX + 2, CY];
  const edge: [number, number] = [SX + R, CY];
  const farA: [number, number] = [SX + R + 1, CY];
  const farB: [number, number] = [W - 1, 0];

  it('removes only the unsupported completed roofs (row-major), cancels unsupported roof blueprints, room flag on; nobody else changes', () => {
    const base = roofsAt(withOne('wall'), [near, edge, farA, farB]);
    const farBp = ix(W - 2, H - 1);
    const nearBp = ix(SX + 1, CY + 1);
    const map = deepFreeze({
      ...withStructures(base, [['floor', farA[0], farA[1]], ['wire', farA[0], farA[1]]]),
      blueprints: {
        [`roof:${farBp}`]: { kind: 'roof' as const, tile: farBp, rotation: 0 as const, delivered: {}, workDone: 3 },
        [`roof:${nearBp}`]: { kind: 'roof' as const, tile: nearBp, rotation: 0 as const, delivered: {}, workDone: 0 },
        [`building:${ix(1, 1)}`]: { kind: 'wall' as const, tile: ix(1, 1), rotation: 0 as const, delivered: {}, workDone: 0 },
      },
    });
    const r = collapseUnsupportedRoofs(map, mcfg, bcfg);
    expect(r.collapsedTiles).toEqual([ix(farB[0], farB[1]), ix(farA[0], farA[1])].sort((a, b) => a - b));
    expect(r.cancelledRoofBlueprints).toEqual([{ kind: 'roof', tile: farBp, rotation: 0 as const, delivered: {}, workDone: 3 }]);
    expect(r.map.structures.roof[ix(...near)]).toBe('roof');
    expect(r.map.structures.roof[ix(...edge)]).toBe('roof');
    expect(r.map.structures.roof[ix(...farA)]).toBeNull();
    expect(r.map.structures.roof[ix(...farB)]).toBeNull();
    expect(Object.keys(r.map.blueprints).sort()).toEqual([`building:${ix(1, 1)}`, `roof:${nearBp}`].sort());
    expect(r.map.dirtyFlags).toEqual({ ...CLEAN, room: true });
    // Other layers untouched (floor / wire under a collapsed roof stay).
    expect(r.map.structures.floor[ix(...farA)]).toBe('floor');
    expect(r.map.structures.wire[ix(...farA)]).toBe('wire');
    expect(r.map.structures.building).toBe(map.structures.building);
    expect(map.structures.roof[ix(...farA)]).toBe('roof'); // input not mutated
  });

  it('only unsupported blueprints → blueprints cancelled, no completed roof removed, no room flag', () => {
    const farBp = ix(W - 2, H - 1);
    const map = deepFreeze({
      ...withOne('wall'),
      blueprints: { [`roof:${farBp}`]: { kind: 'roof' as const, tile: farBp, rotation: 0 as const, delivered: {}, workDone: 0 } },
    });
    const r = collapseUnsupportedRoofs(map, mcfg, bcfg);
    expect(r.collapsedTiles).toEqual([]);
    expect(r.cancelledRoofBlueprints.map((b) => b.tile)).toEqual([farBp]);
    expect(r.map.blueprints).toEqual({});
    expect(r.map.dirtyFlags).toEqual(CLEAN);
  });

  it('nothing unsupported → the same map object, [] and []', () => {
    const map = roofsAt(withOne('wall'), [near, edge]);
    const r = collapseUnsupportedRoofs(map, mcfg, bcfg);
    expect(r.map).toBe(map);
    expect(r.collapsedTiles).toEqual([]);
    expect(r.cancelledRoofBlueprints).toEqual([]);
  });

  it('a wall destroyed (MAP-71): only the roof tiles that lost their last support within range disappear', () => {
    // Wall A (SX, CY) and wall B (SX + R + 2, CY). Roof (SX - 1, CY) is supported by A only; roof (SX + R/2 + 1, CY)
    // by both (within R of each); roof (SX + 2R + 2, CY) — if inside the map — by B only.
    const bx = SX + R + 2;
    const onlyA: [number, number] = [SX - 1, CY];
    const both: [number, number] = [SX + Math.floor(R / 2) + 1, CY];
    const map = roofsAt(
      withStructures(BLANK, [
        ['wall', SX, CY],
        ['wall', bx, CY],
      ]),
      [onlyA, both],
    );
    const broken = damageStructureAt(map, ix(SX, CY), 1e6, mcfg, bcfg).map;
    // Destruction alone never collapses roofs (the world calls collapse in the dirty recompute, WLD-152).
    expect(broken.structures.roof[ix(...onlyA)]).toBe('roof');
    const r = collapseUnsupportedRoofs(broken, mcfg, bcfg);
    expect(r.collapsedTiles).toEqual([ix(...onlyA)]);
    expect(r.map.structures.roof[ix(...both)]).toBe('roof');
  });
});
