/**
 * Colonist, colonist shadow, selection ring and path drawers (ARCH-16). Continuous tile positions are
 * converted only through `env.projection.tileToScreen`.
 *
 * PR-2.5B-2 (B-05 v3.4) composite colonist: 5 body types x outfits x hair / hats + accessories / traits. The figure is
 * built back to front (legs, sleeves + hands, torso, outfit, head, headgear, eyes, accessory, trait, life marks) and
 * every x offset is mirrored by the sign of `look.facing` about p.sx — never by a canvas transform. Units are the only
 * outlined art: every PALETTE.unitOutline stroke uses the clamped 1.5~2 px width.
 *
 * PR-2.5B-2 phase 2 (B2) adds liveliness: the job tool at the facing hand, foot dust while moving on soil, cold / hot
 * effects and the mood emote above the head. Every new shape goes through the same facing helpers, so a `facing: -1`
 * figure is the exact mirror of a `facing: 1` one; animation uses `env.timeMs` only.
 */

import { VIEW_CONFIG } from '../../data/viewConfig';
import type { Vec2 } from '../../sim/world/types';
import { BODY_TYPES, HAT_HEADGEAR_IDS } from '../types';
import type { BodyTypeSpec, ColonistAppearance, ColonistLook, DrawEnv } from '../types';
import { PALETTE, RESOURCE_COLOURS } from './palette';

const TAU = Math.PI * 2;
const SPIN_PERIOD_MS = 900;

/** Unit outline width as a ratio of s (clamped to [art.unitOutlineMinPx, art.unitOutlineMaxPx] at stroke time). */
const OUTLINE_RATIO = 0.05;

/** Haul marker square side (a fraction of s). */
const HAUL_MARKER_RATIO = 0.22;
/** Gap between the haul marker's bottom edge and the top of the head (a fraction of s). */
const HAUL_MARKER_GAP = 0.06;

// ---------------------------------------------------------------------------
// PR-2.5B-2 phase 2 (B2) liveliness: pure drawing ratios and animation periods. Tile-px thresholds live in
// VIEW_CONFIG.art (toolMinTilePx, footDustMinTilePx).
// ---------------------------------------------------------------------------

/** Cold shiver: the head parts alternate left / right every SHIVER_STEP_MS by SHIVER_RATIO * s. */
const SHIVER_STEP_MS = 80;
const SHIVER_RATIO = 0.02;

/** Foot dust: a 600 ms puff cycle visible for 80% of it (>= 50% of the period). */
const DUST_PERIOD_MS = 600;
const DUST_VISIBLE_RATIO = 0.8;

/** Cold breath: a 1200 ms cycle visible for 60% of it. */
const BREATH_PERIOD_MS = 1200;
const BREATH_VISIBLE_RATIO = 0.6;

/** Hot sweat: a 1000 ms cycle visible for 75% of it, the drops flowing down the forehead. */
const SWEAT_PERIOD_MS = 1000;
const SWEAT_VISIBLE_RATIO = 0.75;

/** Mood emote backing bubble radius (a fraction of s), beside / above the head. */
const EMOTE_BUBBLE_RATIO = 0.15;

/** Non-negative `timeMs` modulo a period (the animation clock only). */
function cycle(timeMs: number, period: number): number {
  return ((timeMs % period) + period) % period;
}

/** Drawer frame: screen position / scale plus the facing mirroring sign. */
interface Pt {
  readonly ctx: CanvasRenderingContext2D;
  readonly sx: number;
  readonly sy: number;
  readonly s: number;
  readonly f: 1 | -1;
}

/** A mirrored x offset: dx px to the facing side of p.sx. */
function X(pt: Pt, dx: number): number {
  return pt.sx + pt.f * dx;
}

/** A y offset from p.sy (never mirrored). */
function Y(pt: Pt, dy: number): number {
  return pt.sy + dy;
}

/** Adds a mirrored rectangle (positive width) to the current path. */
function rectM(pt: Pt, dx: number, dy: number, w: number, h: number): void {
  const x = pt.f === 1 ? pt.sx + dx : pt.sx - dx - w;
  pt.ctx.rect(x, pt.sy + dy, w, h);
}

/** Adds a mirrored arc to the current path (full circles need no mirroring). */
function arcM(pt: Pt, dx: number, dy: number, r: number, a0: number, a1: number, ccw = false): void {
  const cx = X(pt, dx);
  const cy = Y(pt, dy);
  if (pt.f === -1) pt.ctx.arc(cx, cy, r, Math.PI - a1, Math.PI - a0, ccw);
  else pt.ctx.arc(cx, cy, r, a0, a1, ccw);
}

/** Adds a mirrored ellipse to the current path. */
function ellipseM(pt: Pt, dx: number, dy: number, rx: number, ry: number, rot: number): void {
  pt.ctx.ellipse(X(pt, dx), Y(pt, dy), rx, ry, pt.f * rot, 0, TAU);
}

function fillRectAt(pt: Pt, dx: number, dy: number, w: number, h: number, colour: string): void {
  pt.ctx.fillStyle = colour;
  pt.ctx.beginPath();
  rectM(pt, dx, dy, w, h);
  pt.ctx.fill();
}

