/** CMB-01 / 10 / 11 / 14 — distance, Bresenham line of sight, directional effective cover, smoke (PR-W3-1 1B RED). */
import { describe, expect, it } from 'vitest';
import {
  getEffectiveCover,
  getSmokeAccuracyMultiplier,
  hasLineOfSight,
  isTileInSmoke,
  tileDistance,
  traceSightLine,
} from './index';
import type { CombatConfig, SmokeArea } from './types';
import { cfg, gridFingerprint, makeGrid, openGrid, tileAt, xyOf } from './testHelpers';

const W = 12;
const t = (x: number, y: number): number => tileAt(W, x, y);
const xy = (tiles: readonly number[]): (readonly [number, number])[] => tiles.map((i) => xyOf(W, i));

describe('CMB-01 tileDistance — Euclidean between tile centres', () => {
  it('3-4-5, symmetric, 0 on the same tile, diagonal √2', () => {
    expect(tileDistance(W, t(0, 0), t(3, 4))).toBe(5);
    expect(tileDistance(W, t(3, 4), t(0, 0))).toBe(5);
    expect(tileDistance(W, t(7, 2), t(7, 2))).toBe(0);
    expect(tileDistance(W, t(1, 1), t(2, 2))).toBeCloseTo(Math.SQRT2, 12);
    expect(tileDistance(W, t(0, 5), t(9, 5))).toBe(9);
  });

  it('uses the width to decode row-major indices', () => {
    expect(tileDistance(5, tileAt(5, 0, 0), tileAt(5, 4, 3))).toBe(5);
    expect(tileDistance(20, tileAt(20, 4, 0), tileAt(20, 0, 3))).toBe(5);
  });
});

describe('CMB-10 traceSightLine — all-octant integer Bresenham, S → T', () => {
  it('straight and diagonal lines include both ends in walking order', () => {
    expect(xy(traceSightLine(W, t(0, 0), t(4, 0)))).toEqual([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]);
    expect(xy(traceSightLine(W, t(2, 5), t(2, 2)))).toEqual([[2, 5], [2, 4], [2, 3], [2, 2]]);
    expect(xy(traceSightLine(W, t(0, 0), t(3, 3)))).toEqual([[0, 0], [1, 1], [2, 2], [3, 3]]);
    expect(xy(traceSightLine(W, t(5, 5), t(5, 5)))).toEqual([[5, 5]]);
  });

  it('standard form: e2 = 2·err, x step when e2 >= dy, y step when e2 <= dx (both = diagonal step)', () => {
    // dx = 4, dy = -2: err 2 → (1,1) → (2,1) → (3,2) → (4,2).
    expect(xy(traceSightLine(W, t(0, 0), t(4, 2)))).toEqual([[0, 0], [1, 1], [2, 1], [3, 2], [4, 2]]);
    // The reverse direction is its own line (defined from the shooter): (4,2) → (3,1) → (2,1) → (1,0) → (0,0).
    expect(xy(traceSightLine(W, t(4, 2), t(0, 0)))).toEqual([[4, 2], [3, 1], [2, 1], [1, 0], [0, 0]]);
  });

  it('every step moves to an 8-neighbour and the line has max(|dx|, |dy|) + 1 tiles', () => {
    const pairs: [number, number, number, number][] = [
      [0, 0, 11, 3],
      [11, 0, 0, 7],
      [3, 9, 8, 0],
      [6, 6, 1, 2],
      [0, 9, 2, 0],
    ];
    for (const [x0, y0, x1, y1] of pairs) {
      const line = xy(traceSightLine(W, t(x0, y0), t(x1, y1)));
      expect(line[0]).toEqual([x0, y0]);
      expect(line[line.length - 1]).toEqual([x1, y1]);
      expect(line).toHaveLength(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) + 1);
      for (let k = 1; k < line.length; k++) {
        const [ax, ay] = line[k - 1]!;
        const [bx, by] = line[k]!;
        expect(Math.max(Math.abs(bx - ax), Math.abs(by - ay)), `${x0},${y0}->${x1},${y1} step ${k}`).toBe(1);
      }
    }
  });
});

