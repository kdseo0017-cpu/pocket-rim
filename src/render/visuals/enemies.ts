/**
 * PR-W3-3A raider drawers (ARCH-16): detailed unit + its one shadow, and the simplified marker. Raiders are units —
 * outlined with PALETTE.unitOutline (clamped like colonists), two-step cell shading (base + shade strip on the
 * light-far side), dot eyes in a balaclava eye band and a red hostile armband. The silhouette follows the CMB-30 line:
 * assault = heavy plate + orange visor + short SMG, shooter = long duster + long rifle, support = backpack + canister;
 * the commander (support variant, CMB-33) adds an antenna with a blinking red beacon and a beret.
 *
 * Every x offset is mirrored by `look.facing` about p.sx (never a canvas transform); animation uses env.timeMs only.
 */

import { VIEW_CONFIG } from '../../data/viewConfig';
import type { Vec2 } from '../../sim/world/types';
import type { DrawEnv, EnemyLook } from '../types';
import { PALETTE } from './palette';

const TAU = Math.PI * 2;
/** Unit outline width as a ratio of s (clamped to [art.unitOutlineMinPx, art.unitOutlineMaxPx]). */
const OUTLINE_RATIO = 0.05;

/** Figure proportions (multiples of s from p = tileToScreen(pos); the B-05 'standard' body, slightly broader). */
const HEAD_R = 0.2;
const HEAD_Y = -0.26;
const BODY_W = 0.48;
const BODY_H = 0.34;
const BODY_TOP = -0.085;
const ARM_W = 0.125;
const ARM_H = 0.2;
const LEG_W = 0.155;
const LEG_H = 0.19;
const LEG_GAP = 0.045;
const SHADE = 0.3;
const SHADOW_RX = 0.34;
const SHADOW_RY = 0.13;
const SHADOW_Y = 0.3;

/** HP bar (fractions of s) above the head. */
const HP_W = 0.62;
const HP_H = 0.07;
const HP_Y = -0.66;

/** Walk bob (moving only): legs alternate every WALK_STEP_MS. */
const WALK_STEP_MS = 160;
/** Commander beacon: on for BEACON_ON_MS of every BEACON_PERIOD_MS. */
const BEACON_PERIOD_MS = 700;
const BEACON_ON_MS = 380;
/** EMP crackle: the spark pattern changes every SPARK_STEP_MS. */
const SPARK_STEP_MS = 70;
const SPARK_COUNT = 5;

interface Pt {
  readonly ctx: CanvasRenderingContext2D;
  readonly sx: number;
  readonly sy: number;
  readonly s: number;
  readonly f: 1 | -1;
}

interface Tone {
  readonly base: string;
  readonly shade: string;
}

function cycle(timeMs: number, period: number): number {
  return ((timeMs % period) + period) % period;
}

function X(pt: Pt, dx: number): number {
  return pt.sx + pt.f * dx;
}

function rectM(pt: Pt, dx: number, dy: number, w: number, h: number): void {
  const x = pt.f === 1 ? pt.sx + dx : pt.sx - dx - w;
  pt.ctx.rect(x, pt.sy + dy, w, h);
}

function strokeOutline(pt: Pt): void {
  const art = VIEW_CONFIG.art;
  pt.ctx.strokeStyle = PALETTE.unitOutline;
  pt.ctx.lineWidth = Math.min(Math.max(pt.s * OUTLINE_RATIO, art.unitOutlineMinPx), art.unitOutlineMaxPx);
  pt.ctx.stroke();
}

/** A filled + outlined box with the two-step shade strip on the far side. */
function shadedBox(pt: Pt, dx: number, dy: number, w: number, h: number, tone: Tone): void {
  pt.ctx.fillStyle = tone.base;
  pt.ctx.beginPath();
  rectM(pt, dx, dy, w, h);
  pt.ctx.fill();
  pt.ctx.fillStyle = tone.shade;
  pt.ctx.beginPath();
  rectM(pt, dx + w * (1 - SHADE), dy, w * SHADE, h);
  pt.ctx.fill();
  pt.ctx.beginPath();
  rectM(pt, dx, dy, w, h);
  strokeOutline(pt);
}

