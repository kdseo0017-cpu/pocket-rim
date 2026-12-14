/**
 * Day-2 `?renderer=gl` spike: the WebGL2 world layer behind the unchanged Canvas 2D overlay. It only uploads and
 * draws a WorldDrawList (drawList.ts); it never reads the world itself.
 *
 * Frame passes (drawing buffer = CSS size x min(devicePixelRatio, dprCap)):
 * 1. shadow buffer (1/2 res, RG8, MAX blend): atlas shadow quads + blob shadows;
 * 2. light map (1/4 res, additive): atlas fx quads (battery glow) + lamps / muzzle / tracer / EMP glow,
 *    then a separable blur (bloom) at the same 1/4 res;
 * 3. canvas: ground splat + rock heightfield (reads the terrain data texture and the shadow buffer) -> flat decals ->
 *    depth-sorted sprites (atlas colour array + fallback cache, unit outline / hit flash) -> tracer cores, EMP rings,
 *    HP bars -> additive bloom.
 * W0 time of day: the ground / rock pass, decals, blood and sprites are lit by list.ambient.tint + the light map x
 * ambient.lightPickup (texture unit 2 holds the light map from pass 3 on; before that a harmless texture, so no draw
 * reads the buffer it renders into). Tracer cores, EMP rings, HP bars and the bloom composite are never lit.
 * Textures: colour TEXTURE_2D_ARRAY RGBA8 (3 mip levels), shadow array RG8, fx array RGBA8 512^2, fallback cache
 * 2D RGBA8. The page images are kept so a lost context is rebuilt on `contextRestored`.
 * GPU lifetime (W0): every GL object made on the live context is registered as it is created and deleted from that
 * registry (render-target resize, a failed setup, `dispose`); a lost context only forgets it.
 * DOM-free (ARCH-16): the app layer hands in the context, the image loader and the 2D scratch surface factory.
 */

import type { GlRendererConfig } from '../../data/glRendererConfig';
import type { MapState } from '../../sim/map/types';
import { createCacheProjection } from '../projection';
import type { CacheSurface, CacheSurfaceFactory, DrawEnv, Projection, Viewport, VisualRegistry } from '../types';
import { GL_PALETTE } from '../visuals/palette';
import type { AtlasLayer, AtlasManifest } from './atlasTypes';
import type { AtlasQuad, FallbackSprite, Prim, SpriteItem, WorldDrawList } from './drawTypes';
import { hexToRgb } from './glColor';
import { GROUND_COLOURS } from './groundPalette';
import { fallbackToneHues } from './lighting';
import { BLUR_FS, COMPOSITE_FS, FULLSCREEN_VS, GROUND_FS, PRIM_FS, PRIM_VS, SPRITE_FS, SPRITE_VS } from './shaders';
import { createShelfAllocator } from './shelf';
import { buildTerrainData } from './terrainData';

export interface LoadedImage {
  readonly source: TexImageSource;
  readonly width: number;
  readonly height: number;
}

export interface GlWorldDeps {
  readonly gl: WebGL2RenderingContext;
  readonly atlas: AtlasManifest;
  readonly config: GlRendererConfig;
  /** Detailed 2D registry: draws the fallback sprites into the cache. */
  readonly registry: VisualRegistry;
  /** Scratch 2D surfaces for the fallback drawings (the DOM stays in the app layer). */
  readonly surfaces: CacheSurfaceFactory;
  /** Loads one atlas page (manifest `file`, relative to the public base). */
  readonly loadImage: (file: string) => Promise<LoadedImage>;
}

export interface GlView {
  readonly projection: Projection;
  readonly viewport: Viewport;
  readonly map: MapState;
  /** Device px per CSS px of the GL drawing buffer (already capped). */
  readonly dpr: number;
}

export interface GlWorldStats {
  readonly sprites: number;
  readonly fallbackCells: number;
  readonly fallbackRendersLastFrame: number;
  readonly drawCalls: number;
  readonly contextLosses: number;
}

