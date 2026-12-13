/**
 * PR-R CMB-46 enemy break-through grid · CMB-47 structure attack (1B RED) and CMB-44 repair lock (PR-W3-1, kept).
 * CMB-40~42 (wide route, bait pillar, contact breach) and CMB-60·61 (gate) are abolished — the regression block below
 * pins that their API is gone. Break HP / costPerHp in the flow-field fixtures are FIXTURE values (local constants +
 * a local config), so the rule is pinned without depending on the [T] tuning; the config spec test pins the [T] values.
 */
import { describe, expect, it } from 'vitest';
import { computeFlowField } from '../pathfinding';
import type { FlowField, PathGrid } from '../pathfinding/types';
import * as combat from './index';
import {
  buildEnemyPathGrid,
  createRepairBlockedEvent,
  createStructureAttackEvents,
  isRepairLockedByCombat,
  planStructureAttack,
} from './index';
import { WEAPON_IDS } from './types';
import type { CombatConfig, CombatGrid, StructureAttackOutcome } from './types';
import { cfg, gridFingerprint, makeGrid, structureMaxHp, tileAt } from './testHelpers';

const num = (a: ArrayLike<boolean | number>): number[] => Array.from(a, (v) => Number(v));

/** Fixture break HP (not the [T] tuning): a wall-like and a door-like feature. */
const WALL_HP = 300;
const DOOR_HP = 180;
/** Fixture config: costPerHp 0.1 → wall 31, door 19 (the PR-R 1A worked example). */
const fixtureCfg: CombatConfig = { ...cfg, breach: { ...cfg.breach, costPerHp: 0.1 } };
const WALL_COST = 1 + WALL_HP * 0.1;
const DOOR_COST = 1 + DOOR_HP * 0.1;

/**
 * makeGrid with fixture break HP: `W` → WALL_HP, `G` (door — colonist-walkable, the S2 gate stand-in) → DOOR_HP;
 * every other legend cell keeps its enemyBreakMaxHp (rock / open = 0).
 */
function fixtureGrid(rows: readonly string[]): CombatGrid {
  const grid = makeGrid(rows);
  const hp = new Float64Array(grid.width * grid.height);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      hp[y * grid.width + x] = ch === 'W' ? WALL_HP : ch === 'G' ? DOOR_HP : 0;
    }),
  );
  return { ...grid, enemyBreakMaxHp: hp };
}

const ones = (n: number): Float32Array => new Float32Array(n).fill(1);

/** The tiles an enemy walks from `start` following the flow field (start excluded, goal included). */
function walk(field: FlowField, start: number): number[] {
  const out: number[] = [];
  let tile = start;
  for (let guard = 0; guard < 10_000; guard++) {
    const next = field.nextTile[tile] ?? -1;
    if (next < 0) return out;
    out.push(next);
    tile = next;
  }
  throw new Error('flow field loops');
}

describe('PR-R CMB-46 buildEnemyPathGrid(grid, openCost, config) — enemy break-through grid (PTH-12)', () => {
  // x: 0 1 2 3 4
  //    . W # G .
  const grid = fixtureGrid(['.W#G.', '.....']);
  const openCost = Float32Array.from([1, 1, 1, 1, 2, 1, 1, 1, 1, 0.5]);

  it('passable = walk-through tiles OR breakable tiles; natural rock stays blocked', () => {
    const g = buildEnemyPathGrid(grid, openCost, fixtureCfg);
    expect(g.width).toBe(grid.width);
    expect(g.height).toBe(grid.height);
    expect(num(g.passable)).toEqual([1, 1, 0, 1, 1, 1, 1, 1, 1, 1]);
  });

  it('moveCost: walk-through = openCost[i]; breakable = 1 + enemyBreakMaxHp × costPerHp (whatever openCost says)', () => {
    const g = buildEnemyPathGrid(grid, openCost, fixtureCfg);
    const cost = num(g.moveCost);
    expect(cost[0]).toBe(1);
    expect(cost[4]).toBe(2);
    expect(cost[9]).toBe(0.5);
    expect(cost[1]).toBeCloseTo(WALL_COST, 10);
    // the door is colonist-walkable (passable 1) but an enemy pays the break cost, not openCost (interpretation c′)
    expect(num(grid.passable)[3]).toBe(1);
    expect(cost[3]).toBeCloseTo(DOOR_COST, 10);
    // no one-way moves yet (S2 fills exitBlocked for ramparts)
    expect(g.exitBlocked).toBeUndefined();
  });

  it('costPerHp comes from the config (0.5 → 1 + 300 × 0.5)', () => {
    const half: CombatConfig = { ...cfg, breach: { ...cfg.breach, costPerHp: 0.5 } };
    expect(num(buildEnemyPathGrid(grid, openCost, half).moveCost)[1]).toBeCloseTo(1 + WALL_HP * 0.5, 10);
  });

  it('the shipped grid legend uses the BuildConfig maxHp × the [T] costPerHp', () => {
    const real = makeGrid(['.WG']);
    const cost = num(buildEnemyPathGrid(real, ones(3), cfg).moveCost);
    expect(cost[1]).toBeCloseTo(1 + structureMaxHp('wall') * cfg.breach.costPerHp, 6);
    expect(cost[2]).toBeCloseTo(1 + structureMaxHp('door') * cfg.breach.costPerHp, 6);
  });

  it('deterministic and input-pure; a number[] openCost equals a Float32Array one', () => {
    const before = gridFingerprint(grid);
    const costBefore = Array.from(openCost);
    const a = buildEnemyPathGrid(grid, openCost, fixtureCfg);
    const b = buildEnemyPathGrid(grid, Array.from(openCost), fixtureCfg);
    expect([num(a.passable), num(a.moveCost)]).toEqual([num(b.passable), num(b.moveCost)]);
    expect(gridFingerprint(grid)).toBe(before);
    expect(Array.from(openCost)).toEqual(costBefore);
  });
});