function fillRectM(pt: Pt, dx: number, dy: number, w: number, h: number, colour: string): void {
  pt.ctx.fillStyle = colour;
  pt.ctx.beginPath();
  rectM(pt, dx, dy, w, h);
  pt.ctx.fill();
}

function disc(pt: Pt, dx: number, dy: number, r: number, colour: string, outline: boolean): void {
  pt.ctx.fillStyle = colour;
  pt.ctx.beginPath();
  pt.ctx.arc(X(pt, dx), pt.sy + dy, r, 0, TAU);
  pt.ctx.fill();
  if (outline) strokeOutline(pt);
}

function coatTone(look: EnemyLook): Tone {
  if (look.commander) return { base: PALETTE.raiderCommanderCoat, shade: PALETTE.raiderCommanderShade };
  if (look.kind === 'vagrantRaider') return { base: PALETTE.raiderVagrantCoat, shade: PALETTE.raiderVagrantShade };
  switch (look.line) {
    case 'assault':
      return { base: PALETTE.raiderAssaultPlate, shade: PALETTE.raiderAssaultShade };
    case 'shooter':
      return { base: PALETTE.raiderShooterCoat, shade: PALETTE.raiderShooterShade };
    case 'support':
      return { base: PALETTE.raiderSupportCoat, shade: PALETTE.raiderSupportShade };
  }
}

function drawLegs(pt: Pt, moving: boolean, timeMs: number): void {
  const s = pt.s;
  const y = (BODY_TOP + BODY_H) * s;
  const lift = moving && cycle(timeMs, WALK_STEP_MS * 2) < WALK_STEP_MS ? 1 : 0;
  const tone = { base: PALETTE.raiderPants, shade: PALETTE.raiderPantsShade };
  shadedBox(pt, -(LEG_GAP * s) / 2 - LEG_W * s, y - lift * s * 0.03, LEG_W * s, LEG_H * s, tone);
  shadedBox(pt, (LEG_GAP * s) / 2, y - (1 - lift) * (moving ? s * 0.03 : 0), LEG_W * s, LEG_H * s, tone);
}

function drawPack(pt: Pt, look: EnemyLook): void {
  if (look.line !== 'support' && !look.commander) return;
  const s = pt.s;
  // Backpack behind the torso, on the back side (opposite the facing).
  shadedBox(pt, -BODY_W * s * 0.5 - s * 0.16, BODY_TOP * s + s * 0.02, s * 0.2, BODY_H * s * 0.85, {
    base: PALETTE.raiderPack,
    shade: PALETTE.raiderPackShade,
  });
  if (look.commander) {
    // Antenna from the pack + the blinking red beacon.
    const ax = -BODY_W * s * 0.5 - s * 0.08;
    pt.ctx.strokeStyle = PALETTE.raiderAntenna;
    pt.ctx.lineWidth = Math.max(1, s * 0.03);
    pt.ctx.beginPath();
    pt.ctx.moveTo(X(pt, ax), pt.sy + BODY_TOP * s);
    pt.ctx.lineTo(X(pt, ax - s * 0.06), pt.sy + (HEAD_Y - 0.36) * s);
    pt.ctx.stroke();
  }
}

function drawBeacon(pt: Pt, timeMs: number): void {
  const s = pt.s;
  const bx = -BODY_W * s * 0.5 - s * 0.14;
  const by = (HEAD_Y - 0.38) * s;
  const on = cycle(timeMs, BEACON_PERIOD_MS) < BEACON_ON_MS;
  if (on) disc(pt, bx, by, s * 0.11, PALETTE.raiderBeaconGlow, false);
  disc(pt, bx, by, s * 0.05, on ? PALETTE.raiderBeacon : PALETTE.raiderCommanderShade, true);
}

function drawArmsAndWeapon(pt: Pt, look: EnemyLook, tone: Tone): void {
  const s = pt.s;
  const y = BODY_TOP * s;
  const half = (BODY_W * s) / 2;
  // Back arm, torso-side; front arm holds the weapon forward.
  shadedBox(pt, -half - ARM_W * s, y, ARM_W * s, ARM_H * s, tone);
  const gunY = y + ARM_H * s * 0.55;
  const long = look.line === 'shooter';
  const gunLen = (long ? 0.54 : look.line === 'assault' ? 0.4 : 0.3) * s;
  pt.ctx.fillStyle = PALETTE.gunMetal;
  pt.ctx.beginPath();
  rectM(pt, half - s * 0.04, gunY, gunLen, s * (long ? 0.06 : 0.08));
  pt.ctx.fill();
  pt.ctx.beginPath();
  rectM(pt, half - s * 0.04, gunY, gunLen, s * (long ? 0.06 : 0.08));
  strokeOutline(pt);
  shadedBox(pt, half - ARM_W * s * 0.3, y, ARM_W * s, ARM_H * s, tone);
}

