/**
 * PR-W3-3V combat effect drawers (C-01 tactical smoke + C-02b 3-layer tracers, starburst muzzle flash,
 * double-ring EMP shockwave with electric chevrons, ARCH-16). Effects, not art: positions only through
 * env.projection, animation from the age fraction `t` / env.timeMs, details from integer hashes of a seed
 * (never Math.random, zero canvas transforms). Both LOD registries share them.
 */

import type { SupportKind } from '../../sim/combat/types';
import type { Vec2 } from '../../sim/world/types';
import type { DrawEnv } from '../types';
import { PALETTE } from './palette';

const TAU = Math.PI * 2;
/** Tactical smoke drift period. */
const SMOKE_DRIFT_MS = 5600;
/** Formation slot marker pulse period. */
const SLOT_PULSE_MS = 1400;
/** CoC build UI (director 2026-12-13): support-aim ring breathing period (~1.2 s). */
const AIM_BREATH_MS = 1200;

/** Integer hash -> [0, 1) (deterministic detail placement). */
function hash01(seed: number, k: number): number {
  let h = (Math.imul(seed | 0, 374761393) + Math.imul(k | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) % 10000) / 10000;
}

function clamp01(v: number): number {
  return Math.min(Math.max(v, 0), 1);
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: ReadonlyArray<readonly [number, number]>): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const pt = pts[i];
    if (pt === undefined) continue;
    if (i === 0) ctx.moveTo(pt[0], pt[1]);
    else ctx.lineTo(pt[0], pt[1]);
  }
  ctx.closePath();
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

/** C-01 Tactical Smoke Screen: 3-tier shaded puffs, dashed coverage perimeter ring, and central smoke canister. */
export function smoke(env: DrawEnv, center: Vec2, radius: number, fade: number): void {
  const c = env.projection.tileToScreen(center.x, center.y);
  const s = env.projection.lengthToScreen(1);
  const R = env.projection.lengthToScreen(radius);
  const f = clamp01(fade);
  if (f <= 0 || R <= 0) return;
  const ctx = env.ctx;
  const alpha = f * 0.64;
  const drift = (env.timeMs / SMOKE_DRIFT_MS) * TAU;

  ctx.save();
  // Dashed tactical coverage ring (clearly marks sight/hit-penalty radius)
  ctx.globalAlpha = f * 0.72;
  ctx.strokeStyle = PALETTE.tacticalSmokeRing;
  ctx.lineWidth = Math.max(1.2, s * 0.055);
  ctx.setLineDash([Math.max(3, s * 0.24), Math.max(2, s * 0.15)]);
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, R, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);

  if (s < 10) {
    ctx.globalAlpha = alpha * 0.85;
    ctx.fillStyle = PALETTE.tacticalSmokeMid;
    ctx.beginPath();
    ctx.arc(c.sx, c.sy, R * 0.95, 0, TAU);
    ctx.fill();
    ctx.restore();
    return;
  }

  const drawLayer = (
    puffs: ReadonlyArray<readonly [number, number, number]>,
    col: string,
    layerAlpha: number,
    dir: number,
  ): void => {
    ctx.globalAlpha = alpha * layerAlpha;
    ctx.fillStyle = col;
    ctx.beginPath();
    for (let i = 0; i < puffs.length; i++) {
      const puff = puffs[i];
      if (puff === undefined) continue;
      const [dx, dy, rad] = puff;
      const swayX = Math.cos(drift * dir + i * 1.3) * R * 0.035;
      const swayY = Math.sin(drift * dir + i * 1.7) * R * 0.025;
      const px = c.sx + dx * R + swayX;
      const py = c.sy + dy * R + swayY;
      const pr = rad * R;
      ctx.moveTo(px + pr, py);
      ctx.arc(px, py, pr, 0, TAU);
    }
    ctx.fill();
  };

  drawLayer(
    [
      [-0.36, 0.24, 0.54],
      [0.38, 0.28, 0.52],
      [-0.42, -0.22, 0.48],
      [0.42, -0.2, 0.46],
      [0.04, 0.42, 0.44],
      [-0.06, -0.44, 0.44],
    ],
    PALETTE.tacticalSmokeLow,
    0.6,
    1,
  );
  drawLayer(
    [
      [-0.24, -0.18, 0.46],
      [0.28, -0.1, 0.42],
      [-0.18, 0.26, 0.44],
      [0.24, 0.22, 0.4],
      [0.02, -0.34, 0.36],
      [0.44, 0.04, 0.32],
      [-0.46, 0.06, 0.34],
    ],
    PALETTE.tacticalSmokeMid,
    0.65,
    -0.8,
  );
  drawLayer(
    [
      [-0.18, -0.2, 0.32],
      [0.14, -0.06, 0.34],
      [-0.04, 0.14, 0.28],
      [-0.3, 0.02, 0.24],
    ],
    PALETTE.tacticalSmokeHi,
    0.54,
    0.6,
  );

  // Central smoke canister
  ctx.globalAlpha = f * 0.88;
  ctx.fillStyle = PALETTE.canisterBody;
  ctx.beginPath();
  ctx.roundRect(c.sx - s * 0.14, c.sy - s * 0.08, s * 0.28, s * 0.16, s * 0.05);
  ctx.fill();
  ctx.fillStyle = PALETTE.canisterBand;
  ctx.fillRect(c.sx - s * 0.03, c.sy - s * 0.08, s * 0.06, s * 0.16);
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
/**
 * CMB-51 base-support aim — CoC build UI (director 2026-12-13): a hollow glowing ring. Interior almost clear (alpha
 * 0.05, the ground stays visible); a wide faint outer glow (two soft strokes) under a crisp bright 2~3 CSS px line; the
 * glow breathes slowly (AIM_BREATH_MS) from env.timeMs. No dashes / sparks. A small centre dot marks the exact aim.
 * Not valid (cannot fire now) = the same shape in red.
 */