describe('PR-R CMB-46 consequences on the enemy flow field (no extra rule — PTH-08 over the enemy grid)', () => {
  /** Flow field of the enemy grid toward `goal`, open tiles cost 1. */
  const flowOf = (grid: CombatGrid, goal: number): { readonly g: PathGrid; readonly field: FlowField } => {
    const g = buildEnemyPathGrid(grid, ones(grid.width * grid.height), fixtureCfg);
    return { g, field: computeFlowField(g, [goal]) };
  };

  // A sealed box (x 1..7, y 1..5) around the goal g(4,3); the spawn s(12,3) is east of it.
  //   x: 0123456789012
  const sealed = (doorAtTop: boolean): string[] => [
    '.............',
    doorAtTop ? '.WWWGWWW.....' : '.WWWWWWW.....',
    '.W.....W.....',
    '.W.....W.....',
    '.W.....W.....',
    '.W.....W.....',
    '.WWWWWWW.....',
    '.............',
  ];
  const W = 13;
  const goal = tileAt(W, 4, 3);
  const spawn = tileAt(W, 12, 3);

  it('a base sealed by walls only: the enemy breaks the CHEAPEST point — the nearest wall (no unreachable stall)', () => {
    const { field } = flowOf(fixtureGrid(sealed(false)), goal);
    // east wall (7,3): 4 open steps + the wall + 3 open steps
    expect(field.distance[spawn]).toBeCloseTo(4 + WALL_COST + 3, 6);
    const path = walk(field, spawn);
    expect(path).toContain(tileAt(W, 7, 3));
    expect(path[path.length - 1]).toBe(goal);
  });

  it('door vs wall: the same sealed base with a door in the north side → the enemy goes for the weaker door', () => {
    const { field } = flowOf(fixtureGrid(sealed(true)), goal);
    // (12,3) → (8,3) 4 · → (8,0) 3 · → (4,0) 4 = 11 open steps, the door (4,1), then (4,2) (4,3)
    expect(field.distance[spawn]).toBeCloseTo(11 + DOOR_COST + 2, 6);
    const path = walk(field, spawn);
    expect(path).toContain(tileAt(W, 4, 1));
    expect(path).not.toContain(tileAt(W, 7, 3));
  });

  /**
   * A 1-wide corridor y = 1 (x 0..16) with a wall at x = 8 and a U-shaped detour of depth `depth` from x = 6 down and
   * back up at x = 10. Detour cost 2·depth + 4 vs through the wall WALL_COST + 3.
   */
  const corridor = (depth: number): string[] => {
    const rows: string[] = ['#'.repeat(17), 'g.......W.......s'];
    for (let d = 1; d <= depth; d++) {
      const row = [...'#'.repeat(17)];
      row[6] = '.';
      row[10] = '.';
      if (d === depth) for (let x = 6; x <= 10; x++) row[x] = '.';
      rows.push(row.join(''));
    }
    rows.push('#'.repeat(17));
    return rows.map((r) => r.replace('g', '.').replace('s', '.'));
  };

  it('a detour cheaper than the break cost is walked around — the wall is never entered', () => {
    const depth = 2; // 2·2 + 4 = 8 < 34
    const grid = fixtureGrid(corridor(depth));
    const { field } = flowOf(grid, tileAt(17, 0, 1));
    const path = walk(field, tileAt(17, 16, 1));
    expect(path).not.toContain(tileAt(17, 8, 1));
    expect(field.distance[tileAt(17, 16, 1)]).toBe(16 - 4 + 2 * depth + 4);
  });

  it('a detour longer than the break cost → the enemy breaks through the wall instead', () => {
    const depth = 20; // 2·20 + 4 = 44 > 34
    const grid = fixtureGrid(corridor(depth));
    const { field } = flowOf(grid, tileAt(17, 0, 1));
    const path = walk(field, tileAt(17, 16, 1));
    expect(path).toContain(tileAt(17, 8, 1));
    expect(field.distance[tileAt(17, 16, 1)]).toBeCloseTo(15 + WALL_COST, 6);
  });

  it('a lone pillar in the open is walked around (the old CMB-41 bait pillar falls out of the cost)', () => {
    const rows = ['.......', '...W...', '.......'];
    const grid = fixtureGrid(rows);
    const { field } = flowOf(grid, tileAt(7, 0, 1));
    const path = walk(field, tileAt(7, 6, 1));
    expect(path).not.toContain(tileAt(7, 3, 1));
    expect(field.distance[tileAt(7, 6, 1)]).toBe(6 + 2);
  });

  it('deterministic: two builds give the same field (ties up → left → right → down, PTH-08)', () => {
    const grid = fixtureGrid(sealed(false));
    const a = flowOf(grid, goal).field;
    const b = flowOf(grid, goal).field;
    expect(num(a.nextTile)).toEqual(num(b.nextTile));
    expect(num(a.distance)).toEqual(num(b.distance));
  });
});

