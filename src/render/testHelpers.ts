/**
 * Render test doubles (PR-2.5B-1, Claude-owned): a recording Canvas 2D context, projections, the palette colour set,
 * a replay of the recorded calls into painted shapes (colour in effect + path primitives, save / restore aware),
 * signatures and bounds checks. Tests only — never imported by app code.
 */

import { expect } from 'vitest';
import type { ColonistAppearance, ColonistLook, DrawEnv, Projection, UnitTone } from './types';
import {
  CROP_SIMPLE_COLOURS,
  FACILITY_SIMPLE_COLOURS,
  HAIR_PALETTES,
  HAT_PALETTES,
  OBJECT_SIMPLE_COLOURS,
  PALETTE,
  PANTS_PALETTES,
  RESOURCE_COLOURS,
  RESOURCE_GROUP_SIMPLE_COLOURS,
  SHIRT_PALETTES,
  SKIN_PALETTES,
} from './visuals/palette';

// ---------------------------------------------------------------------------
// Recording context
// ---------------------------------------------------------------------------

/** One recorded call: a method call (`fn` = method name) or a property write (`fn` = `set:<prop>`). */
export interface CtxCall {
  readonly fn: string;
  readonly args: readonly unknown[];
}

/** Initial values of the context properties a drawer may read back (e.g. to restore globalAlpha). */
const PROPERTY_DEFAULTS: Readonly<Record<string, unknown>> = {
  fillStyle: '#000000',
  strokeStyle: '#000000',
  globalAlpha: 1,
  globalCompositeOperation: 'source-over',
  lineWidth: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
  miterLimit: 10,
  lineDashOffset: 0,
  shadowBlur: 0,
  shadowColor: 'rgba(0, 0, 0, 0)',
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  font: '10px sans-serif',
  textAlign: 'start',
  textBaseline: 'alphabetic',
  imageSmoothingEnabled: true,
};

/**
 * A fake CanvasRenderingContext2D recording every method call and property write in order. Reading a property returns
 * its last written value (or the canvas default); reading anything else returns a recording method.
 */