export function supportAim(env: DrawEnv, center: Vec2, radius: number, kind: SupportKind, valid: boolean): void {
  const c = env.projection.tileToScreen(center.x, center.y);
  const r = env.projection.lengthToScreen(radius);
  if (r <= 0) return;
  const ctx = env.ctx;
  const breath = 0.5 + 0.5 * Math.sin(((env.timeMs % AIM_BREATH_MS) / AIM_BREATH_MS) * TAU);
  const core = kind === 'strongPulse' || kind === 'rampartPulse' || kind === 'emergencyReinforce' ? 3 : 2.5;

  ctx.save();
  ctx.fillStyle = valid ? PALETTE.aimFill : PALETTE.aimInvalidFill;
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, r, 0, TAU);
  ctx.fill();

  // Soft outer glow: a wide and a medium stroke centred just outside the ring line.
  ctx.strokeStyle = valid ? PALETTE.aimGlow : PALETTE.aimInvalidGlow;
  ctx.globalAlpha = 0.55 + 0.45 * breath;
  ctx.lineWidth = core * 5;
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, r + core * 1.2, 0, TAU);
  ctx.stroke();
  ctx.lineWidth = core * 2.4;
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, r + core * 0.5, 0, TAU);
  ctx.stroke();

  // Crisp bright ring line.
  ctx.globalAlpha = 0.85 + 0.15 * breath;
  ctx.strokeStyle = valid ? PALETTE.aimRing : PALETTE.aimInvalid;
  ctx.lineWidth = core;
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, r, 0, TAU);
  ctx.stroke();

  // Centre dot (exact aim point).
  ctx.globalAlpha = 1;
  ctx.fillStyle = valid ? PALETTE.aimRing : PALETTE.aimInvalid;
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, Math.max(2.5, Math.min(4, r * 0.05)), 0, TAU);
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// Juice primitives (t = age / duration in [0, 1)) — C-02b Drive art port
// ---------------------------------------------------------------------------------------------------------------

