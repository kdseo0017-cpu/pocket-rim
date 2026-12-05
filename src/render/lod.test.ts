import { describe, expect, it } from 'vitest';
import { MAP_CONFIG } from '../data/mapConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import { BUILD_CONFIG } from '../data/buildConfig';
import { STRUCTURE_KINDS } from '../sim/map/types';
import type { StructureKind } from '../sim/map/types';
import { VISUALS, VISUALS_BY_LOD, lodForZoom } from './visuals';
import { presetZoom } from './camera';
import type { ColonistLook, DrawEnv, MapSize, Projection, Viewport } from './types';
import { LOD_LEVELS, TILE_OBJECT_IDS } from './types';

const view = VIEW_CONFIG;
/** Building-layer structure kinds, read from the build registry (ARCH-18). */
const BUILDING_KINDS: readonly StructureKind[] = STRUCTURE_KINDS.filter((kind) => BUILD_CONFIG.structures[kind].layer === 'building');

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('missing registry entry');
  return value;
}
const GAME_MAP: MapSize = { width: MAP_CONFIG.width, height: MAP_CONFIG.height };
const REFERENCE_VIEWPORTS: readonly Viewport[] = [
  { width: 852, height: 393 },
  { width: 780, height: 360 },
];

/** Records every canvas call (method name + args) of a fake 2D context. */
function recordingCtx(calls: Array<{ readonly fn: string; readonly args: readonly unknown[] }>): CanvasRenderingContext2D {
  return new Proxy({} as Record<string, unknown>, {
    get: (_t, prop) =>
      prop === 'canvas'
        ? {}
        : (...args: unknown[]) => {
            calls.push({ fn: String(prop), args });
          },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
}

const projectionAt = (px: number): Projection => ({
  tileToScreen: (x, y) => ({ sx: x * px, sy: y * px }),
  screenToTile: (sx, sy) => ({ x: sx / px, y: sy / px }),
  lengthToScreen: (t) => t * px,
});

const LOOK: ColonistLook = { id: 'c1', index: 0, activity: 'idle', carrying: null, life: 'active', selected: false };

describe('ARCH-16 LOD: strategic overview uses the simplified visual registry', () => {
  it('lodForZoom: simple strictly below lod.simpleBelowZoom, detailed otherwise (presets included)', () => {
    const z = view.lod.simpleBelowZoom;
    expect(lodForZoom(z, view)).toBe('detailed');
    expect(lodForZoom(z - 0.01, view)).toBe('simple');
    expect(lodForZoom(view.minZoom, view)).toBe('simple');
    expect(lodForZoom(view.maxZoom, view)).toBe('detailed');
    for (const vp of REFERENCE_VIEWPORTS) {
      expect(lodForZoom(presetZoom('strategic', GAME_MAP, vp, view), view)).toBe('simple');
      expect(lodForZoom(presetZoom('base', GAME_MAP, vp, view), view)).toBe('detailed');
      expect(lodForZoom(presetZoom('tactical', GAME_MAP, vp, view), view)).toBe('detailed');
    }
  });

  it('one registry per LOD level; detailed is the existing VISUALS; simple is a different, complete registry', () => {
    expect(Object.keys(VISUALS_BY_LOD).sort()).toEqual([...LOD_LEVELS].sort());
    expect(VISUALS_BY_LOD.detailed).toBe(VISUALS);
    const simple = VISUALS_BY_LOD.simple;
    expect(simple).not.toBe(VISUALS);
    for (const id of TILE_OBJECT_IDS) expect(typeof simple.objects[id]).toBe('function');
    expect(Object.keys(simple.objects).sort()).toEqual([...TILE_OBJECT_IDS].sort());
    expect(typeof simple.orbitalBeamNode).toBe('function');
    expect(Object.keys(simple).sort()).toEqual(Object.keys(VISUALS).sort());
  });

  it('ARCH-18 both registries draw exactly the building-layer kinds of buildConfig', () => {
    expect(BUILDING_KINDS.length).toBeGreaterThan(0);
    for (const registry of [VISUALS_BY_LOD.detailed, VISUALS_BY_LOD.simple]) {
      expect(Object.keys(registry.buildings).sort()).toEqual([...BUILDING_KINDS].sort());
      for (const kind of BUILDING_KINDS) expect(typeof registry.buildings[kind]).toBe('function');
    }
  });

  it('simple visuals draw every entity without text, and a colonist dot keeps the minimum on-screen radius', () => {
    // The smallest strategic zoom of the reference viewports (780 px wide).
    const px = Math.min(...REFERENCE_VIEWPORTS.map((vp) => presetZoom('strategic', GAME_MAP, vp, view)));
    const calls: Array<{ readonly fn: string; readonly args: readonly unknown[] }> = [];
    const env: DrawEnv = { ctx: recordingCtx(calls), projection: projectionAt(px), timeMs: 0 };
    const s = VISUALS_BY_LOD.simple;
    s.terrain.soil(env, 1, 1);
    s.terrain.rockFloor(env, 2, 1);
    for (const id of TILE_OBJECT_IDS) s.objects[id](env, 3, 3);
    s.orbitalBeamNode(env, 12, 12, MAP_CONFIG.orbitalBeamNodes.size.w, MAP_CONFIG.orbitalBeamNodes.size.h);
    BUILDING_KINDS.forEach((kind, k) => must(s.buildings[kind])(env, 4 + k, 5));
    s.floor(env, 6, 4);
    s.groundItem(env, 7, 4, 'wood', 10);
    s.roof(env, 8, 4);
    s.blueprint(env, 9, 4, 'wall', 0.5);
    s.designation.chop(env, 10, 4);
    s.preview(env, 11, 4, true);
    s.path(env, [
      { x: 1.5, y: 1.5 },
      { x: 4.5, y: 1.5 },
    ]);
    s.selection(env, { x: 2.5, y: 2.5 });
    expect(calls.some((c) => c.fn === 'fillText' || c.fn === 'strokeText')).toBe(false);

    calls.length = 0;
    s.colonist(env, { x: 5.5, y: 5.5 }, LOOK);
    const arcs = calls.filter((c) => c.fn === 'arc');
    expect(arcs.length).toBeGreaterThan(0);
    const maxRadius = Math.max(...arcs.map((c) => c.args[2] as number));
    expect(maxRadius).toBeGreaterThanOrEqual(view.lod.unitMinRadiusPx);
  });
});

describe('ARCH-16 / MAP-16 orbital beam node visuals (placeholder until PR-2.5B art)', () => {
  type Rec = { readonly fn: string; readonly args: readonly unknown[] };
  /** Records method calls and property writes (`set:<prop>` with the written value). */
  function recordingCtxWithSets(calls: Rec[]): CanvasRenderingContext2D {
    return new Proxy({} as Record<string, unknown>, {
      get: (_t, prop) =>
        prop === 'canvas'
          ? {}
          : (...args: unknown[]) => {
              calls.push({ fn: String(prop), args });
            },
      set: (_t, prop, value) => {
        calls.push({ fn: `set:${String(prop)}`, args: [value] });
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
  }
  const { w: W2, h: H2 } = MAP_CONFIG.orbitalBeamNodes.size;
  const FORBIDDEN = ['fillText', 'strokeText', 'createLinearGradient', 'createRadialGradient', 'createConicGradient', 'createPattern', 'drawImage'];
  const shadowBlurs = (calls: readonly Rec[]): unknown[] => calls.filter((c) => c.fn === 'set:shadowBlur').map((c) => c.args[0]);

  /** Every point the drawing touches (path vertices, rect corners, arc extents) lies inside [x0, x1] x [y0, y1]. */
  function expectInside(calls: readonly Rec[], x0: number, y0: number, x1: number, y1: number): void {
    const eps = 1e-6;
    const inside = (x: number, y: number): boolean => x >= x0 - eps && x <= x1 + eps && y >= y0 - eps && y <= y1 + eps;
    for (const c of calls) {
      const a = c.args as number[];
      if (c.fn === 'moveTo' || c.fn === 'lineTo') expect(inside(a[0] ?? NaN, a[1] ?? NaN), `${c.fn}(${a})`).toBe(true);
      if (c.fn === 'fillRect' || c.fn === 'strokeRect' || c.fn === 'rect') {
        const [x, y, rw, rh] = a as [number, number, number, number];
        expect(inside(x, y) && inside(x + rw, y + rh), `${c.fn}(${a})`).toBe(true);
      }
      if (c.fn === 'arc') {
        const [cx, cy, r] = a as [number, number, number];
        expect(inside(cx - r, cy - r) && inside(cx + r, cy + r), `arc(${a})`).toBe(true);
      }
    }
  }

  it('simple (strategic LOD): one flat block over the whole footprint + one centred core square, no text', () => {
    const px = 6;
    for (const [w, h] of [[W2, H2], [1, 1]] as const) {
      const calls: Rec[] = [];
      const env: DrawEnv = { ctx: recordingCtxWithSets(calls), projection: projectionAt(px), timeMs: 0 };
      VISUALS_BY_LOD.simple.orbitalBeamNode(env, 10, 20, w, h);
      const rects = calls.filter((c) => c.fn === 'fillRect').map((c) => c.args as number[]);
      expect(rects).toHaveLength(2);
      expect(rects[0]).toEqual([10 * px, 20 * px, w * px, h * px]);
      const [cx, cy, cw, ch] = rects[1] as [number, number, number, number];
      expect(cw).toBeGreaterThan(0);
      expect(cw).toBeLessThan(w * px);
      expect(ch).toBeLessThan(h * px);
      expect(cx + cw / 2).toBeCloseTo((10 + w / 2) * px, 9);
      expect(cy + ch / 2).toBeCloseTo((20 + h / 2) * px, 9);
      const fills = calls.filter((c) => c.fn === 'set:fillStyle').map((c) => c.args[0]);
      expect(new Set(fills).size).toBe(2);
      expect(calls.some((c) => FORBIDDEN.includes(c.fn) || c.fn === 'arc')).toBe(false);
      expect(shadowBlurs(calls).every((v) => v === 0)).toBe(true);
    }
  });

  it('detailed: one octagonal pad + glowing core + converging ring drawn as a single piece inside the footprint (no text, shadowBlur or gradients)', () => {
    const px = 32;
    for (const [w, h] of [[W2, H2], [1, 1]] as const) {
      for (const timeMs of [0, 777, 123_456]) {
        const calls: Rec[] = [];
        const env: DrawEnv = { ctx: recordingCtxWithSets(calls), projection: projectionAt(px), timeMs };
        VISUALS.orbitalBeamNode(env, 10, 20, w, h);
        expect(calls.length).toBeGreaterThan(0);
        expect(calls.filter((c) => FORBIDDEN.includes(c.fn)), `w${w} t${timeMs}`).toEqual([]);
        expect(shadowBlurs(calls).every((v) => v === 0)).toBe(true);
        expectInside(calls, 10 * px, 20 * px, (10 + w) * px, (20 + h) * px);
        // Octagonal pad: a path of at least 8 vertices.
        expect(calls.filter((c) => c.fn === 'moveTo' || c.fn === 'lineTo').length).toBeGreaterThanOrEqual(8);
        // Core / ring: arcs centred on the footprint centre (one piece, not one per tile).
        const arcs = calls.filter((c) => c.fn === 'arc').map((c) => c.args as number[]);
        expect(arcs.length).toBeGreaterThanOrEqual(2);
        for (const [ax, ay] of arcs as [number, number][]) {
          expect(ax).toBeCloseTo((10 + w / 2) * px, 6);
          expect(ay).toBeCloseTo((20 + h / 2) * px, 6);
        }
      }
    }
  });
});