export function recordingCtx(calls: CtxCall[]): CanvasRenderingContext2D {
  const props = new Map<string, unknown>(Object.entries(PROPERTY_DEFAULTS));
  return new Proxy({} as Record<string, unknown>, {
    get: (_t, prop) => {
      const key = String(prop);
      if (key === 'canvas') return {};
      if (props.has(key)) return props.get(key);
      return (...args: unknown[]) => {
        calls.push({ fn: key, args });
        return undefined;
      };
    },
    set: (_t, prop, value) => {
      const key = String(prop);
      props.set(key, value);
      calls.push({ fn: `set:${key}`, args: [value] });
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

/**
 * Tile -> screen projection with `px` screen px per tile and a screen offset (ox, oy). A non-zero offset makes any
 * position computed without `env.projection.tileToScreen` (e.g. `x * s`) land outside the expected box.
 */
export function projectionAt(px: number, ox = 0, oy = 0): Projection {
  return {
    tileToScreen: (x, y) => ({ sx: x * px + ox, sy: y * px + oy }),
    screenToTile: (sx, sy) => ({ x: (sx - ox) / px, y: (sy - oy) / px }),
    lengthToScreen: (t) => t * px,
  };
}

/** Screen offset used by the art tests (any non-zero values). */
export const OFFSET_X = 7;
export const OFFSET_Y = 11;

/** Runs `draw` against a fresh recording context and returns its calls. */
export function record(px: number, draw: (env: DrawEnv) => void, timeMs = 0, ox = OFFSET_X, oy = OFFSET_Y): CtxCall[] {
  const calls: CtxCall[] = [];
  draw({ ctx: recordingCtx(calls), projection: projectionAt(px, ox, oy), timeMs });
  return calls;
}

/** Screen box of the tile rectangle [x, x + w) x [y, y + h) under `projectionAt(px, ox, oy)`. */
export function screenBox(px: number, x: number, y: number, w: number, h: number, ox = OFFSET_X, oy = OFFSET_Y): Box {
  return { x0: x * px + ox, y0: y * px + oy, x1: (x + w) * px + ox, y1: (y + h) * px + oy };
}

export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------

function collectStrings(value: unknown, out: Set<string>): void {
  if (typeof value === 'string') out.add(value);
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, out);
  else if (value !== null && typeof value === 'object') for (const v of Object.values(value)) collectStrings(v, out);
}

/** Every colour string exported by src/render/visuals/palette.ts. */
export const PALETTE_COLOURS: ReadonlySet<string> = (() => {
  const out = new Set<string>();
  for (const source of [
    PALETTE,
    RESOURCE_COLOURS,
    FACILITY_SIMPLE_COLOURS,
    OBJECT_SIMPLE_COLOURS,
    CROP_SIMPLE_COLOURS,
    RESOURCE_GROUP_SIMPLE_COLOURS,
    SHIRT_PALETTES,
    PANTS_PALETTES,
    SKIN_PALETTES,
    HAIR_PALETTES,
    HAT_PALETTES,
  ]) {
    collectStrings(source, out);
  }
  return out;
})();

/** Canvas calls no in-game art drawer may make (ARCH-15 text, ARCH-16 projection-only geometry, 60fps flat colour). */
export const FORBIDDEN_ART_CALLS: readonly string[] = [
  'fillText',
  'strokeText',
  'measureText',
  'drawImage',
  'putImageData',
  'getImageData',
  'createLinearGradient',
  'createRadialGradient',
  'createConicGradient',
  'createPattern',
  'translate',
  'rotate',
  'scale',
  'transform',
  'setTransform',
  'resetTransform',
];

/**
 * ARCH-15 / ARCH-16 invariants of one art drawing: no forbidden call, no shadowBlur, every fill / stroke / shadow colour
 * a palette string (ARCH-16: no colour hard-coded outside palette.ts).
 */
export function expectArtInvariants(calls: readonly CtxCall[], label: string): void {
  expect(calls.length, `${label}: draws something`).toBeGreaterThan(0);
  expect(calls.filter((c) => FORBIDDEN_ART_CALLS.includes(c.fn)).map((c) => c.fn), `${label}: forbidden calls`).toEqual([]);
  const blurs = calls.filter((c) => c.fn === 'set:shadowBlur').map((c) => c.args[0]);
  expect(blurs.every((v) => v === 0), `${label}: shadowBlur`).toBe(true);
  for (const c of calls) {
    if (c.fn === 'set:fillStyle' || c.fn === 'set:strokeStyle' || c.fn === 'set:shadowColor') {
      const value = c.args[0];
      expect(typeof value === 'string' && PALETTE_COLOURS.has(value), `${label}: ${c.fn} ${String(value)} is not a palette colour`).toBe(true);
    }
  }
}

// ---------------------------------------------------------------------------
// Replay: recorded calls -> painted shapes
// ---------------------------------------------------------------------------

export type Prim =
  | { readonly kind: 'line'; readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }
  | { readonly kind: 'rect'; readonly x: number; readonly y: number; readonly w: number; readonly h: number }
  | { readonly kind: 'arc'; readonly cx: number; readonly cy: number; readonly r: number }
  | { readonly kind: 'ellipse'; readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number }
  | { readonly kind: 'curve'; readonly x: number; readonly y: number };

/** One paint operation: what was filled / stroked, with the style in effect. */
export interface Shape {
  readonly op: 'fill' | 'stroke';
  readonly colour: unknown;
  readonly alpha: number;
  readonly dash: readonly number[];
  readonly prims: readonly Prim[];
}

interface PaintState {
  fillStyle: unknown;
  strokeStyle: unknown;
  globalAlpha: number;
  dash: readonly number[];
}

const num = (v: unknown): number => (typeof v === 'number' ? v : Number.NaN);

/** Replays the calls: every fill / stroke / fillRect / strokeRect becomes a Shape with the path it painted. */
export function paintedShapes(calls: readonly CtxCall[]): Shape[] {
  const shapes: Shape[] = [];
  let state: PaintState = { fillStyle: '#000000', strokeStyle: '#000000', globalAlpha: 1, dash: [] };
  const stack: PaintState[] = [];
  let path: Prim[] = [];
  let cur: { x: number; y: number } | null = null;
  let start: { x: number; y: number } | null = null;

  for (const c of calls) {
    const a = c.args;
    switch (c.fn) {
      case 'set:fillStyle':
        state = { ...state, fillStyle: a[0] };
        break;
      case 'set:strokeStyle':
        state = { ...state, strokeStyle: a[0] };
        break;
      case 'set:globalAlpha':
        state = { ...state, globalAlpha: num(a[0]) };
        break;
      case 'setLineDash':
        state = { ...state, dash: Array.isArray(a[0]) ? (a[0] as number[]).slice() : [] };
        break;
      case 'save':
        stack.push(state);
        break;
      case 'restore':
        state = stack.pop() ?? state;
        break;
      case 'beginPath':
        path = [];
        cur = null;
        start = null;
        break;
      case 'moveTo':
        cur = { x: num(a[0]), y: num(a[1]) };
        start = cur;
        break;
      case 'lineTo': {
        const next = { x: num(a[0]), y: num(a[1]) };
        if (cur !== null) path.push({ kind: 'line', x0: cur.x, y0: cur.y, x1: next.x, y1: next.y });
        cur = next;
        if (start === null) start = next;
        break;
      }
      case 'closePath':
        if (cur !== null && start !== null && (cur.x !== start.x || cur.y !== start.y)) {
          path.push({ kind: 'line', x0: cur.x, y0: cur.y, x1: start.x, y1: start.y });
        }
        cur = start;
        break;
      case 'rect':
      case 'roundRect':
        path.push({ kind: 'rect', x: num(a[0]), y: num(a[1]), w: num(a[2]), h: num(a[3]) });
        break;
      case 'arc':
        path.push({ kind: 'arc', cx: num(a[0]), cy: num(a[1]), r: num(a[2]) });
        break;
      case 'ellipse':
        path.push({ kind: 'ellipse', cx: num(a[0]), cy: num(a[1]), rx: num(a[2]), ry: num(a[3]) });
        break;
      case 'quadraticCurveTo':
      case 'bezierCurveTo':
      case 'arcTo': {
        const x = num(a[a.length - 2]);
        const y = num(a[a.length - 1]);
        path.push({ kind: 'curve', x, y });
        cur = { x, y };
        break;
      }
      case 'fill':
        shapes.push({ op: 'fill', colour: state.fillStyle, alpha: state.globalAlpha, dash: state.dash, prims: path.slice() });
        break;
      case 'stroke':
        shapes.push({ op: 'stroke', colour: state.strokeStyle, alpha: state.globalAlpha, dash: state.dash, prims: path.slice() });
        break;
      case 'fillRect':
        shapes.push({
          op: 'fill',
          colour: state.fillStyle,
          alpha: state.globalAlpha,
          dash: state.dash,
          prims: [{ kind: 'rect', x: num(a[0]), y: num(a[1]), w: num(a[2]), h: num(a[3]) }],
        });
        break;
      case 'strokeRect':
        shapes.push({
          op: 'stroke',
          colour: state.strokeStyle,
          alpha: state.globalAlpha,
          dash: state.dash,
          prims: [{ kind: 'rect', x: num(a[0]), y: num(a[1]), w: num(a[2]), h: num(a[3]) }],
        });
        break;
      default:
        break;
    }
  }
  return shapes;
}

/** The dash pattern in effect after the last call (save / restore aware). */
export function finalLineDash(calls: readonly CtxCall[]): readonly number[] {
  let dash: readonly number[] = [];
  const stack: (readonly number[])[] = [];
  for (const c of calls) {
    if (c.fn === 'setLineDash') dash = Array.isArray(c.args[0]) ? (c.args[0] as number[]).slice() : [];
    else if (c.fn === 'save') stack.push(dash);
    else if (c.fn === 'restore') dash = stack.pop() ?? dash;
  }
  return dash;
}

/** Colours actually painted (fill + stroke shapes). */
export function paintedColours(calls: readonly CtxCall[]): Set<unknown> {
  return new Set(paintedShapes(calls).map((s) => s.colour));
}

/** Number of primitives of `kinds` painted (filled or stroked) with one of `colours`. */
export function countPrims(calls: readonly CtxCall[], colours: readonly string[], kinds: readonly Prim['kind'][]): number {
  let n = 0;
  for (const shape of paintedShapes(calls)) {
    if (typeof shape.colour !== 'string' || !colours.includes(shape.colour)) continue;
    n += shape.prims.filter((p) => kinds.includes(p.kind)).length;
  }
  return n;
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

/** Every point the drawing touches (path vertices, rect corners, arc / ellipse extents, curve ends) lies in `box`. */
export function expectInsideBox(calls: readonly CtxCall[], box: Box, label: string): void {
  const eps = 1e-6;
  const inside = (x: number, y: number): boolean =>
    x >= box.x0 - eps && x <= box.x1 + eps && y >= box.y0 - eps && y <= box.y1 + eps;
  for (const c of calls) {
    const a = c.args.map(num);
    let ok = true;
    switch (c.fn) {
      case 'moveTo':
      case 'lineTo':
        ok = inside(a[0] ?? NaN, a[1] ?? NaN);
        break;
      case 'fillRect':
      case 'strokeRect':
      case 'rect':
      case 'roundRect':
      case 'clearRect': {
        const [x, y, w, h] = a as [number, number, number, number];
        ok = inside(x, y) && inside(x + w, y + h);
        break;
      }
      case 'arc': {
        const [cx, cy, r] = a as [number, number, number];
        ok = inside(cx - r, cy - r) && inside(cx + r, cy + r);
        break;
      }
      case 'ellipse': {
        const [cx, cy, rx, ry] = a as [number, number, number, number];
        const r = Math.max(rx, ry);
        ok = inside(cx - r, cy - r) && inside(cx + r, cy + r);
        break;
      }
      case 'quadraticCurveTo':
      case 'bezierCurveTo':
      case 'arcTo':
        ok = inside(a[a.length - 2] ?? NaN, a[a.length - 1] ?? NaN);
        break;
      default:
        break;
    }
    expect(ok, `${label}: ${c.fn}(${a.map((v) => Math.round(v * 100) / 100).join(', ')}) outside [${box.x0}, ${box.y0}]-[${box.x1}, ${box.y1}]`).toBe(true);
  }
}

const GEOMETRY_FNS = new Set([
  'moveTo',
  'lineTo',
  'closePath',
  'rect',
  'roundRect',
  'arc',
  'ellipse',
  'quadraticCurveTo',
  'bezierCurveTo',
  'arcTo',
  'fillRect',
  'strokeRect',
  'fill',
  'stroke',
]);

const round3 = (v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);

/** Full drawing signature: every call (style writes included) with numbers rounded. Equal = the same picture. */
export function fullSignature(calls: readonly CtxCall[]): string {
  return JSON.stringify(calls.map((c) => [c.fn, ...c.args.map(round3)]));
}

/** Geometry-only signature (no style): equal = the same shapes, whatever their colours. */
export function geometrySignature(calls: readonly CtxCall[]): string {
  return JSON.stringify(calls.filter((c) => GEOMETRY_FNS.has(c.fn)).map((c) => [c.fn, ...c.args.map(round3)]));
}

/** Geometry signature with coordinates relative to (ox, oy) — compares drawings made at different tiles. */
export function relativeGeometrySignature(calls: readonly CtxCall[], ox: number, oy: number): string {
  const rel = (c: CtxCall): unknown[] => {
    const a = c.args.map(num);
    switch (c.fn) {
      case 'moveTo':
      case 'lineTo':
      case 'fillRect':
      case 'strokeRect':
      case 'rect':
      case 'roundRect':
      case 'arc':
      case 'ellipse':
        return [c.fn, round3((a[0] ?? 0) - ox), round3((a[1] ?? 0) - oy), ...a.slice(2).map(round3)];
      case 'quadraticCurveTo':
      case 'bezierCurveTo':
        return [c.fn, ...a.map((v, i) => round3(v - (i % 2 === 0 ? ox : oy)))];
      case 'arcTo':
        return [c.fn, ...a.slice(0, 4).map((v, i) => round3(v - (i % 2 === 0 ? ox : oy))), round3(a[4])];
      default:
        return [c.fn, ...a.map(round3)];
    }
  };
  return JSON.stringify(calls.filter((c) => GEOMETRY_FNS.has(c.fn)).map(rel));
}

// ---------------------------------------------------------------------------
// PR-2.5B-2 colonist fixtures
// ---------------------------------------------------------------------------

function tone(list: readonly UnitTone[], i: number): UnitTone {
  const entry = list[i];
  if (entry === undefined) throw new Error(`palette entry ${i} missing`);
  return entry;
}

/**
 * A valid ColonistAppearance (any drawer must accept every id combination, not only the derived ones). Its blink window
 * is [2000, 2125) mod 4000 ms, so timeMs 0 has open eyes.
 */
export function appearanceFixture(over: Partial<ColonistAppearance> = {}): ColonistAppearance {
  const shirt = tone(SHIRT_PALETTES, 3);
  const pants = tone(PANTS_PALETTES, 0);
  const skin = tone(SKIN_PALETTES, 1);
  const hair = tone(HAIR_PALETTES, 2);
  const hat = tone(HAT_PALETTES, 3);
  return {
    role: 'brawn',
    bodyType: 'standard',
    outfit: 'crewneck',
    headgear: 'short',
    accessory: null,
    trait: null,
    tool: 'hammer',
    shirtColour: shirt.base,
    shirtShade: shirt.shade,
    pantsColour: pants.base,
    pantsShade: pants.shade,
    skinColour: skin.base,
    skinShade: skin.shade,
    hairColour: hair.base,
    hairShade: hair.shade,
    hatColour: hat.base,
    hatShade: hat.shade,
    blinkPeriodMs: 4000,
    blinkOffsetMs: 2000,
    ...over,
  };
}

/** An active, idle, comfortable, calm colonist facing right (override any field). */
export function colonistLookFixture(over: Partial<ColonistLook> = {}): ColonistLook {
  return {
    id: 'c1',
    index: 0,
    activity: 'idle',
    carrying: null,
    life: 'active',
    selected: false,
    appearance: appearanceFixture(),
    facing: 1,
    onSoil: false,
    thermal: 'comfort',
    moodEmote: 'calm',
    tool: null,
    ...over,
  };
}

/** Screen extent of painted shapes (path vertices, rect corners, arc / ellipse extents, curve ends). */
export function shapesExtent(shapes: readonly Shape[]): Box | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = (x: number, y: number): void => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const shape of shapes) {
    for (const p of shape.prims) {
      switch (p.kind) {
        case 'line':
          add(p.x0, p.y0);
          add(p.x1, p.y1);
          break;
        case 'rect':
          add(p.x, p.y);
          add(p.x + p.w, p.y + p.h);
          break;
        case 'arc':
          add(p.cx - p.r, p.cy - p.r);
          add(p.cx + p.r, p.cy + p.r);
          break;
        case 'ellipse': {
          const r = Math.max(p.rx, p.ry);
          add(p.cx - r, p.cy - r);
          add(p.cx + r, p.cy + r);
          break;
        }
        case 'curve':
          add(p.x, p.y);
          break;
      }
    }
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

/** lineWidth in effect at every stroke / strokeRect painted with `colour` (save / restore aware). */
export function strokeWidthsOf(calls: readonly CtxCall[], colour: string): number[] {
  interface S {
    stroke: unknown;
    width: number;
  }
  let state: S = { stroke: '#000000', width: 1 };
  const stack: S[] = [];
  const out: number[] = [];
  for (const c of calls) {
    if (c.fn === 'set:strokeStyle') state = { ...state, stroke: c.args[0] };
    else if (c.fn === 'set:lineWidth') state = { ...state, width: num(c.args[0]) };
    else if (c.fn === 'save') stack.push(state);
    else if (c.fn === 'restore') state = stack.pop() ?? state;
    else if ((c.fn === 'stroke' || c.fn === 'strokeRect') && state.stroke === colour) out.push(state.width);
  }
  return out;
}
