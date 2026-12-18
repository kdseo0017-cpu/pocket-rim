/**
 * CMB-05 combat grid derivation buildCombatGrid(map, mapConfig, buildConfig, config) (PR-W3-2A, 1B RED).
 * Per tile: the single feature = building-layer structure → completed building footprint → object; its row comes from
 * combatConfig.grid (ARCH-18 — no kind-id branches). Expected values are derived from the config tables and
 * isTilePassable (MAP-30).
 * PR-R CMB-05: the `breachable` column is gone — `enemyBreakMaxHp[i]` = the maxHp (BuildConfig) of the tile's feature
 * when an enemy must break it (MAP-74 enemy 'breakable'), else 0. The oracle below reads BuildConfig directly.
 */
import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../../data/buildConfig';
import { MAP_CONFIG } from '../../data/mapConfig';
import { blankRows, deepFreeze, makeMap, withBuilding, withStructures } from '../map/testHelpers';
import { getBuildingFootprint, isTilePassable } from '../map';
import { BUILDING_KIND_IDS } from '../map/types';
import type { BuildingKindId, MapObjectId, MapState, StructureKind } from '../map/types';
import { buildCombatGrid, getEffectiveCover, hasLineOfSight } from './index';
import { COVER_KINDS } from './types';
import type { CombatGrid, CombatTileTraits } from './types';
import { cfg, gridFingerprint, tileAt } from './testHelpers';

const FURNITURE: CombatTileTraits = { blocksSight: false, cover: 'furniture', standPlatform: false };
const NATURAL_SIGHT_BLOCK: CombatTileTraits = { blocksSight: true, cover: null, standPlatform: false };

