/**
 * PR-W3-3V defence structures (MAP-56) and combat debris (MAP-57) — C-01 v1.1 Drive art port.
 * No-outline 2.5D tile drawers (top-left light, darker bottom-right side, no Layer-3 shadow inside drawer),
 * positioned strictly through env.projection with zero Canvas 2D transforms (ARCH-16).
 *
 * 4-way neighbor connection bitmask: N = 1, E = 2, S = 4, W = 8 (defaults to 0 when called standalone).
 * Flags bit 0 (1): combat repair-locked (renders textless 4-corner heat brackets + impact sparks).
 */

import type { DrawEnv } from '../types';
import { PALETTE } from './palette';

const TAU = Math.PI * 2;
const BIT_N = 1;
const BIT_E = 2;
const BIT_S = 4;
const BIT_W = 8;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Clamped axis-aligned rounded rectangle path (stays strictly inside [minX, maxX] x [minY, maxY]). */
function clampedRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): void {
  const x0 = clamp(x, minX, maxX);
  const y0 = clamp(y, minY, maxY);
  const x1 = clamp(x + w, minX, maxX);
  const y1 = clamp(y + h, minY, maxY);
  const cw = x1 - x0;
  const ch = y1 - y0;
  if (cw <= 0 || ch <= 0) return;
  const rad = Math.max(0, Math.min(r, cw * 0.5, ch * 0.5));
  ctx.beginPath();
  ctx.roundRect(x0, y0, cw, ch, rad);
}

/**
 * Pure coordinate-math rotated rounded-rectangle polygon (zero ctx.translate / ctx.rotate, ARCH-16),
 * with every vertex clamped inside the tile bounds [minX, maxX] x [minY, maxY].
 */
function traceRotatedRoundedRect(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  r: number,
  angle: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): void {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const rad = Math.max(0, Math.min(r, hw, hh));
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // 12-point bevelled/rounded outline around the local box [-hw, hw] x [-hh, hh].
  const k = rad * 0.2929; // (1 - cos(45°)) * r for smooth chamfer-rounded corners
  const local: ReadonlyArray<readonly [number, number]> = [
    [-hw + rad, -hh],
    [hw - rad, -hh],
    [hw - k, -hh + k],
    [hw, -hh + rad],
    [hw, hh - rad],
    [hw - k, hh - k],
    [hw - rad, hh],
    [-hw + rad, hh],
    [-hw + k, hh - k],
    [-hw, hh - rad],
    [-hw, -hh + rad],
    [-hw + k, -hh + k],
  ];
  ctx.beginPath();
  for (let i = 0; i < local.length; i++) {
    const pt = local[i];
    if (pt === undefined) continue;
    const wx = clamp(cx + pt[0] * cos - pt[1] * sin, minX, maxX);
    const wy = clamp(cy + pt[0] * sin + pt[1] * cos, minY, maxY);
    if (i === 0) ctx.moveTo(wx, wy);
    else ctx.lineTo(wx, wy);
  }
  ctx.closePath();
}

function drawRotatedBag(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  angle: number,
  s: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): void {
  const rad = Math.min(bw, bh) * 0.42;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  // Darker lower side volume (offset downward in local space)
  const sideDx = -s * 0.07 * sin;
  const sideDy = s * 0.07 * cos;
  ctx.fillStyle = PALETTE.sandbagSide;
  traceRotatedRoundedRect(ctx, bx + sideDx, by + sideDy, bw, bh, rad, angle, minX, minY, maxX, maxY);
  ctx.fill();

  // Lit burlap top face
  const topH = bh * 0.86;
  const topOffY = (topH - bh) * 0.5;
  ctx.fillStyle = PALETTE.sandbagTop;
  traceRotatedRoundedRect(
    ctx,
    bx - topOffY * sin,
    by + topOffY * cos,
    bw,
    topH,
    rad,
    angle,
    minX,
    minY,
    maxX,
    maxY,
  );
  ctx.fill();

  // Warm upper-left sun highlight strip
  const hiLx = -bw * 0.07;
  const hiLy = -bh * 0.2;
  ctx.fillStyle = PALETTE.sandbagHi;
  traceRotatedRoundedRect(
    ctx,
    bx + hiLx * cos - hiLy * sin,
    by + hiLx * sin + hiLy * cos,
    bw * 0.58,
    bh * 0.28,
    bh * 0.14,
    angle,
    minX,
    minY,
    maxX,
    maxY,
  );
  ctx.fill();

  // Tied burlap bag end-seams on larger tiles
  if (s >= 22) {
    const seamW = Math.max(1.2, s * 0.03);
    const seamH = bh * 0.26;
    ctx.fillStyle = PALETTE.sandbagCrevice;
    for (const lx of [-bw * 0.41, bw * 0.41]) {
      const ly = bh * 0.01;
      traceRotatedRoundedRect(
        ctx,
        bx + lx * cos - ly * sin,
        by + lx * sin + ly * cos,
        seamW,
        seamH,
        0,
        angle,
        minX,
        minY,
        maxX,
        maxY,
      );
      ctx.fill();
    }
  }
}

