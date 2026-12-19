/**
 * PR-W3-3V raider drawers (C-02a Act-1 Humanoid Enemies + Commander Overlay + C-02b EMP Disruption, ARCH-16).
 * Outlined units with 2-step cel shading (`PALETTE.unitOutline`), zero canvas transforms (every x offset
 * oriented via `look.facing` / `cos`/`sin`), deterministic animation from `env.timeMs` only.
 *
 * Roster mapping:
 *  - vagrantRaider   -> C-02a Scavenger (tattered poncho, cap + raised goggles, scrap pistol)
 *  - raiderAssault   -> C-02a Rusher (forward lean, dark helmet + glowing crimson visor, shoulder pad, SMG)
 *  - raiderShooter   -> C-02a Rifleman (bandolier vest, peaked iron helmet, face wrap, long rifle)
 *  - raiderSupport   -> C-02a Support sniper (rear backpack, hood, asymmetric scope goggles, scoped sniper rifle)
 *  - raiderCommander -> C-02a Commander (tactical beret, drum launcher, dashed foot command aura, antenna + blinking beacon)
 */

import { VIEW_CONFIG } from '../../data/viewConfig';
import type { Vec2 } from '../../sim/world/types';
import type { DrawEnv, EnemyLook } from '../types';
import { PALETTE } from './palette';

const TAU = Math.PI * 2;
type Pt2 = readonly [number, number];
type Archetype = 'scavenger' | 'rifleman' | 'rusher' | 'support';

const SHADOW_RX = 0.34;
const SHADOW_RY = 0.13;
const SHADOW_Y = 0.3;

const HP_W = 0.62;
const HP_H = 0.07;
const HP_Y = -0.78;

const BEACON_PERIOD_MS = 700;
const BEACON_ON_MS = 380;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function cycle(timeMs: number, period: number): number {
  return ((timeMs % period) + period) % period;
}

function hash01(a: number, b: number, salt = 0): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(salt | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function seedFromId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

function outlineWidth(s: number): number {
  const art = VIEW_CONFIG.art;
  return clamp(s * 0.055, art.unitOutlineMinPx, art.unitOutlineMaxPx);
}

function archetypeOf(look: EnemyLook): Archetype {
  if (look.kind === 'vagrantRaider') return 'scavenger';
  // 개편 R7: the siege ram reuses the assault picture (GL atlas siegeRam = hyenaAssault — 2D matches, R7 독립 검수).
  if (look.kind === 'raiderAssault' || look.kind === 'siegeRam') return 'rusher';
  if (look.kind === 'raiderShooter') return 'rifleman';
  return 'support';
}

function orientPt(ox: number, oy: number, lx: number, ly: number, cosA: number, sinA: number): Pt2 {
  return [ox + lx * cosA - ly * sinA, oy + lx * sinA + ly * cosA];
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: ReadonlyArray<Pt2>, close = true): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const pt = pts[i];
    if (pt === undefined) continue;
    if (i === 0) ctx.moveTo(pt[0], pt[1]);
    else ctx.lineTo(pt[0], pt[1]);
  }
  if (close) ctx.closePath();
}

function fillStrokePoly(
  ctx: CanvasRenderingContext2D,
  pts: ReadonlyArray<Pt2>,
  fill: string | null,
  stroke: string | null,
  lw: number,
): void {
  tracePoly(ctx, pts, true);
  if (fill !== null) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke !== null && lw > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

function drawOrientedRect(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  cosA: number,
  sinA: number,
  fill: string,
  stroke: string | null,
  lw: number,
): void {
  fillStrokePoly(
    ctx,
    [
      orientPt(ox, oy, x0, y0, cosA, sinA),
      orientPt(ox, oy, x0 + w, y0, cosA, sinA),
      orientPt(ox, oy, x0 + w, y0 + h, cosA, sinA),
      orientPt(ox, oy, x0, y0 + h, cosA, sinA),
    ],
    fill,
    stroke,
    lw,
  );
}

function drawCircle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill: string | null,
  stroke: string | null,
  lw: number,
): void {
  if (r <= 0) return;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  if (fill !== null) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke !== null && lw > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function drawCelEllipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  angle: number,
  baseFill: string,
  shadeFill: string,
  highlightFill: string | null,
  lineW: number,
): void {
  if (rx <= 0 || ry <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, TAU);
  ctx.fillStyle = baseFill;
  ctx.fill();
  ctx.clip();

  ctx.beginPath();
  ctx.ellipse(x + rx * 0.24, y + ry * 0.28, rx * 0.96, ry * 0.92, angle, 0, TAU);
  ctx.fillStyle = shadeFill;
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(x - rx * 0.14, y - ry * 0.18, rx * 0.86, ry * 0.82, angle, 0, TAU);
  ctx.fillStyle = baseFill;
  ctx.fill();

  if (highlightFill !== null) {
    ctx.beginPath();
    ctx.ellipse(x - rx * 0.34, y - ry * 0.34, rx * 0.34, ry * 0.22, angle - 0.3, 0, TAU);
    ctx.fillStyle = highlightFill;
    ctx.fill();
  }
  ctx.restore();

  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, TAU);
  ctx.strokeStyle = PALETTE.unitOutline;
  ctx.lineWidth = lineW;
  ctx.stroke();
}

