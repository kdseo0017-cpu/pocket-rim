/** CMB-40~44 — anti-cheese B: wide route, bait pillar, contact breach, repair lock (PR-W3-1 1B RED). */
import { describe, expect, it } from 'vitest';
import {
  computeWideTiles,
  createRepairBlockedEvent,
  isBaitPillar,
  isRepairLockedByCombat,
  planContactBreach,
  wideRouteExists,
} from './index';
import type { CombatConfig, CombatGrid, ContactBreachInput } from './types';
import { cfg, gridFingerprint, makeGrid, openGrid, tileAt } from './testHelpers';

const rowTiles = (grid: CombatGrid, y: number): number[] => Array.from({ length: grid.width }, (_, x) => tileAt(grid.width, x, y));

describe('CMB-40 computeWideTiles — the w × w square around the tile is passable (outside = passable)', () => {
  it('an open grid is wide everywhere, edges included', () => {
    expect(Array.from(computeWideTiles(openGrid(5, 4), cfg))).toEqual(new Array(20).fill(1));
  });

  it('one wall makes its 3x3 neighbourhood narrow', () => {
    const g = makeGrid(['.....', '.....', '..W..', '.....', '.....']);
    const wide = computeWideTiles(g, cfg);
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        const near = Math.abs(x - 2) <= 1 && Math.abs(y - 2) <= 1;
        expect(wide[tileAt(5, x, y)], `${x},${y}`).toBe(near ? 0 : 1);
      }
    }
  });

  it('minPassageWidth from the config (5 → the 5x5 square)', () => {
    const g = makeGrid(['.......', '.......', '.......', '...W...', '.......', '.......', '.......']);
    const five: CombatConfig = { ...cfg, breach: { ...cfg.breach, minPassageWidth: 5 } };
    const wide = computeWideTiles(g, five);
    expect(wide[tileAt(7, 1, 1)]).toBe(0);
    expect(wide[tileAt(7, 0, 0)]).toBe(1);
    expect(wide[tileAt(7, 5, 3)]).toBe(0);
    expect(wide[tileAt(7, 6, 3)]).toBe(1);
  });
});

describe('CMB-40 wideRouteExists', () => {
  const field = (gapRow: string): CombatGrid =>
    makeGrid(['...........', '...........', '...........', gapRow, '...........', '...........', '...........']);

  it('a 3-wide gap passes, a 2-wide gap or a full wall does not', () => {
    const three = field('WWWW...WWWW');
    const two = field('WWWW..WWWWW');
    const closed = field('WWWWWWWWWWW');
    for (const [g, ok] of [[three, true], [two, false], [closed, false]] as const) {
      expect(wideRouteExists(g, rowTiles(g, 0), rowTiles(g, 6), cfg)).toBe(ok);
    }
  });

  it('natural rock narrows the route the same way', () => {
    const rock = field('####..#####');
    expect(wideRouteExists(rock, rowTiles(rock, 0), rowTiles(rock, 6), cfg)).toBe(false);
  });

  it('a route around the wall counts; no wide source or goal → false', () => {
    const around = field('WWWWWWW....');
    expect(wideRouteExists(around, rowTiles(around, 0), rowTiles(around, 6), cfg)).toBe(true);
    const g = makeGrid(['.#.', '###', '...']);
    expect(wideRouteExists(g, [tileAt(3, 0, 0)], [tileAt(3, 1, 2)], cfg)).toBe(false);
    const open = openGrid(5, 5);
    expect(wideRouteExists(open, [], [tileAt(5, 1, 1)], cfg)).toBe(false);
    expect(wideRouteExists(open, [tileAt(5, 1, 1)], [], cfg)).toBe(false);
    expect(wideRouteExists(open, [tileAt(5, 2, 2)], [tileAt(5, 2, 2)], cfg)).toBe(true);
  });

  it('never mutates the grid', () => {
    const g = field('WWWW...WWWW');
    const before = gridFingerprint(g);
    wideRouteExists(g, rowTiles(g, 0), rowTiles(g, 6), cfg);
    computeWideTiles(g, cfg);
    expect(gridFingerprint(g)).toBe(before);
  });
});

describe('CMB-41 isBaitPillar — all 8 neighbours inside the grid and passable', () => {
  it('a lone wall in the open is bait; touching another wall, rock or the edge is not', () => {
    const g = makeGrid(['......', '.W....', '......', '...WW.', '......', 'W.....']);
    expect(isBaitPillar(g, tileAt(6, 1, 1))).toBe(true);
    expect(isBaitPillar(g, tileAt(6, 3, 3))).toBe(false);
    expect(isBaitPillar(g, tileAt(6, 0, 5))).toBe(false);
    const rock = makeGrid(['.....', '.W#..', '.....']);
    expect(isBaitPillar(rock, tileAt(5, 1, 1))).toBe(false);
  });
});

