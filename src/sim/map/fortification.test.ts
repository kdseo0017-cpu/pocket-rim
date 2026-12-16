/**
 * PR-S S2 ramparts · gates · climbing (docs/spec/map.md §4-10 MAP-75 ~ MAP-81, revised MAP-21 / 24 / 25 / 26 / 27 / 71,
 * PTH-12). The [T] values (HP · cost · work · gate multiplier) are pinned ONLY in the 'config spec' block; every other
 * test derives its numbers from buildConfig.
 *
 * Geometry used below (20 x 16 soil map, hatch H at (9, 8)):
 *   ring inner ground = x 6..12, y 5..10; the 2-tile band around it = x 4..14, y 3..12 (outer row on the rectangle edge);
 *   the gate = x 13..14, y 7..8 on the east band.
 */
import { describe, expect, it } from 'vitest';
import { computeRegionGraph, computeRegions, canReachRegion, findPath } from '../pathfinding';
import type { PathGrid } from '../pathfinding';
import {
  classifyFortEdge,
  completeBlueprint,
  completeHarvest,
  computeColonistExitBlocked,
  computeOutwardMasks,
  damageStructureAt,
  designate,
  getDesignationWork,
  getFortificationTier,
  getFortTileInfo,
  getMissingCost,
  getStructureTotalCost,
  getStructureTotalWork,
  getUpgradeTarget,
  isTilePassable,
  placeBlueprints,
  placeUpgradeBlueprints,
} from './index';
import { ALL_DIRTY, bcfg, blankRows, CLEAN, deepFreeze, makeMap, mcfg } from './testHelpers';
import { CARDINAL_BIT, STRUCTURE_KINDS } from './types';
import type { Blueprint, MapFortificationApi, MapState, ResourceAmounts, StructureKind, TileIndex, TilePos } from './types';
import { EXIT_BLOCK } from '../pathfinding/types';

// Contract conformance: the module exports every MapFortificationApi function with its declared signature.
const API: MapFortificationApi = {
  getFortificationTier,
  getUpgradeTarget,
  getStructureTotalCost,
  getStructureTotalWork,
  computeOutwardMasks,
  placeUpgradeBlueprints,
  classifyFortEdge,
  computeColonistExitBlocked,
  getFortTileInfo,
};

// ---------------------------------------------------------------------------
// Fixtures (state construction only)
// ---------------------------------------------------------------------------

const W = 20;
const H = 16;
const ix = (x: number, y: number): number => y * W + x;
const rowsWithHatch = (w: number, h: number, hx: number, hy: number): string[] =>
  blankRows(w, h).map((row, y) => (y === hy ? `${row.slice(0, hx)}H${row.slice(hx + 1)}` : row));
const BLANK = makeMap(rowsWithHatch(W, H, 9, 8));
const { north: N, east: E, south: S, west: Wb } = CARDINAL_BIT;

interface Rect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}
/** Tiles of the `t`-thick band just outside `inner` (row-major). */
function bandTiles(inner: Rect, t: number): TilePos[] {
  const out: TilePos[] = [];
  for (let y = inner.y0 - t; y <= inner.y1 + t; y++) {
    for (let x = inner.x0 - t; x <= inner.x1 + t; x++) {
      if (x < inner.x0 || x > inner.x1 || y < inner.y0 || y > inner.y1) out.push({ x, y });
    }
  }
  return out;
}
/** Expected enclosure mask of a band tile: the faces on the outer rectangle edge. */
function outerMask(inner: Rect, t: number, p: TilePos): number {
  return (
    (p.y === inner.y0 - t ? N : 0) | (p.x === inner.x1 + t ? E : 0) | (p.y === inner.y1 + t ? S : 0) | (p.x === inner.x0 - t ? Wb : 0)
  );
}
const INNER: Rect = { x0: 6, y0: 5, x1: 12, y1: 10 };
const RING = bandTiles(INNER, 2);
const GATE: readonly TilePos[] = [
  { x: 13, y: 7 },
  { x: 14, y: 7 },
  { x: 13, y: 8 },
  { x: 14, y: 8 },
];
const isGate = (p: TilePos): boolean => GATE.some((g) => g.x === p.x && g.y === p.y);

/** Completed fortifications set directly with their facing entries (test setup only, like withStructures). */
function withFort(map: MapState, placements: readonly (readonly [StructureKind, number, number, number])[]): MapState {
  const building = [...map.structures.building];
  const facingByTile: Record<string, number> = { ...map.facingByTile };
  for (const [kind, x, y, facing] of placements) {
    building[y * map.width + x] = kind;
    facingByTile[String(y * map.width + x)] = facing;
  }
  return deepFreeze({ ...map, structures: { ...map.structures, building }, facingByTile });
}
const withBlueprints = (map: MapState, bps: readonly Blueprint[]): MapState => {
  const blueprints = { ...map.blueprints };
  for (const bp of bps) blueprints[`building:${bp.tile}`] = bp;
  return deepFreeze({ ...map, blueprints });
};
const bpOf = (kind: StructureKind, tile: TileIndex, facing?: number): Blueprint => ({
  kind,
  tile,
  rotation: 0,
  delivered: {},
  workDone: 0,
  ...(facing === undefined ? {} : { facing }),
});
/** Completed wooden ring + the east wooden gate, every tile with its expected facing. */
const RING_WITH_GATE = withFort(
  BLANK,
  RING.map((p) => (isGate(p) ? (['gateWood', p.x, p.y, E] as const) : (['rampartWood', p.x, p.y, outerMask(INNER, 2, p)] as const))),
);
const RING_NO_GATE = withFort(
  BLANK,
  RING.map((p) => ['rampartWood', p.x, p.y, outerMask(INNER, 2, p)] as const),
);
const idx = (ps: readonly TilePos[]): TileIndex[] => ps.map((p) => ix(p.x, p.y));
const sumCosts = (costs: readonly ResourceAmounts[]): ResourceAmounts => {
  const out: Record<string, number> = {};
  for (const c of costs) for (const [r, n] of Object.entries(c)) out[r] = (out[r] ?? 0) + (n ?? 0);
  return out;
};
const FORT_KINDS = STRUCTURE_KINDS.filter((k) => bcfg.structures[k].fortification !== undefined);
const chainOf = (kind: StructureKind): StructureKind[] => {
  const chain: StructureKind[] = [kind];
  let cur = bcfg.structures[kind].upgradeOf;
  while (cur !== undefined) {
    chain.push(cur);
    cur = bcfg.structures[cur].upgradeOf;
  }
  return chain;
};