/** Numeric copy of a grid (the contract allows boolean | number cells — ArrayLike). */
interface PlainGrid {
  readonly width: number;
  readonly height: number;
  readonly passable: readonly number[];
  readonly blocksSight: readonly number[];
  readonly cover: readonly number[];
  readonly standCover: readonly number[];
  readonly standAccuracyBonus: readonly number[];
  readonly enemyBreakMaxHp: readonly number[];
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
    enemyBreakMaxHp: num(g.enemyBreakMaxHp),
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

/**
 * PR-R CMB-05 / MAP-74 oracle: maxHp of the tile's single feature when an enemy cannot simply walk through it
 * (structure / building enemyPassable ?? passable false); 0 for open tiles, walk-through features and natural objects.
 */
const breakHpOf = (map: MapState, i: number): number => {
  const structure = map.structures.building[i];
  if (structure !== null && structure !== undefined) {
    const spec = BUILD_CONFIG.structures[structure];
    return (spec.enemyPassable ?? spec.passable) ? 0 : (spec.maxHp ?? 0);
  }
  const buildingId = map.buildingIdByTile[i] ?? -1;
  if (buildingId >= 0) {
    const spec = BUILD_CONFIG.buildings[map.buildingsById[buildingId]!.kind];
    // 개편 R5 MAP-121: an invulnerable hub has no HP feature — enemies never break it.
    return (spec.enemyPassable ?? spec.passable) || spec.invulnerable === true ? 0 : spec.maxHp;
  }
  return 0;
};

const expectTile = (map: MapState, grid: PlainGrid, i: number, label: string): void => {
  const row = rowOf(map, i);
  expect(grid.passable[i], `${label} passable`).toBe(isTilePassable(map, i, MAP_CONFIG, BUILD_CONFIG) ? 1 : 0);
  expect(grid.blocksSight[i], `${label} blocksSight`).toBe(row?.blocksSight === true ? 1 : 0);
  expect(grid.cover[i], `${label} cover`).toBe(row?.cover ? cfg.cover[row.cover] : 0);
  expect(grid.standCover[i], `${label} standCover`).toBe(row?.standPlatform === true ? cfg.cover.platform : 0);
  expect(grid.standAccuracyBonus[i], `${label} standAccuracyBonus`).toBe(row?.standPlatform === true ? cfg.cover.platformAccuracyBonus : 0);
  expect(grid.enemyBreakMaxHp[i], `${label} enemyBreakMaxHp`).toBe(breakHpOf(map, i));
};

describe('CMB-05 grid table (config spec — interpretation PR-W3-2A 1A/1B)', () => {
  it('structures: walls / doors / gates block sight; barricade cover (overhaul R0 deletes the sandbag); ramparts = sight block + stand platform (PR-S S2: no firing platform row)', () => {
    expect(cfg.grid.structures).toEqual({
      wall: { blocksSight: true, cover: null, standPlatform: false },
      door: { blocksSight: true, cover: null, standPlatform: false },
      barricade: { blocksSight: false, cover: 'barricade', standPlatform: false },
      rampartWood: { blocksSight: true, cover: null, standPlatform: true },
      rampartStone: { blocksSight: true, cover: null, standPlatform: true },
      rampartSteel: { blocksSight: true, cover: null, standPlatform: true },
      gateWood: { blocksSight: true, cover: null, standPlatform: false },
      gateStone: { blocksSight: true, cover: null, standPlatform: false },
      gateSteel: { blocksSight: true, cover: null, standPlatform: false },
    });
    // PR-R regression: no row carries the abolished contact-breach flag.
    for (const row of [...Object.values(cfg.grid.structures), ...Object.values(cfg.grid.buildings), ...Object.values(cfg.grid.objects)]) {
      expect(row === undefined || !('breachable' in row)).toBe(true);
    }
  });

  it('buildings: impassable → furniture cover; passable → no row', () => {
    for (const kind of BUILDING_KIND_IDS) {
      const spec = BUILD_CONFIG.buildings[kind];
      const want = spec.passable ? undefined : FURNITURE;
      expect(cfg.grid.buildings[kind], kind).toEqual(want);
    }
  });

  it('objects: impassable natural rock blocks sight (never breakable — CMB-03); tree / ruin / debris give cover; passable landmarks have no row', () => {
    expect(cfg.grid.objects).toEqual({
      rockHill: NATURAL_SIGHT_BLOCK,
      steelVein: NATURAL_SIGHT_BLOCK,
      bedrock: NATURAL_SIGHT_BLOCK,
      tree: { blocksSight: false, cover: 'tree', standPlatform: false },
      ruin: { blocksSight: false, cover: 'ruin', standPlatform: false },
      debris: { blocksSight: false, cover: 'debris', standPlatform: false },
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
    ['barricade', 4, 3],
    ['rampartWood', 5, 3],
    ['gateWood', 5, 7],
    ['floor', 6, 3],
    ['roof', 6, 3],
    ['wire', 7, 3],
  ];
  const impassable1x1 = 'powerPanel';
  const radar = 'alarmRadar';
  const passableKind = BUILDING_KIND_IDS.find((k) => BUILD_CONFIG.buildings[k].passable)!;
  // 개편 R5: a breakable multi-tile building (the 2×4 combat locker is invulnerable now — MAP-121).
  const large: BuildingKindId = 'battery';
  let map = withStructures(base, structures);
  map = withObject(map, 9, 3, 'debris');
  map = withBuilding(map, impassable1x1, 1, 5);
  map = withBuilding(map, radar, 4, 5);
  map = withBuilding(map, passableKind, 6, 5);
  map = withBuilding(map, large, 9, 4, 1); // rotated 1x2 → 2 wide x 1 high
  map = deepFreeze(map);
  const grid = build(map);

  it('shape: width / height and every array of length width × height', () => {
    expect(grid.width).toBe(W);
    expect(grid.height).toBe(H);
    for (const arr of [grid.passable, grid.blocksSight, grid.cover, grid.standCover, grid.standAccuracyBonus, grid.enemyBreakMaxHp]) {
      expect(arr.length).toBe(W * H);
    }
  });

  it('every tile follows the table of its single feature (structure → building → object)', () => {
    for (let i = 0; i < W * H; i++) expectTile(map, grid, i, `tile ${i % W},${Math.floor(i / W)}`);
  });

  it('spot checks of the table rows', () => {
    const at = (x: number, y: number): number => tileAt(W, x, y);
    const hp = (k: 'wall' | 'door' | 'barricade'): number => BUILD_CONFIG.structures[k].maxHp!;
    // wall: impassable, sight block, enemies break it (wall maxHp)
    expect([grid.passable[at(1, 3)], grid.blocksSight[at(1, 3)], grid.enemyBreakMaxHp[at(1, 3)]]).toEqual([0, 1, hp('wall')]);
    // PR-R door (interpretation c′): colonists walk through, enemies must break it (door maxHp)
    expect([grid.passable[at(2, 3)], grid.blocksSight[at(2, 3)], grid.enemyBreakMaxHp[at(2, 3)]]).toEqual([1, 1, hp('door')]);
    // barricade: impassable, see-through cover, enemies break it
    expect([grid.passable[at(4, 3)], grid.blocksSight[at(4, 3)], grid.cover[at(4, 3)], grid.enemyBreakMaxHp[at(4, 3)]]).toEqual([
      0,
      0,
      cfg.cover.barricade,
      hp('barricade'),
    ]);
    // PR-S S2 rampart: colonists walk on it (sight block + stand cover / accuracy), enemies break it (rampart maxHp)
    expect([
      grid.passable[at(5, 3)],
      grid.blocksSight[at(5, 3)],
      grid.standCover[at(5, 3)],
      grid.standAccuracyBonus[at(5, 3)],
      grid.enemyBreakMaxHp[at(5, 3)],
    ]).toEqual([1, 1, cfg.cover.platform, cfg.cover.platformAccuracyBonus, BUILD_CONFIG.structures.rampartWood.maxHp]);
    // PR-S S2 gate: colonists walk through (sight block, no stand bonus), enemies break it (same-tier rampart maxHp)
    expect([grid.passable[at(5, 7)], grid.blocksSight[at(5, 7)], grid.standCover[at(5, 7)], grid.enemyBreakMaxHp[at(5, 7)]]).toEqual([
      1,
      1,
      0,
      BUILD_CONFIG.structures.rampartWood.maxHp,
    ]);
    // floor / roof / wire layers have no combat row
    for (const x of [6, 7]) {
      expect([grid.passable[at(x, 3)], grid.blocksSight[at(x, 3)], grid.cover[at(x, 3)], grid.enemyBreakMaxHp[at(x, 3)]]).toEqual([1, 0, 0, 0]);
    }
    // debris: walkable cover
    expect([grid.passable[at(9, 3)], grid.cover[at(9, 3)], grid.enemyBreakMaxHp[at(9, 3)]]).toEqual([1, cfg.cover.debris, 0]);
    // rock / steel / bedrock block sight, never breakable (CMB-03); tree / ruin cover; berry bush / hatch nothing
    for (const x of [1, 3, 5]) expect([grid.blocksSight[at(x, 1)], grid.enemyBreakMaxHp[at(x, 1)]], `x ${x}`).toEqual([1, 0]);
    expect(grid.cover[at(7, 1)]).toBe(cfg.cover.tree);
    expect(grid.cover[at(9, 1)]).toBe(cfg.cover.ruin);
    for (const x of [11, 13]) {
      expect([grid.passable[at(x, 1)], grid.blocksSight[at(x, 1)], grid.cover[at(x, 1)]], `x ${x}`).toEqual([1, 0, 0]);
    }
    // furniture / passable building — 개편 R5 MAP-121: the power panel is invulnerable, so enemies never break it (0)
    expect([grid.passable[at(1, 5)], grid.cover[at(1, 5)], grid.enemyBreakMaxHp[at(1, 5)], grid.blocksSight[at(1, 5)]]).toEqual([
      0,
      cfg.cover.furniture,
      0,
      0,
    ]);
    expect([grid.blocksSight[at(4, 5)], grid.enemyBreakMaxHp[at(4, 5)], grid.cover[at(4, 5)]]).toEqual([
      0,
      BUILD_CONFIG.buildings[radar].maxHp,
      cfg.cover.furniture,
    ]);
    // a walkable building (bed) stays walkable for enemies too (enemyPassable missing = passable)
    expect([grid.passable[at(6, 5)], grid.cover[at(6, 5)], grid.enemyBreakMaxHp[at(6, 5)]]).toEqual([1, 0, 0]);
  });

  it('a multi-tile building gives its row (and its whole-building maxHp) to every footprint tile (rotation included)', () => {
    const footprint = getBuildingFootprint(map, large, { x: 9, y: 4 }, 1, BUILD_CONFIG)!;
    expect(footprint).toHaveLength(BUILD_CONFIG.buildings[large].size.w * BUILD_CONFIG.buildings[large].size.h);
    for (const i of footprint) {
      expect([grid.passable[i], grid.cover[i], grid.enemyBreakMaxHp[i]], `tile ${i}`).toEqual([
        0,
        cfg.cover.furniture,
        BUILD_CONFIG.buildings[large].maxHp,
      ]);
    }
  });

  it('개편 R5 MAP-121 invulnerable hubs (power panel, combat locker) are never breakable: enemyBreakMaxHp 0 on every footprint tile', () => {
    const hubs = withBuilding(withBuilding(base, 'combatLocker', 9, 4, 1), impassable1x1, 1, 5);
    const g = build(hubs);
    const tiles = [
      ...getBuildingFootprint(hubs, 'combatLocker', { x: 9, y: 4 }, 1, BUILD_CONFIG)!,
      tileAt(W, 1, 5),
    ];
    for (const i of tiles) expect([g.passable[i], g.cover[i], g.enemyBreakMaxHp[i]], `tile ${i}`).toEqual([0, cfg.cover.furniture, 0]);
  });

  it('deterministic and input-pure: same map → same grid; the frozen map is not touched', () => {
    const raw = buildCombatGrid(map, MAP_CONFIG, BUILD_CONFIG, cfg);
    expect(gridFingerprint(buildCombatGrid(map, MAP_CONFIG, BUILD_CONFIG, cfg))).toBe(gridFingerprint(raw));
    expect(build(map)).toEqual(grid);
  });

  it('an empty map is all open (no sight block, no cover, nothing to break)', () => {
    const empty = build(makeMap(blankRows(5, 4)));
    expect(empty.passable.every((v) => v === 1)).toBe(true);
    expect(empty.blocksSight.every((v) => v === 0)).toBe(true);
    expect(empty.cover.every((v) => v === 0)).toBe(true);
    expect(empty.enemyBreakMaxHp.every((v) => v === 0)).toBe(true);
  });
});

describe('PR-S S2 CMB-05 / 10 / 11 / 12 rampart sight lines (derived from the grid table, no new rule)', () => {
  // A 2-thick rampart across a 16 x 5 field: inner column x 6, outer column x 7 (y 0..4); the outside is x >= 8.
  const W = 16;
  const H = 5;
  const at = (x: number, y: number): number => tileAt(W, x, y);
  const rows: [StructureKind, number, number][] = [];
  for (let y = 0; y < H; y++) rows.push(['rampartWood', 6, y], ['rampartWood', 7, y]);
  const grid = buildCombatGrid(withStructures(makeMap(blankRows(W, H)), rows), MAP_CONFIG, BUILD_CONFIG, cfg);

  it('outer-row shooter ↔ enemy outside: open both ways', () => {
    expect(hasLineOfSight(grid, at(7, 2), at(12, 2))).toBe(true);
    expect(hasLineOfSight(grid, at(12, 2), at(7, 2))).toBe(true);
    expect(hasLineOfSight(grid, at(7, 1), at(13, 3))).toBe(true);
  });

  it('inner row and inner ground → outside: blocked by the outer row; outside → inner row: blocked', () => {
    expect(hasLineOfSight(grid, at(6, 2), at(12, 2))).toBe(false);
    expect(hasLineOfSight(grid, at(3, 2), at(12, 2))).toBe(false);
    expect(hasLineOfSight(grid, at(12, 2), at(6, 2))).toBe(false);
  });

  it('a target standing on the outer row gets the stand cover (cover.platform — kept until S3)', () => {
    expect(getEffectiveCover(grid, at(13, 2), at(7, 2), cfg)).toBe(cfg.cover.platform);
    expect(grid.standAccuracyBonus[at(7, 2)]).toBe(cfg.cover.platformAccuracyBonus);
  });
});
