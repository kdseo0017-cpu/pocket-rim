/**
 * 개편 R6 AST — magnetic aim (AST-10~16), hold grace (AST-15) and assist config (1B RED tests).
 */
import { describe, expect, it } from 'vitest';
import { ASSIST_CONFIG } from '../../data/assistConfig';
import { applyHoldGrace, resolveAim } from './index';
import type { AimCandidate, AimConfig, AimResolution, ResolveAimInput } from './types';

const cfg: AimConfig = ASSIST_CONFIG;

const enemy = (id: string, x: number, y: number, threatRank = 1): AimCandidate => ({
  id,
  faction: 'enemy',
  tile: y * 20 + x,
  threatRank,
  alive: true,
  incapacitated: false,
});
const ally = (id: string, x: number, y: number): AimCandidate => ({
  id,
  faction: 'colonist',
  tile: y * 20 + x,
  threatRank: 0,
  alive: true,
  incapacitated: false,
});

const input = (patch: Partial<ResolveAimInput>): ResolveAimInput => ({
  shape: 'circleAttack',
  point: { x: 5.5, y: 5.5 },
  width: 20,
  height: 20,
  radiusTiles: 3,
  candidates: [],
  ...patch,
});

describe('R6 AST config (only place the [T] values are pinned)', () => {
  it('magnet values are within the documented initial values; no AST-07 OFF settings exist', () => {
    expect(cfg.magnet).toEqual({ snapRadiusPx: 44, snapAngleDeg: 30, holdGraceMs: 150 });
    expect('settings' in cfg).toBe(false);
    expect('defaults' in cfg).toBe(false);
  });
});

describe('AST-10/11 circleAttack (AST-11/16)', () => {
  it('no candidate → clamped/input point tile as the centre', () => {
    expect(resolveAim(input({}), cfg)).toEqual({ shape: 'circleAttack', tile: 5 * 20 + 5, targetId: null, dir: null, segment: null });
  });

  it('includes a candidate exactly on the radius boundary and excludes just outside it', () => {
    const boundary = enemy('e1', 8, 5); // distance 3 from (5.5,5.5) → exactly 2.5? use point 5.5,5.5 and tile 8,5 centre 8.5 => 3
    const outside = enemy('e2', 9, 5);
    const r = resolveAim(input({ candidates: [outside, boundary], radiusTiles: 3 }), cfg);
    expect(r.targetId).toBe('e1');
    expect(r.tile).toBe(5 * 20 + 8);
  });

  it('threat rank wins over distance, distance wins over input order, and equal distance ties keep input order', () => {
    const nearLow = enemy('near', 6, 5, 1);
    const farHigh = enemy('high', 8, 5, 4);
    expect(resolveAim(input({ candidates: [nearLow, farHigh] }), cfg).targetId).toBe('high');
    const a = enemy('a', 7, 5, 2);
    const b = enemy('b', 4, 5, 2); // same distance (1.5), both rank 2; a is farther? centre 7.5=2, 4.5=1 → b closer
    expect(resolveAim(input({ candidates: [a, b] }), cfg).targetId).toBe('b');
    const c = enemy('c', 7, 5, 2);
    const d = enemy('d', 4, 5, 2);
    expect(resolveAim(input({ point: { x: 6.0, y: 5.5 }, candidates: [c, d] }), cfg).targetId).toBe('c');
  });

  it('clamps the input point to rangeTiles from the nearest powered fortification origin before snapping', () => {
    // origin tile (0,0) centre (0.5,0.5); range 12 → point at (20.5,0.5) clamps to (12.5,0.5).
    const atRange = enemy('in', 12, 0, 1); // centre 12.5,0.5
    const beyond = enemy('out', 14, 0, 9); // inside the snap radius of the clamped point but 14 > 12 from the origin
    const r = resolveAim(
      input({ point: { x: 20.5, y: 0.5 }, origins: [0], rangeTiles: 12, candidates: [atRange, beyond], radiusTiles: 3 }),
      cfg,
    );
    expect(r.targetId).toBe('in');
    expect(r.tile).toBe(12);
    // no candidate at the clamped point → tile 12
    expect(resolveAim(input({ point: { x: 20.5, y: 0.5 }, origins: [0], rangeTiles: 12 }), cfg).tile).toBe(12);
    // regression (independent review B-2): only an out-of-range enemy near the clamped point → no snap (the world
    // would reject a 14-tile aim with invalidAim)
    expect(
      resolveAim(input({ point: { x: 20.5, y: 0.5 }, origins: [0], rangeTiles: 12, candidates: [beyond], radiusTiles: 3 }), cfg),
    ).toMatchObject({ targetId: null, tile: 12 });
  });
});