function drawTorso(pt: Pt, look: EnemyLook, tone: Tone): void {
  const s = pt.s;
  const w = BODY_W * s;
  const h = BODY_H * s;
  const dy = BODY_TOP * s;
  const long = look.line === 'shooter' || look.kind === 'vagrantRaider' || look.commander;
  shadedBox(pt, -w / 2, dy, w, long ? h * 1.18 : h, tone);
  if (look.line === 'assault' && !look.commander) {
    // Chest plate: a lighter plate face with two bolts.
    fillRectM(pt, -w * 0.32, dy + h * 0.14, w * 0.52, h * 0.46, PALETTE.barricadeRivet);
    pt.ctx.beginPath();
    rectM(pt, -w * 0.32, dy + h * 0.14, w * 0.52, h * 0.46);
    strokeOutline(pt);
  }
  // Hostile armband on the front arm side.
  fillRectM(pt, w * 0.5 - s * 0.01, dy + h * 0.12, ARM_W * s * 0.9, s * 0.06, PALETTE.raiderBand);
}

function drawHead(pt: Pt, look: EnemyLook): void {
  const s = pt.s;
  const r = HEAD_R * s;
  const hy = HEAD_Y * s;
  // Balaclava head with a skin eye band and two dot eyes (no ears, units only).
  pt.ctx.fillStyle = PALETTE.raiderMask;
  pt.ctx.beginPath();
  pt.ctx.arc(pt.sx, pt.sy + hy, r, 0, TAU);
  pt.ctx.fill();
  pt.ctx.fillStyle = PALETTE.raiderMaskShade;
  pt.ctx.beginPath();
  pt.ctx.arc(X(pt, -r * 0.35), pt.sy + hy + r * 0.2, r * 0.7, 0, TAU);
  pt.ctx.fill();
  if (look.line === 'assault' && !look.commander) {
    fillRectM(pt, -r * 0.2, hy - r * 0.3, r * 1.1, r * 0.42, PALETTE.raiderAssaultVisor);
  } else {
    fillRectM(pt, -r * 0.15, hy - r * 0.32, r * 1.05, r * 0.42, PALETTE.raiderEyeBand);
    disc(pt, r * 0.22, hy - r * 0.1, Math.max(1, s * 0.035), PALETTE.unitEye, false);
    disc(pt, r * 0.62, hy - r * 0.1, Math.max(1, s * 0.035), PALETTE.unitEye, false);
  }
  pt.ctx.beginPath();
  pt.ctx.arc(pt.sx, pt.sy + hy, r, 0, TAU);
  strokeOutline(pt);
  if (look.commander) {
    // Beret.
    pt.ctx.fillStyle = PALETTE.raiderBeret;
    pt.ctx.beginPath();
    pt.ctx.ellipse(X(pt, -r * 0.1), pt.sy + hy - r * 0.72, r * 0.95, r * 0.38, 0, 0, TAU);
    pt.ctx.fill();
    strokeOutline(pt);
  } else if (look.kind === 'vagrantRaider') {
    // Hood rim.
    pt.ctx.strokeStyle = PALETTE.raiderVagrantShade;
    pt.ctx.lineWidth = Math.max(1, s * 0.05);
    pt.ctx.beginPath();
    pt.ctx.arc(pt.sx, pt.sy + hy, r * 1.05, Math.PI * 1.05, Math.PI * 1.95);
    pt.ctx.stroke();
  }
}

function drawHpBar(env: DrawEnv, sx: number, sy: number, s: number, look: EnemyLook): void {
  const w = HP_W * s;
  const h = Math.max(2, HP_H * s);
  const x = sx - w / 2;
  const y = sy + HP_Y * s;
  env.ctx.fillStyle = PALETTE.enemyHpBack;
  env.ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  env.ctx.fillStyle = PALETTE.enemyHpFill;
  env.ctx.fillRect(x, y, w * Math.min(Math.max(look.hpRatio, 0), 1), h);
  if (look.commander) {
    env.ctx.strokeStyle = PALETTE.enemyHpRim;
    env.ctx.lineWidth = 1;
    env.ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);
  }
}

