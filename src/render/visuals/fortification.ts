/**
 * PR-S S2 MAP-81 rampart / gate grey box (until the S3 art connects to the same render info). Flat boxes in the
 * material-tier colour family (MAP-75), drawn taller than the wall (rise = fortRiseTiles: height ≈1.06 tiles over the
 * 0.85 wall kit), a crenel band with merlons on every outward edge, `tier` ticks on the front face (tells the tiers
 * apart without colour), gates with a dark leaf closed across the outward edge / swung inward when open. Positions only via `env.projection`; never text (ARCH-15), only PALETTE colours.
 * TileDrawer args (render/types.ts): mask = FortRenderInfo.connect, flags = fortDrawFlags (bit 0 repair lock,
 * bits 1-4 outward, bit 5 gate open).
 */

import { VIEW_CONFIG } from '../../data/viewConfig';
import { FORT_FLAGS, fortRiseTiles } from '../fortRender';
import type { DrawEnv, TileDrawer } from '../types';
import { PALETTE } from './palette';

interface TierColours {
  readonly top: string;
  readonly side: string;
  readonly crenel: string;
}

const TIERS: Readonly<Record<1 | 2 | 3, TierColours>> = {
  1: { top: PALETTE.fortWoodTop, side: PALETTE.fortWoodSide, crenel: PALETTE.fortWoodCrenel },
  2: { top: PALETTE.fortStoneTop, side: PALETTE.fortStoneSide, crenel: PALETTE.fortStoneCrenel },
  3: { top: PALETTE.fortSteelTop, side: PALETTE.fortSteelSide, crenel: PALETTE.fortSteelCrenel },
};

const N = 1;
const E = 2;
const S = 4;
const W = 8;

/** Crenel band depth, merlon width / height (fractions of a tile). */
const BAND = 0.2;
const MERLON_W = 0.2;
const MERLON_H = 0.14;
const MERLON_AT = [0.1, 0.4, 0.7] as const;
/** Gate closed leaf / open leaf thickness (fractions of a tile). */
const LEAF = 0.3;
const OPEN_LEAF = 0.12;

const outwardOf = (flags: number): number => (flags & FORT_FLAGS.outwardMask) >> FORT_FLAGS.outwardShift;

/** A raised box: top face at (x, y - rise) and its front face (rise tall) below it. */
function raisedBox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rise: number, c: TierColours, top = c.top): void {
  ctx.fillStyle = c.side;
  ctx.fillRect(x, y + h - rise, w, rise);
  ctx.fillStyle = top;
  ctx.fillRect(x, y - rise, w, h);
}

function merlon(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, lift: number, c: TierColours): void {
  ctx.fillStyle = c.side;
  ctx.fillRect(x, y + h - lift, w, lift);
  ctx.fillStyle = c.crenel;
  ctx.fillRect(x, y - lift, w, h);
}

/** Crenel band + merlons on the outward edges of a rampart top whose top-left corner is (sx, top). */
function crenels(ctx: CanvasRenderingContext2D, sx: number, top: number, s: number, outward: number, c: TierColours): void {
  const b = s * BAND;
  const mw = s * MERLON_W;
  const mh = s * MERLON_H;
  ctx.fillStyle = c.crenel;
  if ((outward & N) !== 0) ctx.fillRect(sx, top, s, b);
  if ((outward & S) !== 0) ctx.fillRect(sx, top + s - b, s, b);
  if ((outward & E) !== 0) ctx.fillRect(sx + s - b, top, b, s);
  if ((outward & W) !== 0) ctx.fillRect(sx, top, b, s);
  for (const f of MERLON_AT) {
    if ((outward & N) !== 0) merlon(ctx, sx + s * f, top, mw, b, mh, c);
    if ((outward & S) !== 0) merlon(ctx, sx + s * f, top + s - b, mw, b, mh, c);
    if ((outward & E) !== 0) merlon(ctx, sx + s - b, top + s * f, b, mw, mh, c);
    if ((outward & W) !== 0) merlon(ctx, sx, top + s * f, b, mw, mh, c);
  }
}

/** `tier` short vertical ticks centred on a front face (x, y, w, h). */
function tierTicks(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, tier: number, s: number): void {
  if (h < 3) return;
  const tw = Math.max(1, s * 0.035);
  const gap = s * 0.09;
  const x0 = x + w / 2 - ((tier - 1) * gap) / 2 - tw / 2;
  ctx.fillStyle = PALETTE.fortTick;
  for (let k = 0; k < tier; k++) ctx.fillRect(x0 + k * gap, y + h * 0.28, tw, h * 0.44);
}