describe('AST-12 circleDefense and AST-13 line and AST-14 single', () => {
  it('circleDefense picks the nearest ally (ties input order), ignoring enemies', () => {
    const a = ally('a', 6, 5);
    const b = ally('b', 4, 5);
    const e = enemy('e', 5, 5, 9);
    const r = resolveAim(input({ shape: 'circleDefense', candidates: [a, b, e], radiusTiles: 3 }), cfg);
    expect(r.tile).toBe(5 * 20 + 6);
    expect(r.targetId).toBe('a');
    expect(resolveAim(input({ shape: 'circleDefense', point: { x: 5.0, y: 5.5 }, candidates: [a, b] }), cfg).targetId).toBe('b');
  });

  it('line snaps to the highest threat enemy inside the angle window and falls back to the input direction', () => {
    const origin = 0;
    const straight = enemy('straight', 5, 0, 1);
    const angled = enemy('angled', 5, 4, 5); // ~38.7° > snapAngleDeg 30
    const r = resolveAim(
      input({ shape: 'line', originTile: origin, point: { x: 10.5, y: 0.5 }, direction: { x: 1, y: 0 }, rangeTiles: 10, radiusTiles: 1, candidates: [straight, angled] }),
      cfg,
    );
    expect(r.targetId).toBe('straight');
    expect(r.dir).not.toBeNull();
    expect(r.dir!.x).toBeGreaterThan(0);
    expect(r.dir!.y).toBe(0);
    const none = resolveAim(
      input({ shape: 'line', originTile: origin, point: { x: 10.5, y: 0.5 }, direction: { x: 1, y: 0 }, rangeTiles: 10, radiusTiles: 1, candidates: [] }),
      cfg,
    );
    expect(none.targetId).toBeNull();
    expect(none.dir).toEqual({ x: 1, y: 0 });
  });

  it('single without a candidate is unconfirmable (targetId null, tile null); with one it records the id', () => {
    expect(resolveAim(input({ shape: 'single', candidates: [] }), cfg)).toEqual({
      shape: 'single',
      tile: null,
      targetId: null,
      dir: null,
      segment: null,
    });
    const e = enemy('e1', 6, 5, 1);
    expect(resolveAim(input({ shape: 'single', candidates: [e] }), cfg).targetId).toBe('e1');
  });
});

describe('AST-15 / R6 rampartSegment and hold grace', () => {
  it('rampartSegment snaps to the nearest powered fort tile inside snapRadiusTiles and records its connected segment', () => {
    const segments = { 10: [10, 11, 12], 11: [10, 11, 12], 12: [10, 11, 12] };
    const r = resolveAim(
      input({ shape: 'rampartSegment', point: { x: 11.6, y: 0.5 }, radiusTiles: 1, snapRadiusTiles: 2, origins: [10, 11, 12], segmentsByTile: segments }),
      cfg,
    );
    expect(r).toEqual({ shape: 'rampartSegment', tile: 11, targetId: null, dir: null, segment: [10, 11, 12] });
    expect(resolveAim(input({ shape: 'rampartSegment', point: { x: 19.5, y: 19.5 }, snapRadiusTiles: 2, origins: [10] }), cfg).tile).toBeNull();
  });

  it('hold grace keeps the previous target only while the new resolution has none and elapsed < holdGraceMs', () => {
    const prev: AimResolution = { shape: 'circleAttack', tile: 5, targetId: 'e1', dir: null, segment: null };
    const nextNo: AimResolution = { shape: 'circleAttack', tile: 6, targetId: null, dir: null, segment: null };
    const nextYes: AimResolution = { shape: 'circleAttack', tile: 7, targetId: 'e2', dir: null, segment: null };
    expect(applyHoldGrace(prev, nextNo, cfg.magnet.holdGraceMs - 1, cfg)).toBe(prev);
    expect(applyHoldGrace(prev, nextNo, cfg.magnet.holdGraceMs, cfg)).toBe(nextNo);
    expect(applyHoldGrace(prev, nextYes, 1, cfg)).toBe(nextYes);
    expect(applyHoldGrace(null, nextNo, 1, cfg)).toBe(nextNo);
  });

  it('never mutates inputs', () => {
    const candidates = Object.freeze([Object.freeze(enemy('e1', 6, 5))]);
    const req = Object.freeze(input({ candidates }));
    expect(() => resolveAim(req, cfg)).not.toThrow();
    expect(() => applyHoldGrace(null, { shape: 'circleAttack', tile: 1, targetId: null, dir: null, segment: null }, 0, cfg)).not.toThrow();
  });
});