/** C-01 Sandbag (passable cover, 4-way connected burlap bags, zero transforms). */
export function drawSandbag(env: DrawEnv, x: number, y: number, mask = 0): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const sx = p.sx;
  const sy = p.sy;
  const maxX = sx + s;
  const maxY = sy + s;

  const hasN = (mask & BIT_N) !== 0;
  const hasE = (mask & BIT_E) !== 0;
  const hasS = (mask & BIT_S) !== 0;
  const hasW = (mask & BIT_W) !== 0;
  const cx = sx + s * 0.5;
  const cy = sy + s * 0.5;
  const thick = s * 0.54;

  // Connecting dark burlap base bed along connected arms
  ctx.fillStyle = PALETTE.sandbagCrevice;
  if (hasE) {
    clampedRoundRect(ctx, cx - s * 0.1, cy - thick * 0.46, s * 0.6, thick * 0.92, s * 0.16, sx, sy, maxX, maxY);
    ctx.fill();
  }
  if (hasW) {
    clampedRoundRect(ctx, sx, cy - thick * 0.46, s * 0.6, thick * 0.92, s * 0.16, sx, sy, maxX, maxY);
    ctx.fill();
  }
  if (hasN) {
    clampedRoundRect(ctx, cx - thick * 0.46, sy, thick * 0.92, s * 0.6, s * 0.16, sx, sy, maxX, maxY);
    ctx.fill();
  }
  if (hasS) {
    clampedRoundRect(ctx, cx - thick * 0.46, cy - s * 0.1, thick * 0.92, s * 0.6, s * 0.16, sx, sy, maxX, maxY);
    ctx.fill();
  }

  if (mask === 0) {
    drawRotatedBag(ctx, sx + s * 0.34, sy + s * 0.56, s * 0.46, s * 0.34, -0.14, s, sx, sy, maxX, maxY);
    drawRotatedBag(ctx, sx + s * 0.68, sy + s * 0.58, s * 0.44, s * 0.33, 0.12, s, sx, sy, maxX, maxY);
    drawRotatedBag(ctx, sx + s * 0.5, sy + s * 0.36, s * 0.56, s * 0.34, -0.04, s, sx, sy, maxX, maxY);
    return;
  }

  if (hasW) {
    drawRotatedBag(ctx, sx + s * 0.22, cy + s * 0.1, s * 0.44, s * 0.27, 0.05, s, sx, sy, maxX, maxY);
    drawRotatedBag(ctx, sx + s * 0.23, cy - s * 0.12, s * 0.44, s * 0.27, -0.04, s, sx, sy, maxX, maxY);
  }
  if (hasE) {
    drawRotatedBag(ctx, sx + s * 0.78, cy + s * 0.1, s * 0.44, s * 0.27, -0.05, s, sx, sy, maxX, maxY);
    drawRotatedBag(ctx, sx + s * 0.77, cy - s * 0.12, s * 0.44, s * 0.27, 0.04, s, sx, sy, maxX, maxY);
  }
  if (hasN) {
    drawRotatedBag(ctx, cx - s * 0.1, sy + s * 0.22, s * 0.27, s * 0.44, -0.04, s, sx, sy, maxX, maxY);
    drawRotatedBag(ctx, cx + s * 0.11, sy + s * 0.22, s * 0.27, s * 0.44, 0.05, s, sx, sy, maxX, maxY);
  }
  if (hasS) {
    drawRotatedBag(ctx, cx - s * 0.1, sy + s * 0.78, s * 0.27, s * 0.44, 0.04, s, sx, sy, maxX, maxY);
    drawRotatedBag(ctx, cx + s * 0.11, sy + s * 0.78, s * 0.27, s * 0.44, -0.05, s, sx, sy, maxX, maxY);
  }

  const horiz = (hasE || hasW) && !(hasN || hasS);
  const vert = (hasN || hasS) && !(hasE || hasW);
  if (horiz) {
    drawRotatedBag(ctx, cx, cy + s * 0.07, s * 0.52, s * 0.28, 0.02, s, sx, sy, maxX, maxY);
    drawRotatedBag(ctx, cx, cy - s * 0.12, s * 0.5, s * 0.27, -0.03, s, sx, sy, maxX, maxY);
  } else if (vert) {
    drawRotatedBag(ctx, cx - s * 0.08, cy, s * 0.28, s * 0.5, -0.03, s, sx, sy, maxX, maxY);
    drawRotatedBag(ctx, cx + s * 0.1, cy, s * 0.28, s * 0.5, 0.03, s, sx, sy, maxX, maxY);
  } else {
    drawRotatedBag(ctx, cx, cy - s * 0.02, s * 0.48, s * 0.4, 0.1, s, sx, sy, maxX, maxY);
  }
}

