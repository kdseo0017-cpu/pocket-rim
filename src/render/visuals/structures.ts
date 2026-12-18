/**
 * Completed building / roof / blueprint drawers (ARCH-16). Positions only via `env.projection`.
 */

import { BUILD_CONFIG } from '../../data/buildConfig';
import type { BlueprintKind, BuildingKindId } from '../../sim/map/types';
import { facilityVisualState } from '../look';
import type { DrawEnv, FacilityLook, FacilityVisualState, TileDrawer } from '../types';
import type { FacilityArt, FacilityFrame } from './facilities/common';
import { makeFacilityFrame, pulse } from './facilities/common';
import { LIVING_FACILITY_ART } from './facilities/living';
import { POWER_FACILITY_ART } from './facilities/power';
import { PRODUCTION_FACILITY_ART } from './facilities/production';
import { COMBAT_FACILITY_ART } from './facilities/combat';
import { drawBarricade } from './defense';
import { foodTileBuildings } from './foodTiles';
import { fortificationBuildings } from './fortification';
import { PALETTE } from './palette';

const TAU = Math.PI * 2;

function drawWall(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  // No-outline 2.5D: darker front face for the whole tile, lit top face over it.
  ctx.fillStyle = PALETTE.wallSide;
  ctx.fillRect(p.sx, p.sy, s, s);
  ctx.fillStyle = PALETTE.wallTop;
  ctx.fillRect(p.sx, p.sy, s, s * 0.8);
}

function drawDoor(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const inset = s * 0.08;
  const size = s - inset * 2;
  // Darker wooden frame, then the lit door leaf leaving a darker bottom strip.
  ctx.fillStyle = PALETTE.doorSide;
  ctx.fillRect(p.sx + inset, p.sy + inset, size, size);
  ctx.fillStyle = PALETTE.doorTop;
  ctx.fillRect(p.sx + inset, p.sy + inset, size, size - s * 0.14);
  // 2 vertical plank seams.
  ctx.strokeStyle = PALETTE.doorSide;
  ctx.lineWidth = s * 0.04;
  ctx.beginPath();
  ctx.moveTo(p.sx + inset + size * 0.34, p.sy + inset);
  ctx.lineTo(p.sx + inset + size * 0.34, p.sy + inset + size);
  ctx.moveTo(p.sx + inset + size * 0.66, p.sy + inset);
  ctx.lineTo(p.sx + inset + size * 0.66, p.sy + inset + size);
  ctx.stroke();
  // Brass knob.
  ctx.fillStyle = PALETTE.facBrass;
  ctx.beginPath();
  ctx.arc(p.sx + inset + size * 0.82, p.sy + inset + size * 0.5, s * 0.05, 0, TAU);
  ctx.fill();
}

function drawRoof(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.save();
  ctx.beginPath();
  ctx.rect(p.sx, p.sy, s, s);
  ctx.clip();
  ctx.strokeStyle = PALETTE.roofHatch;
  ctx.lineWidth = s * 0.06;
  ctx.beginPath();
  for (let k = 1; k < 6; k++) {
    const offset = (k / 3) * s;
    ctx.moveTo(p.sx + offset, p.sy);
    ctx.lineTo(p.sx + offset - s, p.sy + s);
  }
  ctx.stroke();
  ctx.restore();
}

function drawWire(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const cx = p.sx + s / 2;
  const cy = p.sy + s / 2;
  ctx.strokeStyle = PALETTE.wire;
  ctx.lineWidth = s * 0.08;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.28, cy);
  ctx.lineTo(cx + s * 0.28, cy);
  ctx.moveTo(cx, cy - s * 0.28);
  ctx.lineTo(cx, cy + s * 0.28);
  ctx.stroke();
}

const FACILITY_ART: Readonly<Record<BuildingKindId, FacilityArt>> = {
  ...POWER_FACILITY_ART,
  ...LIVING_FACILITY_ART,
  medicalBed: LIVING_FACILITY_ART.bed,
  ...PRODUCTION_FACILITY_ART,
  ...COMBAT_FACILITY_ART,
  // 개편 R7 MAP-127 compile stub: the relay draws as the alarm radar art (graphics minimal until the overhaul).
  oldWorldRelay: COMBAT_FACILITY_ART.alarmRadar,
};