function fillArc(pt: Pt, dx: number, dy: number, r: number, a0: number, a1: number, colour: string): void {
  pt.ctx.fillStyle = colour;
  pt.ctx.beginPath();
  arcM(pt, dx, dy, r, a0, a1);
  pt.ctx.closePath();
  pt.ctx.fill();
}

function fillEllipse(pt: Pt, dx: number, dy: number, rx: number, ry: number, rot: number, colour: string): void {
  pt.ctx.fillStyle = colour;
  pt.ctx.beginPath();
  ellipseM(pt, dx, dy, rx, ry, rot);
  pt.ctx.fill();
}

/** Sets the unit outline style / clamped width and strokes the current path. */
function strokeOutline(pt: Pt): void {
  const art = VIEW_CONFIG.art;
  pt.ctx.strokeStyle = PALETTE.unitOutline;
  pt.ctx.lineWidth = Math.min(Math.max(pt.s * OUTLINE_RATIO, art.unitOutlineMinPx), art.unitOutlineMaxPx);
  pt.ctx.stroke();
}

function torsoColour(life: ColonistLook['life'], a: ColonistAppearance): string {
  if (life === 'dead') return PALETTE.dead;
  if (life === 'incapacitated') return PALETTE.incapacitated;
  return a.shirtColour;
}

// ---------------------------------------------------------------------------
// Layers, back to front
// ---------------------------------------------------------------------------

function drawLegs(pt: Pt, body: BodyTypeSpec, a: ColonistAppearance): void {
  const s = pt.s;
  const legW = body.legW * s;
  const legH = body.legH * s;
  const gap = body.legGap * s;
  const y = (body.bodyTop + body.bodyH) * s;
  const leftDx = -(gap / 2 + legW);
  const rightDx = gap / 2;
  const shadeW = legW * 0.35;

  pt.ctx.fillStyle = a.pantsColour;
  pt.ctx.beginPath();
  rectM(pt, leftDx, y, legW, legH);
  rectM(pt, rightDx, y, legW, legH);
  pt.ctx.fill();

  pt.ctx.fillStyle = a.pantsShade;
  pt.ctx.beginPath();
  rectM(pt, leftDx + legW - shadeW, y, shadeW, legH);
  rectM(pt, rightDx + legW - shadeW, y, shadeW, legH);
  pt.ctx.fill();

  pt.ctx.beginPath();
  rectM(pt, leftDx, y, legW, legH);
  rectM(pt, rightDx, y, legW, legH);
  strokeOutline(pt);
}

function drawArms(pt: Pt, body: BodyTypeSpec, a: ColonistAppearance, colour: string, active: boolean): void {
  const s = pt.s;
  const armW = body.armW * s;
  const armH = body.armH * s;
  const y = body.bodyTop * s;
  const leftDx = -(body.bodyW * s) / 2 - armW;
  const rightDx = (body.bodyW * s) / 2;
  const shadeW = armW * 0.35;

  pt.ctx.fillStyle = colour;
  pt.ctx.beginPath();
  rectM(pt, leftDx, y, armW, armH);
  rectM(pt, rightDx, y, armW, armH);
  pt.ctx.fill();

  if (active) {
    pt.ctx.fillStyle = a.shirtShade;
    pt.ctx.beginPath();
    rectM(pt, leftDx + armW - shadeW, y, shadeW, armH);
    rectM(pt, rightDx + armW - shadeW, y, shadeW, armH);
    pt.ctx.fill();
  }

  pt.ctx.beginPath();
  rectM(pt, leftDx, y, armW, armH);
  rectM(pt, rightDx, y, armW, armH);
  strokeOutline(pt);

  // Hands: a small skin disc at the sleeve end (never the head radius).
  const r = armW * 0.45;
  const handY = y + armH;
  for (const dx of [leftDx + armW / 2, rightDx + armW / 2]) {
    fillArc(pt, dx, handY, r, 0, TAU, a.skinColour);
    pt.ctx.beginPath();
    arcM(pt, dx, handY, r, 0, TAU);
    strokeOutline(pt);
  }
}

function drawTorso(pt: Pt, body: BodyTypeSpec, a: ColonistAppearance, life: ColonistLook['life']): void {
  const s = pt.s;
  const w = body.bodyW * s;
  const h = body.bodyH * s;
  const dx = -w / 2;
  const dy = body.bodyTop * s;

  pt.ctx.fillStyle = torsoColour(life, a);
  pt.ctx.beginPath();
  rectM(pt, dx, dy, w, h);
  pt.ctx.fill();

  if (life === 'active') {
    const shadeW = w * 0.3;
    pt.ctx.fillStyle = a.shirtShade;
    pt.ctx.beginPath();
    rectM(pt, dx + w - shadeW, dy, shadeW, h);
    pt.ctx.fill();
  }

  pt.ctx.beginPath();
  rectM(pt, dx, dy, w, h);
  strokeOutline(pt);
}