/** C-02b 3-layer glowing physical tracer with diamond bullet head (gold for colonist, fiery orange-red for enemy). */
function tracer(env: DrawEnv, from: Vec2, to: Vec2, side: 'colonist' | 'enemy', t: number): void {
  const head = clamp01(t * 1.85);
  const tail = clamp01(t * 1.85 - 0.5);
  const a = env.projection.tileToScreen(from.x + (to.x - from.x) * tail, from.y + (to.y - from.y) * tail);
  const b = env.projection.tileToScreen(from.x + (to.x - from.x) * head, from.y + (to.y - from.y) * head);
  const dx = b.sx - a.sx;
  const dy = b.sy - a.sy;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) return;
  const s = env.projection.lengthToScreen(1);
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const alpha = clamp01(1 - t * 0.58);
  const isCol = side === 'colonist';
  const ctx = env.ctx;

  ctx.save();
  ctx.lineCap = 'round';

  // Outer warm glow streak
  ctx.globalAlpha = alpha * 0.72;
  ctx.strokeStyle = isCol ? PALETTE.c02TracerGlow : PALETTE.c02TracerEnemyGlow;
  ctx.lineWidth = Math.max(2.6, s * 0.14);
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy);
  ctx.lineTo(b.sx, b.sy);
  ctx.stroke();

  // Mid body (front 75% of streak)
  ctx.globalAlpha = alpha * 0.92;
  ctx.strokeStyle = isCol ? PALETTE.c02TracerBody : PALETTE.tracerEnemy;
  ctx.lineWidth = Math.max(1.6, s * 0.075);
  ctx.beginPath();
  ctx.moveTo(a.sx + dx * 0.25, a.sy + dy * 0.25);
  ctx.lineTo(b.sx, b.sy);
  ctx.stroke();

  // White-hot leading core (front 45%)
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = isCol ? PALETTE.c02TracerCore : PALETTE.c02TracerEnemyCore;
  ctx.lineWidth = Math.max(1, s * 0.038);
  ctx.beginPath();
  ctx.moveTo(a.sx + dx * 0.55, a.sy + dy * 0.55);
  ctx.lineTo(b.sx, b.sy);
  ctx.stroke();

  // Crisp bullet head diamond
  const headLen = Math.max(2.5, s * 0.11);
  const headHalfW = Math.max(1.2, s * 0.045);
  tracePoly(ctx, [
    [b.sx + ux * headLen * 0.45, b.sy + uy * headLen * 0.45],
    [b.sx - ux * headLen * 0.2 + px * headHalfW, b.sy - uy * headLen * 0.2 + py * headHalfW],
    [b.sx - ux * headLen, b.sy - uy * headLen],
    [b.sx - ux * headLen * 0.2 - px * headHalfW, b.sy - uy * headLen * 0.2 - py * headHalfW],
  ]);
  ctx.fillStyle = PALETTE.c02MuzzleWhite;
  ctx.fill();
  ctx.restore();
}

/** C-02b directional starburst muzzle flash with hot core diamond and detached spark ticks. */
function muzzleFlash(env: DrawEnv, at: Vec2, toward: Vec2, t: number): void {
  const p = env.projection.tileToScreen(at.x, at.y);
  const s = env.projection.lengthToScreen(1);
  const aimAngle = Math.atan2(toward.y - at.y, toward.x - at.x);
  const cos = Math.cos(aimAngle);
  const sin = Math.sin(aimAngle);
  const intensity = clamp01(1 - t * 0.65);
  if (intensity <= 0.02) return;

  const mx = p.sx + cos * s * 0.2;
  const my = p.sy - s * 0.08 + sin * s * 0.2;
  const baseR = s * 0.2 * intensity;
  const seed = Math.round(at.x * 31 + at.y * 17);
  const spikeAngles = [-0.95, -0.42, 0, 0.42, 0.95];
  const ctx = env.ctx;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Outer amber starburst spikes
  const outerPts: Array<readonly [number, number]> = [];
  for (let i = 0; i < spikeAngles.length; i++) {
    const sa = spikeAngles[i] ?? 0;
    const jitter = (hash01(seed, i * 7 + 1) - 0.5) * 0.16;
    const a = aimAngle + sa + jitter;
    const tipR =
      baseR * (i === 2 ? 2.15 : i === 1 || i === 3 ? 1.45 : 0.95) * (0.88 + hash01(seed, i * 13 + 3) * 0.28);
    outerPts.push([mx + Math.cos(a) * tipR, my + Math.sin(a) * tipR]);
    if (i < spikeAngles.length - 1) {
      const nextSa = spikeAngles[i + 1] ?? 0;
      const midA = aimAngle + (sa + nextSa) * 0.5;
      outerPts.push([mx + Math.cos(midA) * baseR * 0.44, my + Math.sin(midA) * baseR * 0.44]);
    }
  }
  outerPts.push([mx - cos * baseR * 0.22, my - sin * baseR * 0.22]);
  tracePoly(ctx, outerPts);
  ctx.fillStyle = PALETTE.c02MuzzleOuter;
  ctx.fill();

  // Bright yellow core flash polygon
  const corePts: Array<readonly [number, number]> = [];
  for (let i = 0; i < spikeAngles.length; i++) {
    const sa = spikeAngles[i] ?? 0;
    const a = aimAngle + sa * 0.88;
    const tipR = baseR * (i === 2 ? 1.55 : i === 1 || i === 3 ? 1.02 : 0.68);
    corePts.push([mx + Math.cos(a) * tipR, my + Math.sin(a) * tipR]);
    if (i < spikeAngles.length - 1) {
      const nextSa = spikeAngles[i + 1] ?? 0;
      const midA = aimAngle + (sa + nextSa) * 0.45;
      corePts.push([mx + Math.cos(midA) * baseR * 0.34, my + Math.sin(midA) * baseR * 0.34]);
    }
  }
  corePts.push([mx - cos * baseR * 0.12, my - sin * baseR * 0.12]);
  tracePoly(ctx, corePts);
  ctx.fillStyle = PALETTE.c02MuzzleCore;
  ctx.fill();

  // White-hot center diamond
  const perpX = -sin;
  const perpY = cos;
  tracePoly(ctx, [
    [mx + cos * baseR * 0.85, my + sin * baseR * 0.85],
    [mx + cos * baseR * 0.18 + perpX * baseR * 0.28, my + sin * baseR * 0.18 + perpY * baseR * 0.28],
    [mx - cos * baseR * 0.08, my - sin * baseR * 0.08],
    [mx + cos * baseR * 0.18 - perpX * baseR * 0.28, my + sin * baseR * 0.18 - perpY * baseR * 0.28],
  ]);
  ctx.fillStyle = PALETTE.c02MuzzleWhite;
  ctx.fill();

  // Detached crisp spark ticks
  ctx.strokeStyle = PALETTE.c02MuzzleCore;
  ctx.lineWidth = Math.max(1.1, s * 0.04);
  for (let i = 0; i < 3; i++) {
    const spread = (hash01(seed, 41 + i * 5) - 0.5) * 1.15;
    const dist = baseR * (1.45 + hash01(seed, 59 + i * 7) * 0.95);
    const sparkLen = baseR * 0.38;
    const sa = aimAngle + spread;
    const sx = mx + Math.cos(sa) * dist;
    const sy = my + Math.sin(sa) * dist;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + Math.cos(sa) * sparkLen, sy + Math.sin(sa) * sparkLen);
    ctx.stroke();
  }
  ctx.restore();
}