/** C-01 Reinforced Barricade (impassable breachable steel block, 4-way connected + repair-lock corner brackets). */
export function drawBarricade(env: DrawEnv, x: number, y: number, mask = 0, flags = 0): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const sx = p.sx;
  const sy = p.sy;
  const maxX = sx + s;
  const maxY = sy + s;
  const repairLocked = (flags & 1) !== 0;

  const hasN = (mask & BIT_N) !== 0;
  const hasE = (mask & BIT_E) !== 0;
  const hasS = (mask & BIT_S) !== 0;
  const hasW = (mask & BIT_W) !== 0;
  const cx = sx + s * 0.5;
  const cy = sy + s * 0.5;
  const baseW = s * 0.68;
  const topW = s * 0.46;
  const drop = s * 0.13;
  const topY = cy - drop * 0.32;

  const fillConnected = (w: number, yOff: number, fill: string): void => {
    ctx.fillStyle = fill;
    const half = w * 0.5;
    const r = Math.max(1.5, s * 0.06);
    clampedRoundRect(ctx, cx - half, cy - half + yOff, w, w, r, sx, sy, maxX, maxY);
    ctx.fill();
    if (hasW) {
      const ry0 = clamp(cy - half + yOff, sy, maxY);
      const ry1 = clamp(cy + half + yOff, sy, maxY);
      if (ry1 > ry0) ctx.fillRect(sx, ry0, cx - sx, ry1 - ry0);
    }
    if (hasE) {
      const ry0 = clamp(cy - half + yOff, sy, maxY);
      const ry1 = clamp(cy + half + yOff, sy, maxY);
      if (ry1 > ry0) ctx.fillRect(cx, ry0, maxX - cx, ry1 - ry0);
    }
    if (hasN) {
      const ry0 = clamp(sy + yOff, sy, maxY);
      const ry1 = clamp(cy + yOff, sy, maxY);
      if (ry1 > ry0) ctx.fillRect(cx - half, ry0, w, ry1 - ry0);
    }
    if (hasS) {
      const ry0 = clamp(cy + yOff, sy, maxY);
      const ry1 = clamp(maxY + yOff, sy, maxY);
      if (ry1 > ry0) ctx.fillRect(cx - half, ry0, w, ry1 - ry0);
    }
  };

  fillConnected(baseW, drop * 0.55, PALETTE.barricadeBase);
  fillConnected(baseW * 0.88, drop * 0.18, PALETTE.barricadeSide);
  fillConnected(topW, -drop * 0.32, PALETTE.barricadeTop);

  // Corner-safe top-left bevel highlight
  ctx.fillStyle = PALETTE.barricadeHi;
  const hh = topW * 0.5;
  const ht = Math.max(1.2, s * 0.048);
  const hx1 = hasW ? sx : cx - hh + s * 0.03;
  const hx2 = hasE ? maxX : cx + hh - s * 0.03;
  if (!hasN) {
    ctx.fillRect(hx1, topY - hh, hx2 - hx1, ht);
  } else {
    if (hasW) ctx.fillRect(sx, topY - hh, cx - hh - sx, ht);
    if (hasE) ctx.fillRect(cx + hh, topY - hh, maxX - (cx + hh), ht);
  }
  if (!hasW) {
    const hy1 = hasN ? sy : topY - hh + s * 0.03;
    const hy2 = hasS ? maxY : topY + hh - s * 0.03;
    ctx.fillRect(cx - hh, hy1, ht, hy2 - hy1);
  }

  // Center armored rib plate
  ctx.fillStyle = PALETTE.barricadePlate;
  const ribW = topW * 0.62;
  clampedRoundRect(ctx, cx - ribW * 0.5, topY - ribW * 0.5, ribW, ribW, s * 0.04, sx, sy, maxX, maxY);
  ctx.fill();

  // Corner-safe muted tactical amber stripe
  ctx.fillStyle = PALETTE.barricadeStripe;
  const st = Math.max(1.8, s * 0.085);
  if (mask === 0) {
    ctx.fillRect(cx - topW * 0.42, topY - st * 0.5, topW * 0.84, st);
  } else {
    ctx.fillRect(cx - st * 0.5, topY - st * 0.5, st, st);
    if (hasW) ctx.fillRect(sx + s * 0.08, topY - st * 0.5, cx - (sx + s * 0.08), st);
    if (hasE) ctx.fillRect(cx, topY - st * 0.5, sx + s * 0.92 - cx, st);
    if (hasN) ctx.fillRect(cx - st * 0.5, sy + s * 0.08, st, topY - (sy + s * 0.08));
    if (hasS) ctx.fillRect(cx - st * 0.5, topY, st, sy + s * 0.92 - topY);
  }

  // Corner bolts on larger tiles
  if (s >= 24) {
    ctx.fillStyle = PALETTE.barricadeBase;
    const br = Math.max(1.1, s * 0.032);
    const bolts: ReadonlyArray<readonly [number, number]> = [
      [cx - ribW * 0.34, topY - ribW * 0.34],
      [cx + ribW * 0.34, topY - ribW * 0.34],
      [cx - ribW * 0.34, topY + ribW * 0.34],
      [cx + ribW * 0.34, topY + ribW * 0.34],
    ];
    for (const [bx, by] of bolts) {
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, TAU);
      ctx.fill();
    }
  }

  // Textless repair-lock heat brackets + impact sparks (CMB-44)
  if (repairLocked && s >= 16) {
    ctx.strokeStyle = PALETTE.repairLockPulse;
    ctx.lineWidth = Math.max(1.5, s * 0.055);
    const m = s * 0.14;
    const cl = s * 0.16;
    ctx.beginPath();
    ctx.moveTo(sx + m, sy + m + cl);
    ctx.lineTo(sx + m, sy + m);
    ctx.lineTo(sx + m + cl, sy + m);
    ctx.moveTo(maxX - m - cl, sy + m);
    ctx.lineTo(maxX - m, sy + m);
    ctx.lineTo(maxX - m, sy + m + cl);
    ctx.moveTo(sx + m, maxY - m - cl);
    ctx.lineTo(sx + m, maxY - m);
    ctx.lineTo(sx + m + cl, maxY - m);
    ctx.moveTo(maxX - m - cl, maxY - m);
    ctx.lineTo(maxX - m, maxY - m);
    ctx.lineTo(maxX - m, maxY - m - cl);
    ctx.stroke();

    ctx.fillStyle = PALETTE.impactSpark;
    ctx.beginPath();
    ctx.arc(cx + s * 0.14, topY - s * 0.1, Math.max(1.6, s * 0.052), 0, TAU);
    ctx.arc(cx - s * 0.14, topY + s * 0.12, Math.max(1.3, s * 0.04), 0, TAU);
    ctx.fill();
  }
}