function drawOutfit(pt: Pt, body: BodyTypeSpec, a: ColonistAppearance): void {
  const s = pt.s;
  const w = body.bodyW * s;
  const h = body.bodyH * s;
  const y0 = body.bodyTop * s;

  switch (a.outfit) {
    case 'overalls': {
      fillRectAt(pt, -w * 0.35, y0 + h / 3, w * 0.7, (h * 2) / 3, a.pantsColour);
      fillRectAt(pt, -w * 0.22, y0, w * 0.1, h / 3, a.pantsShade);
      fillRectAt(pt, w * 0.12, y0, w * 0.1, h / 3, a.pantsShade);
      fillRectAt(pt, -w * 0.22, y0 + h * 0.4, w * 0.05, h * 0.05, a.pantsShade);
      fillRectAt(pt, w * 0.17, y0 + h * 0.4, w * 0.05, h * 0.05, a.pantsShade);
      break;
    }
    case 'vest': {
      fillRectAt(pt, -w / 2, y0 + h * 0.05, w * 0.38, h * 0.9, a.shirtShade);
      fillRectAt(pt, w * 0.12, y0 + h * 0.05, w * 0.38, h * 0.9, a.shirtShade);
      break;
    }
    case 'workshirt': {
      fillRectAt(pt, -w * 0.34, y0 + h * 0.3, w * 0.2, h * 0.2, a.shirtShade);
      fillRectAt(pt, w * 0.14, y0 + h * 0.3, w * 0.2, h * 0.2, a.shirtShade);
      for (const t of [0.42, 0.58, 0.74]) {
        fillArc(pt, 0, y0 + h * t, w * 0.03, 0, TAU, a.shirtShade);
      }
      break;
    }
    case 'crewneck':
      fillArc(pt, 0, y0 + h * 0.02, w * 0.24, 0, Math.PI, a.shirtShade);
      break;
    case 'henley': {
      fillRectAt(pt, -w * 0.06, y0 + h * 0.08, w * 0.12, h * 0.3, a.shirtShade);
      fillArc(pt, 0, y0 + h * 0.16, w * 0.03, 0, TAU, a.shirtShade);
      fillArc(pt, 0, y0 + h * 0.28, w * 0.03, 0, TAU, a.shirtShade);
      break;
    }
    case 'pocket':
      fillRectAt(pt, w * 0.16, y0 + h * 0.32, w * 0.22, h * 0.22, a.shirtShade);
      break;
    case 'cardigan': {
      fillRectAt(pt, -w / 2, y0 + h * 0.05, w * 0.36, h * 0.9, a.shirtShade);
      fillRectAt(pt, w * 0.14, y0 + h * 0.05, w * 0.36, h * 0.9, a.shirtShade);
      for (const t of [0.3, 0.5, 0.7]) {
        fillArc(pt, w * 0.1, y0 + h * t, w * 0.03, 0, TAU, PALETTE.unitPatch);
      }
      break;
    }
    case 'collar': {
      pt.ctx.fillStyle = a.shirtShade;
      pt.ctx.beginPath();
      pt.ctx.moveTo(X(pt, 0), Y(pt, y0 + h * 0.05));
      pt.ctx.lineTo(X(pt, -w * 0.3), Y(pt, y0 + h * 0.05));
      pt.ctx.lineTo(X(pt, -w * 0.08), Y(pt, y0 + h * 0.34));
      pt.ctx.closePath();
      pt.ctx.moveTo(X(pt, 0), Y(pt, y0 + h * 0.05));
      pt.ctx.lineTo(X(pt, w * 0.3), Y(pt, y0 + h * 0.05));
      pt.ctx.lineTo(X(pt, w * 0.08), Y(pt, y0 + h * 0.34));
      pt.ctx.closePath();
      pt.ctx.fill();
      break;
    }
    case 'apron':
      fillRectAt(pt, -w * 0.3, y0 + h * 0.42, w * 0.6, h * 0.58, PALETTE.unitLeather);
      fillRectAt(pt, -w * 0.035, y0, w * 0.07, h * 0.44, PALETTE.unitLeather);
      break;
  }
}

function drawHead(pt: Pt, body: BodyTypeSpec, a: ColonistAppearance, headDx: number): void {
  const s = pt.s;
  const R = body.headR * s;
  const cy = body.headY * s;

  fillArc(pt, headDx, cy, R, 0, TAU, a.skinColour);

  // Softer jaw tone: a smaller ellipse, never the head radius itself.
  fillEllipse(pt, headDx, cy + R * 0.45, R * 0.52, R * 0.24, 0, a.skinShade);

  pt.ctx.beginPath();
  arcM(pt, headDx, cy, R, 0, TAU);
  strokeOutline(pt);
}

function eyesClosed(look: ColonistLook, env: DrawEnv, a: ColonistAppearance): boolean {
  if (look.life !== 'active') return true;
  const period = a.blinkPeriodMs;
  const x = env.timeMs + a.blinkOffsetMs;
  const mod = ((x % period) + period) % period;
  return mod < VIEW_CONFIG.art.blinkDurationMs;
}

function drawEyes(pt: Pt, body: BodyTypeSpec, a: ColonistAppearance, look: ColonistLook, env: DrawEnv, headDx: number): void {
  const s = pt.s;
  const R = body.headR * s;
  const eyeY = body.headY * s + R * 0.05;
  const offsets = [-R * 0.2, R * 0.45];

  if (eyesClosed(look, env, a)) {
    const half = R * 0.16;
    pt.ctx.strokeStyle = PALETTE.unitEye;
    pt.ctx.lineWidth = R * 0.09;
    pt.ctx.beginPath();
    for (const dx of offsets) {
      const x = X(pt, headDx + dx);
      pt.ctx.moveTo(x - half, Y(pt, eyeY));
      pt.ctx.lineTo(x + half, Y(pt, eyeY));
    }
    pt.ctx.stroke();
    return;
  }

  const r = R * 0.11;
  for (const dx of offsets) {
    pt.ctx.fillStyle = PALETTE.unitEye;
    pt.ctx.beginPath();
    arcM(pt, headDx + dx, eyeY, r, 0, TAU);
    pt.ctx.fill();
  }
}

