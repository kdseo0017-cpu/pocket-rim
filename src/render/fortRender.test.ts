/**
 * PR-S S2 MAP-81 fortification render info + grey box (src/render/fortRender.ts, visuals/fortification.ts).
 * - ViewConfig.art.fortification: theta = the atlas kit camera angle; the rampart is taller than the wall kit (0.85);
 * - getFortRenderInfo = getFortTileInfo + gateOpen (a colonist on the gate's 4-connected gate group; rampart never);
 * - fortDrawFlags packs repair lock (bit 0), outward (bits 1-4), gate open (bit 5); fortLiftAt lifts a unit on a
 *   rampart tile only;
 * - the grey box: tier colour families differ, the crenel band follows the outward bits, a gate leaf closes the
 *   outward edge when shut and leaves it clear when open (leaves along the sides); palette-only, no transforms.
 */

import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../data/buildConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import { getFortTileInfo } from '../sim/map';
import type { MapState, StructureKind } from '../sim/map/types';
import { CARDINAL_BIT } from '../sim/map/types';
import type { WorldState } from '../sim/world/types';
import { FORT_FLAGS, fortDrawArgs, fortDrawFlags, fortLiftAt, fortRiseTiles, getFortRenderInfo } from './fortRender';
import { ATLAS_60 } from './gl/atlas/manifest60';
import { expectArtInvariants, paintedColours, record } from './testHelpers';
import type { FortRenderInfo } from './types';
import { PALETTE } from './visuals/palette';
import { VISUALS } from './visuals';

const B = BUILD_CONFIG;
const { north: N, east: E, south: S, west: W } = CARDINAL_BIT;
const WIDTH = 8;
const HEIGHT = 6;
const ix = (x: number, y: number): number => y * WIDTH + x;

/**
 * Rampart column x = 5 (y 0..5, outward east) with a 2×2 east-facing gate on (5..6, 2..3) cut into it — the gate tiles
 * replace the rampart tiles (5, 2) / (5, 3) and stick out to (6, 2) / (6, 3).
 */
function fortMap(): MapState {
  const building: (StructureKind | null)[] = Array<StructureKind | null>(WIDTH * HEIGHT).fill(null);
  const facingByTile: Record<string, number> = {};
  for (let y = 0; y < HEIGHT; y++) {
    building[ix(5, y)] = 'rampartWood';
    facingByTile[String(ix(5, y))] = E;
  }
  for (const [x, y] of [
    [5, 2],
    [6, 2],
    [5, 3],
    [6, 3],
  ] as const) {
    building[ix(x, y)] = 'gateStone';
    facingByTile[String(ix(x, y))] = E;
  }
  building[ix(1, 1)] = 'wall';
  return {
    width: WIDTH,
    height: HEIGHT,
    structures: { floor: Array<null>(WIDTH * HEIGHT).fill(null), building },
    facingByTile,
    blueprints: {},
  } as unknown as MapState;
}

function worldWith(map: MapState, colonists: readonly (readonly [number, number])[]): WorldState {
  const colonistIds = colonists.map((_, k) => `c${k}`);
  const positionById = Object.fromEntries(colonists.map(([x, y], k) => [`c${k}`, { x: x + 0.5, y: y + 0.5 }]));
  return { map, colonistIds, positionById } as unknown as WorldState;
}

describe('ViewConfig.art.fortification (grey box height)', () => {
  it('pins the [T] rampart height 1.06 and the kit camera angle = atlas theta; the rampart rises above the wall kit', () => {
    expect(VIEW_CONFIG.art.fortification).toEqual({ rampartHeightTiles: 1.06, obliqueThetaDeg: 60 });
    expect(VIEW_CONFIG.art.fortification.obliqueThetaDeg).toBe(ATLAS_60.theta);
    const wallHeight = ATLAS_60.sprites['kit/wall/m00']?.height ?? 0;
    expect(wallHeight).toBeGreaterThan(0);
    const cot = 1 / Math.tan((ATLAS_60.theta * Math.PI) / 180);
    expect(fortRiseTiles(VIEW_CONFIG)).toBeCloseTo(1.06 * cot, 9);
    expect(fortRiseTiles(VIEW_CONFIG)).toBeGreaterThan(wallHeight * cot);
  });
});