/** C-01 Firing Platform (passable elevated steel grating deck with East-facing front rail, zero transforms). */
export function drawFiringPlatform(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const sx = p.sx;
  const sy = p.sy;
  const maxX = sx + s;
  const maxY = sy + s;

  const pad = s * 0.08;
  const w = s - pad * 2;
  const h = s - pad * 2;
  const drop = Math.max(2, s * 0.09);

  // Dark steel base drop
  ctx.fillStyle = PALETTE.platformBase;
  clampedRoundRect(ctx, sx + pad, sy + pad + drop * 0.45, w, h - drop * 0.2, s * 0.07, sx, sy, maxX, maxY);
  ctx.fill();

  // Outer gunmetal steel frame
  ctx.fillStyle = PALETTE.platformDeckSide;
  clampedRoundRect(ctx, sx + pad, sy + pad - drop * 0.25, w, h - drop * 0.2, s * 0.06, sx, sy, maxX, maxY);
  ctx.fill();

  // Inner raised steel grating deck
  const inPad = pad + s * 0.07;
  const inW = s - inPad * 2;
  const inH = s - inPad * 2 - drop * 0.25;
  ctx.fillStyle = PALETTE.platformDeck;
  clampedRoundRect(ctx, sx + inPad, sy + inPad - drop * 0.25, inW, inH, s * 0.03, sx, sy, maxX, maxY);
  ctx.fill();

  // Grating slots
  ctx.fillStyle = PALETTE.platformSlot;
  const slotGap = inH / 7;
  for (let i = 0; i < 3; i++) {
    const slotY = sy + inPad - drop * 0.25 + slotGap * (i * 2 + 1);
    ctx.fillRect(sx + inPad + inW * 0.1, slotY, inW * 0.8, Math.max(1.2, slotGap * 0.78));
  }

  // Top metallic sheen
  ctx.fillStyle = PALETTE.platformGloss;
  ctx.fillRect(sx + pad + s * 0.05, Math.max(sy, sy + pad - drop * 0.25), w - s * 0.1, Math.max(1, s * 0.04));

  // Corner brass rivets
  if (s >= 16) {
    ctx.fillStyle = PALETTE.platformRivet;
    const r = Math.max(1.2, s * 0.042);
    const rx1 = sx + pad + s * 0.075;
    const rx2 = maxX - pad - s * 0.075;
    const ry1 = sy + pad + s * 0.055;
    const ry2 = maxY - pad - s * 0.105;
    for (const [cx, cy] of [
      [rx1, ry1],
      [rx2, ry1],
      [rx1, ry2],
      [rx2, ry2],
    ] as const) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.fill();
    }
  }

  // East-facing tactical front brace rail (canyon faces east; pure axis-aligned math, no ctx.rotate)
  const railThick = Math.max(2.5, s * 0.12);
  const railLen = w * 0.82;
  const railMidY = sy + s * 0.5 - drop * 0.2;
  const railRight = sx + s * 0.5 + w * 0.5;
  ctx.fillStyle = PALETTE.platformRailSide;
  clampedRoundRect(
    ctx,
    railRight - railThick - s * 0.02,
    railMidY - railLen * 0.5 + s * 0.03,
    railThick + s * 0.02,
    railLen,
    s * 0.03,
    sx,
    sy,
    maxX,
    maxY,
  );
  ctx.fill();
  ctx.fillStyle = PALETTE.platformRailTop;
  clampedRoundRect(
    ctx,
    railRight - railThick - s * 0.04,
    railMidY - railLen * 0.5,
    railThick,
    railLen,
    s * 0.03,
    sx,
    sy,
    maxX,
    maxY,
  );
  ctx.fill();
  ctx.fillStyle = PALETTE.platformRivet;
  ctx.fillRect(railRight - railThick - s * 0.03, railMidY - s * 0.09, railThick * 0.85, s * 0.18);
}