function drawHeadgear(pt: Pt, body: BodyTypeSpec, a: ColonistAppearance, headDx: number): void {
  const s = pt.s;
  const R = body.headR * s;
  const cy = body.headY * s;
  const isHat = HAT_HEADGEAR_IDS.includes(a.headgear);
  const base = isHat ? a.hatColour : a.hairColour;
  const shade = isHat ? a.hatShade : a.hairShade;
  const ctx = pt.ctx;

  switch (a.headgear) {
    case 'beanie': {
      fillArc(pt, headDx, cy, R * 1.03, Math.PI, TAU, base);
      fillRectAt(pt, headDx - R, cy - R * 0.44, R * 2, R * 0.3, shade);
      fillArc(pt, headDx, cy - R * 1.03, R * 0.15, 0, TAU, shade);
      ctx.beginPath();
      arcM(pt, headDx, cy, R * 1.03, Math.PI, TAU);
      ctx.closePath();
      strokeOutline(pt);
      break;
    }
    case 'cap': {
      fillArc(pt, headDx, cy, R, Math.PI, TAU, base);
      fillRectAt(pt, headDx + R * 0.5, cy - R * 0.32, R * 0.95, R * 0.22, shade);
      ctx.beginPath();
      arcM(pt, headDx, cy, R, Math.PI, TAU);
      ctx.closePath();
      strokeOutline(pt);
      ctx.beginPath();
      rectM(pt, headDx + R * 0.5, cy - R * 0.32, R * 0.95, R * 0.22);
      strokeOutline(pt);
      break;
    }
    case 'bandana': {
      fillRectAt(pt, headDx - R * 1.02, cy - R * 0.55, R * 2.04, R * 0.34, base);
      fillArc(pt, headDx - R, cy - R * 0.38, R * 0.14, 0, TAU, shade);
      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.moveTo(X(pt, headDx - R * 1.05), Y(pt, cy - R * 0.42));
      ctx.lineTo(X(pt, headDx - R * 1.45), Y(pt, cy + R * 0.1));
      ctx.lineTo(X(pt, headDx - R * 0.95), Y(pt, cy + R * 0.05));
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      rectM(pt, headDx - R * 1.02, cy - R * 0.55, R * 2.04, R * 0.34);
      strokeOutline(pt);
      break;
    }
    case 'goggles': {
      fillRectAt(pt, headDx - R * 1.02, cy - R * 0.66, R * 2.04, R * 0.26, base);
      for (const d of [-0.42, 0.42]) {
        fillArc(pt, headDx + R * d, cy - R * 0.38, R * 0.24, 0, TAU, PALETTE.unitLens);
        ctx.beginPath();
        arcM(pt, headDx + R * d, cy - R * 0.38, R * 0.24, 0, TAU);
        strokeOutline(pt);
      }
      ctx.beginPath();
      rectM(pt, headDx - R * 1.02, cy - R * 0.66, R * 2.04, R * 0.26);
      strokeOutline(pt);
      break;
    }
    case 'hardhat': {
      fillArc(pt, headDx, cy, R * 1.06, Math.PI, TAU, base);
      fillRectAt(pt, headDx - R * 1.25, cy - R * 0.3, R * 2.5, R * 0.2, shade);
      fillRectAt(pt, headDx - R * 0.09, cy - R * 1.05, R * 0.18, R * 0.95, shade);
      ctx.beginPath();
      arcM(pt, headDx, cy, R * 1.06, Math.PI, TAU);
      ctx.closePath();
      strokeOutline(pt);
      ctx.beginPath();
      rectM(pt, headDx - R * 1.25, cy - R * 0.3, R * 2.5, R * 0.2);
      strokeOutline(pt);
      break;
    }
    case 'buzz': {
      fillArc(pt, headDx, cy, R * 1.03, Math.PI, TAU, base);
      fillArc(pt, headDx, cy, R * 0.78, Math.PI, TAU, a.skinColour);
      break;
    }
    case 'short': {
      fillArc(pt, headDx, cy, R * 1.04, Math.PI, TAU, base);
      fillRectAt(pt, headDx + R * 0.12, cy - R * 0.78, R * 0.6, R * 0.42, shade);
      break;
    }
    case 'ponytail': {
      fillArc(pt, headDx, cy, R * 1.04, Math.PI, TAU, base);
      fillEllipse(pt, headDx - R * 1.05, cy + R * 0.15, R * 0.22, R * 0.5, 0.3, base);
      fillRectAt(pt, headDx - R * 0.95, cy - R * 0.1, R * 0.18, R * 0.18, shade);
      break;
    }
    case 'headset': {
      fillArc(pt, headDx, cy, R * 1.03, Math.PI, TAU, base);
      ctx.beginPath();
      arcM(pt, headDx, cy, R * 1.08, Math.PI, TAU);
      strokeOutline(pt);
      for (const d of [-0.98, 0.98]) {
        fillArc(pt, headDx + R * d, cy + R * 0.12, R * 0.2, 0, TAU, PALETTE.unitOutline);
      }
      break;
    }
    case 'bob': {
      fillArc(pt, headDx, cy, R * 1.04, Math.PI, TAU, base);
      fillRectAt(pt, headDx - R * 1.04, cy - R * 0.15, R * 0.36, R * 1.05, base);
      fillRectAt(pt, headDx + R * 0.68, cy - R * 0.15, R * 0.36, R * 1.05, base);
      fillRectAt(pt, headDx - R * 0.75, cy, R * 0.08, R * 0.8, shade);
      fillRectAt(pt, headDx + R * 0.67, cy, R * 0.08, R * 0.8, shade);
      break;
    }
    case 'bun': {
      fillArc(pt, headDx, cy, R * 1.04, Math.PI, TAU, base);
      fillArc(pt, headDx, cy - R * 1.12, R * 0.3, 0, TAU, base);
      break;
    }
    case 'glasses': {
      fillArc(pt, headDx, cy, R * 1.04, Math.PI, TAU, base);
      const lensY = cy + R * 0.05;
      for (const d of [-0.2, 0.45]) {
        fillArc(pt, headDx + R * d, lensY, R * 0.24, 0, TAU, PALETTE.unitLens);
        ctx.beginPath();
        arcM(pt, headDx + R * d, lensY, R * 0.24, 0, TAU);
        strokeOutline(pt);
      }
      ctx.beginPath();
      ctx.moveTo(X(pt, headDx + R * 0.04), Y(pt, lensY));
      ctx.lineTo(X(pt, headDx + R * 0.21), Y(pt, lensY));
      strokeOutline(pt);
      break;
    }
  }
}