/** Deterministic EMP crackle: zig-zag sparks around the body, pattern from the time step (no randomness). */
function drawEmpCrackle(env: DrawEnv, sx: number, sy: number, s: number, timeMs: number): void {
  const step = Math.floor(timeMs / SPARK_STEP_MS);
  env.ctx.lineWidth = Math.max(1, s * 0.035);
  for (let i = 0; i < SPARK_COUNT; i++) {
    const a = ((step * 7 + i * 13) % 32) * (TAU / 32);
    const r0 = s * (0.32 + ((step + i) % 3) * 0.06);
    const x0 = sx + Math.cos(a) * r0;
    const y0 = sy - s * 0.2 + Math.sin(a) * r0;
    env.ctx.strokeStyle = i % 2 === 0 ? PALETTE.empSpark : PALETTE.empSparkCore;
    env.ctx.beginPath();
    env.ctx.moveTo(x0, y0);
    env.ctx.lineTo(x0 + Math.cos(a + 1) * s * 0.1, y0 + Math.sin(a + 1) * s * 0.1);
    env.ctx.lineTo(x0 + Math.cos(a - 0.4) * s * 0.18, y0 + Math.sin(a - 0.4) * s * 0.18);
    env.ctx.stroke();
  }
}

/** Detailed raider. */
export function enemy(env: DrawEnv, pos: Vec2, look: EnemyLook): void {
  const p = env.projection.tileToScreen(pos.x, pos.y);
  const s = env.projection.lengthToScreen(1);
  const pt: Pt = { ctx: env.ctx, sx: p.sx, sy: p.sy, s, f: look.facing };
  const tone = coatTone(look);
  drawPack(pt, look);
  drawLegs(pt, look.moving, env.timeMs);
  drawTorso(pt, look, tone);
  drawArmsAndWeapon(pt, look, tone);
  drawHead(pt, look);
  if (look.commander) drawBeacon(pt, env.timeMs);
  drawHpBar(env, p.sx, p.sy, s, look);
  if (look.disrupted) drawEmpCrackle(env, p.sx, p.sy, s, env.timeMs);
}

/** The one raider shadow (Layer 3): a filled ellipse under the feet. */
export function shadowEnemy(env: DrawEnv, pos: Vec2): void {
  const p = env.projection.tileToScreen(pos.x, pos.y);
  const s = env.projection.lengthToScreen(1);
  env.ctx.fillStyle = PALETTE.shadow;
  env.ctx.beginPath();
  env.ctx.ellipse(p.sx, p.sy + SHADOW_Y * s, SHADOW_RX * s, SHADOW_RY * s, 0, 0, TAU);
  env.ctx.fill();
}

/** Simplified raider: one body circle (commander darker, ringed) + the HP bar. */
export function enemySimple(env: DrawEnv, pos: Vec2, look: EnemyLook): void {
  const p = env.projection.tileToScreen(pos.x, pos.y);
  const s = env.projection.lengthToScreen(1);
  const r = Math.max(0.42 * s, VIEW_CONFIG.lod.unitMinRadiusPx);
  env.ctx.fillStyle = look.commander ? PALETTE.enemyCommanderSimple : PALETTE.enemySimple;
  env.ctx.beginPath();
  env.ctx.arc(p.sx, p.sy, r, 0, TAU);
  env.ctx.fill();
  env.ctx.strokeStyle = look.commander ? PALETTE.enemyHpRim : PALETTE.unitOutline;
  env.ctx.lineWidth = 1;
  env.ctx.stroke();
  const w = r * 2;
  env.ctx.fillStyle = PALETTE.enemyHpBack;
  env.ctx.fillRect(p.sx - r, p.sy - r - 4, w, 3);
  env.ctx.fillStyle = PALETTE.enemyHpFill;
  env.ctx.fillRect(p.sx - r, p.sy - r - 4, w * Math.min(Math.max(look.hpRatio, 0), 1), 3);
}
