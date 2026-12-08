/** CMB-60 — gate 9-tile half-disc: Euclidean <= radius on the outward open half-plane (PR-W3-1 1B RED). */
import { describe, expect, it } from 'vitest';
import { isInGateHalfDisc, listGateHalfDiscTiles } from './index';
import type { CombatConfig, GateOutward } from './types';
import { cfg, tileAt } from './testHelpers';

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