export interface GlWorld {
  /** Atlas pages uploaded and the context alive: `render` can draw. */
  ready(): boolean;
  /** Draws one frame; false = nothing drawn (not ready / lost): the caller draws the full 2D frame instead. */
  render(list: WorldDrawList, view: GlView): boolean;
  /** One more frame was asked for since the last call (upload finished, fallback cells pending, context restored). */
  takeDirty(): boolean;
  /** The context is gone: its GL objects died with it (never deleted again); render() = false until restored. */
  contextLost(): void;
  /** Rebuilds every GL object on the restored context (unless disposed). */
  contextRestored(): void;
  stats(): GlWorldStats;
  /**
   * W0 (PR #41 handover fix 1): deletes every GL object of the live context — shaders, programs, buffers, VAOs, the
   * terrain / fallback textures, the atlas texture arrays, the render-target textures and framebuffers — each exactly
   * once; a setup that fails part way deletes what it had made the same way. Afterwards render() = false without any GL
   * call, ready() = false, and dispose / contextRestored / late atlas pages create or delete nothing.
   */
  dispose(): void;
}

type GlKind = 'shader' | 'program' | 'buffer' | 'vertexArray' | 'texture' | 'framebuffer';

/** The GL objects of the live context, each registered as it is created (W0 dispose). */
interface Owner {
  own<T extends object>(kind: GlKind, value: T | null, what: string): T;
  free(value: object | null | undefined): void;
}

/** (tint r, g, b, light-map pickup) of a draw; UNLIT leaves its colour as it is. */
type Lit = readonly [number, number, number, number];
const UNLIT: Lit = [1, 1, 1, 0];
/** Texture unit of the light map read by the lit draws. */
const LIGHT_UNIT = 2;
const LIT_UNIFORMS = ['uLightMap', 'uRes', 'uLit'] as const;

const SPRITE_FLOATS = 16;
const PRIM_FLOATS = 12;
const LAYERS: readonly AtlasLayer[] = ['color', 'shadow', 'fx'];
/** Canonical tile of fallback variant k: far from any real tile, distinct per variant (drawers hash x / y). */
const CANON_X = 4096;
const CANON_Y = 4096;
const CANON_STEP = 37;

interface Program {
  readonly program: WebGLProgram;
  readonly u: Readonly<Record<string, WebGLUniformLocation | null>>;
}

interface Target {
  readonly tex: WebGLTexture;
  readonly fbo: WebGLFramebuffer;
  readonly w: number;
  readonly h: number;
}

interface Resources {
  readonly sprite: Program;
  readonly prim: Program;
  readonly ground: Program;
  readonly blur: Program;
  readonly composite: Program;
  readonly spriteVao: WebGLVertexArrayObject;
  readonly primVao: WebGLVertexArrayObject;
  readonly emptyVao: WebGLVertexArrayObject;
  readonly spriteBuf: WebGLBuffer;
  readonly primBuf: WebGLBuffer;
  readonly cornerBuf: WebGLBuffer;
  readonly terrain: WebGLTexture;
  readonly fallback: WebGLTexture;
  arrays: Partial<Record<AtlasLayer, WebGLTexture>>;
  shadowRt: Target | null;
  lightRt: Target | null;
  bloomA: Target | null;
  bloomB: Target | null;
}

interface FallbackCell {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly ppt: number;
}

function compile(gl: WebGL2RenderingContext, owner: Owner, vs: string, fs: string, names: readonly string[]): Program {
  const make = (type: number, src: string): WebGLShader => {
    const shader = owner.own('shader', gl.createShader(type), 'shader');
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true && !gl.isContextLost()) {
      throw new Error(`glShaderCompile: ${gl.getShaderInfoLog(shader) ?? ''}`);
    }
    return shader;
  };
  const program = owner.own('program', gl.createProgram(), 'program');
  const v = make(gl.VERTEX_SHADER, vs);
  const f = make(gl.FRAGMENT_SHADER, fs);
  gl.attachShader(program, v);
  gl.attachShader(program, f);
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true && !gl.isContextLost()) {
    throw new Error(`glProgramLink: ${gl.getProgramInfoLog(program) ?? ''}`);
  }
  owner.free(v);
  owner.free(f);
  const u: Record<string, WebGLUniformLocation | null> = {};
  for (const name of names) u[name] = gl.getUniformLocation(program, name);
  return { program, u };
}

const CAMERA_UNIFORMS = ['uOrigin', 'uTilePx', 'uViewport'] as const;