function drawFootDust(
  ctx: CanvasRenderingContext2D,
  cx: number,
  footY: number,
  s: number,
  facing: 1 | -1,
  timeMs: number,
  seed: number,
): void {
  const phase = ((timeMs * 0.0055 + hash01(seed, 11)) % 1 + 1) % 1;
  ctx.save();
  for (let i = 0; i < 2; i++) {
    const p = (phase + i * 0.5) % 1;
    const dx = -facing * s * (0.14 + p * 0.2);
    const dy = -p * s * 0.08 + (i === 0 ? 0.01 : -0.02) * s;
    const r = s * (0.045 + p * 0.045);
    ctx.globalAlpha = (1 - p) * 0.55;
    drawCircle(ctx, cx + dx, footY + dy, r, i === 0 ? PALETTE.c02DustLight : PALETTE.c02DustBase, null, 0);
  }
  ctx.restore();
}

function drawSupportBackpack(
  ctx: CanvasRenderingContext2D,
  bodyX: number,
  bodyY: number,
  s: number,
  facing: 1 | -1,
  lineW: number,
): void {
  const bx = bodyX - facing * s * 0.18;
  const by = bodyY - s * 0.02;
  const w = s * 0.18;
  const h = s * 0.3;
  fillStrokePoly(
    ctx,
    [
      [bx - w * 0.5, by - h * 0.5],
      [bx + w * 0.5, by - h * 0.5],
      [bx + w * 0.5, by + h * 0.5],
      [bx - w * 0.5, by + h * 0.5],
    ],
    PALETTE.c02RustBase,
    PALETTE.unitOutline,
    lineW * 0.9,
  );
  fillStrokePoly(
    ctx,
    [
      [bx - w * 0.42, by - h * 0.42],
      [bx + w * 0.42, by - h * 0.42],
      [bx + w * 0.42, by - h * 0.12],
      [bx - w * 0.42, by - h * 0.12],
    ],
    PALETTE.c02RustLight,
    null,
    0,
  );
}