describe('MAP-81 getFortRenderInfo (render wrapper: + gateOpen)', () => {
  const map = fortMap();

  it('= getFortTileInfo plus gateOpen; null off a fortification', () => {
    const w = worldWith(map, []);
    for (const tile of [ix(5, 0), ix(5, 2), ix(6, 3)]) {
      expect(getFortRenderInfo(w, tile, { build: B })).toEqual({ ...getFortTileInfo(map, tile, B), gateOpen: false });
    }
    expect(getFortRenderInfo(w, ix(1, 1), { build: B })).toBeNull();
    expect(getFortRenderInfo(w, ix(0, 0), { build: B })).toBeNull();
    expect(getFortRenderInfo(w, -1, { build: B })).toBeNull();
  });

  it('a colonist on any tile of the 2×2 gate group opens every tile of it; one on a rampart or beside opens nothing', () => {
    const gate = [ix(5, 2), ix(6, 2), ix(5, 3), ix(6, 3)];
    const open = worldWith(map, [[6, 3]]);
    for (const tile of gate) expect(getFortRenderInfo(open, tile, { build: B })?.gateOpen).toBe(true);
    expect(getFortRenderInfo(open, ix(5, 1), { build: B })?.gateOpen).toBe(false);
    const beside = worldWith(map, [
      [5, 1],
      [4, 2],
      [7, 3],
    ]);
    for (const tile of gate) expect(getFortRenderInfo(beside, tile, { build: B })?.gateOpen).toBe(false);
  });
});

describe('fortDrawFlags / fortDrawArgs / fortLiftAt', () => {
  const info = (outward: number, gateOpen: boolean): FortRenderInfo => ({
    family: 'gate',
    kind: 'gateWood',
    tier: 1,
    connect: 0,
    outward,
    gateDir: 'east',
    gateOpen,
  });

  it('bit 0 repair lock, bits 1-4 outward (N=1 E=2 S=4 W=8 shifted by 1), bit 5 gate open', () => {
    expect(fortDrawFlags(info(0, false), false)).toBe(0);
    expect(fortDrawFlags(info(0, false), true)).toBe(FORT_FLAGS.repairLocked);
    expect(fortDrawFlags(info(N | E | S | W, false), false)).toBe(0b11110);
    expect(fortDrawFlags(info(E, false), false)).toBe(E << 1);
    expect(fortDrawFlags(info(W, true), true)).toBe(1 | (W << 1) | FORT_FLAGS.gateOpen);
  });

  it('fortDrawArgs: mask = connect, flags packed; null for a non-fortification tile', () => {
    const map = fortMap();
    const w = worldWith(map, []);
    const rampart = getFortTileInfo(map, ix(5, 4), B);
    expect(fortDrawArgs(w, ix(5, 4), B, true)).toEqual({ mask: rampart?.connect, flags: 1 | (E << 1) });
    expect(fortDrawArgs(w, ix(1, 1), B, false)).toBeNull();
  });

  it('a unit on a rampart tile is lifted by the rise; on a gate / wall / ground / off the map it is not', () => {
    const map = fortMap();
    const rise = fortRiseTiles(VIEW_CONFIG);
    expect(fortLiftAt(map, { x: 5.5, y: 0.5 }, B, VIEW_CONFIG)).toBe(rise);
    expect(fortLiftAt(map, { x: 5.9, y: 4.2 }, B, VIEW_CONFIG)).toBe(rise);
    expect(fortLiftAt(map, { x: 5.5, y: 2.5 }, B, VIEW_CONFIG)).toBe(0);
    expect(fortLiftAt(map, { x: 1.5, y: 1.5 }, B, VIEW_CONFIG)).toBe(0);
    expect(fortLiftAt(map, { x: 3.5, y: 3.5 }, B, VIEW_CONFIG)).toBe(0);
    expect(fortLiftAt(map, { x: -0.5, y: 3.5 }, B, VIEW_CONFIG)).toBe(0);
  });
});

