/**
 * W0 (PR #41 handover fix 1): GPU resource lifetime of the WebGL2 world layer (glWorld.ts), headless — a counting fake
 * WebGL2 context stands in for the browser (every create* returns a fresh object, every delete* is recorded).
 * - dispose deletes every texture (incl. the texture arrays and render targets), program, shader, buffer, VAO and
 *   framebuffer it created, each exactly once with its own delete call (created count = deleted count per kind);
 * - after dispose: render() = false without a single GL call, ready() = false, dispose / contextRestored add nothing,
 *   atlas pages arriving late upload nothing;
 * - context loss: the lost context's objects are not deleted again, dispose deletes exactly the restored context's;
 *   dispose while lost deletes nothing;
 * - a failed setup (shader compile error) deletes what it had created and never draws.
 * PR-S S2 (R problem ③, gl drawings missing): the fallback cache page
 * - is never emptied in the middle of a frame — a cell handed out earlier in the same frame is never drawn over by
 *   a later one (no two fallback uploads of one frame at the same origin); the emptying waits for the next frame;
 * - a working set larger than the page steps the fallback density down one ppt bucket, so every sprite resolves
 *   (no endless empty-and-refill cycle with sprites missing every frame).
 */

import { describe, expect, it } from 'vitest';
import { GL_RENDERER_CONFIG } from '../../data/glRendererConfig';
import type { MapState } from '../../sim/map/types';
import { projectionAt, recordingCtx } from '../testHelpers';
import type { CacheSurfaceFactory } from '../types';
import { VISUALS } from '../visuals';
import { ATLAS_60 } from './atlas/manifest60';
import { atlasQuad } from './drawList';
import type { FallbackSprite, WorldDrawList } from './drawTypes';
import { createGlWorld } from './glWorld';
import type { GlRendererConfig } from '../../data/glRendererConfig';
import type { GlView, GlWorld, LoadedImage } from './glWorld';
import { ambientAt } from './lighting';
import { overlayRegistryFor } from './overlayRegistry';

const G = GL_RENDERER_CONFIG;
const A = ATLAS_60;

type GlKind = 'shader' | 'program' | 'buffer' | 'vertexArray' | 'texture' | 'framebuffer';
const KINDS: readonly GlKind[] = ['shader', 'program', 'buffer', 'vertexArray', 'texture', 'framebuffer'];
const CREATE: Readonly<Record<string, GlKind>> = {
  createShader: 'shader',
  createProgram: 'program',
  createBuffer: 'buffer',
  createVertexArray: 'vertexArray',
  createTexture: 'texture',
  createFramebuffer: 'framebuffer',
};
const DELETE: Readonly<Record<string, GlKind>> = {
  deleteShader: 'shader',
  deleteProgram: 'program',
  deleteBuffer: 'buffer',
  deleteVertexArray: 'vertexArray',
  deleteTexture: 'texture',
  deleteFramebuffer: 'framebuffer',
};

interface GlObject {
  readonly kind: GlKind;
  readonly serial: number;
}

/** Counting fake WebGL2 context: create* -> fresh objects, delete* recorded, every other call a no-op. */
class FakeGl {
  readonly created: GlObject[] = [];
  readonly deleted: { readonly fn: string; readonly obj: unknown }[] = [];
  readonly calls: string[] = [];
  /** texSubImage2D origins (x, y) in call order — only the fallback cache page is filled with texSubImage2D. */
  readonly subImages: (readonly [number, number])[] = [];
  lost = false;
  width = 320;
  height = 180;
  /** Index (0-based, in creation order) of the shader whose compile status reports failure; -1 = none. */
  failShaderAt = -1;
  private readonly shaders: GlObject[] = [];
  readonly gl: WebGL2RenderingContext;

  constructor() {
    this.gl = new Proxy({} as Record<string, unknown>, {
      get: (_t, prop) => {
        const key = String(prop);
        if (key === 'drawingBufferWidth') return this.width;
        if (key === 'drawingBufferHeight') return this.height;
        if (/^[A-Z][A-Z0-9_]*$/.test(key)) return key;
        return (...args: unknown[]): unknown => {
          this.calls.push(key);
          if (key === 'texSubImage2D') this.subImages.push([Number(args[2]), Number(args[3])]);
          const make = CREATE[key];
          if (make !== undefined) {
            const obj: GlObject = { kind: make, serial: this.created.length };
            this.created.push(obj);
            if (make === 'shader') this.shaders.push(obj);
            return obj;
          }
          if (DELETE[key] !== undefined) {
            if (args[0] !== null && args[0] !== undefined) this.deleted.push({ fn: key, obj: args[0] });
            return undefined;
          }
          switch (key) {
            case 'isContextLost':
              return this.lost;
            case 'getShaderParameter':
              return this.shaders.indexOf(args[0] as GlObject) !== this.failShaderAt;
            case 'getProgramParameter':
              return true;
            case 'getUniformLocation':
              return {};
            case 'getShaderInfoLog':
            case 'getProgramInfoLog':
              return '';
            default:
              return undefined;
          }
        };
      },
    }) as unknown as WebGL2RenderingContext;
  }