describe('CMB-10 hasLineOfSight — blocked by a blocksSight tile strictly between the ends', () => {
  const grid = makeGrid([
    '............',
    '.#..........',
    '............',
    '......W.....',
    '............',
    '............',
  ]);

  it('a wall on the line blocks; a see-through barricade does not', () => {
    expect(hasLineOfSight(grid, tileAt(W, 0, 3), tileAt(W, 11, 3))).toBe(false);
    expect(hasLineOfSight(grid, tileAt(W, 0, 4), tileAt(W, 11, 4))).toBe(true);
    const see = makeGrid(['......B.....']);
    expect(hasLineOfSight(see, tileAt(W, 0, 0), tileAt(W, 11, 0))).toBe(true);
  });

  it('ends are excluded: adjacent tiles and a blocking target / shooter tile still see each other', () => {
    expect(hasLineOfSight(grid, tileAt(W, 5, 3), tileAt(W, 6, 3))).toBe(true);
    expect(hasLineOfSight(grid, tileAt(W, 6, 3), tileAt(W, 9, 3))).toBe(true);
    expect(hasLineOfSight(grid, tileAt(W, 2, 3), tileAt(W, 6, 3))).toBe(true);
    expect(hasLineOfSight(grid, tileAt(W, 0, 0), tileAt(W, 1, 1))).toBe(true);
    expect(hasLineOfSight(grid, tileAt(W, 4, 4), tileAt(W, 4, 4))).toBe(true);
  });

  it('direction matters: the line is traced from the shooter', () => {
    // (0,0) → (4,2) passes (1,1) (rock); (4,2) → (0,0) passes (3,1), (2,1), (1,0) only.
    expect(hasLineOfSight(grid, tileAt(W, 0, 0), tileAt(W, 4, 2))).toBe(false);
    expect(hasLineOfSight(grid, tileAt(W, 4, 2), tileAt(W, 0, 0))).toBe(true);
  });

  it('never mutates the grid', () => {
    const before = gridFingerprint(grid);
    hasLineOfSight(grid, tileAt(W, 0, 3), tileAt(W, 11, 3));
    expect(gridFingerprint(grid)).toBe(before);
  });
});

describe('CMB-11 getEffectiveCover — directional, point-blank null, max of front / stand cover', () => {
  const d0 = cfg.pointBlankMaxTiles;

  it('the front tile (the line tile right before the target) gives its cover', () => {
    const g = makeGrid(['.....B......']);
    expect(getEffectiveCover(g, tileAt(W, 0, 0), tileAt(W, 6, 0), cfg)).toBe(cfg.cover.barricade);
    // Cover behind the target (away from the shooter) does not count.
    expect(getEffectiveCover(g, tileAt(W, 0, 0), tileAt(W, 4, 0), cfg)).toBe(0);
    // Shot from the other side: (5,0) is now in front of (4,0).
    expect(getEffectiveCover(g, tileAt(W, 11, 0), tileAt(W, 4, 0), cfg)).toBe(cfg.cover.barricade);
  });

  it('distance <= pointBlankMaxTiles → 0, just above → cover applies', () => {
    const g = makeGrid(['....B.......']);
    const targetTile = tileAt(W, 5, 0);
    expect(getEffectiveCover(g, tileAt(W, 5 - d0, 0), targetTile, cfg)).toBe(0);
    expect(getEffectiveCover(g, tileAt(W, 5 - d0 - 1, 0), targetTile, cfg)).toBe(cfg.cover.barricade);
    // Diagonal 2-2: distance 2√2 > 2 → not point blank.
    const diag = makeGrid(['............', '............', '............', '....B.......', '.....P......']);
    expect(getEffectiveCover(diag, tileAt(W, 3, 2), tileAt(W, 5, 4), cfg)).toBe(
      Math.max(cfg.cover.barricade, cfg.cover.platform),
    );
  });

  it('the front tile of a diagonal line is its second-to-last Bresenham tile', () => {
    // (0,0) → (4,2): line (0,0) (1,1) (2,1) (3,2) (4,2) → front = (3,2).
    const front = makeGrid(['............', '............', '...B........']);
    const side = makeGrid(['............', '...B........', '............']);
    expect(getEffectiveCover(front, tileAt(W, 0, 0), tileAt(W, 4, 2), cfg)).toBe(cfg.cover.barricade);
    expect(getEffectiveCover(side, tileAt(W, 0, 0), tileAt(W, 4, 2), cfg)).toBe(0);
  });

  it('stand cover (platform) applies alone and does not stack with the front cover (max)', () => {
    const plat = makeGrid(['......P.....']);
    expect(getEffectiveCover(plat, tileAt(W, 0, 0), tileAt(W, 6, 0), cfg)).toBe(cfg.cover.platform);
    const both = makeGrid(['.....BP.....']);
    expect(getEffectiveCover(both, tileAt(W, 0, 0), tileAt(W, 6, 0), cfg)).toBe(Math.max(cfg.cover.barricade, cfg.cover.platform));
    const debrisOnPlatform = makeGrid(['.....DP.....']);
    expect(getEffectiveCover(debrisOnPlatform, tileAt(W, 0, 0), tileAt(W, 6, 0), cfg)).toBe(
      Math.max(cfg.cover.debris, cfg.cover.platform),
    );
  });

  it('pointBlankMaxTiles is read from the config', () => {
    const g = makeGrid(['....B.......']);
    const far: CombatConfig = { ...cfg, pointBlankMaxTiles: 4 };
    expect(getEffectiveCover(g, tileAt(W, 2, 0), tileAt(W, 5, 0), cfg)).toBe(cfg.cover.barricade);
    expect(getEffectiveCover(g, tileAt(W, 2, 0), tileAt(W, 5, 0), far)).toBe(0);
  });

  it('an open grid gives 0 everywhere', () => {
    const g = openGrid(W, 4);
    expect(getEffectiveCover(g, tileAt(W, 0, 0), tileAt(W, 11, 3), cfg)).toBe(0);
  });
});