/** Textless repair-lock corner brackets (CMB-44, like the barricade's) on a box whose top-left is (sx, top). */
function repairBrackets(ctx: CanvasRenderingContext2D, sx: number, top: number, s: number): void {
  if (s < 16) return;
  const m = s * 0.14;
  const cl = s * 0.16;
  const maxX = sx + s;
  const maxY = top + s;
  ctx.strokeStyle = PALETTE.repairLockPulse;
  ctx.lineWidth = Math.max(1.5, s * 0.055);
  ctx.beginPath();
  ctx.moveTo(sx + m, top + m + cl);
  ctx.lineTo(sx + m, top + m);
  ctx.lineTo(sx + m + cl, top + m);
  ctx.moveTo(maxX - m - cl, top + m);
  ctx.lineTo(maxX - m, top + m);
  ctx.lineTo(maxX - m, top + m + cl);
  ctx.moveTo(sx + m, maxY - m - cl);
  ctx.lineTo(sx + m, maxY - m);
  ctx.lineTo(sx + m + cl, maxY - m);
  ctx.moveTo(maxX - m - cl, maxY - m);
  ctx.lineTo(maxX - m, maxY - m);
  ctx.lineTo(maxX - m, maxY - m - cl);
  ctx.stroke();
}

function riseOf(env: DrawEnv): number {
  return env.projection.lengthToScreen(fortRiseTiles(VIEW_CONFIG));
}

/** Rampart of one material tier (1..3). */
export function rampartDrawer(tier: 1 | 2 | 3): TileDrawer {
  const c = TIERS[tier];
  return (env, x, y, _mask = 0, flags = 0) => {
    const p = env.projection.tileToScreen(x, y);
    const s = env.projection.lengthToScreen(1);
    const r = riseOf(env);
    const ctx = env.ctx;
    raisedBox(ctx, p.sx, p.sy, s, s, r, c);
    tierTicks(ctx, p.sx, p.sy + s - r, s, r, tier, s);
    crenels(ctx, p.sx, p.sy - r, s, outwardOf(flags), c);
    if ((flags & FORT_FLAGS.repairLocked) !== 0) repairBrackets(ctx, p.sx, p.sy - r, s);
  };
}

/**
 * Gate tile of one material tier: the passage floor at ground level; on the outer row (no gate neighbour on the
 * outward side) a dark leaf with a tier-coloured brace closes the outward edge, or — open — the leaves lie along the
 * group's side edges (sides across the gate direction with no gate neighbour), swung inward. The ramparts beside the
 * gate are its jambs.
 */
export function gateDrawer(tier: 1 | 2 | 3): TileDrawer {
  const c = TIERS[tier];
  const leafColours: TierColours = { top: PALETTE.gateLeaf, side: c.side, crenel: c.crenel };
  return (env, x, y, mask = 0, flags = 0) => {
    const p = env.projection.tileToScreen(x, y);
    const s = env.projection.lengthToScreen(1);
    const r = riseOf(env);
    const ctx = env.ctx;
    const sx = p.sx;
    const sy = p.sy;
    const out = outwardOf(flags);
    const open = (flags & FORT_FLAGS.gateOpen) !== 0;
    const sides = (out & (N | S)) !== 0 ? [W, E] : [N, S];

    ctx.fillStyle = PALETTE.gateFloor;
    ctx.fillRect(sx, sy, s, s);

    const outerRow = out !== 0 && (mask & out) === 0;
    if (!outerRow) return;
    if (!open) {
      const l = s * LEAF;
      let leaf: readonly [number, number, number, number] = [sx, sy, s, l];
      if (out === S) leaf = [sx, sy + s - l, s, l];
      if (out === E) leaf = [sx + s - l, sy, l, s];
      if (out === W) leaf = [sx, sy, l, s];
      const [lx, ly, lw, lh] = leaf;
      raisedBox(ctx, lx, ly, lw, lh, r, leafColours);
      // brace: one diagonal across the leaf top (tile after tile it reads as a braced door)
      ctx.strokeStyle = c.crenel;
      ctx.lineWidth = Math.max(1, s * 0.05);
      ctx.beginPath();
      ctx.moveTo(lx, ly - r);
      ctx.lineTo(lx + lw, ly - r + lh);
      ctx.stroke();
      if (out === N || out === S) tierTicks(ctx, lx, ly + lh - r, lw, r, tier, s);
    } else {
      const o = s * OPEN_LEAF;
      for (const side of sides) {
        if ((mask & side) !== 0) continue;
        if (side === W) raisedBox(ctx, sx, sy + s * 0.05, o, s * 0.9, r, leafColours);
        if (side === E) raisedBox(ctx, sx + s - o, sy + s * 0.05, o, s * 0.9, r, leafColours);
        if (side === N) raisedBox(ctx, sx + s * 0.05, sy, s * 0.9, o, r, leafColours);
        if (side === S) raisedBox(ctx, sx + s * 0.05, sy + s - o, s * 0.9, o, r, leafColours);
      }
    }
    if ((flags & FORT_FLAGS.repairLocked) !== 0) repairBrackets(ctx, sx, sy - r, s);
  };
}

export const fortificationBuildings = {
  rampartWood: rampartDrawer(1),
  rampartStone: rampartDrawer(2),
  rampartSteel: rampartDrawer(3),
  gateWood: gateDrawer(1),
  gateStone: gateDrawer(2),
  gateSteel: gateDrawer(3),
} as const satisfies Readonly<Record<string, TileDrawer>>;