describe('PR-R CMB-47 planStructureAttack(weapon, tick, nextShotTick, config) — the CMB-18 beat, no rng', () => {
  it('tick < nextShotTick → waits (fired false, damage 0, nextShotTick unchanged)', () => {
    for (const w of WEAPON_IDS) {
      expect(planStructureAttack(w, 99, 100, cfg), w).toEqual({ fired: false, damage: 0, nextShotTick: 100 });
    }
  });

  it('tick ≥ nextShotTick → one cycle: shotsPerCycle × structureDamage, nextShotTick = tick + cycleTicks', () => {
    for (const w of WEAPON_IDS) {
      const s = cfg.weapons[w];
      const want = { fired: true, damage: s.shotsPerCycle * s.structureDamage, nextShotTick: 0 };
      expect(planStructureAttack(w, 100, 100, cfg), w).toEqual({ ...want, nextShotTick: 100 + s.cycleTicks });
      expect(planStructureAttack(w, 250, 0, cfg), w).toEqual({ ...want, nextShotTick: 250 + s.cycleTicks });
    }
  });

  it('structureDamage comes from the config (×2 → ×2)', () => {
    const doubled: CombatConfig = {
      ...cfg,
      weapons: { ...cfg.weapons, carbine: { ...cfg.weapons.carbine, structureDamage: cfg.weapons.carbine.structureDamage * 2 } },
    };
    const s = cfg.weapons.carbine;
    expect(planStructureAttack('carbine', 0, 0, doubled).damage).toBe(s.shotsPerCycle * s.structureDamage * 2);
  });
});

describe('PR-R CMB-47 / CMB-70 createStructureAttackEvents(outcome)', () => {
  const base: StructureAttackOutcome = { enemyId: 'e2', tile: 42, applied: 27, hpLeft: 273, destroyed: null };

  it('a survived hit → one structureAttacked { enemyId, tile, damage: applied, hpLeft }', () => {
    expect(createStructureAttackEvents(base)).toEqual([
      { kind: 'structureAttacked', payload: { enemyId: 'e2', tile: 42, damage: 27, hpLeft: 273 } },
    ]);
  });

  it('a destroying hit → structureAttacked (hpLeft 0) then structureDestroyed { enemyId, kind, tiles }', () => {
    const outcome: StructureAttackOutcome = { ...base, applied: 12, hpLeft: 0, destroyed: { kind: 'door', tiles: [42] } };
    expect(createStructureAttackEvents(outcome)).toEqual([
      { kind: 'structureAttacked', payload: { enemyId: 'e2', tile: 42, damage: 12, hpLeft: 0 } },
      { kind: 'structureDestroyed', payload: { enemyId: 'e2', kind: 'door', tiles: [42] } },
    ]);
  });

  it('nothing hit (applied 0, not destroyed) → no draft', () => {
    expect(createStructureAttackEvents({ ...base, applied: 0, hpLeft: 0 })).toEqual([]);
  });
});

describe('PR-R regression — the contact breach and the gate are gone (CMB-40~42 · 60·61 🗑)', () => {
  it('no wide-route / bait-pillar / contact-breach / gate function is exported', () => {
    for (const name of [
      'computeWideTiles',
      'wideRouteExists',
      'isBaitPillar',
      'planContactBreach',
      'isInGateHalfDisc',
      'listGateHalfDiscTiles',
      'evaluateGate',
    ]) {
      expect(name in combat, name).toBe(false);
    }
  });

  it('the breach config block holds only costPerHp (minPassageWidth / detonationWidth 🗑)', () => {
    expect(Object.keys(cfg.breach)).toEqual(['costPerHp']);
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