function drawTorso(
  ctx: CanvasRenderingContext2D,
  archetype: Archetype,
  commander: boolean,
  bodyX: number,
  bodyY: number,
  bodyRx: number,
  bodyRy: number,
  s: number,
  facing: 1 | -1,
  lineW: number,
): void {
  if (archetype === 'scavenger') {
    drawCelEllipse(
      ctx,
      bodyX,
      bodyY,
      bodyRx,
      bodyRy,
      0,
      PALETTE.raiderMask,
      PALETTE.c02CharcoalShade,
      null,
      lineW,
    );
    const ponchoPts: Pt2[] = [
      [bodyX - bodyRx * 1.05, bodyY - bodyRy * 0.62],
      [bodyX + bodyRx * 1.05, bodyY - bodyRy * 0.62],
      [bodyX + bodyRx * 1.16, bodyY + bodyRy * 0.52],
      [bodyX + bodyRx * 0.52, bodyY + bodyRy * 0.86],
      [bodyX + bodyRx * 0.05, bodyY + bodyRy * 0.58],
      [bodyX - bodyRx * 0.42, bodyY + bodyRy * 0.92],
      [bodyX - bodyRx * 1.14, bodyY + bodyRy * 0.46],
    ];
    fillStrokePoly(ctx, ponchoPts, PALETTE.c02PonchoBase, PALETTE.unitOutline, lineW);
    const ponchoShade: Pt2[] = [
      [bodyX + bodyRx * 0.12, bodyY - bodyRy * 0.52],
      [bodyX + bodyRx * 0.98, bodyY - bodyRy * 0.52],
      [bodyX + bodyRx * 1.08, bodyY + bodyRy * 0.46],
      [bodyX + bodyRx * 0.5, bodyY + bodyRy * 0.78],
      [bodyX + bodyRx * 0.12, bodyY + bodyRy * 0.52],
    ];
    fillStrokePoly(ctx, ponchoShade, PALETTE.c02PonchoShade, null, 0);
    // Hostile crimson sash/band
    ctx.beginPath();
    ctx.moveTo(bodyX - bodyRx * 0.95, bodyY + bodyRy * 0.25);
    ctx.lineTo(bodyX + bodyRx * 0.96, bodyY + bodyRy * 0.25);
    ctx.strokeStyle = PALETTE.raiderBand;
    ctx.lineWidth = Math.max(1.2, s * 0.055);
    ctx.lineCap = 'round';
    ctx.stroke();
    return;
  }

  drawCelEllipse(
    ctx,
    bodyX,
    bodyY,
    bodyRx,
    bodyRy,
    0,
    PALETTE.raiderMask,
    PALETTE.c02CharcoalShade,
    PALETTE.c02CharcoalLight,
    lineW,
  );

  if (archetype === 'rifleman') {
    const strapPts: Pt2[] = [
      [bodyX - bodyRx * 0.55, bodyY - bodyRy * 0.65],
      [bodyX - bodyRx * 0.22, bodyY - bodyRy * 0.68],
      [bodyX + bodyRx * 0.45, bodyY + bodyRy * 0.65],
      [bodyX + bodyRx * 0.12, bodyY + bodyRy * 0.68],
    ];
    fillStrokePoly(ctx, strapPts, PALETTE.c02RustBase, null, 0);
    ctx.beginPath();
    ctx.moveTo(bodyX - bodyRx * 0.82, bodyY + bodyRy * 0.26);
    ctx.lineTo(bodyX + bodyRx * 0.82, bodyY + bodyRy * 0.26);
    ctx.strokeStyle = PALETTE.c02IronBase;
    ctx.lineWidth = Math.max(1.2, s * 0.06);
    ctx.stroke();
    // Hostile crimson armband on leading shoulder
    drawOrientedRect(
      ctx,
      bodyX + facing * bodyRx * 0.52,
      bodyY - bodyRy * 0.2,
      -s * 0.045,
      -s * 0.032,
      s * 0.09,
      s * 0.064,
      1,
      0,
      PALETTE.raiderBand,
      null,
      0,
    );
  } else if (archetype === 'rusher') {
    const padX = bodyX + facing * bodyRx * 0.78;
    const padY = bodyY - bodyRy * 0.34;
    drawCelEllipse(
      ctx,
      padX,
      padY,
      s * 0.115,
      s * 0.085,
      facing * 0.35,
      PALETTE.raiderBand,
      PALETTE.c02CrimsonShade,
      PALETTE.c02CrimsonBright,
      lineW * 0.95,
    );
    drawCircle(ctx, padX + facing * s * 0.02, padY, Math.max(0.9, s * 0.024), PALETTE.c02IronHi, null, 0);
  } else {
    // support / commander
    const vestPts: Pt2[] = [
      [bodyX - bodyRx * 0.54, bodyY - bodyRy * 0.54],
      [bodyX + bodyRx * 0.54, bodyY - bodyRy * 0.54],
      [bodyX + bodyRx * 0.5, bodyY + bodyRy * 0.52],
      [bodyX - bodyRx * 0.5, bodyY + bodyRy * 0.52],
    ];
    fillStrokePoly(
      ctx,
      vestPts,
      commander ? PALETTE.raiderCommanderCoat : PALETTE.c02RustBase,
      PALETTE.unitOutline,
      lineW * 0.75,
    );
    ctx.beginPath();
    ctx.moveTo(bodyX, bodyY - bodyRy * 0.48);
    ctx.lineTo(bodyX, bodyY + bodyRy * 0.46);
    ctx.strokeStyle = PALETTE.unitOutline;
    ctx.lineWidth = lineW * 0.7;
    ctx.stroke();
    // Hostile crimson armband / commander chevron
    drawOrientedRect(
      ctx,
      bodyX + facing * bodyRx * 0.52,
      bodyY - bodyRy * 0.18,
      -s * 0.045,
      -s * 0.032,
      s * 0.09,
      s * 0.064,
      1,
      0,
      PALETTE.raiderBand,
      null,
      0,
    );
  }
}