describe('CMB-14 smoke', () => {
  const area: SmokeArea = { center: t(5, 5), radius: cfg.personalSmoke.radius, expiresAtTick: 100 };

  it('isTileInSmoke: distance <= radius while tick < expiresAtTick', () => {
    expect(isTileInSmoke(W, t(5, 5), [area], 0)).toBe(true);
    // √5 ≈ 2.236 <= 2.5; 3 > 2.5
    expect(isTileInSmoke(W, t(7, 6), [area], 0)).toBe(true);
    expect(isTileInSmoke(W, t(8, 5), [area], 0)).toBe(false);
    expect(isTileInSmoke(W, t(5, 5), [area], 99)).toBe(true);
    expect(isTileInSmoke(W, t(5, 5), [area], 100)).toBe(false);
    expect(isTileInSmoke(W, t(5, 5), [], 0)).toBe(false);
    const exact: SmokeArea = { center: t(5, 5), radius: 3, expiresAtTick: 100 };
    expect(isTileInSmoke(W, t(8, 5), [exact], 0)).toBe(true);
    const other: SmokeArea = { center: t(0, 0), radius: 1, expiresAtTick: 10 };
    expect(isTileInSmoke(W, t(8, 5), [other, exact], 0)).toBe(true);
  });

  it('getSmokeAccuracyMultiplier: shooter in smoke wins, else target in smoke, else 1', () => {
    const inside = t(5, 5);
    const outside = t(0, 0);
    const m = (s: number, tg: number, tick = 0): number => getSmokeAccuracyMultiplier(W, s, tg, [area], tick, cfg);
    expect(m(outside, outside)).toBe(1);
    expect(m(outside, inside)).toBe(1 - cfg.smoke.intoSmokeAccuracyPenalty);
    expect(m(inside, outside)).toBe(1 - cfg.smoke.fromSmokeAccuracyPenalty);
    expect(m(inside, t(6, 5))).toBe(1 - cfg.smoke.fromSmokeAccuracyPenalty);
    expect(m(outside, inside, 100)).toBe(1);
  });

  it('never mutates the smoke list', () => {
    const areas = [area];
    const before = JSON.stringify(areas);
    getSmokeAccuracyMultiplier(W, t(0, 0), t(5, 5), areas, 0, cfg);
    isTileInSmoke(W, t(5, 5), areas, 0);
    expect(JSON.stringify(areas)).toBe(before);
  });
});
