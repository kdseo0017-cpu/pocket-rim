/** CMB-60 — gate 9-tile half-disc: Euclidean <= radius on the outward open half-plane (PR-W3-1 1B RED). */
import { describe, expect, it } from 'vitest';
import { evaluateGate, isInGateHalfDisc, listGateHalfDiscTiles } from './index';
import type { CombatConfig, CombatGrid, GateOutward } from './types';
import { cfg, gridFingerprint, makeGrid, openGrid, tileAt } from './testHelpers';

const W = 25;
const H = 25;
const at = (x: number, y: number): number => tileAt(W, x, y);
const R = cfg.gate.halfDiscRadius;
const DIR: Readonly<Record<GateOutward, readonly [number, number]>> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

describe('CMB-60 isInGateHalfDisc', () => {
  const gate = at(12, 12);

  it('outward up: distance <= R and strictly on the outward side', () => {
    expect(isInGateHalfDisc(W, gate, 'up', at(12, 12 - R), cfg)).toBe(true);
    expect(isInGateHalfDisc(W, gate, 'up', at(12, 12 - R - 1), cfg)).toBe(false);
    expect(isInGateHalfDisc(W, gate, 'up', gate, cfg)).toBe(false);
    expect(isInGateHalfDisc(W, gate, 'up', at(15, 12), cfg)).toBe(false);
    expect(isInGateHalfDisc(W, gate, 'up', at(12, 13), cfg)).toBe(false);
    expect(isInGateHalfDisc(W, gate, 'up', at(12, 11), cfg)).toBe(true);
    // 6² + 6² = 72 <= 81; 7² + 6² = 85 > 81.
    expect(isInGateHalfDisc(W, gate, 'up', at(18, 6), cfg)).toBe(true);
    expect(isInGateHalfDisc(W, gate, 'up', at(19, 6), cfg)).toBe(false);
  });

  it('every direction uses its own half-plane', () => {
    for (const dir of ['up', 'down', 'left', 'right'] as const) {
      const [dx, dy] = DIR[dir];
      expect(isInGateHalfDisc(W, gate, dir, at(12 + dx * 3, 12 + dy * 3), cfg), dir).toBe(true);
      expect(isInGateHalfDisc(W, gate, dir, at(12 - dx * 3, 12 - dy * 3), cfg), dir).toBe(false);
      expect(isInGateHalfDisc(W, gate, dir, at(12 + dy * 3, 12 + dx * 3), cfg), `${dir} sideways`).toBe(false);
    }
  });

  it('radius from the config', () => {
    const small: CombatConfig = { ...cfg, gate: { ...cfg.gate, halfDiscRadius: 3 } };
    expect(isInGateHalfDisc(W, gate, 'up', at(12, 8), small)).toBe(false);
    expect(isInGateHalfDisc(W, gate, 'up', at(12, 9), small)).toBe(true);
  });
});

