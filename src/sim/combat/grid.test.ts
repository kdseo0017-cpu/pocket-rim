/**
 * CMB-05 combat grid derivation buildCombatGrid(map, mapConfig, buildConfig, config) (PR-W3-2A, 1B RED).
 * Per tile: the single feature = building-layer structure → completed building footprint → object; its row comes from
 * combatConfig.grid (ARCH-18 — no kind-id branches). Expected values are derived from the config tables and
 * isTilePassable (MAP-30).
 */
import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../../data/buildConfig';
import { MAP_CONFIG } from '../../data/mapConfig';
import { blankRows, deepFreeze, makeMap, withBuilding, withStructures } from '../map/testHelpers';
import { getBuildingFootprint, isTilePassable } from '../map';
import { BUILDING_KIND_IDS } from '../map/types';
import type { BuildingKindId, MapObjectId, MapState, StructureKind } from '../map/types';
import { buildCombatGrid, planContactBreach } from './index';
import { COVER_KINDS } from './types';
import type { CombatGrid, CombatTileTraits } from './types';
import { cfg, gridFingerprint, tileAt } from './testHelpers';

const FURNITURE: CombatTileTraits = { blocksSight: false, cover: 'furniture', standPlatform: false, breachable: true };
const WALL_EMBEDDED: CombatTileTraits = { blocksSight: true, cover: null, standPlatform: false, breachable: true };
const NATURAL_SIGHT_BLOCK: CombatTileTraits = { blocksSight: true, cover: null, standPlatform: false, breachable: false };

/** Numeric copy of a grid (the contract allows boolean | number cells — ArrayLike). */
interface PlainGrid {
  readonly width: number;
  readonly height: number;
  readonly passable: readonly number[];
  readonly blocksSight: readonly number[];
  readonly cover: readonly number[];
  readonly standCover: readonly number[];
  readonly standAccuracyBonus: readonly number[];
  readonly breachable: readonly number[];
}
const plain = (g: CombatGrid): PlainGrid => {
  const num = (a: ArrayLike<boolean | number>): number[] => Array.from(a, (v) => Number(v));
  return {
    width: g.width,
    height: g.height,
    passable: num(g.passable),
    blocksSight: num(g.blocksSight),
    cover: num(g.cover),
    standCover: num(g.standCover),
    standAccuracyBonus: num(g.standAccuracyBonus),
    breachable: num(g.breachable),
  };
};
const build = (map: MapState): PlainGrid => plain(buildCombatGrid(map, MAP_CONFIG, BUILD_CONFIG, cfg));

/** Copy of `map` with object `id` at (x, y) (test setup). */
const withObject = (map: MapState, x: number, y: number, id: MapObjectId): MapState => {
  const objects = [...map.objects];
  objects[y * map.width + x] = id;
  return deepFreeze({ ...map, objects });
};

/** The CMB-05 row of tile i (oracle over the config tables). */
const rowOf = (map: MapState, i: number): CombatTileTraits | undefined => {
  const structure = map.structures.building[i];
  if (structure !== null && structure !== undefined) return cfg.grid.structures[structure];
  const buildingId = map.buildingIdByTile[i] ?? -1;
  if (buildingId >= 0) return cfg.grid.buildings[map.buildingsById[buildingId]!.kind];
  const object = map.objects[i];
  return object === null || object === undefined ? undefined : cfg.grid.objects[object];
};

const expectTile = (map: MapState, grid: PlainGrid, i: number, label: string): void => {
  const row = rowOf(map, i);
  expect(grid.passable[i], `${label} passable`).toBe(isTilePassable(map, i, MAP_CONFIG, BUILD_CONFIG) ? 1 : 0);
  expect(grid.blocksSight[i], `${label} blocksSight`).toBe(row?.blocksSight === true ? 1 : 0);
  expect(grid.cover[i], `${label} cover`).toBe(row?.cover ? cfg.cover[row.cover] : 0);
  expect(grid.standCover[i], `${label} standCover`).toBe(row?.standPlatform === true ? cfg.cover.platform : 0);
  expect(grid.standAccuracyBonus[i], `${label} standAccuracyBonus`).toBe(row?.standPlatform === true ? cfg.cover.platformAccuracyBonus : 0);
  expect(grid.breachable[i], `${label} breachable`).toBe(row?.breachable === true ? 1 : 0);
};