export function createGlWorld(deps: GlWorldDeps): GlWorld {
  const { gl, atlas, config, registry } = deps;
  const fbCfg = config.fallback;
  let res: Resources | null = null;
  let lost = gl.isContextLost();
  let losses = 0;
  let dirty = true;
  let images: Partial<Record<AtlasLayer, readonly LoadedImage[]>> | null = null;
  let uploaded = false;
  let terrainKey: readonly unknown[] = [];
  let spriteData = new Float32Array(SPRITE_FLOATS * 256);
  let primData = new Float32Array(PRIM_FLOATS * 256);
  const cells = new Map<string, FallbackCell>();
  const shelf = createShelfAllocator(fbCfg.pageSize, 2);
  // PR-S S2 (R problem ③): a full page is emptied at the start of the next frame, never in the middle of one — a cell
  // handed out earlier in the same frame would be drawn over before its draw call. When the page fills again before any
  // frame resolved every fallback sprite, the working set does not fit this ppt: the density steps down one bucket
  // (until the zoom asks for another bucket), instead of emptying and refilling forever with sprites missing.
  let resetPending = false;
  let resolvedSinceReset = false;
  let frameSkipped = false;
  let pptWanted = -1;
  let pptDrop = 0;
  let scratch: CacheSurface | null = null;
  let stats: GlWorldStats = { sprites: 0, fallbackCells: 0, fallbackRendersLastFrame: 0, drawCalls: 0, contextLosses: 0 };
  let disposed = false;

  const owned = new Map<object, GlKind>();
  const owner: Owner = {
    own<T extends object>(kind: GlKind, value: T | null, what: string): T {
      if (value === null) throw new Error(`glUnavailable: ${what}`);
      owned.set(value, kind);
      return value;
    },
    free(value: object | null | undefined): void {
      if (value === null || value === undefined) return;
      const kind = owned.get(value);
      if (kind === undefined) return;
      owned.delete(value);
      switch (kind) {
        case 'shader':
          gl.deleteShader(value as WebGLShader);
          break;
        case 'program':
          gl.deleteProgram(value as WebGLProgram);
          break;
        case 'buffer':
          gl.deleteBuffer(value as WebGLBuffer);
          break;
        case 'vertexArray':
          gl.deleteVertexArray(value as WebGLVertexArrayObject);
          break;
        case 'texture':
          gl.deleteTexture(value as WebGLTexture);
          break;
        case 'framebuffer':
          gl.deleteFramebuffer(value as WebGLFramebuffer);
          break;
      }
    },
  };
  /** Deletes every registered object of the live context (newest first). */
  const freeAll = (): void => {
    for (const value of [...owned.keys()].reverse()) owner.free(value);
  };
  const tone = fallbackToneHues(config.toon);

  const sunAz = (config.sun.azimuthDeg * Math.PI) / 180;
  const sunEl = (config.sun.elevationDeg * Math.PI) / 180;
  /** Toward the sun in game axes (x east, y south, z up). */
  const toSun: readonly [number, number, number] = [
    Math.cos(sunEl) * Math.cos(sunAz),
    -Math.cos(sunEl) * Math.sin(sunAz),
    Math.sin(sunEl),
  ];

  const init = (): Resources => {
    const sprite = compile(gl, owner, SPRITE_VS, SPRITE_FS, [
      ...CAMERA_UNIFORMS,
      ...LIT_UNIFORMS,
      'uOutlinePx',
      'uArray',
      'uFallback',
      'uPageSize',
      'uFallbackSize',
      'uMode',
      'uOutlineColor',
      'uToneCool',
      'uToneWarm',
      'uTone',
    ]);
    const prim = compile(gl, owner, PRIM_VS, PRIM_FS, [...CAMERA_UNIFORMS, ...LIT_UNIFORMS]);
    const ground = compile(gl, owner, FULLSCREEN_VS, GROUND_FS, [
      ...CAMERA_UNIFORMS,
      ...LIT_UNIFORMS,
      'uMapSize',
      'uTerrain',
      'uShadow',
      'uCot',
      'uSun',
      'uRock',
      'uRock2',
      'uToon',
      'uShadowMul',
      'uLitMul',
      'uGround',
      'uGround2',
      'uSunShadow',
      'uVein',
      'uVein2',
      'uGlint',
      'uStreak',
      'uGreyMix',
      ...GROUND_COLOURS.map(([name]) => name),
    ]);
    const blur = compile(gl, owner, FULLSCREEN_VS, BLUR_FS, ['uSrc', 'uDir', 'uTargetSize']);
    const composite = compile(gl, owner, FULLSCREEN_VS, COMPOSITE_FS, ['uBloom', 'uLight', 'uRes', 'uGain']);

    const cornerBuf = owner.own('buffer', gl.createBuffer(), 'buffer');
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);

    const instanced = (buf: WebGLBuffer, floats: number, groups: number): WebGLVertexArrayObject => {
      const vao = owner.own('vertexArray', gl.createVertexArray(), 'vao');
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      for (let k = 0; k < groups; k++) {
        gl.enableVertexAttribArray(1 + k);
        gl.vertexAttribPointer(1 + k, 4, gl.FLOAT, false, floats * 4, k * 16);
        gl.vertexAttribDivisor(1 + k, 1);
      }
      gl.bindVertexArray(null);
      return vao;
    };
    const spriteBuf = owner.own('buffer', gl.createBuffer(), 'buffer');
    const primBuf = owner.own('buffer', gl.createBuffer(), 'buffer');
    const spriteVao = instanced(spriteBuf, SPRITE_FLOATS, 4);
    const primVao = instanced(primBuf, PRIM_FLOATS, 3);
    const emptyVao = owner.own('vertexArray', gl.createVertexArray(), 'vao');

    const terrain = owner.own('texture', gl.createTexture(), 'texture');
    gl.bindTexture(gl.TEXTURE_2D, terrain);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const fallback = owner.own('texture', gl.createTexture(), 'texture');
    gl.bindTexture(gl.TEXTURE_2D, fallback);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, fbCfg.pageSize, fbCfg.pageSize);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    return {
      sprite,
      prim,
      ground,
      blur,
      composite,
      spriteVao,
      primVao,
      emptyVao,
      spriteBuf,
      primBuf,
      cornerBuf,
      terrain,
      fallback,
      arrays: {},
      shadowRt: null,
      lightRt: null,
      bloomA: null,
      bloomB: null,
    };
  };

  const uploadAtlas = (r: Resources): void => {
    if (images === null) return;
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    for (const layer of LAYERS) {
      const pages = images[layer] ?? [];
      if (pages.length === 0) continue;
      const size = atlas.pageSize[layer];
      owner.free(r.arrays[layer]);
      const tex = owner.own('texture', gl.createTexture(), 'texture');
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
      const levels = layer === 'color' ? 3 : 1;
      const internal = layer === 'shadow' ? gl.RG8 : gl.RGBA8;
      const format = layer === 'shadow' ? gl.RG : gl.RGBA;
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, internal, size, size, pages.length);
      pages.forEach((page, k) => {
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, page.width, page.height, 1, format, gl.UNSIGNED_BYTE, page.source);
      });
      if (levels > 1) gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      r.arrays[layer] = tex;
    }
    uploaded = true;
    dirty = true;
  };

  const setup = (): void => {
    if (lost || disposed) return;
    try {
      res = init();
      terrainKey = [];
      cells.clear();
      shelf.reset();
      resetPending = false;
      if (images !== null) uploadAtlas(res);
    } catch {
      // A setup that failed part way (shader compile, lost context) keeps nothing it had made.
      freeAll();
      res = null;
    }
  };
  setup();

  void Promise.all(
    LAYERS.map(async (layer) => [layer, await Promise.all(atlas.pages[layer].map((p) => deps.loadImage(p.file)))] as const),
  ).then(
    (loaded) => {
      if (disposed) return;
      images = Object.fromEntries(loaded) as Partial<Record<AtlasLayer, readonly LoadedImage[]>>;
      if (res !== null && !lost) {
        try {
          uploadAtlas(res);
        } catch {
          // Context lost between the check and the upload: contextRestored rebuilds from `images`.
        }
      }
    },
    () => {
      images = null;
    },
  );

  const target = (old: Target | null, w: number, h: number, rg: boolean): Target => {
    if (old !== null && old.w === w && old.h === h) return old;
    if (old !== null) {
      owner.free(old.tex);
      owner.free(old.fbo);
    }
    const tex = owner.own('texture', gl.createTexture(), 'texture');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, rg ? gl.RG8 : gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = owner.own('framebuffer', gl.createFramebuffer(), 'framebuffer');
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo, w, h };
  };

  const fallbackCell = (fs: FallbackSprite, ppt: number, budget: { left: number }): FallbackCell | null => {
    const key = `${fs.key}|p${ppt}`;
    const hit = cells.get(key);
    if (hit !== undefined) return hit;
    if (budget.left <= 0 || res === null || resetPending) {
      dirty = true;
      frameSkipped = true;
      return null;
    }
    budget.left -= 1;
    const proj = createCacheProjection(ppt);
    const m = fbCfg.marginTiles;
    const top = fbCfg.topTiles;
    const size = proj.tileToScreen(fs.w + 2 * m, fs.h + 2 * m + top);
    const w = Math.ceil(size.sx);
    const h = Math.ceil(size.sy);
    const spot = shelf.alloc(w, h);
    if (spot === null) {
      // The page is full: empty it at the start of the next frame (see resetPending).
      resetPending = true;
      dirty = true;
      frameSkipped = true;
      return null;
    }
    if (scratch === null || scratch.widthPx < w || scratch.heightPx < h) {
      scratch = deps.surfaces(Math.max(w, scratch?.widthPx ?? 0, 256), Math.max(h, scratch?.heightPx ?? 0, 256));
    }
    const ctx = scratch.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const cx = CANON_X + fs.variant * CANON_STEP;
    const cy = CANON_Y + fs.variant * CANON_STEP;
    const origin = proj.tileToScreen(cx - m, cy - m - top);
    ctx.setTransform(1, 0, 0, 1, -origin.sx, -origin.sy);
    const env: DrawEnv = { ctx, projection: proj, timeMs: 0 };
    const d = fs.draw;
    switch (d.kind) {
      case 'object':
        if (d.regrowing) registry.berryBushRegrowing(env, cx, cy);
        else registry.objects[d.object](env, cx, cy, d.mask);
        break;
      case 'structure':
        registry.buildings[d.structure]?.(env, cx, cy, d.mask, d.flags);
        break;
      case 'facility':
        registry.facility(env, cx, cy, fs.w, fs.h, d.building, d.look);
        break;
      case 'item':
        registry.groundItem(env, cx, cy, d.item, d.amount);
        break;
      case 'crop':
        registry.crop(env, cx, cy, d.crop, d.growth, d.frost);
        break;
      case 'beamNode':
        registry.orbitalBeamNode(env, cx, cy, fs.w, fs.h);
        break;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const pixels = ctx.getImageData(0, 0, w, h);
    gl.bindTexture(gl.TEXTURE_2D, res.fallback);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, spot.x, spot.y, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const cell: FallbackCell = { x: spot.x, y: spot.y, w, h, ppt };
    cells.set(key, cell);
    return cell;
  };

  const ensureSprites = (count: number): void => {
    if (spriteData.length < count * SPRITE_FLOATS) {
      spriteData = new Float32Array(Math.max(count, spriteData.length / SPRITE_FLOATS * 2) * SPRITE_FLOATS);
    }
  };
  const ensurePrims = (count: number): void => {
    if (primData.length < count * PRIM_FLOATS) {
      primData = new Float32Array(Math.max(count, primData.length / PRIM_FLOATS * 2) * PRIM_FLOATS);
    }
  };

  const writeQuad = (o: number, q: AtlasQuad, flashGain: number): void => {
    spriteData.set(
      [q.x, q.y, q.w, q.h, q.pivotX, q.pivotY, q.rot, q.outline ? 1 : 0, q.px, q.py, q.pw, q.ph, q.page, 0, q.flash * flashGain, q.gain],
      o,
    );
  };

  /** Packs sprites (atlas + resolved fallback cells); returns the instance count. */
  const packSprites = (items: readonly SpriteItem[], ppt: number, budget: { left: number }): number => {
    ensureSprites(items.length);
    let n = 0;
    for (const item of items) {
      const o = n * SPRITE_FLOATS;
      if (item.kind === 'atlas') {
        writeQuad(o, item, config.juice.hitFlashGain);
        n += 1;
        continue;
      }
      const cell = fallbackCell(item, ppt, budget);
      if (cell === null) continue;
      const x0 = item.x - fbCfg.marginTiles;
      const y0 = item.y - fbCfg.marginTiles - fbCfg.topTiles;
      spriteData.set([x0, y0, cell.w / cell.ppt, cell.h / cell.ppt, x0, y0, 0, 0, cell.x, cell.y, cell.w, cell.h, 0, 1, 0, 1], o);
      n += 1;
    }
    return n;
  };

  const packQuads = (quads: readonly AtlasQuad[]): number => {
    ensureSprites(quads.length);
    quads.forEach((q, k) => writeQuad(k * SPRITE_FLOATS, q, 0));
    return quads.length;
  };

  const packPrims = (prims: readonly Prim[], hardness: number): number => {
    ensurePrims(prims.length);
    prims.forEach((p, k) => {
      const o = k * PRIM_FLOATS;
      const c = p.rgba;
      switch (p.kind) {
        case 'blob':
          primData.set([p.x, p.y, p.rx, p.ry, 0, hardness, 0, 0, c[0], c[1], c[2], c[3]], o);
          break;
        case 'ring':
          primData.set([p.x, p.y, p.r, p.width, 1, hardness, 0, 0, c[0], c[1], c[2], c[3]], o);
          break;
        case 'beam':
          primData.set([p.x0, p.y0, p.x1, p.y1, 2, hardness, p.width, 0, c[0], c[1], c[2], c[3]], o);
          break;
        case 'bar':
          primData.set([p.x, p.y, p.w, p.h, 3, 1, 0, 0, c[0], c[1], c[2], c[3]], o);
          break;
      }
    });
    return prims.length;
  };

  let drawCalls = 0;
  const setCamera = (p: Program, view: GlView): void => {
    const origin = view.projection.tileToScreen(0, 0);
    gl.uniform2f(p.u['uOrigin'] ?? null, origin.sx, origin.sy);
    gl.uniform1f(p.u['uTilePx'] ?? null, view.projection.lengthToScreen(1));
    gl.uniform2f(p.u['uViewport'] ?? null, view.viewport.width, view.viewport.height);
  };
  /** W0 lit-draw uniforms: the light map on LIGHT_UNIT, the drawing buffer size, (tint, pickup). */
  const setLit = (p: Program, lit: Lit): void => {
    gl.uniform1i(p.u['uLightMap'] ?? null, LIGHT_UNIT);
    gl.uniform2f(p.u['uRes'] ?? null, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform4f(p.u['uLit'] ?? null, lit[0], lit[1], lit[2], lit[3]);
  };

  const drawSprites = (r: Resources, view: GlView, count: number, mode: number, layer: AtlasLayer, lit: Lit): void => {
    if (count === 0) return;
    const p = r.sprite;
    gl.useProgram(p.program);
    setCamera(p, view);
    setLit(p, lit);
    const ft = config.fallbackTone;
    gl.uniform3f(p.u['uToneCool'] ?? null, tone.cool[0], tone.cool[1], tone.cool[2]);
    gl.uniform3f(p.u['uToneWarm'] ?? null, tone.warm[0], tone.warm[1], tone.warm[2]);
    gl.uniform3f(p.u['uTone'] ?? null, ft.strength, ft.pivot, ft.width);
    const size = atlas.pageSize[layer];
    gl.uniform1i(p.u['uMode'] ?? null, mode);
    gl.uniform1f(p.u['uOutlinePx'] ?? null, atlas.unitOutlineCssPx);
    const outline = hexToRgb(GL_PALETTE.outline);
    gl.uniform3f(p.u['uOutlineColor'] ?? null, outline[0], outline[1], outline[2]);
    gl.uniform2f(p.u['uPageSize'] ?? null, size, size);
    gl.uniform2f(p.u['uFallbackSize'] ?? null, fbCfg.pageSize, fbCfg.pageSize);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, r.arrays[layer] ?? null);
    gl.uniform1i(p.u['uArray'] ?? null, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, r.fallback);
    gl.uniform1i(p.u['uFallback'] ?? null, 1);
    gl.bindVertexArray(r.spriteVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, r.spriteBuf);
    gl.bufferData(gl.ARRAY_BUFFER, spriteData.subarray(0, count * SPRITE_FLOATS), gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    drawCalls += 1;
  };

  const drawPrims = (r: Resources, view: GlView, count: number, lit: Lit): void => {
    if (count === 0) return;
    gl.useProgram(r.prim.program);
    setCamera(r.prim, view);
    setLit(r.prim, lit);
    gl.bindVertexArray(r.primVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, r.primBuf);
    gl.bufferData(gl.ARRAY_BUFFER, primData.subarray(0, count * PRIM_FLOATS), gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    drawCalls += 1;
  };

  const bindTarget = (t: Target | null, w: number, h: number): void => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t === null ? null : t.fbo);
    gl.viewport(0, 0, t === null ? w : t.w, t === null ? h : t.h);
  };

  const fullscreen = (r: Resources): void => {
    gl.bindVertexArray(r.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawCalls += 1;
  };

  return {
    ready(): boolean {
      return !lost && !disposed && res !== null && uploaded;
    },

    render(list: WorldDrawList, view: GlView): boolean {
      const r = res;
      if (lost || disposed || r === null || !uploaded) return false;
      drawCalls = 0;
      const bw = gl.drawingBufferWidth;
      const bh = gl.drawingBufferHeight;
      const map = view.map;

      // Terrain data texture: re-uploaded when the terrain / objects / floors arrays change.
      const key = [map.terrain, map.objects, map.structures.floor, map.width, map.height];
      if (key.some((v, k) => v !== terrainKey[k])) {
        terrainKey = key;
        gl.bindTexture(gl.TEXTURE_2D, r.terrain);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, map.width, map.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, buildTerrainData(map, config.rock));
      }

      r.shadowRt = target(r.shadowRt, Math.max(1, Math.round(bw * config.shadowScale)), Math.max(1, Math.round(bh * config.shadowScale)), true);
      const lw = Math.max(1, Math.round(bw * config.lightScale));
      const lh = Math.max(1, Math.round(bh * config.lightScale));
      r.lightRt = target(r.lightRt, lw, lh, false);
      r.bloomA = target(r.bloomA, lw, lh, false);
      r.bloomB = target(r.bloomB, lw, lh, false);

      // Fallback density: the smallest bucket >= device px per tile.
      const devicePerTile = view.projection.lengthToScreen(view.dpr);
      const buckets = fbCfg.pptBuckets;
      const found = buckets.findIndex((b) => b >= devicePerTile);
      const wanted = found >= 0 ? found : buckets.length - 1;
      if (wanted !== pptWanted) {
        pptWanted = wanted;
        pptDrop = 0;
      }
      if (resetPending) {
        if (!resolvedSinceReset && wanted - pptDrop > 0) pptDrop += 1;
        cells.clear();
        shelf.reset();
        resetPending = false;
        resolvedSinceReset = false;
      }
      const ppt = buckets[Math.max(0, wanted - pptDrop)] as number;
      frameSkipped = false;
      const budget = { left: fbCfg.maxRendersPerFrame };
      const before = budget.left;

      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      const amb = list.ambient;
      const lit: Lit = [amb.tint[0], amb.tint[1], amb.tint[2], config.ambient.lightPickup];
      // Passes 1-2 render into the shadow / light buffers: their unit-2 sampler reads the terrain texture instead.
      gl.activeTexture(gl.TEXTURE0 + LIGHT_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, r.terrain);

      // 1. shadow buffer -----------------------------------------------------------------------------------------
      bindTarget(r.shadowRt, bw, bh);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.blendEquation(gl.MAX);
      gl.blendFunc(gl.ONE, gl.ONE);
      drawSprites(r, view, packQuads(list.shadowQuads), 1, 'shadow', UNLIT);
      drawPrims(r, view, packPrims(list.shadowPrims, 0.35), UNLIT);

      // 2. light map + bloom ---------------------------------------------------------------------------------------
      bindTarget(r.lightRt, bw, bh);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE);
      drawSprites(r, view, packQuads(list.glowQuads), 2, 'fx', UNLIT);
      drawPrims(r, view, packPrims(list.glowPrims, 0), UNLIT);
      gl.disable(gl.BLEND);
      const spread = config.bloom.spreadTexels;
      const blurPass = (src: Target, dst: Target, dx: number, dy: number): void => {
        bindTarget(dst, bw, bh);
        gl.useProgram(r.blur.program);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform1i(r.blur.u['uSrc'] ?? null, 0);
        gl.uniform2f(r.blur.u['uDir'] ?? null, (dx * spread) / src.w, (dy * spread) / src.h);
        gl.uniform2f(r.blur.u['uTargetSize'] ?? null, dst.w, dst.h);
        fullscreen(r);
      };
      blurPass(r.lightRt, r.bloomA, 1, 0);
      blurPass(r.bloomA, r.bloomB, 0, 1);

      // 3. canvas: ground ------------------------------------------------------------------------------------------
      bindTarget(null, bw, bh);
      gl.activeTexture(gl.TEXTURE0 + LIGHT_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, r.lightRt.tex);
      const g = r.ground;
      gl.useProgram(g.program);
      setCamera(g, view);
      setLit(g, lit);
      gl.uniform2f(g.u['uMapSize'] ?? null, map.width, map.height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, r.terrain);
      gl.uniform1i(g.u['uTerrain'] ?? null, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, r.shadowRt.tex);
      gl.uniform1i(g.u['uShadow'] ?? null, 1);
      gl.uniform1f(g.u['uCot'] ?? null, 1 / Math.tan((atlas.theta * Math.PI) / 180));
      gl.uniform3f(g.u['uSun'] ?? null, toSun[0], toSun[1], toSun[2]);
      const rock = config.rock;
      gl.uniform4f(g.u['uRock'] ?? null, rock.bedrockHeightTiles, rock.edgeLo, rock.edgeHi, rock.bumpTiles);
      gl.uniform4f(g.u['uRock2'] ?? null, rock.marchSteps, rock.shadowTaps, 0, 0);
      const toon = config.toon;
      gl.uniform4f(g.u['uToon'] ?? null, toon.band1, toon.band2, toon.bandSoft, toon.midLevel);
      gl.uniform3f(g.u['uShadowMul'] ?? null, toon.shadowMul[0], toon.shadowMul[1], toon.shadowMul[2]);
      gl.uniform3f(g.u['uLitMul'] ?? null, toon.litMul[0], toon.litMul[1], toon.litMul[2]);
      const gr = config.ground;
      gl.uniform4f(g.u['uGround'] ?? null, gr.noisePerTile, gr.edgeWarpTiles, gr.pebbleThreshold, gr.grassThreshold);
      gl.uniform4f(g.u['uGround2'] ?? null, gr.floorSeamTiles, gr.contactDarken, gr.shadowStrength, rock.lineDarken);
      gl.uniform1f(g.u['uSunShadow'] ?? null, amb.sunShadow);
      const v = config.vein;
      gl.uniform4f(g.u['uVein'] ?? null, v.blotchMix, v.streaksPerTile, v.streakWidth, v.warpTiles);
      gl.uniform4f(g.u['uVein2'] ?? null, v.oxide, v.glintCellsPerTile, v.glintShare, v.glintGain);
      gl.uniform2f(g.u['uGlint'] ?? null, list.glintPhase, v.glintSharpness);
      gl.uniform1f(g.u['uStreak'] ?? null, v.streakStrength);
      gl.uniform1f(g.u['uGreyMix'] ?? null, gr.rockFloorGreyMix);
      for (const [name, token] of GROUND_COLOURS) {
        const c = hexToRgb(GL_PALETTE[token]);
        gl.uniform3f(g.u[name] ?? null, c[0], c[1], c[2]);
      }
      fullscreen(r);

      // 4. decals, depth-sorted sprites, over prims ------------------------------------------------------------------
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      drawSprites(r, view, packSprites(list.decals, ppt, budget), 0, 'color', lit);
      drawPrims(r, view, packPrims(list.decalPrims, 1), lit);
      const spriteCount = packSprites(list.sprites, ppt, budget);
      drawSprites(r, view, spriteCount, 0, 'color', lit);
      drawPrims(r, view, packPrims(list.overPrims, 1), UNLIT);

      // 5. bloom composite ----------------------------------------------------------------------------------------
      gl.blendFunc(gl.ONE, gl.ONE);
      const c = r.composite;
      gl.useProgram(c.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, r.bloomB.tex);
      gl.uniform1i(c.u['uBloom'] ?? null, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, r.lightRt.tex);
      gl.uniform1i(c.u['uLight'] ?? null, 1);
      gl.uniform2f(c.u['uRes'] ?? null, bw, bh);
      gl.uniform2f(c.u['uGain'] ?? null, config.bloom.gain, config.bloom.coreGain);
      fullscreen(r);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);

      if (!frameSkipped) resolvedSinceReset = true;
      stats = {
        sprites: spriteCount,
        fallbackCells: cells.size,
        fallbackRendersLastFrame: before - budget.left,
        drawCalls,
        contextLosses: losses,
      };
      return true;
    },

    takeDirty(): boolean {
      const was = dirty;
      dirty = false;
      return was;
    },

    contextLost(): void {
      lost = true;
      losses += 1;
      // Its objects died with the context: forget them (never deleted again).
      owned.clear();
      res = null;
      uploaded = false;
    },

    contextRestored(): void {
      lost = false;
      setup();
      dirty = true;
    },

    stats(): GlWorldStats {
      return stats;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (!lost) freeAll();
      owned.clear();
      res = null;
      uploaded = false;
      images = null;
      cells.clear();
      scratch = null;
    },
  };
}