/** ART_PIPELINE v4.0 §3.5 four-signal overlay, drawn over the body inside `f.box` (screen-fixed). */
function drawFacilityState(f: FacilityFrame, state: FacilityVisualState, timeMs: number): void {
  if (state === 'running') return;
  const { ctx, box, basis } = f;
  const inset = 0.06 * basis;
  const radius = 0.12 * basis;
  const lampR = 0.12 * basis;
  const lampX = box.x + box.w - inset - lampR;
  const lampY = box.y + inset + lampR;

  if (state === 'off') {
    ctx.fillStyle = PALETTE.facOffTint;
    ctx.beginPath();
    ctx.roundRect(box.x + inset, box.y + inset, box.w - 2 * inset, box.h - 2 * inset, radius);
    ctx.fill();
    return;
  }

  if (state === 'overdrive') {
    ctx.save();
    ctx.globalAlpha = 0.35 + 0.65 * pulse(timeMs, 700);
    ctx.strokeStyle = PALETTE.facWarn;
    ctx.lineWidth = 0.06 * basis;
    const bandInset = inset + 0.03 * basis;
    ctx.beginPath();
    ctx.roundRect(box.x + bandInset, box.y + bandInset, box.w - 2 * bandInset, box.h - 2 * bandInset, radius);
    ctx.stroke();
    ctx.fillStyle = PALETTE.facWarn;
    ctx.beginPath();
    ctx.arc(lampX, lampY, lampR, 0, TAU);
    ctx.fill();
    ctx.restore();
    return;
  }

  // 'broken': static red warning mark (lamp + spark + displaced fragment).
  ctx.fillStyle = PALETTE.facBroken;
  ctx.beginPath();
  ctx.arc(lampX, lampY, lampR, 0, TAU);
  ctx.fill();

  const left = box.x + inset;
  const right = box.x + box.w - inset;
  const midY = box.y + box.h / 2;
  const amp = Math.min(0.1 * basis, (box.h - 2 * inset) / 4);
  const seg = (right - left) / 5;
  ctx.strokeStyle = PALETTE.facBroken;
  ctx.lineWidth = 0.05 * basis;
  ctx.beginPath();
  ctx.moveTo(left, midY);
  ctx.lineTo(left + seg, midY - amp);
  ctx.lineTo(left + seg * 2, midY + amp);
  ctx.lineTo(left + seg * 3, midY - amp);
  ctx.lineTo(left + seg * 4, midY + amp);
  ctx.lineTo(right, midY);
  ctx.stroke();

  const fx = box.x + box.w * 0.66;
  const fy = box.y + box.h * 0.6;
  const fw = 0.16 * basis;
  const fh = 0.12 * basis;
  ctx.fillStyle = PALETTE.facSteelSide;
  ctx.beginPath();
  ctx.moveTo(fx, fy);
  ctx.lineTo(fx + fw, fy + 0.02 * basis);
  ctx.lineTo(fx + fw * 0.8, fy + fh);
  ctx.lineTo(fx + 0.05 * basis, fy + fh * 0.7);
  ctx.closePath();
  ctx.fill();
}

function drawFacility(
  env: DrawEnv,
  x: number,
  y: number,
  w: number,
  h: number,
  kind: BuildingKindId,
  look: FacilityLook,
): void {
  const art = FACILITY_ART[kind];
  const size = BUILD_CONFIG.buildings[kind].size;
  const rotation = art.rotates ? look.rotation : 0;
  const f = makeFacilityFrame(env, x, y, w, h, size.w, size.h, rotation);
  const state = facilityVisualState(look);
  art.draw({ f, look, state, timeMs: env.timeMs });
  drawFacilityState(f, state, env.timeMs);
}

interface BlueprintStyle {
  /** Inset as a fraction of one tile. */
  readonly inset: number;
  /** Line width as a fraction of one tile. */
  readonly lineWidth: number;
}

const DEFAULT_BLUEPRINT_STYLE: BlueprintStyle = { inset: 0.06, lineWidth: 0.05 };
const BLUEPRINT_STYLES: Readonly<Partial<Record<BlueprintKind, BlueprintStyle>>> = {
  floor: { inset: 0.16, lineWidth: 0.03 },
};

function drawBlueprint(env: DrawEnv, x: number, y: number, kind: BlueprintKind, progress: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const style = BLUEPRINT_STYLES[kind] ?? DEFAULT_BLUEPRINT_STYLE;
  const inset = s * style.inset;
  const size = s - inset * 2;
  ctx.fillStyle = PALETTE.blueprintFill;
  ctx.fillRect(p.sx + inset, p.sy + inset, size, size);
  ctx.strokeStyle = PALETTE.blueprintStroke;
  ctx.lineWidth = s * style.lineWidth;
  ctx.setLineDash([s * 0.1, s * 0.08]);
  ctx.strokeRect(p.sx + inset, p.sy + inset, size, size);
  ctx.setLineDash([]);
  if (progress > 0) {
    const barHeight = s * 0.08;
    ctx.fillStyle = PALETTE.blueprintStroke;
    ctx.fillRect(p.sx + inset, p.sy + s - inset - barHeight, size * progress, barHeight);
  }
}

function drawBuildingShadow(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.fillStyle = PALETTE.shadow;
  ctx.beginPath();
  ctx.ellipse(p.sx + s * 0.6, p.sy + s * 0.62, s * 0.42, s * 0.2, 0, 0, TAU);
  ctx.fill();
}

// PR-W3-3A: the defence structures (MAP-56) have their own art (visuals/defense.ts). PR-S S2: the firing platform is
// gone; ramparts / gates draw the MAP-81 grey box (visuals/fortification.ts).
export const buildings = {
  wall: drawWall,
  door: drawDoor,
  barricade: drawBarricade,
  ...fortificationBuildings,
  ...foodTileBuildings,
} as const satisfies Readonly<Record<string, TileDrawer>>;

export const roof: TileDrawer = drawRoof;
export const blueprint = drawBlueprint;
export const wire: TileDrawer = drawWire;
export const facility = drawFacility;
export const shadowBuilding: TileDrawer = drawBuildingShadow;