describe('CMB-05 grid table (config spec — interpretation PR-W3-2A 1A/1B)', () => {
  it('structures: walls / doors block sight and breach; sandbag / barricade cover; firing platform = stand platform', () => {
    expect(cfg.grid.structures).toEqual({
      wall: { blocksSight: true, cover: null, standPlatform: false, breachable: true },
      door: { blocksSight: true, cover: null, standPlatform: false, breachable: true },
      // Director 2026-12-09: sandbags are breachable (destroyed with an adjacent wall / barricade blast).
      sandbag: { blocksSight: false, cover: 'sandbag', standPlatform: false, breachable: true },
      barricade: { blocksSight: false, cover: 'barricade', standPlatform: false, breachable: true },
      firingPlatform: { blocksSight: false, cover: null, standPlatform: true, breachable: false },
    });
  });

  it('buildings: impassable wall-embedded → sight block + breachable; other impassable → furniture cover; passable → no row', () => {
    for (const kind of BUILDING_KIND_IDS) {
      const spec = BUILD_CONFIG.buildings[kind];
      const want = spec.passable ? undefined : spec.wallEmbedded ? WALL_EMBEDDED : FURNITURE;
      expect(cfg.grid.buildings[kind], kind).toEqual(want);
    }
  });

  it('objects: impassable natural rock blocks sight (never breachable); tree / ruin / debris give cover; passable landmarks have no row', () => {
    expect(cfg.grid.objects).toEqual({
      rockHill: NATURAL_SIGHT_BLOCK,
      steelVein: NATURAL_SIGHT_BLOCK,
      bedrock: NATURAL_SIGHT_BLOCK,
      tree: { blocksSight: false, cover: 'tree', standPlatform: false, breachable: false },
      ruin: { blocksSight: false, cover: 'ruin', standPlatform: false, breachable: false },
      debris: { blocksSight: false, cover: 'debris', standPlatform: false, breachable: false },
    });
    for (const id of ['orbitalBeamNode', 'shelterHatch', 'berryBush'] as const) expect(cfg.grid.objects[id], id).toBeUndefined();
    for (const kind of COVER_KINDS) expect(cfg.cover[kind], kind).toBeGreaterThan(0);
  });
});

