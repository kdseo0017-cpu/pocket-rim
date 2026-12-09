/**
 * PR-W3-3A combat effect drawers (ARCH-16): blood dots, smoke clouds, formation slot markers, the base-support aim
 * circle and the juice primitives (tracer, muzzle flash, impact, white hit flash, EMP shockwave, bursts). Effects, not
 * art: positions only through env.projection, animation from the age fraction `t` / env.timeMs, details from integer
 * hashes of a seed (never Math.random). Both LOD registries share them.
 */

import type { BaseSupportKind } from '../../sim/combat/types';
import type { Vec2 } from '../../sim/world/types';
import type { DrawEnv } from '../types';
import { PALETTE } from './palette';

const TAU = Math.PI * 2;
/** Smoke puffs per cloud and their drift period. */
const SMOKE_PUFFS = 9;
const SMOKE_DRIFT_MS = 5200;
/** Formation slot marker pulse period. */
const SLOT_PULSE_MS = 1400;
/** Aim circle dash rotation period. */
const AIM_SPIN_MS = 3000;

/** Integer hash -> [0, 1) (deterministic detail placement). */
function hash01(seed: number, k: number): number {
  let h = (seed * 374761393 + k * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) % 10000) / 10000;
}

function clamp01(v: number): number {
  return Math.min(Math.max(v, 0), 1);
}

/** Small blood dots under a bleeding unit (more and larger with intensity). */
export function bleed(env: DrawEnv, pos: Vec2, intensity: number, seed: number): void {
  const p = env.projection.tileToScreen(pos.x, pos.y);
  const s = env.projection.lengthToScreen(1);
  const n = 2 + Math.round(clamp01(intensity) * 4);
  for (let k = 0; k < n; k++) {
    const dx = (hash01(seed, k) - 0.5) * s * 0.6;
    const dy = s * 0.28 + (hash01(seed, k + 17) - 0.5) * s * 0.22;
    env.ctx.fillStyle = k % 2 === 0 ? PALETTE.blood : PALETTE.bloodFresh;
    env.ctx.beginPath();
    env.ctx.arc(p.sx + dx, p.sy + dy, Math.max(1, s * (0.025 + 0.03 * hash01(seed, k + 31))), 0, TAU);
    env.ctx.fill();
  }
}