  liveObjects(): GlObject[] {
    const gone = new Set(this.deleted.map((d) => d.obj));
    return this.created.filter((o) => !gone.has(o));
  }
}

/** Every object of `expected` deleted exactly once by its own delete call, and nothing else deleted. */
function expectDeletedExactly(expected: readonly GlObject[], deletes: FakeGl['deleted']): void {
  const want = new Set(expected);
  const seen = new Set<unknown>();
  for (const d of deletes) {
    expect(want.has(d.obj as GlObject), `${d.fn} of an object outside the expected set`).toBe(true);
    expect(seen.has(d.obj), `${d.fn} twice`).toBe(false);
    seen.add(d.obj);
    expect(DELETE[d.fn], d.fn).toBe((d.obj as GlObject).kind);
  }
  expect(seen.size).toBe(want.size);
  for (const kind of KINDS) {
    const made = expected.filter((o) => o.kind === kind).length;
    const freed = deletes.filter((d) => DELETE[d.fn] === kind).length;
    expect(freed, kind).toBe(made);
  }
}

const IMAGE: LoadedImage = { source: {} as TexImageSource, width: 4, height: 4 };
const surfaces: CacheSurfaceFactory = (widthPx, heightPx) => ({
  ctx: recordingCtx([]),
  image: {} as CanvasImageSource,
  widthPx,
  heightPx,
});
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function worldOn(f: FakeGl, loadImage: (file: string) => Promise<LoadedImage> = () => Promise.resolve(IMAGE)): GlWorld {
  return createGlWorld({
    gl: f.gl,
    atlas: A,
    config: G,
    registry: overlayRegistryFor(VISUALS),
    surfaces,
    loadImage,
  });
}

const MAP = (() => {
  const width = 8;
  const height = 6;
  const n = width * height;
  return {
    width,
    height,
    terrain: Array<string>(n).fill('soil'),
    objects: Array<string | null>(n).fill(null).map((v, i) => (i === 10 ? 'rockHill' : i === 11 ? 'steelVein' : v)),
    structures: { floor: Array<string | null>(n).fill(null), building: Array<null>(n).fill(null) },
  } as unknown as MapState;
})();

const VIEW: GlView = { projection: projectionAt(16), viewport: { width: 320, height: 180 }, map: MAP, dpr: 1 };

const LIST: WorldDrawList = (() => {
  const battery = A.sprites['building/battery/r0_f100'];
  if (battery === undefined || battery.f === undefined) throw new Error('battery sprite missing');
  const fallback = (x: number): FallbackSprite => ({
    kind: 'fallback',
    key: `test|${x}`,
    draw: { kind: 'beamNode' },
    x,
    y: 1,
    w: 1,
    h: 1,
    variant: 0,
  });
  const blob = { kind: 'blob', x: 3, y: 3, rx: 0.5, ry: 0.3, rgba: [0.5, 0.3, 0, 1] } as const;
  return {
    decals: [fallback(1)],
    decalPrims: [blob],
    sprites: [atlasQuad('color', battery.c, A.ppt, 2.5, 2.5), fallback(4)],
    shadowQuads: [atlasQuad('shadow', battery.s, A.shadowPpt, 2.5, 2.5)],
    shadowPrims: [blob],
    glowQuads: [atlasQuad('fx', battery.f, A.fxPpt, 2.5, 2.5, { gain: A.fxGain })],
    glowPrims: [blob],
    overPrims: [{ kind: 'bar', x: 2, y: 1, w: 0.6, h: 0.08, rgba: [1, 0, 0, 1] }],
    animating: false,
    ambient: ambientAt(12, G.ambient),
    glintPhase: 0,
  };
})();