function drawAccessory(pt: Pt, body: BodyTypeSpec, a: ColonistAppearance): void {
  const s = pt.s;
  const w = body.bodyW * s;
  const h = body.bodyH * s;
  const y0 = body.bodyTop * s;

  switch (a.accessory) {
    case 'toolbelt': {
      const beltH = h * 0.14;
      const beltY = y0 + h * 0.8;
      fillRectAt(pt, -w / 2, beltY, w, beltH, PALETTE.unitLeather);
      fillRectAt(pt, -w * 0.09, beltY, w * 0.18, beltH, PALETTE.unitPatch);
      break;
    }
    case 'sling':
      pt.ctx.strokeStyle = PALETTE.unitLeather;
      pt.ctx.lineWidth = s * 0.055;
      pt.ctx.beginPath();
      pt.ctx.moveTo(X(pt, -w * 0.45), Y(pt, y0 + h * 0.08));
      pt.ctx.lineTo(X(pt, w * 0.42), Y(pt, y0 + h * 0.92));
      pt.ctx.stroke();
      break;
    case 'patch': {
      const armW = body.armW * s;
      fillRectAt(pt, w / 2 + armW * 0.18, y0 + body.armH * s * 0.2, armW * 0.5, armW * 0.5, PALETTE.unitPatch);
      break;
    }
    case null:
      break;
  }
}

function drawTrait(pt: Pt, body: BodyTypeSpec, a: ColonistAppearance, headDx: number): void {
  const s = pt.s;
  const R = body.headR * s;
  const cy = body.headY * s;

  switch (a.trait) {
    case 'beard':
      fillArc(pt, headDx, cy + R * 0.2, R * 0.78, 0, Math.PI, a.hairColour);
      break;
    case 'bandaid':
      fillRectAt(pt, headDx + R * 0.3, cy + R * 0.28, R * 0.32, R * 0.14, PALETTE.unitBandaid);
      break;
    case 'scarf':
      fillRectAt(pt, headDx - R * 0.9, cy + R * 0.9, R * 1.8, R * 0.34, a.hatColour);
      break;
    case 'freckles': {
      const r = R * 0.06;
      const spots: ReadonlyArray<readonly [number, number]> = [
        [-0.45, 0.3],
        [-0.3, 0.42],
        [0.35, 0.32],
        [0.5, 0.44],
      ];
      pt.ctx.fillStyle = PALETTE.unitFreckle;
      for (const [ex, ey] of spots) {
        pt.ctx.beginPath();
        arcM(pt, headDx + R * ex, cy + R * ey, r, 0, TAU);
        pt.ctx.fill();
      }
      break;
    }
    case null:
      break;
  }
}

function drawLifeMark(pt: Pt, body: BodyTypeSpec, life: ColonistLook['life']): void {
  if (life === 'active') return;
  const s = pt.s;
  const w = body.bodyW * s;
  const h = body.bodyH * s;
  const cy = body.bodyTop * s + h / 2;
  const arm = Math.min(w * 0.3, h * 0.4);
  const ctx = pt.ctx;

  if (life === 'incapacitated') {
    ctx.strokeStyle = PALETTE.downMark;
    ctx.lineWidth = s * 0.06;
    ctx.beginPath();
    ctx.moveTo(X(pt, -arm), Y(pt, cy));
    ctx.lineTo(X(pt, arm), Y(pt, cy));
    ctx.moveTo(X(pt, 0), Y(pt, cy - arm));
    ctx.lineTo(X(pt, 0), Y(pt, cy + arm));
    ctx.stroke();
    return;
  }

  ctx.strokeStyle = PALETTE.hazardBlack;
  ctx.lineWidth = s * 0.06;
  ctx.beginPath();
  ctx.moveTo(X(pt, -arm), Y(pt, cy - arm));
  ctx.lineTo(X(pt, arm), Y(pt, cy + arm));
  ctx.moveTo(X(pt, arm), Y(pt, cy - arm));
  ctx.lineTo(X(pt, -arm), Y(pt, cy + arm));
  ctx.stroke();
}

