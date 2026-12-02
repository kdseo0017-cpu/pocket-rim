import { describe, expect, it } from 'vitest';
import { VIEW_CONFIG } from '../data/viewConfig';
import { MAP_OBJECT_IDS } from '../sim/map/types';
import { VISUALS, VISUALS_BY_LOD, lodForZoom } from './visuals';
import type { ColonistLook, DrawEnv, Projection } from './types';
import { LOD_LEVELS } from './types';

const view = VIEW_CONFIG;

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
    expect(lodForZoom(view.zoomPresets.strategic, view)).toBe('simple');
    expect(lodForZoom(view.zoomPresets.base, view)).toBe('detailed');
    expect(lodForZoom(view.zoomPresets.tactical, view)).toBe('detailed');
  });

  it('one registry per LOD level; detailed is the existing VISUALS; simple is a different, complete registry', () => {
    expect(Object.keys(VISUALS_BY_LOD).sort()).toEqual([...LOD_LEVELS].sort());
    expect(VISUALS_BY_LOD.detailed).toBe(VISUALS);
    const simple = VISUALS_BY_LOD.simple;
    expect(simple).not.toBe(VISUALS);
    for (const id of MAP_OBJECT_IDS) expect(typeof simple.objects[id]).toBe('function');
    expect(Object.keys(simple).sort()).toEqual(Object.keys(VISUALS).sort());
  });

  it('simple visuals draw every entity without text, and a colonist dot keeps the minimum on-screen radius', () => {
    const px = view.zoomPresets.strategic;
    const calls: Array<{ readonly fn: string; readonly args: readonly unknown[] }> = [];
    const env: DrawEnv = { ctx: recordingCtx(calls), projection: projectionAt(px), timeMs: 0 };
    const s = VISUALS_BY_LOD.simple;
    s.terrain.soil(env, 1, 1);
    s.terrain.rockFloor(env, 2, 1);
    for (const id of MAP_OBJECT_IDS) s.objects[id](env, 3, 3);
    s.buildings.wall(env, 4, 4);
    s.buildings.door(env, 5, 4);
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