describe('CMB-42 planContactBreach — perpendicular detonation of breachable tiles', () => {
  const wall = makeGrid(['...........', '...........', 'WWWWWWWWWWW', '...........', '...........']);
  const W = wall.width;
  const breach = (patch: Partial<ContactBreachInput>): ContactBreachInput => ({
    grid: wall,
    enemyId: 'e7',
    enemyTile: tileAt(W, 5, 1),
    contactTile: tileAt(W, 5, 2),
    breachRequired: true,
    ...patch,
  });

  it('enemy above a wall row → the 3 tiles across the row, row-major, with debris and a breachDetonated draft', () => {
    const tiles = [tileAt(W, 4, 2), tileAt(W, 5, 2), tileAt(W, 6, 2)];
    expect(planContactBreach(breach({}), cfg)).toEqual({
      tiles,
      debrisTiles: tiles,
      event: { kind: 'breachDetonated', payload: { enemyId: 'e7', tiles } },
    });
    // From below: same row.
    expect(planContactBreach(breach({ enemyTile: tileAt(W, 5, 3) }), cfg).tiles).toEqual(tiles);
  });

  it('approach from the side → the column through the contact tile', () => {
    const column = makeGrid(['.....W.....', '.....W.....', '.....W.....', '.....W.....', '.....W.....']);
    const out = planContactBreach(breach({ grid: column, enemyTile: tileAt(W, 4, 2), contactTile: tileAt(W, 5, 2) }), cfg);
    expect(out.tiles).toEqual([tileAt(W, 5, 1), tileAt(W, 5, 2), tileAt(W, 5, 3)]);
  });

  it('only breachable tiles inside the grid are destroyed (natural rock never — CMB-03)', () => {
    const mixed = makeGrid(['...........', '...........', '####W######', '...........', '...........']);
    expect(planContactBreach(breach({ grid: mixed, contactTile: tileAt(W, 4, 2), enemyTile: tileAt(W, 4, 1) }), cfg).tiles).toEqual([
      tileAt(W, 4, 2),
    ]);
    expect(planContactBreach(breach({ contactTile: tileAt(W, 0, 2), enemyTile: tileAt(W, 0, 1) }), cfg).tiles).toEqual([
      tileAt(W, 0, 2),
      tileAt(W, 1, 2),
    ]);
    const barricades = makeGrid(['...........', '...........', 'WWWWBSWWWWW', '...........', '...........']);
    expect(planContactBreach(breach({ grid: barricades }), cfg).tiles).toEqual([tileAt(W, 4, 2), tileAt(W, 5, 2), tileAt(W, 6, 2)]);
  });

  it('no breach unless required, 4-adjacent, breachable and not a bait pillar', () => {
    const none = { tiles: [], debrisTiles: [], event: null };
    expect(planContactBreach(breach({ breachRequired: false }), cfg)).toEqual(none);
    expect(planContactBreach(breach({ enemyTile: tileAt(W, 4, 1) }), cfg)).toEqual(none);
    expect(planContactBreach(breach({ enemyTile: tileAt(W, 5, 0) }), cfg)).toEqual(none);
    const rock = makeGrid(['...........', '...........', '###########', '...........', '...........']);
    expect(planContactBreach(breach({ grid: rock }), cfg)).toEqual(none);
    const pillar = makeGrid(['...........', '...........', '.....W.....', '...........', '...........']);
    expect(planContactBreach(breach({ grid: pillar }), cfg)).toEqual(none);
  });

  it('detonationWidth from the config (5 → contact ± 2)', () => {
    const five: CombatConfig = { ...cfg, breach: { ...cfg.breach, detonationWidth: 5 } };
    expect(planContactBreach(breach({}), five).tiles).toEqual([3, 4, 5, 6, 7].map((x) => tileAt(W, x, 2)));
  });

  it('never mutates the grid', () => {
    const before = gridFingerprint(wall);
    planContactBreach(breach({}), cfg);
    expect(gridFingerprint(wall)).toBe(before);
  });
});

describe('CMB-44 repair lock', () => {
  const lock = cfg.repairLock.ticks;

  it('locked while tick − lastHit < repairLock.ticks; never without a hit', () => {
    expect(isRepairLockedByCombat(null, 500, cfg)).toBe(false);
    expect(isRepairLockedByCombat(100, 100, cfg)).toBe(true);
    expect(isRepairLockedByCombat(100, 100 + lock - 1, cfg)).toBe(true);
    expect(isRepairLockedByCombat(100, 100 + lock, cfg)).toBe(false);
  });

  it('repairBlockedByCombat draft with unlockAtTick = lastHit + ticks', () => {
    expect(createRepairBlockedEvent(42, 7, 100, cfg)).toEqual({
      kind: 'repairBlockedByCombat',
      payload: { tile: 42, buildingId: 7, unlockAtTick: 100 + lock },
    });
    expect(createRepairBlockedEvent(43, null, 0, cfg).payload).toEqual({ tile: 43, buildingId: null, unlockAtTick: lock });
  });
});