/** C-01 Rubble Cover / Debris (broken concrete chunks + rusty rebar + ash patch, zero transforms). */
export function drawDebris(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const sx = p.sx;
  const sy = p.sy;
  const maxX = sx + s;
  const maxY = sy + s;

  // Ground dust / ash bed (clamped radius so ellipse never crosses tile box)
  ctx.fillStyle = PALETTE.debrisAsh;
  ctx.beginPath();
  ctx.ellipse(sx + s * 0.5, sy + s * 0.54, s * 0.42, s * 0.36, 0, 0, TAU);
  ctx.fill();

  const chunks: ReadonlyArray<readonly [number, number, number, number, number, string]> = [
    [0.34, 0.56, 0.24, 0.16, -0.28, PALETTE.debrisChunk],
    [0.66, 0.6, 0.22, 0.15, 0.34, PALETTE.debrisStone],
    [0.5, 0.36, 0.22, 0.14, 0.1, PALETTE.debrisChunkHi],
    [0.28, 0.34, 0.12, 0.09, -0.5, PALETTE.debrisStone],
  ];

  for (const [ucx, ucy, rx, ry, rot, col] of chunks) {
    const cx = sx + s * ucx;
    const cy = sy + s * ucy;
    const w = s * rx * 2;
    const h = s * ry * 2;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const sideDx = -s * 0.055 * sin;
    const sideDy = s * 0.055 * cos;

    ctx.fillStyle = PALETTE.debrisChunkDark;
    traceRotatedRoundedRect(ctx, cx + sideDx, cy + sideDy, w, h, s * 0.04, rot, sx, sy, maxX, maxY);
    ctx.fill();

    ctx.fillStyle = col;
    traceRotatedRoundedRect(ctx, cx, cy, w, h * 0.86, s * 0.04, rot, sx, sy, maxX, maxY);
    ctx.fill();
  }

  if (s >= 14) {
    ctx.strokeStyle = PALETTE.debrisRebar;
    ctx.lineWidth = Math.max(1.4, s * 0.05);
    ctx.beginPath();
    ctx.moveTo(sx + s * 0.24, sy + s * 0.44);
    ctx.lineTo(sx + s * 0.48, sy + s * 0.22);
    ctx.moveTo(sx + s * 0.6, sy + s * 0.66);
    ctx.lineTo(sx + s * 0.86, sy + s * 0.5);
    ctx.stroke();
  }
}