function drawHead(
  ctx: CanvasRenderingContext2D,
  archetype: Archetype,
  commander: boolean,
  headX: number,
  headY: number,
  s: number,
  facing: 1 | -1,
  lineW: number,
): void {
  const headRx = s * 0.195;
  const headRy = s * 0.18;
  const eyeBaseX = headX + facing * headRx * 0.2;
  const eyeY = headY + headRy * 0.04;
  const eyeGap = headRx * 0.32;
  const eyeR = Math.max(1, s * 0.03);

  if (archetype === 'rusher') {
    drawCelEllipse(
      ctx,
      headX,
      headY - headRy * 0.06,
      headRx * 1.04,
      headRy * 0.98,
      0,
      PALETTE.c02CharcoalBase,
      PALETTE.c02CharcoalShade,
      PALETTE.c02CharcoalLight,
      lineW,
    );
    const visorX = headX + facing * headRx * 0.22;
    const visorY = headY + headRy * 0.02;
    const visorW = headRx * 1.22;
    const visorH = headRy * 0.44;
    fillStrokePoly(
      ctx,
      [
        [visorX - visorW * 0.5, visorY - visorH * 0.45],
        [visorX + visorW * 0.5, visorY - visorH * 0.55],
        [visorX + visorW * 0.42, visorY + visorH * 0.48],
        [visorX - visorW * 0.42, visorY + visorH * 0.52],
      ],
      PALETTE.c02CrimsonBright,
      PALETTE.unitOutline,
      lineW * 0.85,
    );
    ctx.beginPath();
    ctx.moveTo(visorX - visorW * 0.3, visorY - visorH * 0.15);
    ctx.lineTo(visorX + visorW * 0.28, visorY - visorH * 0.22);
    ctx.strokeStyle = PALETTE.c02VisorGlow;
    ctx.lineWidth = Math.max(1, s * 0.036);
    ctx.lineCap = 'round';
    ctx.stroke();
    drawCircle(ctx, visorX + facing * s * 0.035, visorY + s * 0.008, Math.max(0.85, s * 0.022), PALETTE.unitEye, null, 0);
    return;
  }

  drawCelEllipse(ctx, headX, headY, headRx, headRy, 0, PALETTE.c02SkinBase, PALETTE.c02SkinShade, null, lineW);

  if (archetype === 'scavenger') {
    fillStrokePoly(
      ctx,
      [
        [headX - facing * headRx * 0.78, headY - headRy * 0.15],
        [headX - facing * headRx * 1.28, headY + headRy * 0.12],
        [headX - facing * headRx * 1.02, headY + headRy * 0.42],
        [headX - facing * headRx * 0.65, headY + headRy * 0.12],
      ],
      PALETTE.c02RustBase,
      PALETTE.unitOutline,
      lineW * 0.85,
    );
    ctx.beginPath();
    ctx.ellipse(headX, headY - headRy * 0.24, headRx * 1.05, headRy * 0.84, 0, Math.PI, TAU);
    ctx.closePath();
    ctx.fillStyle = PALETTE.c02RustBase;
    ctx.fill();
    ctx.strokeStyle = PALETTE.unitOutline;
    ctx.lineWidth = lineW;
    ctx.stroke();

    drawCircle(ctx, eyeBaseX - eyeGap * 0.8, headY - headRy * 0.42, s * 0.052, PALETTE.c02IronBase, PALETTE.unitOutline, lineW * 0.7);
    drawCircle(ctx, eyeBaseX + eyeGap * 0.8, headY - headRy * 0.42, s * 0.052, PALETTE.c02IronBase, PALETTE.unitOutline, lineW * 0.7);
    drawCircle(ctx, eyeBaseX - eyeGap * 0.8, headY - headRy * 0.42, s * 0.025, PALETTE.c02AmberBright, null, 0);
    drawCircle(ctx, eyeBaseX + eyeGap * 0.8, headY - headRy * 0.42, s * 0.025, PALETTE.c02AmberBright, null, 0);
    drawCircle(ctx, eyeBaseX - eyeGap, eyeY, eyeR, PALETTE.unitEye, null, 0);
    drawCircle(ctx, eyeBaseX + eyeGap, eyeY, eyeR, PALETTE.unitEye, null, 0);
    return;
  }

  if (archetype === 'rifleman') {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(headX, headY, headRx, headRy, 0, 0, TAU);
    ctx.clip();
    fillStrokePoly(
      ctx,
      [
        [headX - headRx * 1.05, headY + headRy * 0.16],
        [headX + headRx * 1.05, headY + headRy * 0.16],
        [headX + headRx * 1.05, headY + headRy * 1.05],
        [headX - headRx * 1.05, headY + headRy * 1.05],
      ],
      PALETTE.c02CrimsonBase,
      PALETTE.unitOutline,
      lineW * 0.8,
    );
    ctx.restore();

    drawCircle(ctx, eyeBaseX - eyeGap, eyeY - s * 0.01, eyeR, PALETTE.unitEye, null, 0);
    drawCircle(ctx, eyeBaseX + eyeGap, eyeY - s * 0.01, eyeR, PALETTE.unitEye, null, 0);

    ctx.beginPath();
    ctx.ellipse(headX, headY - headRy * 0.22, headRx * 1.09, headRy * 0.9, 0, Math.PI, TAU);
    ctx.closePath();
    ctx.fillStyle = PALETTE.c02IronBase;
    ctx.fill();
    ctx.strokeStyle = PALETTE.unitOutline;
    ctx.lineWidth = lineW;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(headX - headRx * 0.92, headY - headRy * 0.34);
    ctx.lineTo(headX + headRx * 0.92, headY - headRy * 0.34);
    ctx.strokeStyle = PALETTE.c02CrimsonShade;
    ctx.lineWidth = Math.max(1, s * 0.042);
    ctx.stroke();

    fillStrokePoly(
      ctx,
      [
        [headX - headRx * 1.1, headY - headRy * 0.22],
        [headX + facing * headRx * 1.22, headY - headRy * 0.15],
        [headX + headRx * 1.06, headY - headRy * 0.06],
        [headX - headRx * 1.06, headY - headRy * 0.06],
      ],
      PALETTE.c02IronShade,
      PALETTE.unitOutline,
      lineW * 0.8,
    );
    return;
  }

  // support / commander head
  ctx.beginPath();
  ctx.ellipse(headX, headY - headRy * 0.16, headRx * 1.06, headRy * 0.92, 0, Math.PI, TAU);
  ctx.closePath();
  ctx.fillStyle = commander ? PALETTE.raiderBeret : PALETTE.c02CharcoalBase;
  ctx.fill();
  ctx.strokeStyle = PALETTE.unitOutline;
  ctx.lineWidth = lineW;
  ctx.stroke();

  if (commander) {
    // Officer crimson beret badge + tilted crown
    ctx.beginPath();
    ctx.ellipse(headX - facing * headRx * 0.14, headY - headRy * 0.72, headRx * 0.96, headRy * 0.42, 0, 0, TAU);
    ctx.fillStyle = PALETTE.raiderCommanderCoat;
    ctx.fill();
    ctx.strokeStyle = PALETTE.unitOutline;
    ctx.lineWidth = lineW * 0.9;
    ctx.stroke();
    drawCircle(ctx, headX + facing * headRx * 0.35, headY - headRy * 0.68, Math.max(1.1, s * 0.032), PALETTE.enemyHpRim, null, 0);
  }

  ctx.beginPath();
  ctx.moveTo(headX - headRx, eyeY);
  ctx.lineTo(headX + headRx, eyeY);
  ctx.strokeStyle = PALETTE.unitOutline;
  ctx.lineWidth = Math.max(1.4, s * 0.06);
  ctx.stroke();

  const mainLensX = eyeBaseX + facing * eyeGap * 0.65;
  const subLensX = eyeBaseX - facing * eyeGap * 0.95;
  drawCircle(ctx, subLensX, eyeY, s * 0.056, PALETTE.c02IronBase, PALETTE.unitOutline, lineW * 0.8);
  drawCircle(ctx, subLensX, eyeY, s * 0.03, PALETTE.c02CrimsonBright, null, 0);
  drawCircle(ctx, mainLensX, eyeY, s * 0.072, PALETTE.c02IronHi, PALETTE.unitOutline, lineW * 0.85);
  drawCircle(ctx, mainLensX, eyeY, s * 0.044, PALETTE.c02AmberBright, null, 0);
  drawCircle(ctx, mainLensX, eyeY, Math.max(0.85, s * 0.018), PALETTE.unitEye, null, 0);
}