/** Impact: hit = radial bright sparks; miss = expanding ground dust puff. */
function impact(env: DrawEnv, at: Vec2, hit: boolean, seed: number, t: number): void {
  const p = env.projection.tileToScreen(at.x, at.y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  if (!hit) {
    ctx.save();
    ctx.globalAlpha = 1 - t;
    ctx.fillStyle = PALETTE.missDust;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy + s * 0.25, s * (0.08 + 0.16 * t), 0, TAU);
    ctx.fill();
    ctx.fillStyle = PALETTE.dustSmokeHi;
    ctx.beginPath();
    ctx.arc(p.sx - s * 0.06, p.sy + s * 0.22, s * (0.04 + 0.08 * t), 0, TAU);
    ctx.fill();
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.globalAlpha = 1 - t * 0.5;
  ctx.strokeStyle = PALETTE.impactSpark;
  ctx.lineWidth = Math.max(1.2, s * 0.036);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let k = 0; k < 7; k++) {
    const ang = hash01(seed, k) * TAU;
    const r0 = s * (0.05 + 0.32 * t);
    const r1 = r0 + s * 0.14 * (1 - t);
    ctx.moveTo(p.sx + Math.cos(ang) * r0, p.sy - s * 0.12 + Math.sin(ang) * r0);
    ctx.lineTo(p.sx + Math.cos(ang) * r1, p.sy - s * 0.12 + Math.sin(ang) * r1);
  }
  ctx.stroke();
  if (t < 0.45) {
    ctx.fillStyle = PALETTE.c02MuzzleWhite;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy - s * 0.12, s * 0.08 * (1 - t), 0, TAU);
    ctx.fill();
  }
  ctx.restore();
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
  ctx.arc(p.sx, p.sy - s * 0.24, s * 0.21, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(p.sx - s * 0.25, p.sy - s * 0.08, s * 0.5, s * 0.46, s * 0.09);
  ctx.fill();
  ctx.restore();
}