// ---------------------------------------------------------------------------
// MAP-75 registry
// ---------------------------------------------------------------------------

describe('PR-S S2 config spec — MAP-75 rampart / gate registry ([T] values pinned here only)', () => {
  it('[T] 1A candidates: HP 1500 · 3000 · 6000, cost wood 4 · +stone 6 · +steel 4, work 100 · 120 · 160, gate × 2', () => {
    const s = bcfg.structures;
    expect([s.rampartWood.maxHp, s.rampartStone.maxHp, s.rampartSteel.maxHp]).toEqual([1500, 3000, 6000]);
    expect([s.rampartWood.cost, s.rampartStone.cost, s.rampartSteel.cost]).toEqual([{ wood: 4 }, { stone: 6 }, { steel: 4 }]);
    expect([s.rampartWood.workTicks, s.rampartStone.workTicks, s.rampartSteel.workTicks]).toEqual([100, 120, 160]);
    expect(bcfg.gateCostMultiplier).toBe(2);
  });

  it('six kinds (three tiers each), the firing platform is gone; fortification role and upgrade chain', () => {
    expect(FORT_KINDS).toEqual(['rampartWood', 'rampartStone', 'rampartSteel', 'gateWood', 'gateStone', 'gateSteel']);
    expect(STRUCTURE_KINDS).not.toContain('firingPlatform');
    const s = bcfg.structures;
    expect(FORT_KINDS.map((k) => s[k].fortification)).toEqual(['rampart', 'rampart', 'rampart', 'gate', 'gate', 'gate']);
    expect(FORT_KINDS.map((k) => s[k].upgradeOf)).toEqual([undefined, 'rampartWood', 'rampartStone', undefined, 'gateWood', 'gateStone']);
  });

  it('common properties: building layer, colonists pass, enemies break, no room boundary, conducts, roof support, defence, hurdle 0', () => {
    for (const kind of FORT_KINDS) {
      expect(bcfg.structures[kind], kind).toMatchObject({
        layer: 'building',
        passable: true,
        enemyPassable: false,
        roomBoundary: false,
        conductsPower: true,
        roofSupport: true,
        defense: true,
        skillHurdle: 0,
      });
    }
  });

  it('research (2026-12-14 correction, revamp spec Q10): wood · stone tiers from the start, the steel tier after baseDefense', () => {
    const s = bcfg.structures;
    expect(FORT_KINDS.map((k) => s[k].requiredResearch)).toEqual([null, null, 'baseDefense', null, null, 'baseDefense']);
  });

  it('gate of a tier = same-tier rampart HP and work, cost = rampart cost × gateCostMultiplier (interpretation o)', () => {
    const pairs = [
      ['rampartWood', 'gateWood'],
      ['rampartStone', 'gateStone'],
      ['rampartSteel', 'gateSteel'],
    ] as const;
    for (const [rampart, gate] of pairs) {
      const r = bcfg.structures[rampart];
      const g = bcfg.structures[gate];
      expect(g.maxHp, gate).toBe(r.maxHp);
      expect(g.workTicks, gate).toBe(r.workTicks);
      const want: Record<string, number> = {};
      for (const [res, n] of Object.entries(r.cost)) want[res] = (n ?? 0) * bcfg.gateCostMultiplier;
      expect(g.cost, gate).toEqual(want);
    }
  });

  it('invariants over every structure: upgradeOf keeps role + layer, at most one next tier, no cycle, HP rises with the tier', () => {
    const s = bcfg.structures;
    for (const kind of STRUCTURE_KINDS) {
      const from = s[kind].upgradeOf;
      if (from === undefined) continue;
      expect(s[from].fortification, kind).toBe(s[kind].fortification);
      expect(s[from].layer, kind).toBe(s[kind].layer);
      expect(s[kind].maxHp ?? 0, kind).toBeGreaterThan(s[from].maxHp ?? 0);
      expect(chainOf(kind).length, kind).toBeLessThanOrEqual(STRUCTURE_KINDS.length);
    }
    for (const kind of STRUCTURE_KINDS) {
      expect(STRUCTURE_KINDS.filter((k) => s[k].upgradeOf === kind).length, kind).toBeLessThanOrEqual(1);
    }
  });
});