function drawWeapon(
  ctx: CanvasRenderingContext2D,
  archetype: Archetype,
  commander: boolean,
  hx: number,
  hy: number,
  s: number,
  facing: 1 | -1,
  lineW: number,
): void {
  const cosA = facing;
  const sinA = 0;
  const flipY = facing < 0 ? -1 : 1;

  const rect = (
    x0: number,
    y0: number,
    w: number,
    h: number,
    fill: string,
    stroke: string | null = PALETTE.unitOutline,
    lw = lineW * 0.85,
  ): void => {
    const ry0 = flipY < 0 ? -(y0 + h) : y0;
    drawOrientedRect(ctx, hx, hy, x0, ry0, w, h, cosA, sinA, fill, stroke, lw);
  };

  if (archetype === 'scavenger') {
    rect(-s * 0.03, s * 0.01, s * 0.07, s * 0.1, PALETTE.c02RustBase);
    rect(-s * 0.02, -s * 0.05, s * 0.24, s * 0.075, PALETTE.c02IronBase);
    rect(s * 0.16, -s * 0.04, s * 0.08, s * 0.045, PALETTE.c02IronShade);
  } else if (archetype === 'rifleman') {
    rect(-s * 0.16, -s * 0.035, s * 0.14, s * 0.08, PALETTE.c02RustBase);
    rect(-s * 0.03, -s * 0.055, s * 0.26, s * 0.085, PALETTE.c02CharcoalBase);
    rect(s * 0.06, s * 0.025, s * 0.06, s * 0.09, PALETTE.c02IronShade);
    rect(s * 0.22, -s * 0.04, s * 0.17, s * 0.048, PALETTE.c02IronBase);
  } else if (archetype === 'rusher') {
    rect(-s * 0.11, -s * 0.03, s * 0.1, s * 0.085, PALETTE.c02CharcoalShade);
    rect(-s * 0.02, -s * 0.06, s * 0.26, s * 0.095, PALETTE.c02IronBase);
    rect(s * 0.08, s * 0.02, s * 0.14, s * 0.055, PALETTE.c02CrimsonBase);
    rect(s * 0.22, -s * 0.05, s * 0.12, s * 0.065, PALETTE.c02CharcoalBase);
  } else if (commander) {
    // Commander drum launcher / heavy tactical carbine
    rect(-s * 0.14, -s * 0.035, s * 0.13, s * 0.085, PALETTE.c02RustBase);
    rect(-s * 0.02, -s * 0.065, s * 0.22, s * 0.105, PALETTE.c02IronBase);
    const drum = orientPt(hx, hy, s * 0.1, s * 0.035 * flipY, cosA, sinA);
    drawCircle(ctx, drum[0], drum[1], s * 0.072, PALETTE.c02CharcoalBase, PALETTE.unitOutline, lineW * 0.85);
    rect(s * 0.18, -s * 0.062, s * 0.19, s * 0.095, PALETTE.c02CharcoalBase);
    rect(s * 0.28, -s * 0.062, s * 0.05, s * 0.095, PALETTE.c02CrimsonBright, null, 0);
  } else {
    // Support sniper long rifle
    rect(-s * 0.16, -s * 0.032, s * 0.15, s * 0.075, PALETTE.c02RustBase);
    rect(-s * 0.02, -s * 0.05, s * 0.24, s * 0.078, PALETTE.c02CharcoalBase);
    rect(s * 0.03, -s * 0.11, s * 0.17, s * 0.05, PALETTE.c02IronHi);
    rect(s * 0.21, -s * 0.038, s * 0.27, s * 0.044, PALETTE.c02IronBase);
    rect(s * 0.45, -s * 0.048, s * 0.055, s * 0.064, PALETTE.c02CharcoalShade);
  }

  // Front hand gripping weapon
  drawCircle(ctx, hx + facing * s * 0.04, hy, s * 0.045, PALETTE.c02CharcoalShade, PALETTE.unitOutline, lineW * 0.8);
}