/** C-02b EMP shockwave: expanding double cyan/teal harmonic ring + white-hot core rim + jagged electric chevrons. */
function empRing(env: DrawEnv, center: Vec2, radius: number, strong: boolean, t: number): void {
  const p = clamp01(t);
  if (p >= 1 || radius <= 0) return;
  const c = env.projection.tileToScreen(center.x, center.y);
  const s = env.projection.lengthToScreen(1);
  const rMax = env.projection.lengthToScreen(radius);
  const eased = easeOutCubic(p);
  const outerR = Math.max(3, rMax * (0.12 + 0.88 * eased));
  const innerR = outerR * (strong ? 0.74 : 0.82);
  const fade = clamp01(1 - p * p);
  const ctx = env.ctx;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Subtle cyan field wash
  ctx.globalAlpha = fade * 0.28;
  ctx.fillStyle = PALETTE.c02EmGlow;
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, outerR, 0, TAU);
  ctx.fill();

  // Primary outer cyan wave ring (uses PALETTE.empRing token)
  ctx.globalAlpha = fade * 0.95;
  ctx.strokeStyle = PALETTE.empRing;
  ctx.lineWidth = Math.max(1.8, s * (strong ? 0.14 : 0.1) * (1 - p * 0.45));
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, outerR, 0, TAU);
  ctx.stroke();

  // Crisp white-cyan core highlight along outer ring
  ctx.globalAlpha = fade * 0.92;
  ctx.strokeStyle = PALETTE.c02EmCore;
  ctx.lineWidth = Math.max(1, s * 0.038 * (1 - p * 0.4));
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, outerR, 0, TAU);
  ctx.stroke();

  // Secondary trailing harmonic teal ring
  ctx.globalAlpha = fade * (strong ? 0.86 : 0.68);
  ctx.strokeStyle = PALETTE.c02EmTeal;
  ctx.lineWidth = Math.max(1.4, s * (strong ? 0.085 : 0.065) * (1 - p * 0.5));
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, innerR, 0, TAU);
  ctx.stroke();

  // Jagged electric discharge chevrons bridging the harmonic rings
  const tickCount = strong ? 16 : 10;
  const tickLen = Math.max(3, s * (strong ? 0.22 : 0.16));
  const stepPhase = Math.floor(p * 10);
  const seed = Math.round(center.x * 13 + center.y * 29) + (strong ? 89 : 41);

  for (let i = 0; i < tickCount; i++) {
    const baseA = (i / tickCount) * TAU + p * 0.35;
    const jitter = (hash01(seed + i, stepPhase) - 0.5) * 0.12;
    const a = baseA + jitter;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const px = -sin;
    const py = cos;

    const rStart = innerR + (outerR - innerR) * 0.15;
    const rMid = (innerR + outerR) * 0.55;
    const rEnd = outerR + tickLen * 0.45;
    const zag = (hash01(seed + i + 19, stepPhase) - 0.5) * s * 0.18;

    ctx.globalAlpha = fade * 0.92;
    ctx.strokeStyle = i % 2 === 0 ? PALETTE.c02EmCore : PALETTE.c02EmCyan;
    ctx.lineWidth = Math.max(1, s * 0.036);
    ctx.beginPath();
    ctx.moveTo(c.sx + cos * rStart, c.sy + sin * rStart);
    ctx.lineTo(c.sx + cos * rMid + px * zag, c.sy + sin * rMid + py * zag);
    ctx.lineTo(c.sx + cos * rEnd, c.sy + sin * rEnd);
    ctx.stroke();
  }
  ctx.restore();
}

/** Burst: breach = C-01 dust plume + flash + flying debris; kill = crisp pop; commander = crimson-gold shock ring. */
function burst(env: DrawEnv, at: Vec2, kind: 'breach' | 'kill' | 'commander', seed: number, t: number): void {
  const p = env.projection.tileToScreen(at.x, at.y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.save();
  ctx.globalAlpha = 1 - t;
  if (kind === 'breach') {
    ctx.fillStyle = PALETTE.breachSmoke;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, s * (0.32 + 0.72 * t), 0, TAU);
    ctx.fill();
    ctx.fillStyle = PALETTE.dustSmokeMid;
    ctx.beginPath();
    ctx.arc(p.sx - s * 0.18 * t, p.sy - s * 0.12 * t, s * (0.22 + 0.48 * t), 0, TAU);
    ctx.arc(p.sx + s * 0.2 * t, p.sy + s * 0.1 * t, s * (0.2 + 0.44 * t), 0, TAU);
    ctx.fill();
    if (t < 0.38) {
      ctx.fillStyle = PALETTE.breachFlash;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, s * 0.56 * (1 - t), 0, TAU);
      ctx.fill();
      ctx.fillStyle = PALETTE.c02MuzzleCore;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, s * 0.28 * (1 - t * 1.5), 0, TAU);
      ctx.fill();
    }
    for (let k = 0; k < 8; k++) {
      const ang = hash01(seed, k) * TAU;
      const d = s * (0.2 + 1.15 * t) * (0.6 + 0.4 * hash01(seed, k + 9));
      ctx.fillStyle = k % 2 === 0 ? PALETTE.debrisChunk : PALETTE.debrisChunkHi;
      ctx.fillRect(p.sx + Math.cos(ang) * d, p.sy + Math.sin(ang) * d - s * 0.42 * t * (1 - t), s * 0.085, s * 0.085);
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