describe('GL world: GPU resources (W0, dispose)', () => {
  it('draws, then dispose deletes every texture, array, target, program, shader, buffer, VAO and framebuffer once', async () => {
    const f = new FakeGl();
    const world = worldOn(f);
    await settle();
    expect(world.ready()).toBe(true);
    expect(world.render(LIST, VIEW)).toBe(true);
    f.width = 400;
    f.height = 220;
    expect(world.render(LIST, VIEW)).toBe(true);
    for (const kind of KINDS) expect(f.created.some((o) => o.kind === kind), `a ${kind} was created`).toBe(true);
    world.dispose();
    expectDeletedExactly(f.created, f.deleted);
    expect(f.liveObjects()).toEqual([]);
  });

  it('after dispose: render is false without any GL call, ready is false, dispose / restore add nothing', async () => {
    const f = new FakeGl();
    const world = worldOn(f);
    await settle();
    expect(world.render(LIST, VIEW)).toBe(true);
    world.dispose();
    const calls = f.calls.length;
    const deletes = f.deleted.length;
    const made = f.created.length;
    expect(world.ready()).toBe(false);
    expect(world.render(LIST, VIEW)).toBe(false);
    world.dispose();
    world.contextRestored();
    expect(world.render(LIST, VIEW)).toBe(false);
    expect(f.calls.length).toBe(calls);
    expect(f.deleted.length).toBe(deletes);
    expect(f.created.length).toBe(made);
  });

  it('atlas pages that arrive after dispose upload nothing (no texture made after dispose)', async () => {
    const f = new FakeGl();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const world = worldOn(f, async () => {
      await gate;
      return IMAGE;
    });
    world.dispose();
    const made = f.created.length;
    release();
    await settle();
    expect(f.created.length).toBe(made);
    expect(world.ready()).toBe(false);
    expectDeletedExactly(f.created, f.deleted);
  });

  it('context loss: the lost objects are not deleted again; dispose deletes exactly the restored context objects', async () => {
    const f = new FakeGl();
    const world = worldOn(f);
    await settle();
    expect(world.render(LIST, VIEW)).toBe(true);
    f.lost = true;
    world.contextLost();
    expect(world.render(LIST, VIEW)).toBe(false);
    const lostCount = f.created.length;
    const deletesBefore = f.deleted.length;
    f.lost = false;
    world.contextRestored();
    expect(world.ready()).toBe(true);
    expect(world.render(LIST, VIEW)).toBe(true);
    world.dispose();
    const restored = f.created.slice(lostCount);
    expect(restored.length).toBeGreaterThan(0);
    const disposeDeletes = f.deleted.slice(deletesBefore);
    expectDeletedExactly(restored, disposeDeletes.filter((d) => restored.includes(d.obj as GlObject)));
    expect(disposeDeletes.filter((d) => !restored.includes(d.obj as GlObject))).toEqual([]);
  });

  it('dispose while the context is lost deletes nothing and render stays false', async () => {
    const f = new FakeGl();
    const world = worldOn(f);
    await settle();
    expect(world.render(LIST, VIEW)).toBe(true);
    f.lost = true;
    world.contextLost();
    const deletes = f.deleted.length;
    world.dispose();
    expect(f.deleted.length).toBe(deletes);
    expect(world.render(LIST, VIEW)).toBe(false);
  });

  it('a failed setup (shader compile error) deletes what it had created and never draws', async () => {
    const f = new FakeGl();
    f.failShaderAt = 5;
    const world = worldOn(f);
    await settle();
    expect(f.created.some((o) => o.kind === 'program')).toBe(true);
    expectDeletedExactly(f.created, f.deleted);
    expect(world.ready()).toBe(false);
    expect(world.render(LIST, VIEW)).toBe(false);
    world.dispose();
    expectDeletedExactly(f.created, f.deleted);
  });
});

describe('GL world: fallback cache page (PR-S S2, R problem ③)', () => {
  // pageSize 160 (test only): at ppt 32 a 1×1 cell is 64 × 96 px (margin 0.5 + top 1 tiles) → 2 cells fit;
  // at ppt 24 it is 48 × 72 → 6 fit. dpr 2 at 16 px per tile → 32 device px per tile → bucket 32.
  const small: GlRendererConfig = { ...G, fallback: { ...G.fallback, pageSize: 160 } };
  const view2: GlView = { ...VIEW, dpr: 2 };
  const fb = (k: number): FallbackSprite => ({
    kind: 'fallback',
    key: `page|${k}`,
    draw: { kind: 'beamNode' },
    x: k,
    y: 2,
    w: 1,
    h: 1,
    variant: 0,
  });
  const five: WorldDrawList = { ...LIST, decals: [], sprites: [0, 1, 2, 3, 4].map(fb) };

  it('a full page is emptied at the start of the next frame, never in the middle of one (no origin reused in a frame)', async () => {
    const f = new FakeGl();
    const world = createGlWorld({ gl: f.gl, atlas: A, config: small, registry: overlayRegistryFor(VISUALS), surfaces, loadImage: () => Promise.resolve(IMAGE) });
    await settle();
    let resolvedAt = -1;
    for (let frame = 0; frame < 6 && resolvedAt < 0; frame++) {
      const from = f.subImages.length;
      expect(world.render(five, view2)).toBe(true);
      const origins = f.subImages.slice(from).map(([x, y]) => `${x},${y}`);
      expect(new Set(origins).size, `frame ${frame}: ${origins.join(' ')}`).toBe(origins.length);
      if (world.stats().sprites === five.sprites.length) resolvedAt = frame;
      else expect(world.takeDirty(), `frame ${frame} left sprites out → redraw`).toBe(true);
    }
    // the working set (5 cells) does not fit at ppt 32 (2 cells) → one bucket down (ppt 24, 6 cells) → all resolve
    expect(resolvedAt).toBeGreaterThanOrEqual(0);
    expect(resolvedAt).toBeLessThanOrEqual(2);
    // and it stays resolved (no further uploads once everything is cached)
    const from = f.subImages.length;
    expect(world.render(five, view2)).toBe(true);
    expect(world.stats().sprites).toBe(five.sprites.length);
    expect(f.subImages.length).toBe(from);
    world.dispose();
  });
});
