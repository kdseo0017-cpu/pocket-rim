/** CMB-36 — enemy pressure: shootable target, no-target timer, flow-field advance (PR-W3-1 1B RED). */
import { describe, expect, it } from 'vitest';
import type { FlowField } from '../pathfinding/types';
import { hasShootableTarget, planPressureAdvance, stepEnemyPressure } from './index';
import type { CombatConfig, EnemyPressureState } from './types';
import { cfg, makeGrid, tileAt } from './testHelpers';

const W = 30;
const t = (x: number, y = 0): number => tileAt(W, x, y);

describe('CMB-36 hasShootableTarget', () => {
  const grid = makeGrid(['.'.repeat(W), '..........W' + '.'.repeat(W - 11)]);
  const r = cfg.weapons.smg.rangeTiles;

  it('true iff some target is in range with an open line of sight', () => {
    expect(hasShootableTarget(grid, t(0), 'smg', [], cfg)).toBe(false);
    expect(hasShootableTarget(grid, t(0), 'smg', [t(r)], cfg)).toBe(true);
    expect(hasShootableTarget(grid, t(0), 'smg', [t(r + 1)], cfg)).toBe(false);
    expect(hasShootableTarget(grid, t(5, 1), 'smg', [t(12, 1)], cfg)).toBe(false);
    expect(hasShootableTarget(grid, t(5, 1), 'smg', [t(12, 1), t(r + 6)], cfg)).toBe(false);
    expect(hasShootableTarget(grid, t(5, 1), 'smg', [t(12, 1), t(9, 1)], cfg)).toBe(true);
  });

  it('uses the weapon range (a carbine reaches what an smg does not)', () => {
    const far = t(cfg.weapons.carbine.rangeTiles);
    expect(hasShootableTarget(grid, t(0), 'carbine', [far], cfg)).toBe(true);
    expect(hasShootableTarget(grid, t(0), 'smg', [far], cfg)).toBe(false);
  });
});

describe('CMB-36 stepEnemyPressure', () => {
  const s = (n: number): EnemyPressureState => ({ noTargetTicks: n });
  const limit = cfg.pressure.noTargetTicks;

  it('a target resets the timer and never advances', () => {
    expect(stepEnemyPressure(s(limit - 1), true, cfg)).toEqual({ state: s(0), advance: false });
    expect(stepEnemyPressure(s(0), true, cfg)).toEqual({ state: s(0), advance: false });
  });

  it('no target: +1 per tick, advance on reaching noTargetTicks, then reset', () => {
    expect(stepEnemyPressure(s(0), false, cfg)).toEqual({ state: s(1), advance: false });
    expect(stepEnemyPressure(s(limit - 2), false, cfg)).toEqual({ state: s(limit - 1), advance: false });
    expect(stepEnemyPressure(s(limit - 1), false, cfg)).toEqual({ state: s(0), advance: true });
  });

  it('one advance every noTargetTicks ticks without a target', () => {
    let state = s(0);
    const advances: number[] = [];
    for (let tick = 1; tick <= limit * 3; tick++) {
      const out = stepEnemyPressure(state, false, cfg);
      state = out.state;
      if (out.advance) advances.push(tick);
    }
    expect(advances).toEqual([limit, 2 * limit, 3 * limit]);
  });

  it('reads the threshold from the config and never mutates the state', () => {
    const quick: CombatConfig = { ...cfg, pressure: { ...cfg.pressure, noTargetTicks: 3 } };
    const st = s(2);
    expect(stepEnemyPressure(st, false, quick)).toEqual({ state: s(0), advance: true });
    expect(st).toEqual(s(2));
  });
});

describe('CMB-36 planPressureAdvance — follow nextTile up to advanceTiles steps', () => {
  // A 6x1 corridor flowing right to the goal at x = 5; tile 0 is unreachable (-1).
  const field: FlowField = {
    width: 6,
    height: 1,
    distance: Float32Array.from([Infinity, 4, 3, 2, 1, 0]),
    nextTile: Int32Array.from([-1, 2, 3, 4, 5, -1]),
  };

  it('two steps along the field, stopping at a goal or an unreachable tile', () => {
    expect(planPressureAdvance(field, 1, cfg)).toEqual([2, 3]);
    expect(planPressureAdvance(field, 4, cfg)).toEqual([5]);
    expect(planPressureAdvance(field, 5, cfg)).toEqual([]);
    expect(planPressureAdvance(field, 0, cfg)).toEqual([]);
  });

  it('advanceTiles from the config', () => {
    const long: CombatConfig = { ...cfg, pressure: { ...cfg.pressure, advanceTiles: 3 } };
    expect(planPressureAdvance(field, 1, long)).toEqual([2, 3, 4]);
    expect(planPressureAdvance(field, 1, cfg)).toHaveLength(cfg.pressure.advanceTiles);
  });
});