describe('MAP-81 grey box drawers (visuals/fortification.ts)', () => {
  const PX = 32;
  const draw = (kind: StructureKind, mask: number, flags: number) =>
    record(PX, (env) => VISUALS.buildings[kind]?.(env, 2, 2, mask, flags));

  it('every rampart / gate kind has a palette-only, transform-free drawer; the three tiers paint different colours', () => {
    for (const kind of ['rampartWood', 'rampartStone', 'rampartSteel', 'gateWood', 'gateStone', 'gateSteel'] as const) {
      const calls = draw(kind, 0, E << 1);
      expect(calls.length, kind).toBeGreaterThan(0);
      expectArtInvariants(calls, kind);
    }
    const tops = [PALETTE.fortWoodTop, PALETTE.fortStoneTop, PALETTE.fortSteelTop];
    (['rampartWood', 'rampartStone', 'rampartSteel'] as const).forEach((kind, k) => {
      const colours = paintedColours(draw(kind, 0, 0));
      expect(colours.has(tops[k]), kind).toBe(true);
      for (const other of tops.filter((_, o) => o !== k)) expect(colours.has(other), `${kind} not ${other}`).toBe(false);
    });
  });

  it('the crenel band appears only with an outward edge, and only on that edge (east band right of the tile centre)', () => {
    const plain = paintedColours(draw('rampartWood', 0, 0));
    expect(plain.has(PALETTE.fortWoodCrenel)).toBe(false);
    const east = draw('rampartWood', 0, E << 1);
    const west = draw('rampartWood', 0, W << 1);
    const crenelXs = (calls: ReturnType<typeof draw>): number[] => {
      const xs: number[] = [];
      let fill: unknown = null;
      for (const c of calls) {
        if (c.fn === 'set:fillStyle') fill = c.args[0];
        if (c.fn === 'fillRect' && fill === PALETTE.fortWoodCrenel) xs.push(Number(c.args[0]));
      }
      return xs;
    };
    const centre = 7 + 2.5 * PX; // record() offset x = 7
    expect(crenelXs(east).length).toBeGreaterThan(0);
    for (const x of crenelXs(east)) expect(x).toBeGreaterThan(centre);
    for (const x of crenelXs(west)) expect(x).toBeLessThan(centre);
  });

  it('a gate on its outer row: shut = a leaf across the outward edge; open (bit 5) = that edge clear, leaves along the sides', () => {
    // east-facing gate, outer row (no east gate neighbour), north edge of the group (south neighbour is gate).
    const shut = draw('gateWood', S, E << 1);
    const open = draw('gateWood', S, (E << 1) | FORT_FLAGS.gateOpen);
    const leafRects = (calls: ReturnType<typeof draw>): number[][] => {
      const out: number[][] = [];
      let fill: unknown = null;
      for (const c of calls) {
        if (c.fn === 'set:fillStyle') fill = c.args[0];
        if (c.fn === 'fillRect' && fill === PALETTE.gateLeaf) out.push(c.args.map(Number));
      }
      return out;
    };
    const right = 7 + 3 * PX;
    // shut: a full-height leaf touching the east edge
    expect(leafRects(shut).some(([x, , w, h]) => Math.abs((x ?? 0) + (w ?? 0) - right) < 1e-6 && (h ?? 0) >= PX - 1e-6)).toBe(true);
    // open: nothing touches the east edge; a leaf lies along the north side (wider than tall)
    expect(leafRects(open).some(([x, , w]) => Math.abs((x ?? 0) + (w ?? 0) - right) < 1e-6)).toBe(false);
    expect(leafRects(open).some(([, , w, h]) => (w ?? 0) > (h ?? 0) * 4)).toBe(true);
    // the inner row (east neighbour is gate) has no leaf at all
    expect(leafRects(draw('gateWood', E | S, E << 1))).toEqual([]);
  });
});