/** A smoke cloud: overlapping soft puffs inside the radius, slowly drifting; fades out with `fade`. */
export function smoke(env: DrawEnv, center: Vec2, radius: number, fade: number): void {
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.save();
  ctx.globalAlpha = clamp01(fade);
  for (let k = 0; k < SMOKE_PUFFS; k++) {
    const a = (k / SMOKE_PUFFS) * TAU + (env.timeMs / SMOKE_DRIFT_MS) * (k % 2 === 0 ? 1 : -1) * 0.6;
    const d = radius * (k === 0 ? 0 : 0.35 + 0.35 * hash01(k, 3));
    const c = env.projection.tileToScreen(center.x + Math.cos(a) * d, center.y + Math.sin(a) * d * 0.8);
    const r = s * radius * (0.42 + 0.18 * hash01(k, 7));
    ctx.fillStyle = k % 3 === 0 ? PALETTE.smokePuffDark : PALETTE.smokePuff;
    ctx.beginPath();
    ctx.arc(c.sx, c.sy, r, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/** Formation slot: a corner-bracket square with a centre dot; occupied = filled + solid. */
export function formationSlot(env: DrawEnv, x: number, y: number, occupied: boolean): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const inset = s * 0.1;
  const arm = s * 0.24;
  const glow = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin((env.timeMs / SLOT_PULSE_MS) * TAU));
  ctx.save();
  ctx.globalAlpha = occupied ? 1 : glow;
  if (occupied) {
    ctx.fillStyle = PALETTE.formationSlotFill;
    ctx.fillRect(p.sx + inset, p.sy + inset, s - inset * 2, s - inset * 2);
  }
  ctx.strokeStyle = PALETTE.formationSlot;
  ctx.lineWidth = Math.max(1.5, s * 0.06);
  ctx.beginPath();
  const x0 = p.sx + inset;
  const y0 = p.sy + inset;
  const x1 = p.sx + s - inset;
  const y1 = p.sy + s - inset;
  ctx.moveTo(x0, y0 + arm);
  ctx.lineTo(x0, y0);
  ctx.lineTo(x0 + arm, y0);
  ctx.moveTo(x1 - arm, y0);
  ctx.lineTo(x1, y0);
  ctx.lineTo(x1, y0 + arm);
  ctx.moveTo(x1, y1 - arm);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x1 - arm, y1);
  ctx.moveTo(x0 + arm, y1);
  ctx.lineTo(x0, y1);
  ctx.lineTo(x0, y1 - arm);
  ctx.stroke();
  ctx.fillStyle = PALETTE.formationSlot;
  ctx.beginPath();
  ctx.arc(p.sx + s / 2, p.sy + s / 2, Math.max(1.5, s * 0.06), 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** Base-support aim: a filled circle of the pulse radius with a turning dashed rim (thicker for the strong pulse). */
export function supportAim(env: DrawEnv, center: Vec2, radius: number, kind: BaseSupportKind, valid: boolean): void {
  const c = env.projection.tileToScreen(center.x, center.y);
  const r = env.projection.lengthToScreen(radius);
  const ctx = env.ctx;
  ctx.fillStyle = valid ? PALETTE.aimFill : PALETTE.facOffTint;
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = valid ? PALETTE.aimRing : PALETTE.aimInvalid;
  ctx.lineWidth = kind === 'strongPulse' ? 3 : 2;
  const dash = Math.max(4, r * 0.12);
  ctx.setLineDash([dash, dash * 0.6]);
  ctx.lineDashOffset = -((env.timeMs % AIM_SPIN_MS) / AIM_SPIN_MS) * dash * 1.6;
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, r, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, Math.max(2, r * 0.06), 0, TAU);
  ctx.fillStyle = valid ? PALETTE.aimRing : PALETTE.aimInvalid;
  ctx.fill();
}

// ---------------------------------------------------------------------------------------------------------------
// Juice primitives (t = age / duration in [0, 1))
// ---------------------------------------------------------------------------------------------------------------

/** A bright tracer streak travelling from `from` to `to` (head + fading tail). */
function tracer(env: DrawEnv, from: Vec2, to: Vec2, side: 'colonist' | 'enemy', t: number): void {
  const head = clamp01(t * 1.8);
  const tail = clamp01(t * 1.8 - 0.45);
  const a = env.projection.tileToScreen(from.x + (to.x - from.x) * tail, from.y + (to.y - from.y) * tail);
  const b = env.projection.tileToScreen(from.x + (to.x - from.x) * head, from.y + (to.y - from.y) * head);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.save();
  ctx.globalAlpha = 1 - t * 0.6;
  ctx.strokeStyle = side === 'colonist' ? PALETTE.tracerColonist : PALETTE.tracerEnemy;
  ctx.lineWidth = Math.max(1.5, s * 0.05);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy);
  ctx.lineTo(b.sx, b.sy);
  ctx.stroke();
  ctx.restore();
}

/** Muzzle flash: a short star burst at the shooter, pointing toward the target. */
function muzzleFlash(env: DrawEnv, at: Vec2, toward: Vec2, t: number): void {
  const p = env.projection.tileToScreen(at.x, at.y);
  const s = env.projection.lengthToScreen(1);
  const dir = Math.atan2(toward.y - at.y, toward.x - at.x);
  const len = s * 0.32 * (1 - t * 0.5);
  const ctx = env.ctx;
  ctx.fillStyle = PALETTE.muzzleFlash;
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const ang = dir + (k - 2.5) * 0.35;
    const r = k % 2 === 0 ? len : len * 0.45;
    const x = p.sx + Math.cos(dir) * s * 0.18 + Math.cos(ang) * r;
    const y = p.sy - s * 0.1 + Math.sin(dir) * s * 0.18 + Math.sin(ang) * r;
    if (k === 0) ctx.moveTo(p.sx + Math.cos(dir) * s * 0.18, p.sy - s * 0.1 + Math.sin(dir) * s * 0.18);
    ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

/** Impact: hit = radial sparks; miss = a ground dust puff. */
function impact(env: DrawEnv, at: Vec2, hit: boolean, seed: number, t: number): void {
  const p = env.projection.tileToScreen(at.x, at.y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  if (!hit) {
    ctx.save();
    ctx.globalAlpha = 1 - t;
    ctx.fillStyle = PALETTE.missDust;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy + s * 0.25, s * (0.08 + 0.14 * t), 0, TAU);
    ctx.fill();
    ctx.restore();
    return;
  }
  ctx.strokeStyle = PALETTE.impactSpark;
  ctx.lineWidth = Math.max(1, s * 0.03);
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const ang = hash01(seed, k) * TAU;
    const r0 = s * (0.06 + 0.3 * t);
    const r1 = r0 + s * 0.12 * (1 - t);
    ctx.moveTo(p.sx + Math.cos(ang) * r0, p.sy - s * 0.15 + Math.sin(ang) * r0);
    ctx.lineTo(p.sx + Math.cos(ang) * r1, p.sy - s * 0.15 + Math.sin(ang) * r1);
  }
  ctx.stroke();
}