describe('MAP-75 / MAP-78 tier · next tier · cumulative cost and work', () => {
  it('getFortificationTier = 1 + chain length; ordinary structures are tier 1', () => {
    expect(FORT_KINDS.map((k) => getFortificationTier(k, bcfg))).toEqual([1, 2, 3, 1, 2, 3]);
    for (const kind of ['wall', 'door', 'barricade', 'floor'] as const) expect(getFortificationTier(kind, bcfg), kind).toBe(1);
  });

  it('getUpgradeTarget: wood → stone → steel → null (both families); ordinary structures → null', () => {
    expect(FORT_KINDS.map((k) => getUpgradeTarget(k, bcfg))).toEqual(['rampartStone', 'rampartSteel', null, 'gateStone', 'gateSteel', null]);
    for (const kind of ['wall', 'door', 'barricade', 'roof'] as const) expect(getUpgradeTarget(kind, bcfg), kind).toBeNull();
  });

  it('getStructureTotalCost / Work add up the chain (own values without a chain)', () => {
    for (const kind of STRUCTURE_KINDS) {
      const chain = chainOf(kind);
      expect(getStructureTotalCost(kind, bcfg), kind).toEqual(sumCosts(chain.map((k) => bcfg.structures[k].cost)));
      expect(getStructureTotalWork(kind, bcfg), kind).toBe(chain.reduce((sum, k) => sum + bcfg.structures[k].workTicks, 0));
    }
    expect(getStructureTotalCost('rampartSteel', bcfg)).toEqual(
      sumCosts([bcfg.structures.rampartWood.cost, bcfg.structures.rampartStone.cost, bcfg.structures.rampartSteel.cost]),
    );
    expect(getStructureTotalCost('wall', bcfg)).toEqual(bcfg.structures.wall.cost);
  });
});

// ---------------------------------------------------------------------------
// MAP-77 outward masks
// ---------------------------------------------------------------------------

