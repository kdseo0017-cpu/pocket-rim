/**
 * Completed building / roof / blueprint drawers (ARCH-16). Positions only via `env.projection`.
 */

import type { StructureKind } from '../../sim/map/types';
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

function drawBlueprint(env: DrawEnv, x: number, y: number, kind: StructureKind, progress: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const floorLike = kind === 'floor';
  const inset = s * (floorLike ? 0.16 : 0.06);
  const size = s - inset * 2;
  ctx.fillStyle = PALETTE.blueprintFill;
  ctx.fillRect(p.sx + inset, p.sy + inset, size, size);
  ctx.strokeStyle = PALETTE.blueprintStroke;
  ctx.lineWidth = s * (floorLike ? 0.03 : 0.05);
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
export const shadowBuilding: TileDrawer = drawBuildingShadow;