/** White hit flash over a unit's body box (head + torso). */
function hitFlash(env: DrawEnv, at: Vec2, t: number): void {
  const p = env.projection.tileToScreen(at.x, at.y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.save();
  ctx.globalAlpha = 1 - t * 0.5;
  ctx.fillStyle = PALETTE.hitFlash;
  ctx.beginPath();
  ctx.arc(p.sx, p.sy - s * 0.26, s * 0.22, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(p.sx - s * 0.27, p.sy - s * 0.1, s * 0.54, s * 0.5, s * 0.08);
  ctx.fill();
  ctx.restore();
}

/** EMP shockwave: an expanding cyan ring to the pulse radius with a faint fill (strong = two rings, thicker). */
function empRing(env: DrawEnv, center: Vec2, radius: number, strong: boolean, t: number): void {
  const c = env.projection.tileToScreen(center.x, center.y);
  const rMax = env.projection.lengthToScreen(radius);
  const ease = 1 - (1 - t) * (1 - t);
  const ctx = env.ctx;
  ctx.save();
  ctx.globalAlpha = 1 - t;
  ctx.fillStyle = PALETTE.empRingFill;
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, rMax * ease, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = PALETTE.empRing;
  ctx.lineWidth = strong ? 6 : 3.5;
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, rMax * ease, 0, TAU);
  ctx.stroke();
  if (strong) {
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(c.sx, c.sy, rMax * ease * 0.62, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

/** Burst: breach = flash + smoke + flying chunks; kill = a small pop; commander = a red-gold pop ring. */
function burst(env: DrawEnv, at: Vec2, kind: 'breach' | 'kill' | 'commander', seed: number, t: number): void {
  const p = env.projection.tileToScreen(at.x, at.y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.save();
  ctx.globalAlpha = 1 - t;
  if (kind === 'breach') {
    ctx.fillStyle = PALETTE.breachSmoke;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, s * (0.3 + 0.7 * t), 0, TAU);
    ctx.fill();
    if (t < 0.35) {
      ctx.fillStyle = PALETTE.breachFlash;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, s * 0.55 * (1 - t), 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = PALETTE.debrisChunk;
    for (let k = 0; k < 7; k++) {
      const ang = hash01(seed, k) * TAU;
      const d = s * (0.2 + 1.1 * t) * (0.6 + 0.4 * hash01(seed, k + 9));
      ctx.fillRect(p.sx + Math.cos(ang) * d, p.sy + Math.sin(ang) * d - s * 0.4 * t * (1 - t), s * 0.08, s * 0.08);
    }
  } else {
    ctx.strokeStyle = kind === 'commander' ? PALETTE.raiderBeacon : PALETTE.killPop;
    ctx.lineWidth = kind === 'commander' ? 3 : 2;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy - s * 0.2, s * (0.2 + (kind === 'commander' ? 0.9 : 0.45) * t), 0, TAU);
    ctx.stroke();
    if (kind === 'commander') {
      ctx.strokeStyle = PALETTE.enemyHpRim;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy - s * 0.2, s * (0.1 + 0.55 * t), 0, TAU);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export const juice = { tracer, muzzleFlash, impact, hitFlash, empRing, burst };