/** C-02a Commander Overlay: dashed foot command aura + transmitter antenna + blinking beacon LED. */
function drawCommanderOverlay(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  s: number,
  facing: 1 | -1,
  timeMs: number,
  lineW: number,
): void {
  const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.0065);
  const beaconOn = cycle(timeMs, BEACON_PERIOD_MS) < BEACON_ON_MS;

  // 1. Dashed command aura ring under feet (kept strictly inside unitBox y <= cy + 0.7s)
  const footY = cy + s * 0.3;
  const auraRx = s * 0.36;
  const auraRy = s * 0.14;
  const dashLen = Math.max(2.2, s * 0.12);
  const gapLen = Math.max(1.8, s * 0.085);

  ctx.save();
  ctx.setLineDash([dashLen, gapLen]);
  ctx.lineDashOffset = -(timeMs * 0.012) * (s / 32);
  ctx.globalAlpha = 0.62 + 0.22 * pulse;
  ctx.beginPath();
  ctx.ellipse(cx, footY, auraRx, auraRy, 0, 0, TAU);
  ctx.strokeStyle = PALETTE.c02CrimsonBright;
  ctx.lineWidth = Math.max(1.1, s * 0.042);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 0.28 + 0.14 * pulse;
  ctx.beginPath();
  ctx.ellipse(cx, footY, auraRx * 0.86, auraRy * 0.86, 0, 0, TAU);
  ctx.strokeStyle = PALETTE.c02AmberBright;
  ctx.lineWidth = Math.max(0.9, s * 0.028);
  ctx.stroke();
  ctx.restore();

  // 2. Tactical transmitter antenna rising from rear pack
  const ax = cx - facing * s * 0.16;
  const ayBase = cy - s * 0.14;
  const ayTip = cy - s * 0.58;

  ctx.beginPath();
  ctx.moveTo(ax, ayBase);
  ctx.lineTo(ax, ayTip);
  ctx.strokeStyle = PALETTE.unitOutline;
  ctx.lineWidth = lineW * 1.4;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(ax, ayBase);
  ctx.lineTo(ax, ayTip);
  ctx.strokeStyle = PALETTE.raiderAntenna;
  ctx.lineWidth = Math.max(0.9, lineW * 0.55);
  ctx.lineCap = 'round';
  ctx.stroke();

  // Antenna crossbar
  const barY = ayTip + s * 0.1;
  ctx.beginPath();
  ctx.moveTo(ax - s * 0.06, barY);
  ctx.lineTo(ax + s * 0.06, barY);
  ctx.strokeStyle = PALETTE.unitOutline;
  ctx.lineWidth = Math.max(1.2, lineW * 0.85);
  ctx.stroke();

  // 3. Blinking crimson/amber beacon LED (paints PALETTE.raiderBeacon when active)
  if (beaconOn) {
    ctx.save();
    ctx.globalAlpha = 0.45 + 0.35 * pulse;
    drawCircle(ctx, ax, ayTip, s * (0.095 + 0.03 * pulse), PALETTE.raiderBeaconGlow, null, 0);
    ctx.restore();
  }
  drawCircle(
    ctx,
    ax,
    ayTip,
    Math.max(1.8, s * 0.055),
    beaconOn ? PALETTE.raiderBeacon : PALETTE.raiderCommanderShade,
    PALETTE.unitOutline,
    lineW * 0.75,
  );
  if (beaconOn) {
    drawCircle(ctx, ax - s * 0.012, ayTip - s * 0.012, Math.max(0.9, s * 0.022), PALETTE.c02AmberCore, null, 0);
  }
}