describe('CMB-60 listGateHalfDiscTiles', () => {
  it('= every in-grid tile accepted by isInGateHalfDisc, row-major ascending', () => {
    for (const dir of ['up', 'down', 'left', 'right'] as const) {
      for (const g of [at(12, 12), at(3, 20), at(0, 0)]) {
        const all = Array.from({ length: W * H }, (_, i) => i).filter((i) => {
          const [gx, gy] = [g % W, Math.floor(g / W)];
          const [x, y] = [i % W, Math.floor(i / W)];
          const [dx, dy] = DIR[dir];
          return (x - gx) ** 2 + (y - gy) ** 2 <= R * R && (x - gx) * dx + (y - gy) * dy > 0;
        });
        expect(listGateHalfDiscTiles(W, H, g, dir, cfg), `${dir} @${g}`).toEqual(all);
      }
    }
  });

  it('a gate in the open with radius 9 sees (N(9) − 19) / 2 lattice tiles', () => {
    let disc = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= R * R) disc++;
    expect(listGateHalfDiscTiles(W, H, at(12, 12), 'down', cfg)).toHaveLength((disc - (2 * R + 1)) / 2);
  });

  it('a gate on the edge facing out of the map has no tiles inside the grid', () => {
    expect(listGateHalfDiscTiles(W, H, at(12, 0), 'up', cfg)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// CMB-61 gate open-ratio validation (PR-W3-2A, OQ-306) — 1B RED
// ---------------------------------------------------------------------------------------------------------------------

describe('CMB-61 evaluateGate', () => {
  it('[F] thresholds 40% · 45 tiles (config spec)', () => {
    expect(cfg.gate.minOpenRatio).toBe(0.4);
    expect(cfg.gate.minOpenTiles).toBe(45);
  });

  /** Radius 3 half-disc 'up' of (12, 12) = rows 9..11: 5 + 5 + 1 = 11 tiles (geometry from CMB-60). */
  const small: CombatConfig = { ...cfg, gate: { halfDiscRadius: 3, minOpenRatio: 0.4, minOpenTiles: 5 } };
  const gate = { tile: at(12, 12), outward: 'up' as const };
  const disc = listGateHalfDiscTiles(W, H, gate.tile, 'up', small);
  const rows = (patch: Readonly<Record<number, string>>): string[] =>
    Array.from({ length: H }, (_, y) => patch[y] ?? '.'.repeat(W));
  const full = (ch: string): string => ch.repeat(W);

  it('open field: every half-disc tile is open (ratio 1, valid)', () => {
    expect(disc).toHaveLength(11);
    expect(evaluateGate(openGrid(W, H), gate, small)).toEqual({
      valid: true,
      openTiles: 11,
      eligibleTiles: 11,
      openRatio: 1,
      reason: null,
    });
  });

  it('the real config on an open field: the whole radius-9 half-disc is open', () => {
    const n = listGateHalfDiscTiles(W, H, gate.tile, 'up', cfg).length;
    expect(n).toBeGreaterThanOrEqual(cfg.gate.minOpenTiles);
    expect(evaluateGate(openGrid(W, H), gate, cfg)).toEqual({ valid: true, openTiles: n, eligibleTiles: n, openRatio: 1, reason: null });
  });

  it("gate tile impassable or outside the grid → 'gateBlocked'", () => {
    const blocked = makeGrid(rows({ 12: '.'.repeat(12) + 'W' + '.'.repeat(12) }));
    expect(evaluateGate(blocked, gate, small)).toMatchObject({ valid: false, reason: 'gateBlocked' });
    expect(evaluateGate(openGrid(W, H), { tile: W * H, outward: 'up' }, small)).toMatchObject({ valid: false, reason: 'gateBlocked' });
    expect(evaluateGate(openGrid(W, H), { tile: -1, outward: 'up' }, small)).toMatchObject({ valid: false, reason: 'gateBlocked' });
  });

  it('natural rock (impassable, not breachable) leaves the denominator; player walls stay in it', () => {
    const rock = evaluateGate(makeGrid(rows({ 10: full('#') })), gate, small);
    expect(rock.eligibleTiles).toBe(6);
    expect(rock.openTiles).toBe(6);
    expect(rock.valid).toBe(true);
    const walls = evaluateGate(makeGrid(rows({ 10: full('W') })), gate, small);
    expect(walls.eligibleTiles).toBe(11);
    expect(walls.openTiles).toBe(6);
    expect(walls.openRatio).toBeCloseTo(6 / 11, 12);
    expect(walls.valid).toBe(true);
  });

  it("reason order: 'lowOpenRatio' before 'fewOpenTiles'", () => {
    const low = evaluateGate(makeGrid(rows({ 10: full('W'), 11: full('W') })), gate, small);
    expect(low).toMatchObject({ valid: false, openTiles: 1, eligibleTiles: 11, reason: 'lowOpenRatio' });
    const strict: CombatConfig = { ...small, gate: { ...small.gate, minOpenTiles: 7 } };
    expect(evaluateGate(makeGrid(rows({ 10: full('W') })), gate, strict)).toMatchObject({
      valid: false,
      openTiles: 6,
      reason: 'fewOpenTiles',
    });
  });

  it('opening rule: a courtyard reached only through a 2-wide gap has no open tiles; a 3-wide gap opens it', () => {
    // courtyard rows 5..11 sealed by walls (row 4 with a gap, row 12 with only the gate, side columns 0 / 24)
    const side = 'W' + '.'.repeat(W - 2) + 'W';
    const courtyard = (gapFrom: number, gapWidth: number): CombatGrid =>
      makeGrid(
        rows({
          4: 'W'.repeat(gapFrom) + '.'.repeat(gapWidth) + 'W'.repeat(W - gapFrom - gapWidth),
          5: side,
          6: side,
          7: side,
          8: side,
          9: side,
          10: side,
          11: side,
          12: 'W'.repeat(12) + '.' + 'W'.repeat(12),
        }),
      );
    const narrow = evaluateGate(courtyard(11, 2), gate, small);
    expect(narrow).toMatchObject({ valid: false, openTiles: 0, eligibleTiles: 11, openRatio: 0, reason: 'lowOpenRatio' });
    const wide = evaluateGate(courtyard(11, 3), gate, small);
    expect(wide).toMatchObject({ valid: true, openTiles: 11, eligibleTiles: 11, reason: null });
  });

  it('no eligible tile → openRatio 0 (no division by zero)', () => {
    const got = evaluateGate(openGrid(W, H), { tile: at(12, 0), outward: 'up' }, small);
    expect(got).toMatchObject({ valid: false, eligibleTiles: 0, openTiles: 0, openRatio: 0, reason: 'lowOpenRatio' });
  });

  it('does not mutate the grid', () => {
    const grid = makeGrid(rows({ 10: full('W') }));
    const before = gridFingerprint(grid);
    evaluateGate(grid, gate, small);
    expect(gridFingerprint(grid)).toBe(before);
  });
});
