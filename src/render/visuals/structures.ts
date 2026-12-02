/**
 * Completed building / roof / blueprint drawers (ARCH-16). Positions only via `env.projection`.
 */

import type { BlueprintKind, BuildingKindId } from '../../sim/map/types';
import type { DrawEnv, TileDrawer } from '../types';
import { PALETTE } from './palette';

const TAU = Math.PI * 2;

function drawWall(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.fillStyle = PALETTE.wall;
  ctx.fillRect(p.sx, p.sy, s, s);
  ctx.fillStyle = PALETTE.wallBevel;
  ctx.fillRect(p.sx, p.sy, s, s * 0.1);
  ctx.fillRect(p.sx, p.sy, s * 0.1, s);
  ctx.fillStyle = PALETTE.wallDark;
  ctx.fillRect(p.sx, p.sy + s * 0.9, s, s * 0.1);
  ctx.fillRect(p.sx + s * 0.9, p.sy, s * 0.1, s);
}

function drawDoor(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const inset = s * 0.1;
  const size = s - inset * 2;
  ctx.fillStyle = PALETTE.door;
  ctx.fillRect(p.sx + inset, p.sy + inset, size, size);
  ctx.strokeStyle = PALETTE.doorDark;
  ctx.lineWidth = s * 0.04;
  ctx.beginPath();
  ctx.moveTo(p.sx + inset + size * 0.33, p.sy + inset);
  ctx.lineTo(p.sx + inset + size * 0.33, p.sy + inset + size);
  ctx.moveTo(p.sx + inset + size * 0.66, p.sy + inset);
  ctx.lineTo(p.sx + inset + size * 0.66, p.sy + inset + size);
  ctx.stroke();
  ctx.fillStyle = PALETTE.doorKnob;
  ctx.beginPath();
  ctx.arc(p.sx + inset + size * 0.82, p.sy + inset + size * 0.5, s * 0.06, 0, TAU);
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

function drawFacility(env: DrawEnv, x: number, y: number, w: number, h: number, _kind: BuildingKindId): void {
  const p = env.projection.tileToScreen(x, y);
  const width = env.projection.lengthToScreen(w);
  const height = env.projection.lengthToScreen(h);
  const ctx = env.ctx;
  const basis = Math.min(width, height);
  const inset = basis * 0.08;
  const radius = basis * 0.16;
  const bx = p.sx + inset;
  const by = p.sy + inset;
  const bw = width - inset * 2;
  const bh = height - inset * 2;
  ctx.fillStyle = PALETTE.facility;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, radius);
  ctx.fill();
  ctx.strokeStyle = PALETTE.facilityBorder;
  ctx.lineWidth = basis * 0.06;
  ctx.stroke();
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

export const buildings: Readonly<Record<'wall' | 'door', TileDrawer>> = {
  wall: drawWall,
  door: drawDoor,
};

export const roof: TileDrawer = drawRoof;
export const blueprint = drawBlueprint;
export const wire: TileDrawer = drawWire;
export const facility = drawFacility;
export const shadowBuilding: TileDrawer = drawBuildingShadow;