function drawHpBar(env: DrawEnv, sx: number, sy: number, s: number, look: EnemyLook): void {
  const w = HP_W * s;
  const h = Math.max(2, HP_H * s);
  const x = sx - w * 0.5;
  const y = sy + HP_Y * s;
  env.ctx.fillStyle = PALETTE.enemyHpBack;
  env.ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  env.ctx.fillStyle = PALETTE.enemyHpFill;
  env.ctx.fillRect(x, y, w * clamp(look.hpRatio, 0, 1), h);
  if (look.commander) {
    env.ctx.strokeStyle = PALETTE.enemyHpRim;
    env.ctx.lineWidth = 1;
    env.ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);
  }
}

/** C-02b EMP disruption: crackling dual-cluster cyan lightning arcs around head and weapon regions. */
function drawEmpDisruption(env: DrawEnv, cx: number, cy: number, s: number, timeMs: number, seed: number): void {
  const ctx = env.ctx;
  const frame = Math.floor(timeMs / 75);
  const minX = cx - s * 0.76;
  const maxX = cx + s * 0.76;
  const minY = cy - s * 1.24;
  const maxY = cy + s * 0.66;
  const cxPt = (v: number): number => clamp(v, minX, maxX);
  const cyPt = (v: number): number => clamp(v, minY, maxY);

  const anchors: ReadonlyArray<{ readonly ax: number; readonly ay: number; readonly radius: number; readonly arcs: number }> = [
    { ax: cx, ay: cy - s * 0.3, radius: s * 0.22, arcs: 3 },
    { ax: cx + s * 0.14, ay: cy + s * 0.04, radius: s * 0.2, arcs: 3 },
  ];

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let g = 0; g < anchors.length; g++) {
    const anchor = anchors[g];
    if (anchor === undefined) continue;

    ctx.globalAlpha = 0.42;
    ctx.fillStyle = PALETTE.c02EmGlow;
    ctx.beginPath();
    ctx.arc(anchor.ax, anchor.ay, anchor.radius * 1.1, 0, TAU);
    ctx.fill();

    for (let i = 0; i < anchor.arcs; i++) {
      const hBase = seed + g * 53 + i * 17;
      const a0 = hash01(frame, i, hBase) * TAU;
      const a1 = a0 + 0.85 + hash01(frame, i, hBase + 7) * 1.15;
      const r0 = anchor.radius * (0.45 + hash01(frame, i, hBase + 13) * 0.48);
      const r1 = anchor.radius * (0.72 + hash01(frame, i, hBase + 23) * 0.5);

      const p0x = cxPt(anchor.ax + Math.cos(a0) * r0);
      const p0y = cyPt(anchor.ay + Math.sin(a0) * r0);
      const p3x = cxPt(anchor.ax + Math.cos(a1) * r1);
      const p3y = cyPt(anchor.ay + Math.sin(a1) * r1);

      const midA1 = a0 + (a1 - a0) * 0.35;
      const midA2 = a0 + (a1 - a0) * 0.7;
      const midR1 = (r0 + r1) * 0.5 + (hash01(frame, i, hBase + 31) - 0.5) * s * 0.18;
      const midR2 = (r0 + r1) * 0.5 + (hash01(frame, i, hBase + 41) - 0.5) * s * 0.18;

      const p1x = cxPt(anchor.ax + Math.cos(midA1) * midR1);
      const p1y = cyPt(anchor.ay + Math.sin(midA1) * midR1);
      const p2x = cxPt(anchor.ax + Math.cos(midA2) * midR2);
      const p2y = cyPt(anchor.ay + Math.sin(midA2) * midR2);

      // Outer cyan lightning bolt (uses PALETTE.empSpark)
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = PALETTE.empSpark;
      ctx.lineWidth = Math.max(1.4, s * 0.052);
      ctx.beginPath();
      ctx.moveTo(p0x, p0y);
      ctx.lineTo(p1x, p1y);
      ctx.lineTo(p2x, p2y);
      ctx.lineTo(p3x, p3y);
      ctx.stroke();

      // Inner bright core
      ctx.globalAlpha = 1;
      ctx.strokeStyle = PALETTE.c02EmCore;
      ctx.lineWidth = Math.max(0.85, s * 0.022);
      ctx.beginPath();
      ctx.moveTo(p0x, p0y);
      ctx.lineTo(p1x, p1y);
      ctx.lineTo(p2x, p2y);
      ctx.lineTo(p3x, p3y);
      ctx.stroke();
    }

    const nodeR = Math.max(1.2, s * 0.04 * (0.7 + 0.5 * hash01(frame, g, seed + 131)));
    ctx.globalAlpha = 0.95;
    drawCircle(ctx, anchor.ax, anchor.ay, nodeR, PALETTE.c02EmCore, null, 0);
  }
  ctx.restore();
}