function drawHaulMarker(pt: Pt, body: BodyTypeSpec, look: ColonistLook): void {
  if (look.activity !== 'hauling' || look.carrying === null) return;
  const s = pt.s;
  const side = s * HAUL_MARKER_RATIO;
  const headTop = pt.sy + (body.headY - body.headR) * s;
  const y = headTop - s * HAUL_MARKER_GAP - side;
  pt.ctx.fillStyle = RESOURCE_COLOURS[look.carrying];
  pt.ctx.fillRect(pt.sx - side / 2, y, side, side);
}

function drawWorkingArc(pt: Pt, env: DrawEnv, look: ColonistLook): void {
  if (look.activity !== 'working') return;
  const s = pt.s;
  const angle = ((env.timeMs % SPIN_PERIOD_MS) / SPIN_PERIOD_MS) * TAU;
  pt.ctx.strokeStyle = PALETTE.workingArc;
  pt.ctx.lineWidth = s * 0.06;
  pt.ctx.beginPath();
  pt.ctx.arc(pt.sx, pt.sy - s * 0.1, s * 0.62, angle, angle + TAU * 0.3);
  pt.ctx.stroke();
}

// ---------------------------------------------------------------------------
// PR-2.5B-2 phase 2 (B2) liveliness parts
// ---------------------------------------------------------------------------

/**
 * The job tool at the facing hand (the sleeve end), only while active + working, tool not null and s >= toolMinTilePx.
 * Only the four PALETTE.tool* tokens are used here — no other part of the drawer paints them. Hammer / pickaxe / wrench /
 * watercan have four different shapes. Tools draw no outline (the outline is optional for props).
 */