describe('MAP-77 computeOutwardMasks', () => {
  it('auto, a closed 2-thick ring: only the outer row faces out (corners two bits), the inner row faces nothing', () => {
    const masks = computeOutwardMasks(BLANK, 'rampartWood', idx(RING), 'auto', bcfg);
    expect(Object.keys(masks).length).toBe(RING.length);
    for (const p of RING) expect(masks[ix(p.x, p.y)], `${p.x},${p.y}`).toBe(outerMask(INNER, 2, p));
    expect(masks[ix(4, 3)]).toBe(N | Wb);
    expect(masks[ix(5, 4)]).toBe(0);
  });

  it('auto, two separate rings: each ring is judged on its own (the other ring is not part of the barrier)', () => {
    const w = 28;
    const h = 24;
    const map = makeMap(rowsWithHatch(w, h, 13, 11));
    const at = (p: TilePos): number => p.y * w + p.x;
    const innerA: Rect = { x0: 10, y0: 8, x1: 16, y1: 14 };
    const innerB: Rect = { x0: 5, y0: 3, x1: 21, y1: 19 };
    const ringA = bandTiles(innerA, 2);
    const ringB = bandTiles(innerB, 2);
    const withA = withFort(map, ringA.map((p) => ['rampartWood', p.x, p.y, outerMask(innerA, 2, p)] as const));
    const withB = withFort(map, ringB.map((p) => ['rampartWood', p.x, p.y, outerMask(innerB, 2, p)] as const));
    // the outer ring around an existing inner ring
    const outer = computeOutwardMasks(withA, 'rampartWood', ringB.map(at), 'auto', bcfg);
    for (const p of ringB) expect(outer[at(p)], `B ${p.x},${p.y}`).toBe(outerMask(innerB, 2, p));
    // the inner ring inside an existing outer ring
    const inner = computeOutwardMasks(withB, 'rampartWood', ringA.map(at), 'auto', bcfg);
    for (const p of ringA) expect(inner[at(p)], `A ${p.x},${p.y}`).toBe(outerMask(innerA, 2, p));
  });

  it('auto, an open line: the faces pointing away from the hatch, d · (tile − hatch) > 0 (0 is not outward)', () => {
    const line: TilePos[] = [];
    for (let y = 3; y <= 4; y++) for (let x = 5; x <= 12; x++) line.push({ x, y });
    const masks = computeOutwardMasks(BLANK, 'rampartWood', idx(line), 'auto', bcfg);
    for (const p of line) {
      const want = (p.y === 3 ? N : 0) | (p.x === 5 ? Wb : 0) | (p.x === 12 ? E : 0);
      expect(masks[ix(p.x, p.y)], `${p.x},${p.y}`).toBe(want);
    }
  });

  it('an arrow: the bit of that side wherever that neighbour is not part of the barrier (or off the grid)', () => {
    const line: TilePos[] = [];
    for (let y = 3; y <= 4; y++) for (let x = 5; x <= 12; x++) line.push({ x, y });
    const south = computeOutwardMasks(BLANK, 'rampartWood', idx(line), 'south', bcfg);
    for (const p of line) expect(south[ix(p.x, p.y)], `${p.x},${p.y}`).toBe(p.y === 4 ? S : 0);
    const west = computeOutwardMasks(BLANK, 'rampartWood', idx(line), 'west', bcfg);
    for (const p of line) expect(west[ix(p.x, p.y)], `${p.x},${p.y}`).toBe(p.x === 5 ? Wb : 0);
    const edge = computeOutwardMasks(BLANK, 'rampartWood', [ix(0, 0)], 'north', bcfg);
    expect(edge).toEqual({ [ix(0, 0)]: N });
  });

  it('existing fortifications chained to the input join the barrier (completed and blueprints)', () => {
    const chunk = GATE; // fill the 2x2 east gap of a ring with ramparts
    const ringMinus = RING.filter((p) => !isGate(p));
    const completed = withFort(BLANK, ringMinus.map((p) => ['rampartWood', p.x, p.y, outerMask(INNER, 2, p)] as const));
    const want = { [ix(13, 7)]: 0, [ix(14, 7)]: E, [ix(13, 8)]: 0, [ix(14, 8)]: E };
    expect(computeOutwardMasks(completed, 'rampartWood', idx(chunk), 'auto', bcfg)).toEqual(want);
    const asBlueprints = withBlueprints(BLANK, ringMinus.map((p) => bpOf('rampartWood', ix(p.x, p.y), outerMask(INNER, 2, p))));
    expect(computeOutwardMasks(asBlueprints, 'rampartWood', idx(chunk), 'auto', bcfg)).toEqual(want);
    // alone (no ring around) the same 2x2 is an open line judged from the hatch
    expect(computeOutwardMasks(BLANK, 'rampartWood', idx(chunk), 'auto', bcfg)).toEqual({
      [ix(13, 7)]: N,
      [ix(14, 7)]: N | E,
      [ix(13, 8)]: 0,
      [ix(14, 8)]: E,
    });
  });

  it('a gate: every input tile gets ONE bit — the most frequent direction among the per-tile masks', () => {
    const ringMinus = RING.filter((p) => !isGate(p));
    const map = withFort(BLANK, ringMinus.map((p) => ['rampartWood', p.x, p.y, outerMask(INNER, 2, p)] as const));
    const masks = computeOutwardMasks(map, 'gateWood', idx(GATE), 'auto', bcfg);
    for (const p of GATE) expect(masks[ix(p.x, p.y)], `${p.x},${p.y}`).toBe(E);
  });

  it('a gate: ties go N → E → S → W (a lone 2x2 east of the hatch: E 2 · S 2 → E)', () => {
    const lone: TilePos[] = [
      { x: 14, y: 8 },
      { x: 15, y: 8 },
      { x: 14, y: 9 },
      { x: 15, y: 9 },
    ];
    const masks = computeOutwardMasks(BLANK, 'gateWood', idx(lone), 'auto', bcfg);
    for (const p of lone) expect(masks[ix(p.x, p.y)], `${p.x},${p.y}`).toBe(E);
  });

  it('a gate with no outward bit at all: the major axis of (centroid − hatch) (ties: horizontal)', () => {
    // A 2x2 gate fully wrapped by ramparts has no non-barrier neighbour.
    const wrap = (gx: number, gy: number): MapState => {
      const tiles: [StructureKind, number, number, number][] = [];
      for (let y = gy - 1; y <= gy + 2; y++) {
        for (let x = gx - 1; x <= gx + 2; x++) {
          const inGate = x >= gx && x <= gx + 1 && y >= gy && y <= gy + 1;
          if (!inGate) tiles.push(['rampartWood', x, y, 0]);
        }
      }
      return withFort(BLANK, tiles);
    };
    const gateAt = (gx: number, gy: number): TileIndex[] => [ix(gx, gy), ix(gx + 1, gy), ix(gx, gy + 1), ix(gx + 1, gy + 1)];
    const oneBit = (gx: number, gy: number): number[] =>
      Object.values(computeOutwardMasks(wrap(gx, gy), 'gateWood', gateAt(gx, gy), 'auto', bcfg));
    expect(oneBit(14, 8)).toEqual([E, E, E, E]); // centroid (14.5, 8.5) − (9, 8): east
    expect(oneBit(9, 2)).toEqual([N, N, N, N]); // (9.5, 2.5) − (9, 8): north
    expect(oneBit(2, 9)).toEqual([Wb, Wb, Wb, Wb]); // (2.5, 9.5): west
    expect(oneBit(9, 12)).toEqual([S, S, S, S]); // (9.5, 12.5): south
    expect(oneBit(8, 7)).toEqual([Wb, Wb, Wb, Wb]); // (8.5, 7.5) − (9, 8) = (−0.5, −0.5): tie → horizontal → west
  });

  it('a gate with an arrow takes that side on every tile', () => {
    const masks = computeOutwardMasks(BLANK, 'gateWood', idx(GATE), 'north', bcfg);
    for (const p of GATE) expect(masks[ix(p.x, p.y)]).toBe(N);
  });

  it('a non-fortification kind → {}; out-of-grid tiles are omitted; pure (input untouched)', () => {
    expect(computeOutwardMasks(BLANK, 'wall', idx(RING), 'auto', bcfg)).toEqual({});
    const masks = computeOutwardMasks(BLANK, 'rampartWood', [-1, W * H, ix(1, 1)], 'auto', bcfg);
    expect(Object.keys(masks)).toEqual([String(ix(1, 1))]);
    const before = JSON.stringify(RING_NO_GATE);
    computeOutwardMasks(RING_NO_GATE, 'rampartWood', idx(RING), 'auto', bcfg);
    expect(JSON.stringify(RING_NO_GATE)).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// MAP-21 / MAP-27 / MAP-76 placement and completion
// ---------------------------------------------------------------------------

describe('MAP-21 / MAP-27 / MAP-76 fortification blueprints carry facing; completion stores it', () => {
  it('placeBlueprints writes facing = computeOutwardMasks over the ACCEPTED tiles (rejected tiles left out)', () => {
    const rows = rowsWithHatch(W, H, 9, 8);
    rows[3] = `....R${rows[3]!.slice(5)}`; // rock hill on the ring corner (4, 3)
    const map = makeMap(rows);
    const r = placeBlueprints(map, 'rampartWood', RING, mcfg, bcfg, 'auto');
    expect(r.rejected).toEqual([{ tile: { x: 4, y: 3 }, reason: 'naturalObject' }]); // TileRejection.tile = TilePos
    const accepted = idx(RING).filter((t) => t !== ix(4, 3));
    const want = computeOutwardMasks(map, 'rampartWood', accepted, 'auto', bcfg);
    expect(r.placed.length).toBe(accepted.length);
    for (const t of accepted) expect(r.map.blueprints[`building:${t}`]?.facing, String(t)).toBe(want[t]);
  });

  it('outward defaults to auto; an arrow is passed through', () => {
    const auto = placeBlueprints(BLANK, 'rampartWood', RING, mcfg, bcfg);
    for (const p of RING) expect(auto.map.blueprints[`building:${ix(p.x, p.y)}`]?.facing).toBe(outerMask(INNER, 2, p));
    const east = placeBlueprints(BLANK, 'rampartWood', [{ x: 2, y: 2 }], mcfg, bcfg, 'east');
    expect(east.map.blueprints[`building:${ix(2, 2)}`]?.facing).toBe(E);
  });

  it('other kinds never get facing (the outward argument is ignored)', () => {
    const r = placeBlueprints(BLANK, 'wall', [{ x: 2, y: 2 }], mcfg, bcfg, 'north');
    expect('facing' in (r.map.blueprints[`building:${ix(2, 2)}`] ?? {})).toBe(false);
  });

  it('an upgrade tier is never placed on bare ground: notUpgradable after outOfBounds, before every other reason', () => {
    const rows = rowsWithHatch(W, H, 9, 8);
    rows[2] = `..T${rows[2]!.slice(3)}`;
    const map = makeMap(rows);
    for (const kind of FORT_KINDS.filter((k) => bcfg.structures[k].upgradeOf !== undefined)) {
      const r = placeBlueprints(map, kind, [{ x: 1, y: 1 }, { x: -1, y: 0 }, { x: 2, y: 2 }], mcfg, bcfg);
      expect(r.placed, kind).toEqual([]);
      expect(r.rejected.map((x) => x.reason), kind).toEqual(['notUpgradable', 'outOfBounds', 'notUpgradable']);
      expect(r.map, kind).toBe(map);
    }
  });

  it('completion copies facing into facingByTile (0 too); non-fortifications add no entry', () => {
    const placed = placeBlueprints(BLANK, 'rampartWood', [{ x: 2, y: 2 }, { x: 3, y: 2 }], mcfg, bcfg, 'north');
    let map = placed.map;
    for (const key of placed.placed) map = completeBlueprint(map, key, bcfg);
    expect(map.facingByTile).toEqual({ [String(ix(2, 2))]: N, [String(ix(3, 2))]: N });
    const zero = placeBlueprints(BLANK, 'rampartWood', [{ x: 2, y: 2 }], mcfg, bcfg, 'auto');
    const inner = withFort(BLANK, [
      ['rampartWood', 1, 2, 0],
      ['rampartWood', 3, 2, 0],
      ['rampartWood', 2, 1, 0],
      ['rampartWood', 2, 3, 0],
    ]);
    const wrapped = placeBlueprints(inner, 'rampartWood', [{ x: 2, y: 2 }], mcfg, bcfg, 'auto');
    const done = completeBlueprint(wrapped.map, wrapped.placed[0] ?? '', bcfg);
    expect(done.facingByTile[String(ix(2, 2))]).toBe(0);
    expect(zero.placed).toHaveLength(1);
    const wall = placeBlueprints(BLANK, 'wall', [{ x: 2, y: 2 }], mcfg, bcfg);
    expect(completeBlueprint(wall.map, wall.placed[0] ?? '', bcfg).facingByTile).toEqual({});
  });

  it('a completed rampart blocks another new one (layerOccupied — upgrades go through placeUpgradeBlueprints)', () => {
    const r = placeBlueprints(RING_NO_GATE, 'rampartWood', [{ x: 4, y: 3 }], mcfg, bcfg);
    expect(r.rejected.map((x) => x.reason)).toEqual(['layerOccupied']);
  });
});

// ---------------------------------------------------------------------------
// MAP-78 upgrades · MAP-24 / 25 / 26 / 71
// ---------------------------------------------------------------------------

describe('MAP-78 placeUpgradeBlueprints / upgrade completion', () => {
  const base = withFort(BLANK, [
    ['rampartWood', 2, 2, N],
    ['rampartStone', 3, 2, N],
    ['rampartSteel', 4, 2, N],
    ['gateWood', 5, 2, N],
    ['rampartWood', 6, 2, N],
  ]);
  const withWall = deepFreeze({
    ...base,
    structures: { ...base.structures, building: base.structures.building.map((k, i) => (i === ix(7, 2) ? 'wall' : k)) },
  });

  it('accepts the next tier as a building-layer blueprint without facing; lastPlacement replaced; flags unchanged', () => {
    const r = placeUpgradeBlueprints(withWall, [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 5, y: 2 }], bcfg);
    expect(r.rejected).toEqual([]);
    expect(r.placed).toEqual([`building:${ix(2, 2)}`, `building:${ix(3, 2)}`, `building:${ix(5, 2)}`]);
    expect(r.map.blueprints[`building:${ix(2, 2)}`]).toEqual(bpOf('rampartStone', ix(2, 2)));
    expect(r.map.blueprints[`building:${ix(3, 2)}`]).toEqual(bpOf('rampartSteel', ix(3, 2)));
    expect(r.map.blueprints[`building:${ix(5, 2)}`]).toEqual(bpOf('gateStone', ix(5, 2)));
    expect(r.map.lastPlacement).toEqual(r.placed);
    expect(r.map.dirtyFlags).toEqual(CLEAN);
    expect(r.map.structures).toBe(withWall.structures);
  });

  it('rejection order: outOfBounds → notUpgradable → blueprintExists → alreadyDesignated', () => {
    const once = placeUpgradeBlueprints(withWall, [{ x: 2, y: 2 }], bcfg).map;
    const designated = designate(once, 'demolish', [{ x: 6, y: 2 }, { x: 4, y: 2 }], mcfg).map;
    expect(designated.designations[String(ix(6, 2))]).toBeDefined();
    const r = placeUpgradeBlueprints(
      designated,
      [{ x: -1, y: 2 }, { x: 1, y: 1 }, { x: 7, y: 2 }, { x: 4, y: 2 }, { x: 2, y: 2 }, { x: 6, y: 2 }],
      bcfg,
    );
    expect(r.placed).toEqual([]);
    expect(r.rejected.map((x) => x.reason)).toEqual([
      'outOfBounds',
      'notUpgradable', // bare ground
      'notUpgradable', // wall (no next tier)
      'notUpgradable', // steel (top tier) — even though designated
      'blueprintExists',
      'alreadyDesignated',
    ]);
    expect(r.map).toBe(designated);
  });

  it('the upgrade blueprint asks only for the added material', () => {
    const r = placeUpgradeBlueprints(base, [{ x: 2, y: 2 }], bcfg);
    const bp = r.map.blueprints[`building:${ix(2, 2)}`];
    expect(bp).toBeDefined();
    if (bp) expect(getMissingCost(bp, bcfg)).toEqual(bcfg.structures.rampartStone.cost);
  });

  it('completion swaps the kind only: facing kept, damage carried over (h + Δmax), building-layer flags', () => {
    const damaged = deepFreeze({ ...base, structureHp: { [String(ix(2, 2))]: 700 } });
    const r = placeUpgradeBlueprints(damaged, [{ x: 2, y: 2 }, { x: 6, y: 2 }], bcfg);
    let map = completeBlueprint(r.map, `building:${ix(2, 2)}`, bcfg);
    map = completeBlueprint(map, `building:${ix(6, 2)}`, bcfg);
    expect(map.structures.building[ix(2, 2)]).toBe('rampartStone');
    expect(map.structures.building[ix(6, 2)]).toBe('rampartStone');
    expect(map.facingByTile[String(ix(2, 2))]).toBe(N);
    const gain = (bcfg.structures.rampartStone.maxHp ?? 0) - (bcfg.structures.rampartWood.maxHp ?? 0);
    expect(map.structureHp).toEqual({ [String(ix(2, 2))]: 700 + gain }); // full HP stays without an entry
    expect(map.dirtyFlags).toEqual(ALL_DIRTY);
    expect(map.blueprints).toEqual({});
  });

  it('completion on a tile that no longer holds the lower tier only removes the blueprint', () => {
    const r = placeUpgradeBlueprints(base, [{ x: 2, y: 2 }], bcfg);
    const swapped = deepFreeze({
      ...r.map,
      structures: { ...r.map.structures, building: r.map.structures.building.map((k, i) => (i === ix(2, 2) ? 'wall' : k)) },
    });
    const done = completeBlueprint(swapped, `building:${ix(2, 2)}`, bcfg);
    expect(done.structures.building[ix(2, 2)]).toBe('wall');
    expect(done.blueprints).toEqual({});
    const emptied = deepFreeze({
      ...r.map,
      structures: { ...r.map.structures, building: r.map.structures.building.map((k, i) => (i === ix(2, 2) ? null : k)) },
    });
    expect(completeBlueprint(emptied, `building:${ix(2, 2)}`, bcfg).structures.building[ix(2, 2)]).toBeNull();
  });
});

describe('MAP-24 / 25 / 26 / 71 revised — demolition, refunds and destruction of fortifications', () => {
  const base = withFort(BLANK, [
    ['rampartSteel', 2, 2, N | Wb],
    ['rampartWood', 3, 2, N],
    ['gateStone', 4, 2, E],
  ]);

  it('MAP-24: a tile with an upgrade blueprint cannot be designated for demolition (invalidTarget)', () => {
    const r = placeUpgradeBlueprints(base, [{ x: 3, y: 2 }], bcfg);
    const d = designate(r.map, 'demolish', [{ x: 3, y: 2 }, { x: 2, y: 2 }], mcfg);
    expect(d.added).toEqual([ix(2, 2)]);
    expect(d.rejected).toEqual([{ tile: { x: 3, y: 2 }, reason: 'invalidTarget' }]); // TileRejection.tile = TilePos
  });

  it('MAP-24 regression: a new (non-upgrade) building-layer blueprint over a bare floor does not block demolishing the floor', () => {
    const floored = completeBlueprint(placeBlueprints(BLANK, 'floor', [{ x: 2, y: 2 }], mcfg, bcfg).map, `floor:${ix(2, 2)}`, bcfg);
    const walled = placeBlueprints(floored, 'wall', [{ x: 2, y: 2 }], mcfg, bcfg).map;
    expect(walled.blueprints[`building:${ix(2, 2)}`]).toBeDefined();
    expect(designate(walled, 'demolish', [{ x: 2, y: 2 }], mcfg).added).toEqual([ix(2, 2)]);
  });

  it('MAP-25: demolition work uses the cumulative work of the chain', () => {
    const map = designate(base, 'demolish', [{ x: 2, y: 2 }, { x: 4, y: 2 }], mcfg).map;
    expect(getDesignationWork(map, ix(2, 2), mcfg, bcfg)).toBe(getStructureTotalWork('rampartSteel', bcfg) * bcfg.demolish.workRatio);
    expect(getDesignationWork(map, ix(4, 2), mcfg, bcfg)).toBe(getStructureTotalWork('gateStone', bcfg) * bcfg.demolish.workRatio);
  });

  it('MAP-26: the refund is the cumulative cost × refundRatio (floored) and the facing entry goes', () => {
    const map = designate(base, 'demolish', [{ x: 2, y: 2 }], mcfg).map;
    const r = completeHarvest(map, ix(2, 2), mcfg, bcfg);
    const want: Record<string, number> = {};
    for (const [res, n] of Object.entries(getStructureTotalCost('rampartSteel', bcfg))) {
      const v = Math.floor((n ?? 0) * bcfg.demolish.refundRatio);
      if (v > 0) want[res] = v;
    }
    expect(r.yields).toEqual(want);
    expect(Object.keys(want).sort()).toEqual(['steel', 'stone', 'wood']);
    expect(r.map.structures.building[ix(2, 2)]).toBeNull();
    expect(r.map.facingByTile[String(ix(2, 2))]).toBeUndefined();
    expect(r.map.facingByTile[String(ix(3, 2))]).toBe(N);
  });

  it('MAP-71: destruction drops the facing entry and cancels the upgrade blueprint on the tile (no facing in the result — 2026-12-14)', () => {
    const r0 = placeUpgradeBlueprints(base, [{ x: 3, y: 2 }], bcfg);
    const bp = r0.map.blueprints[`building:${ix(3, 2)}`];
    const r = damageStructureAt(r0.map, ix(3, 2), 1e9, mcfg, bcfg);
    expect(r.destroyed).toEqual({ key: String(ix(3, 2)), kind: 'rampartWood', tiles: [ix(3, 2)] });
    expect('facing' in (r.destroyed ?? {})).toBe(false);
    expect(r.cancelledBlueprints).toEqual([bp]);
    expect(r.map.blueprints[`building:${ix(3, 2)}`]).toBeUndefined();
    expect(r.map.facingByTile[String(ix(3, 2))]).toBeUndefined();
    expect(r.map.facingByTile[String(ix(2, 2))]).toBe(N | Wb);
    expect(r.map.objects[ix(3, 2)]).toBe('debris');
    // a gate: same result shape, its facing entry goes too
    const g = damageStructureAt(base, ix(4, 2), 1e9, mcfg, bcfg);
    expect(g.destroyed).toEqual({ key: String(ix(4, 2)), kind: 'gateStone', tiles: [ix(4, 2)] });
    expect(g.map.facingByTile[String(ix(4, 2))]).toBeUndefined();
    expect(g.cancelledBlueprints).toEqual([]);
  });

  it('MAP-71: a hit that does not destroy changes no facing and cancels nothing', () => {
    const r = damageStructureAt(base, ix(3, 2), 10, mcfg, bcfg);
    expect(r.destroyed).toBeNull();
    expect(r.cancelledBlueprints).toEqual([]);
    expect(r.map.facingByTile).toBe(base.facingByTile);
  });
});

// ---------------------------------------------------------------------------
// MAP-79 / MAP-80 climbing edges · one-way colonist moves
// ---------------------------------------------------------------------------

describe('MAP-79 classifyFortEdge', () => {
  // rampart (5,5) outward E, rampart (5,4) outward none, gate (5,6) outward S; the rest ground
  const map = withFort(BLANK, [
    ['rampartWood', 5, 5, E],
    ['rampartWood', 5, 4, 0],
    ['gateWood', 5, 6, S],
  ]);
  const edge = (a: [number, number], b: [number, number]): string => classifyFortEdge(map, ix(...a), ix(...b), bcfg);

  it('ground → rampart: through an inner face climb, through an outward face blocked', () => {
    expect(edge([4, 5], [5, 5])).toBe('climb');
    expect(edge([6, 5], [5, 5])).toBe('blocked');
    expect(edge([6, 4], [5, 4])).toBe('climb');
    expect(edge([5, 6], [5, 5])).toBe('climb'); // a gate is ground; the rampart's south face is not outward
  });

  it('rampart → ground (2026-12-14 correction, revamp spec Q8-1): through an outward face blocked, otherwise descend', () => {
    expect(edge([5, 5], [6, 5])).toBe('blocked'); // no jumping down to the outside ground
    expect(edge([5, 5], [4, 5])).toBe('descend');
    expect(edge([5, 5], [5, 6])).toBe('descend'); // onto the gate (ground) through a non-outward face
    expect(edge([5, 4], [4, 4])).toBe('descend');
    expect(edge([5, 4], [5, 3])).toBe('descend');
  });

  it('rampart ↔ rampart, ground ↔ ground, gate ↔ ground and non-neighbours are level', () => {
    expect(edge([5, 5], [5, 4])).toBe('level');
    expect(edge([5, 4], [5, 5])).toBe('level');
    expect(edge([1, 1], [2, 1])).toBe('level');
    expect(edge([5, 6], [5, 7])).toBe('level');
    expect(edge([5, 7], [5, 6])).toBe('level');
    expect(edge([6, 5], [5, 4])).toBe('level'); // diagonal
    expect(edge([7, 5], [5, 5])).toBe('level'); // two apart
  });
});

describe('MAP-80 computeColonistExitBlocked + PTH-09 / 10 (colonist one-way path)', () => {
  it('sets the PTH-09 bit (up 0 · left 1 · right 2 · down 3) on both sides of an outward face (blocked both ways — 2026-12-14)', () => {
    const map = withFort(BLANK, [
      ['rampartWood', 5, 5, N | E | S | Wb],
      ['rampartWood', 10, 5, 0],
      ['rampartWood', 15, 5, E],
    ]);
    const bits = computeColonistExitBlocked(map, bcfg);
    expect(bits).toBeInstanceOf(Uint8Array);
    expect(bits.length).toBe(W * H);
    const want = new Array<number>(W * H).fill(0);
    // ground → rampart through an outward face
    want[ix(5, 4)] = EXIT_BLOCK.down;
    want[ix(6, 5)] = EXIT_BLOCK.left;
    want[ix(5, 6)] = EXIT_BLOCK.up;
    want[ix(4, 5)] = EXIT_BLOCK.right;
    want[ix(16, 5)] = EXIT_BLOCK.left;
    // rampart → ground through an outward face
    want[ix(5, 5)] = EXIT_BLOCK.up | EXIT_BLOCK.left | EXIT_BLOCK.right | EXIT_BLOCK.down;
    want[ix(15, 5)] = EXIT_BLOCK.right;
    expect(Array.from(bits)).toEqual(want);
  });

  it('no rampart → all zero (the pre-S2 path)', () => {
    expect(Array.from(computeColonistExitBlocked(BLANK, bcfg))).toEqual(new Array<number>(W * H).fill(0));
  });

  const gridOf = (map: MapState): PathGrid => ({
    width: W,
    height: H,
    passable: Array.from({ length: W * H }, (_, i) => isTilePassable(map, i, mcfg, bcfg)),
    moveCost: new Array<number>(W * H).fill(1),
    exitBlocked: computeColonistExitBlocked(map, bcfg),
  });

  const crossesBlocked = (map: MapState, from: number, path: readonly number[]): boolean =>
    path.some((t, k) => classifyFortEdge(map, k === 0 ? from : (path[k - 1] as number), t, bcfg) === 'blocked');

  it('a closed ring + gate: outside → inside and inside → outside only through the gate (2026-12-14 correction)', () => {
    const grid = gridOf(RING_WITH_GATE);
    const inward = findPath(grid, ix(0, 8), ix(9, 7));
    expect(inward.length).toBeGreaterThan(0);
    expect(inward.some((t) => GATE.some((g) => ix(g.x, g.y) === t))).toBe(true);
    expect(crossesBlocked(RING_WITH_GATE, ix(0, 8), inward)).toBe(false);
    // from the inner ground (west side) to the outside west: round through the east gate, never down the west wall
    const outward = findPath(grid, ix(7, 7), ix(0, 7));
    expect(outward.length).toBeGreaterThan(0);
    expect(outward.some((t) => GATE.some((g) => ix(g.x, g.y) === t))).toBe(true);
    expect(crossesBlocked(RING_WITH_GATE, ix(7, 7), outward)).toBe(false);
    // from the west rampart top (outer row) to the outside: also through the gate
    const fromWall = findPath(grid, ix(4, 7), ix(0, 7));
    expect(fromWall.some((t) => GATE.some((g) => ix(g.x, g.y) === t))).toBe(true);
    expect(crossesBlocked(RING_WITH_GATE, ix(4, 7), fromWall)).toBe(false);
  });

  it('a closed ring without a gate: outside and inside are different regions; neither reaches the other (2026-12-14)', () => {
    const grid = gridOf(RING_NO_GATE);
    const regions = computeRegions(grid);
    const outside = regions[ix(0, 0)] ?? -1;
    const inside = regions[ix(9, 7)] ?? -1;
    expect(outside).toBeGreaterThanOrEqual(0);
    expect(inside).toBeGreaterThanOrEqual(0);
    expect(inside).not.toBe(outside);
    const graph = computeRegionGraph(grid, regions);
    expect(canReachRegion(graph, inside, outside)).toBe(false);
    expect(canReachRegion(graph, outside, inside)).toBe(false);
    expect(findPath(grid, ix(0, 0), ix(9, 7))).toEqual([]);
    expect(findPath(grid, ix(9, 7), ix(0, 0))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// MAP-81 render info
// ---------------------------------------------------------------------------

describe('MAP-81 getFortTileInfo', () => {
  it('a rampart corner: family, kind, tier, same-family connections, outward, no gate side', () => {
    expect(getFortTileInfo(RING_WITH_GATE, ix(4, 3), bcfg)).toEqual({
      family: 'rampart',
      kind: 'rampartWood',
      tier: 1,
      connect: E | S,
      outward: N | Wb,
      gateDir: null,
    });
  });

  it('a gate tile: connections to gate tiles only, gateDir = its single outward bit', () => {
    expect(getFortTileInfo(RING_WITH_GATE, ix(14, 7), bcfg)).toEqual({
      family: 'gate',
      kind: 'gateWood',
      tier: 1,
      connect: S | Wb,
      outward: E,
      gateDir: 'east',
    });
    // the rampart next to the gate does not connect to it
    expect(getFortTileInfo(RING_WITH_GATE, ix(14, 6), bcfg)?.connect).toBe(N | Wb);
  });

  it('upgraded tiers report their tier; non-fortification / out-of-range tiles → null', () => {
    const map = withFort(RING_WITH_GATE, [['rampartSteel', 4, 3, N | Wb]]);
    expect(getFortTileInfo(map, ix(4, 3), bcfg)?.tier).toBe(3);
    expect(getFortTileInfo(map, ix(9, 7), bcfg)).toBeNull();
    expect(getFortTileInfo(map, -1, bcfg)).toBeNull();
    expect(getFortTileInfo(map, W * H, bcfg)).toBeNull();
  });

  it('is exported through the API object', () => {
    expect(API.getFortTileInfo).toBe(getFortTileInfo);
  });
});