/** Detailed raider (C-02a cel-shaded humanoid + C-02b EMP disruption). */
export function enemy(env: DrawEnv, pos: Vec2, look: EnemyLook): void {
  const p = env.projection.tileToScreen(pos.x, pos.y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const cx = p.sx;
  const cy = p.sy;
  const facing = look.facing;
  const archetype = archetypeOf(look);
  const lineW = outlineWidth(s);
  const seed = seedFromId(look.id);
  const phase = hash01(seed, 1) * TAU;
  const t = env.timeMs * 0.001;
  const footY = cy + s * 0.31;

  let bounceY = 0;
  let breatheY = 0;
  let strideL = 0;
  let strideR = 0;
  let liftL = 0;
  let liftR = 0;

  if (look.moving) {
    const walkSin = Math.sin(t * 9.5 + phase);
    bounceY = Math.abs(walkSin) * s * 0.048;
    strideL = walkSin * s * 0.085;
    strideR = -walkSin * s * 0.085;
    liftL = Math.max(0, walkSin) * s * 0.045;
    liftR = Math.max(0, -walkSin) * s * 0.045;
    drawFootDust(ctx, cx, footY, s, facing, env.timeMs, seed);
  } else {
    breatheY = Math.sin(t * 2.6 + phase) * s * 0.018;
  }

  const rusherLean = archetype === 'rusher' ? facing * s * 0.055 : 0;
  const bodyRx = s * 0.205;
  const bodyRy = s * 0.185;
  const bodyX = cx + rusherLean * 0.65;
  const bodyY = cy + s * 0.09 - bounceY - breatheY;
  const headX = bodyX + rusherLean * 0.65;
  const headY = bodyY - bodyRy * 0.9 - s * 0.115;

  // Rear backpack for support & commander
  if (archetype === 'support') {
    drawSupportBackpack(ctx, bodyX, bodyY, s, facing, lineW);
  }

  // Cel-shaded boots
  const bootRx = s * 0.072;
  const bootRy = s * 0.048;
  const stanceW = s * (archetype === 'rusher' ? 0.12 : 0.095);
  drawCelEllipse(ctx, cx - stanceW + strideL, footY - liftL, bootRx, bootRy, 0, PALETTE.c02CharcoalBase, PALETTE.c02CharcoalShade, null, lineW * 0.95);
  drawCelEllipse(ctx, cx + stanceW + strideR, footY - liftR, bootRx, bootRy, 0, PALETTE.c02CharcoalBase, PALETTE.c02CharcoalShade, null, lineW * 0.95);

  // Body, head, weapon
  drawTorso(ctx, archetype, look.commander, bodyX, bodyY, bodyRx, bodyRy, s, facing, lineW);
  drawHead(ctx, archetype, look.commander, headX, headY, s, facing, lineW);
  const handX = bodyX + facing * bodyRx * 0.56;
  const handY = bodyY + s * 0.015;
  drawWeapon(ctx, archetype, look.commander, handX, handY, s, facing, lineW);

  if (look.commander) {
    drawCommanderOverlay(ctx, cx, cy, s, facing, env.timeMs, lineW);
  }
  drawHpBar(env, cx, cy, s, look);
  if (look.disrupted) {
    drawEmpDisruption(env, cx, cy, s, env.timeMs, seed);
  }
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

/** Simplified raider: one body circle (commander darker, gold-rimmed) + HP bar. */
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
  env.ctx.fillRect(p.sx - r, p.sy - r - 4, w * clamp(look.hpRatio, 0, 1), 3);
}