function drawTool(pt: Pt, body: BodyTypeSpec, look: ColonistLook): void {
  const art = VIEW_CONFIG.art;
  if (look.life !== 'active' || look.activity !== 'working' || look.tool === null || pt.s < art.toolMinTilePx) return;

  const s = pt.s;
  const ctx = pt.ctx;
  const hx = (body.bodyW / 2 + body.armW / 2) * s;
  const hy = (body.bodyTop + body.armH) * s;

  switch (look.tool) {
    case 'hammer': {
      const handleW = 0.035 * s;
      const handleLen = 0.28 * s;
      fillRectAt(pt, hx - handleW / 2, hy - handleLen, handleW, handleLen, PALETTE.toolHandle);
      const headY = hy - handleLen - 0.09 * s;
      fillRectAt(pt, hx - 0.14 * s, headY, 0.26 * s, 0.09 * s, PALETTE.toolMetal);
      fillRectAt(pt, hx + 0.12 * s, headY - 0.02 * s, 0.06 * s, 0.13 * s, PALETTE.toolMetalDark);
      break;
    }
    case 'pickaxe': {
      fillRectAt(pt, hx - 0.017 * s, hy - 0.32 * s, 0.034 * s, 0.32 * s, PALETTE.toolHandle);
      ctx.fillStyle = PALETTE.toolMetal;
      ctx.beginPath();
      ctx.moveTo(X(pt, hx + 0.02 * s), Y(pt, hy - 0.36 * s));
      ctx.lineTo(X(pt, hx + 0.27 * s), Y(pt, hy - 0.42 * s));
      ctx.lineTo(X(pt, hx + 0.20 * s), Y(pt, hy - 0.29 * s));
      ctx.closePath();
      ctx.moveTo(X(pt, hx - 0.02 * s), Y(pt, hy - 0.36 * s));
      ctx.lineTo(X(pt, hx - 0.18 * s), Y(pt, hy - 0.42 * s));
      ctx.lineTo(X(pt, hx - 0.13 * s), Y(pt, hy - 0.29 * s));
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'wrench': {
      fillRectAt(pt, hx - 0.02 * s, hy - 0.36 * s, 0.04 * s, 0.36 * s, PALETTE.toolMetal);
      fillRectAt(pt, hx - 0.1 * s, hy - 0.42 * s, 0.2 * s, 0.055 * s, PALETTE.toolMetalDark);
      fillRectAt(pt, hx - 0.1 * s, hy - 0.56 * s, 0.04 * s, 0.15 * s, PALETTE.toolMetalDark);
      fillRectAt(pt, hx + 0.06 * s, hy - 0.56 * s, 0.04 * s, 0.15 * s, PALETTE.toolMetalDark);
      break;
    }
    case 'watercan': {
      fillRectAt(pt, hx - 0.02 * s, hy - 0.24 * s, 0.16 * s, 0.16 * s, PALETTE.toolCan);
      ctx.strokeStyle = PALETTE.toolCan;
      ctx.lineWidth = 0.035 * s;
      ctx.beginPath();
      ctx.moveTo(X(pt, hx + 0.13 * s), Y(pt, hy - 0.21 * s));
      ctx.lineTo(X(pt, hx + 0.28 * s), Y(pt, hy - 0.3 * s));
      ctx.stroke();
      ctx.strokeStyle = PALETTE.toolMetalDark;
      ctx.lineWidth = 0.03 * s;
      ctx.beginPath();
      arcM(pt, hx + 0.06 * s, hy - 0.24 * s, 0.08 * s, Math.PI, TAU);
      ctx.stroke();
      break;
    }
  }
}

/** Foot dust puffs behind the moving feet, only on soil and s >= footDustMinTilePx (600 ms cycle, visible 80%). */
function drawFootDust(pt: Pt, body: BodyTypeSpec, look: ColonistLook, env: DrawEnv): void {
  if (look.activity !== 'moving' || !look.onSoil || pt.s < VIEW_CONFIG.art.footDustMinTilePx) return;
  const phase = cycle(env.timeMs, DUST_PERIOD_MS);
  const visibleMs = DUST_PERIOD_MS * DUST_VISIBLE_RATIO;
  if (phase >= visibleMs) return;

  const s = pt.s;
  const grown = phase / visibleMs;
  const footY = (body.bodyTop + body.bodyH + body.legH) * s;
  const puffs: ReadonlyArray<readonly [number, number, number]> = [
    [-0.1, -0.02, 0.032 + 0.024 * grown],
    [-0.2, 0.01, 0.026 + 0.02 * grown],
    [-0.29, -0.04, 0.02 + 0.018 * grown],
  ];
  for (const [dx, dy, r] of puffs) fillArc(pt, dx * s, footY + dy * s, r * s, 0, TAU, PALETTE.unitDust);
}

/** Cold scarf: a neck band in hatColour with a hatShade knot on the facing side (active + cold only). */
function drawScarf(pt: Pt, body: BodyTypeSpec, a: ColonistAppearance): void {
  const s = pt.s;
  const bandW = body.bodyW * 0.72 * s;
  const y = (body.bodyTop - 0.02) * s;
  fillRectAt(pt, -bandW / 2, y, bandW, 0.07 * s, a.hatColour);
  fillRectAt(pt, bandW * 0.25, y + 0.03 * s, 0.08 * s, 0.09 * s, a.hatShade);
}

/** One hot sweat drop: a pointed tip (moveTo / lineTo) over a filled arc, mirrored through X / Y. */
function drawDrop(pt: Pt, dx: number, dy: number, r: number): void {
  const ctx = pt.ctx;
  ctx.fillStyle = PALETTE.unitSweat;
  ctx.beginPath();
  ctx.moveTo(X(pt, dx), Y(pt, dy - r * 1.6));
  ctx.lineTo(X(pt, dx - r), Y(pt, dy - r * 0.2));
  arcM(pt, dx, dy, r, 0, TAU);
  ctx.closePath();
  ctx.fill();
}

/** Cold breath + blush / hot sweat in front of the face (active only; comfort and the non-active states draw none). */
function drawFaceEffects(pt: Pt, body: BodyTypeSpec, look: ColonistLook, env: DrawEnv, headDx: number): void {
  if (look.life !== 'active') return;
  const s = pt.s;
  const R = body.headR * s;
  const cy = body.headY * s;

  if (look.thermal === 'cold') {
    // Blush on both cheeks, always while cold.
    fillEllipse(pt, headDx - R * 0.55, cy + R * 0.32, R * 0.18, R * 0.11, 0, PALETTE.unitBlush);
    fillEllipse(pt, headDx + R * 0.55, cy + R * 0.32, R * 0.18, R * 0.11, 0, PALETTE.unitBlush);

    // Breath: two small circles just outside the mouth, on the facing side.
    const phase = cycle(env.timeMs, BREATH_PERIOD_MS);
    const visibleMs = BREATH_PERIOD_MS * BREATH_VISIBLE_RATIO;
    if (phase < visibleMs) {
      const grown = phase / visibleMs;
      fillArc(pt, headDx + R * 0.95, cy + R * 0.28, R * (0.1 + 0.08 * grown), 0, TAU, PALETTE.unitBreath);
      fillArc(pt, headDx + R * 1.3, cy + R * 0.15, R * (0.07 + 0.06 * grown), 0, TAU, PALETTE.unitBreath);
    }
    return;
  }

  if (look.thermal === 'hot') {
    const phase = cycle(env.timeMs, SWEAT_PERIOD_MS);
    const visibleMs = SWEAT_PERIOD_MS * SWEAT_VISIBLE_RATIO;
    if (phase >= visibleMs) return;
    const flow = phase / visibleMs;
    const r = R * 0.11;
    drawDrop(pt, headDx + R * 0.5, cy - R * 0.15 + R * flow, r);
    drawDrop(pt, headDx + R * 0.72, cy - R * 0.05 + R * 0.8 * flow, r * 0.8);
  }
}

/**
 * Mood emote above the head on the facing side: an optional emoteBubble backing plus exactly one mood mark in its own
 * token (happy smile + dots, tired 'z' zigzag, alert '!' bar + dot). Static, so it shows at every timeMs. calm draws
 * nothing; inactive states never reach this (drawColonist gates it).
 */
function drawEmote(pt: Pt, body: BodyTypeSpec, look: ColonistLook): void {
  if (look.life !== 'active' || look.moodEmote === 'calm') return;

  const s = pt.s;
  const ctx = pt.ctx;
  const cx = 0.36 * s;
  const cy = (body.headY - body.headR - 0.2) * s;
  fillArc(pt, cx, cy, EMOTE_BUBBLE_RATIO * s, 0, TAU, PALETTE.emoteBubble);

  switch (look.moodEmote) {
    case 'happy': {
      ctx.strokeStyle = PALETTE.emoteHappy;
      ctx.lineWidth = 0.035 * s;
      ctx.beginPath();
      arcM(pt, cx, cy - 0.01 * s, 0.07 * s, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
      fillArc(pt, cx - 0.06 * s, cy - 0.05 * s, 0.018 * s, 0, TAU, PALETTE.emoteHappy);
      fillArc(pt, cx + 0.06 * s, cy - 0.05 * s, 0.018 * s, 0, TAU, PALETTE.emoteHappy);
      break;
    }
    case 'tired': {
      // 'z' zigzag: moveTo -> lineTo x3 (never text).
      ctx.strokeStyle = PALETTE.emoteTired;
      ctx.lineWidth = 0.03 * s;
      ctx.beginPath();
      ctx.moveTo(X(pt, cx - 0.06 * s), Y(pt, cy - 0.07 * s));
      ctx.lineTo(X(pt, cx + 0.06 * s), Y(pt, cy - 0.07 * s));
      ctx.lineTo(X(pt, cx - 0.06 * s), Y(pt, cy + 0.06 * s));
      ctx.lineTo(X(pt, cx + 0.06 * s), Y(pt, cy + 0.06 * s));
      ctx.stroke();
      break;
    }
    case 'alert':
      fillRectAt(pt, cx - 0.018 * s, cy - 0.09 * s, 0.036 * s, 0.11 * s, PALETTE.emoteAlert);
      fillArc(pt, cx, cy + 0.06 * s, 0.022 * s, 0, TAU, PALETTE.emoteAlert);
      break;
  }
}

// ---------------------------------------------------------------------------
// Drawers
// ---------------------------------------------------------------------------

function drawColonist(env: DrawEnv, pos: Vec2, look: ColonistLook): void {
  const p = env.projection.tileToScreen(pos.x, pos.y);
  const s = env.projection.lengthToScreen(1);
  const pt: Pt = { ctx: env.ctx, sx: p.sx, sy: p.sy, s, f: look.facing };
  const a = look.appearance;
  const body = BODY_TYPES[a.bodyType];
  const active = look.life === 'active';
  // Cold shiver: the head / face parts alternate left / right with timeMs; 0 in every other state.
  const headDx =
    active && look.thermal === 'cold'
      ? (Math.floor(env.timeMs / SHIVER_STEP_MS) % 2 === 0 ? -1 : 1) * SHIVER_RATIO * s
      : 0;

  drawFootDust(pt, body, look, env);
  drawLegs(pt, body, a);
  drawArms(pt, body, a, torsoColour(look.life, a), active);
  drawTorso(pt, body, a, look.life);
  if (active) drawOutfit(pt, body, a);
  drawTool(pt, body, look);
  if (active && look.thermal === 'cold') drawScarf(pt, body, a);
  drawHead(pt, body, a, headDx);
  drawHeadgear(pt, body, a, headDx);
  drawEyes(pt, body, a, look, env, headDx);
  drawAccessory(pt, body, a);
  drawTrait(pt, body, a, headDx);
  drawFaceEffects(pt, body, look, env, headDx);
  drawLifeMark(pt, body, look.life);
  drawHaulMarker(pt, body, look);
  drawWorkingArc(pt, env, look);
  drawEmote(pt, body, look);
}

function drawColonistShadow(env: DrawEnv, pos: Vec2, look: ColonistLook): void {
  const p = env.projection.tileToScreen(pos.x, pos.y);
  const s = env.projection.lengthToScreen(1);
  const body = BODY_TYPES[look.appearance.bodyType];
  const ctx = env.ctx;
  const rx = body.shadowRx * s;
  const ry = rx * 0.38;
  ctx.fillStyle = PALETTE.shadow;
  ctx.beginPath();
  ctx.ellipse(p.sx, p.sy + (body.bodyTop + body.bodyH + body.legH) * s, rx, ry, 0, 0, TAU);
  ctx.fill();
}

function drawSelection(env: DrawEnv, pos: Vec2): void {
  const p = env.projection.tileToScreen(pos.x, pos.y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.strokeStyle = PALETTE.selection;
  ctx.lineWidth = s * 0.06;
  ctx.beginPath();
  ctx.arc(p.sx, p.sy, s * 0.42, 0, TAU);
  ctx.stroke();
}

function drawPath(env: DrawEnv, points: readonly Vec2[]): void {
  const first = points[0];
  if (first === undefined || points.length < 2) return;
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const start = env.projection.tileToScreen(first.x, first.y);
  ctx.strokeStyle = PALETTE.path;
  ctx.lineWidth = s * 0.06;
  ctx.setLineDash([s * 0.14, s * 0.1]);
  ctx.beginPath();
  ctx.moveTo(start.sx, start.sy);
  for (let i = 1; i < points.length; i++) {
    const point = points[i];
    if (point === undefined) continue;
    const screen = env.projection.tileToScreen(point.x, point.y);
    ctx.lineTo(screen.sx, screen.sy);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

export const colonist = drawColonist;
export const shadowColonist = drawColonistShadow;
export const selection = drawSelection;
export const path = drawPath;
