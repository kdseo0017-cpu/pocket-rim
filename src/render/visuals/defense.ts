/**
 * PR-W3-3A defence structure (MAP-56) and combat debris (MAP-57) art: no-outline 2.5D tile drawers (lit top face over
 * a darker side), positioned only through env.projection (ARCH-16). Readability first: each reads at a glance as
 * "low cover you can stand behind" (sandbag), "a hard wall that can be blown" (barricade), "a raised stand"
 * (firing platform) and "rubble" (debris).
 */

import type { DrawEnv } from '../types';
import { PALETTE } from './palette';

const TAU = Math.PI * 2;

/** Sandbag: two staggered rows of burlap bags (pillow ellipses) on a low darker base. */
export function drawSandbag(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.fillStyle = PALETTE.sandbagSide;
  ctx.beginPath();
  ctx.roundRect(p.sx + s * 0.06, p.sy + s * 0.36, s * 0.88, s * 0.5, s * 0.12);
  ctx.fill();
  const rows: readonly (readonly [number, readonly number[]])[] = [
    [0.66, [0.24, 0.5, 0.76]],
    [0.46, [0.37, 0.63]],
  ];
  for (const [v, us] of rows) {
    for (const u of us) {
      ctx.fillStyle = PALETTE.sandbagSide;
      ctx.beginPath();
      ctx.ellipse(p.sx + u * s, p.sy + (v + 0.05) * s, s * 0.15, s * 0.1, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = PALETTE.sandbagTop;
      ctx.beginPath();
      ctx.ellipse(p.sx + u * s, p.sy + v * s, s * 0.14, s * 0.09, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = PALETTE.sandbagSeam;
      ctx.lineWidth = Math.max(1, s * 0.02);
      ctx.beginPath();
      ctx.moveTo(p.sx + (u - 0.08) * s, p.sy + v * s);
      ctx.lineTo(p.sx + (u + 0.08) * s, p.sy + v * s);
      ctx.stroke();
    }
  }
}

/** Barricade: a tall steel-faced block, hazard band across its top edge, two rivet rows. */
export function drawBarricade(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.fillStyle = PALETTE.barricadeSide;
  ctx.fillRect(p.sx + s * 0.04, p.sy + s * 0.04, s * 0.92, s * 0.92);
  ctx.fillStyle = PALETTE.barricadeTop;
  ctx.fillRect(p.sx + s * 0.04, p.sy + s * 0.04, s * 0.92, s * 0.7);
  // Hazard band: alternating dark / yellow slanted blocks, each corner clamped into the band (no clip, no transforms).
  const bandY = p.sy + s * 0.1;
  const bandH = s * 0.16;
  const bandL = p.sx + s * 0.08;
  const bandR = p.sx + s * 0.92;
  const inBand = (sx: number): number => Math.min(bandR, Math.max(bandL, sx));
  ctx.fillStyle = PALETTE.barricadeStripe;
  ctx.fillRect(bandL, bandY, bandR - bandL, bandH);
  ctx.fillStyle = PALETTE.barricadeStripeDark;
  for (let k = 0; k < 6; k++) {
    const x0 = p.sx + s * (0.02 + k * 0.17);
    ctx.beginPath();
    ctx.moveTo(inBand(x0), bandY + bandH);
    ctx.lineTo(inBand(x0 + s * 0.09), bandY + bandH);
    ctx.lineTo(inBand(x0 + s * 0.17), bandY);
    ctx.lineTo(inBand(x0 + s * 0.08), bandY);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = PALETTE.barricadeRivet;
  for (const v of [0.42, 0.62]) {
    for (const u of [0.18, 0.5, 0.82]) {
      ctx.beginPath();
      ctx.arc(p.sx + u * s, p.sy + v * s, Math.max(1, s * 0.035), 0, TAU);
      ctx.fill();
    }
  }
}

/** Firing platform: a raised plank deck on four posts (front posts visible under the deck). */
export function drawFiringPlatform(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.fillStyle = PALETTE.platformPost;
  for (const u of [0.12, 0.8]) ctx.fillRect(p.sx + u * s, p.sy + s * 0.6, s * 0.08, s * 0.34);
  ctx.fillStyle = PALETTE.platformDeckSide;
  ctx.fillRect(p.sx + s * 0.06, p.sy + s * 0.1, s * 0.88, s * 0.6);
  ctx.fillStyle = PALETTE.platformDeck;
  ctx.fillRect(p.sx + s * 0.06, p.sy + s * 0.06, s * 0.88, s * 0.52);
  ctx.strokeStyle = PALETTE.platformPlank;
  ctx.lineWidth = Math.max(1, s * 0.03);
  ctx.beginPath();
  for (const v of [0.19, 0.32, 0.45]) {
    ctx.moveTo(p.sx + s * 0.08, p.sy + v * s);
    ctx.lineTo(p.sx + s * 0.92, p.sy + v * s);
  }
  ctx.stroke();
}

/** Debris: broken concrete chunks, a rust rebar pair and a soot patch. */
export function drawDebris(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.fillStyle = PALETTE.debrisAsh;
  ctx.beginPath();
  ctx.ellipse(p.sx + s * 0.5, p.sy + s * 0.58, s * 0.4, s * 0.24, 0, 0, TAU);
  ctx.fill();
  const chunks: readonly (readonly [number, number, number])[] = [
    [0.3, 0.55, 0.16],
    [0.6, 0.45, 0.13],
    [0.66, 0.7, 0.11],
    [0.4, 0.74, 0.09],
  ];
  for (const [u, v, r] of chunks) {
    ctx.fillStyle = PALETTE.debrisChunkDark;
    ctx.beginPath();
    ctx.moveTo(p.sx + (u - r) * s, p.sy + (v + r * 0.6) * s);
    ctx.lineTo(p.sx + (u - r * 0.4) * s, p.sy + (v - r) * s);
    ctx.lineTo(p.sx + (u + r) * s, p.sy + (v - r * 0.3) * s);
    ctx.lineTo(p.sx + (u + r * 0.7) * s, p.sy + (v + r * 0.8) * s);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.debrisChunk;
    ctx.beginPath();
    ctx.moveTo(p.sx + (u - r) * s, p.sy + (v + r * 0.2) * s);
    ctx.lineTo(p.sx + (u - r * 0.4) * s, p.sy + (v - r) * s);
    ctx.lineTo(p.sx + (u + r) * s, p.sy + (v - r * 0.3) * s);
    ctx.lineTo(p.sx + (u + r * 0.5) * s, p.sy + (v + r * 0.3) * s);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = PALETTE.debrisRebar;
  ctx.lineWidth = Math.max(1, s * 0.035);
  ctx.beginPath();
  ctx.moveTo(p.sx + s * 0.48, p.sy + s * 0.58);
  ctx.lineTo(p.sx + s * 0.62, p.sy + s * 0.26);
  ctx.lineTo(p.sx + s * 0.72, p.sy + s * 0.3);
  ctx.moveTo(p.sx + s * 0.34, p.sy + s * 0.5);
  ctx.lineTo(p.sx + s * 0.24, p.sy + s * 0.3);
  ctx.stroke();
}
