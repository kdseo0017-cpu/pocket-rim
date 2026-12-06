/**
 * Shared drawing frame and helpers of the 12 facility drawers (PR-2.5B-1, ART_PIPELINE v4.0 §3, ARCH-16).
 *
 * One facility is designed in its UNROTATED local layout (rotation 0 = facing NORTH): local tile coordinates
 * u in [0, uw], v in [0, vh], with v = 0 the FRONT side. `makeFacilityFrame` maps a local point to the screen
 * through `env.projection.tileToScreen`, so every position goes through the projection (never `x * s`).
 */

import type { Rotation } from '../../../sim/map/types';
import type { DrawEnv, FacilityLook, FacilityVisualState, ScreenPoint } from '../../types';

/** Screen-space axis-aligned rectangle. */
export interface ScreenRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * Local drawing frame of one facility, designed in its UNROTATED layout (rotation 0 = facing NORTH):
 * local tile coordinates u in [0, uw], v in [0, vh] ((uw, vh) = the unrotated BUILD_CONFIG size); v = 0 is the FRONT side.
 */
export interface FacilityFrame {
  readonly env: DrawEnv;
  readonly ctx: CanvasRenderingContext2D;
  /** env.projection.lengthToScreen(1) */
  readonly s: number;
  /** Unrotated width in tiles. */
  readonly uw: number;
  /** Unrotated height in tiles. */
  readonly vh: number;
  /** Rotation applied to the local coordinates (always 0 for a fixed kind). */
  readonly rotation: Rotation;
  /** Screen box of the whole rotated footprint (tileToScreen(x, y) .. lengthToScreen(w|h)). */
  readonly box: ScreenRect;
  /** Math.min(box.w, box.h) */
  readonly basis: number;
  /** Local point (tiles) -> screen point. */
  pt(u: number, v: number): ScreenPoint;
  /** Local axis-aligned rect (tiles) -> normalised screen rect (w, h >= 0). */
  rect(u: number, v: number, w: number, h: number): ScreenRect;
  /** Local length (tiles) -> screen px (= env.projection.lengthToScreen(tiles)). */
  len(tiles: number): number;
}

export interface FacilityBodyArgs {
  readonly f: FacilityFrame;
  readonly look: FacilityLook;
  readonly state: FacilityVisualState;
  readonly timeMs: number;
}

export interface FacilityArt {
  /** true = faces look.rotation (master DB "회전"); false = "고정": always drawn with rotation 0. */
  readonly rotates: boolean;
  /** Body drawer. Must never paint PALETTE.facOffTint / facWarn / facBroken / shadow (the dispatcher overlay owns them). */
  readonly draw: (args: FacilityBodyArgs) => void;
}

/** Local tile point (u, v) -> tile offset (dx, dy) inside the rotated footprint. */
function localToOffset(
  u: number,
  v: number,
  uw: number,
  vh: number,
  rotation: Rotation,
): { readonly dx: number; readonly dy: number } {
  switch (rotation) {
    case 0:
      return { dx: u, dy: v };
    case 1:
      return { dx: vh - v, dy: u };
    case 2:
      return { dx: uw - u, dy: vh - v };
    default:
      return { dx: v, dy: uw - u };
  }
}

export function makeFacilityFrame(
  env: DrawEnv,
  x: number,
  y: number,
  w: number,
  h: number,
  uw: number,
  vh: number,
  rotation: Rotation,
): FacilityFrame {
  const { ctx, projection } = env;
  const s = projection.lengthToScreen(1);
  const p0 = projection.tileToScreen(x, y);
  const p1 = projection.tileToScreen(x + w, y + h);
  const box: ScreenRect = {
    x: Math.min(p0.sx, p1.sx),
    y: Math.min(p0.sy, p1.sy),
    w: Math.abs(p1.sx - p0.sx),
    h: Math.abs(p1.sy - p0.sy),
  };
  const basis = Math.min(box.w, box.h);

  const pt = (u: number, v: number): ScreenPoint => {
    const { dx, dy } = localToOffset(u, v, uw, vh, rotation);
    return projection.tileToScreen(x + dx, y + dy);
  };

  const rect = (u: number, v: number, rw: number, rh: number): ScreenRect => {
    const a = pt(u, v);
    const b = pt(u + rw, v + rh);
    const rx = Math.min(a.sx, b.sx);
    const ry = Math.min(a.sy, b.sy);
    return { x: rx, y: ry, w: Math.abs(b.sx - a.sx), h: Math.abs(b.sy - a.sy) };
  };

  const len = (tiles: number): number => projection.lengthToScreen(tiles);

  return { env, ctx, s, uw, vh, rotation, box, basis, pt, rect, len };
}

/** The screen-fixed no-outline 2.5D base block over the whole footprint. Returns the TOP face rect. */
export function drawSlab(f: FacilityFrame, top: string, side: string): ScreenRect {
  const { ctx, box, basis } = f;
  const inset = 0.06 * basis;
  const radius = 0.12 * basis;
  const depth = 0.12 * basis;

  ctx.fillStyle = side;
  ctx.beginPath();
  ctx.roundRect(box.x + inset, box.y + inset, box.w - 2 * inset, box.h - 2 * inset, radius);
  ctx.fill();

  const topRect: ScreenRect = {
    x: box.x + inset,
    y: box.y + inset,
    w: box.w - 2 * inset,
    h: box.h - 2 * inset - depth,
  };
  ctx.fillStyle = top;
  ctx.beginPath();
  ctx.roundRect(topRect.x, topRect.y, topRect.w, topRect.h, radius);
  ctx.fill();
  return topRect;
}

/** 0..1 pulse from the animation clock: 0.5 + 0.5 * Math.sin((timeMs / periodMs) * 2 * Math.PI). */
export function pulse(timeMs: number, periodMs: number): number {
  return 0.5 + 0.5 * Math.sin((timeMs / periodMs) * 2 * Math.PI);
}