describe('CMB-05 buildCombatGrid', () => {
  const W = 16;
  const H = 8;
  const base = makeMap(blankRows(W, H).map((row, y) => (y === 1 ? '.R.V.X.T.U.B.H..' : row)));
  const structures: readonly [StructureKind, number, number][] = [
    ['wall', 1, 3],
    ['door', 2, 3],
    ['sandbag', 3, 3],
    ['barricade', 4, 3],
    ['firingPlatform', 5, 3],
    ['floor', 6, 3],
    ['roof', 6, 3],
    ['wire', 7, 3],
  ];
  const impassable1x1 = BUILDING_KIND_IDS.find((k) => {
    const s = BUILD_CONFIG.buildings[k];
    return !s.passable && !s.wallEmbedded && s.size.w === 1 && s.size.h === 1 && s.maxPerBase === null;
  })!;
  const embedded = BUILDING_KIND_IDS.find((k) => BUILD_CONFIG.buildings[k].wallEmbedded)!;
  const passableKind = BUILDING_KIND_IDS.find((k) => BUILD_CONFIG.buildings[k].passable)!;
  const large: BuildingKindId = 'combatLocker';
  let map = withStructures(base, structures);
  map = withObject(map, 9, 3, 'debris');
  map = withBuilding(map, impassable1x1, 1, 5);
  map = withBuilding(map, embedded, 4, 5);
  map = withBuilding(map, passableKind, 6, 5);
  map = withBuilding(map, large, 9, 4, 1); // rotated 2x4 → 4 wide x 2 high
  map = deepFreeze(map);
  const grid = build(map);

  it('shape: width / height and every array of length width × height', () => {
    expect(grid.width).toBe(W);
    expect(grid.height).toBe(H);
    for (const arr of [grid.passable, grid.blocksSight, grid.cover, grid.standCover, grid.standAccuracyBonus, grid.breachable]) {
      expect(arr.length).toBe(W * H);
    }
  });

  it('every tile follows the table of its single feature (structure → building → object)', () => {
    for (let i = 0; i < W * H; i++) expectTile(map, grid, i, `tile ${i % W},${Math.floor(i / W)}`);
  });

  it('spot checks of the table rows', () => {
    const at = (x: number, y: number): number => tileAt(W, x, y);
    // wall: impassable, sight block, breachable
    expect([grid.passable[at(1, 3)], grid.blocksSight[at(1, 3)], grid.breachable[at(1, 3)]]).toEqual([0, 1, 1]);
    // sandbag: walkable cover, breachable (director 2026-12-09)
    expect([grid.passable[at(3, 3)], grid.cover[at(3, 3)], grid.breachable[at(3, 3)]]).toEqual([1, cfg.cover.sandbag, 1]);
    // barricade: impassable, see-through cover, breachable
    expect([grid.passable[at(4, 3)], grid.blocksSight[at(4, 3)], grid.cover[at(4, 3)], grid.breachable[at(4, 3)]]).toEqual([
      0,
      0,
      cfg.cover.barricade,
      1,
    ]);
    // firing platform: walkable stand cover / accuracy
    expect([grid.passable[at(5, 3)], grid.standCover[at(5, 3)], grid.standAccuracyBonus[at(5, 3)]]).toEqual([
      1,
      cfg.cover.platform,
      cfg.cover.platformAccuracyBonus,
    ]);
    // floor / roof / wire layers have no combat row
    for (const x of [6, 7]) {
      expect([grid.passable[at(x, 3)], grid.blocksSight[at(x, 3)], grid.cover[at(x, 3)], grid.breachable[at(x, 3)]]).toEqual([1, 0, 0, 0]);
    }
    // debris: walkable cover
    expect([grid.passable[at(9, 3)], grid.cover[at(9, 3)], grid.breachable[at(9, 3)]]).toEqual([1, cfg.cover.debris, 0]);
    // rock / steel / bedrock block sight, never breachable; tree / ruin cover; berry bush / hatch nothing
    for (const x of [1, 3, 5]) expect([grid.blocksSight[at(x, 1)], grid.breachable[at(x, 1)]], `x ${x}`).toEqual([1, 0]);
    expect(grid.cover[at(7, 1)]).toBe(cfg.cover.tree);
    expect(grid.cover[at(9, 1)]).toBe(cfg.cover.ruin);
    for (const x of [11, 13]) {
      expect([grid.passable[at(x, 1)], grid.blocksSight[at(x, 1)], grid.cover[at(x, 1)]], `x ${x}`).toEqual([1, 0, 0]);
    }
    // furniture / wall-embedded / passable building
    expect([grid.passable[at(1, 5)], grid.cover[at(1, 5)], grid.breachable[at(1, 5)], grid.blocksSight[at(1, 5)]]).toEqual([
      0,
      cfg.cover.furniture,
      1,
      0,
    ]);
    expect([grid.blocksSight[at(4, 5)], grid.breachable[at(4, 5)], grid.cover[at(4, 5)]]).toEqual([1, 1, 0]);
    expect([grid.passable[at(6, 5)], grid.cover[at(6, 5)], grid.breachable[at(6, 5)]]).toEqual([1, 0, 0]);
  });

  it('a multi-tile building gives its row to every footprint tile (rotation included)', () => {
    const footprint = getBuildingFootprint(map, large, { x: 9, y: 4 }, 1, BUILD_CONFIG)!;
    expect(footprint).toHaveLength(BUILD_CONFIG.buildings[large].size.w * BUILD_CONFIG.buildings[large].size.h);
    for (const i of footprint) {
      expect([grid.passable[i], grid.cover[i], grid.breachable[i]], `tile ${i}`).toEqual([0, cfg.cover.furniture, 1]);
    }
  });

  it('deterministic and input-pure: same map → same grid; the frozen map is not touched', () => {
    const raw = buildCombatGrid(map, MAP_CONFIG, BUILD_CONFIG, cfg);
    expect(gridFingerprint(buildCombatGrid(map, MAP_CONFIG, BUILD_CONFIG, cfg))).toBe(gridFingerprint(raw));
    expect(build(map)).toEqual(grid);
  });

  it('an empty map is all open (no sight block, no cover, nothing breachable)', () => {
    const empty = build(makeMap(blankRows(5, 4)));
    expect(empty.passable.every((v) => v === 1)).toBe(true);
    expect(empty.blocksSight.every((v) => v === 0)).toBe(true);
    expect(empty.cover.every((v) => v === 0)).toBe(true);
    expect(empty.breachable.every((v) => v === 0)).toBe(true);
  });
});

describe('CMB-05 × CMB-42 sandbag in a breach (director 2026-12-09)', () => {
  // y = 2: wall wall sandbag at x = 2, 3, 4 (the rest open).
  const W = 7;
  const map = deepFreeze(
    withStructures(makeMap(blankRows(W, 5)), [
      ['wall', 2, 2],
      ['wall', 3, 2],
      ['sandbag', 4, 2],
    ]),
  );
  const grid = build(map);
  const t = (x: number, y: number): number => tileAt(W, x, y);

  it('a wall blast whose perpendicular 3 tiles cross a sandbag destroys the sandbag too (it becomes debris)', () => {
    const r = planContactBreach({ grid, enemyId: 'e1', enemyTile: t(3, 1), contactTile: t(3, 2), breachRequired: true }, cfg);
    expect(r.tiles).toEqual([t(2, 2), t(3, 2), t(4, 2)]);
    expect(r.debrisTiles).toEqual(r.tiles);
  });

  it('a passable breachable tile (sandbag) is never the contact tile — the enemy walks over it instead', () => {
    const r = planContactBreach({ grid, enemyId: 'e1', enemyTile: t(4, 1), contactTile: t(4, 2), breachRequired: true }, cfg);
    expect(r).toEqual({ tiles: [], debrisTiles: [], event: null });
  });
});
