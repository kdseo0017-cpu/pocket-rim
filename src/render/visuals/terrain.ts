/**
 * Ground and floor drawers (ARCH-16). All coordinates go through `env.projection`; only sizes are
 * scaled with `lengthToScreen`.
 */

import type { TerrainId } from '../../sim/map/types';
import type { DrawEnv, TileDrawer } from '../types';
import { PALETTE } from './palette';

const GROUT_WIDTH = 0.05;

function drawSoil(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  env.ctx.fillStyle = (x + y) % 2 === 0 ? PALETTE.soil : PALETTE.soilAlt;
  env.ctx.fillRect(p.sx, p.sy, s, s);
}

function drawRockFloor(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  env.ctx.fillStyle = (x + y) % 2 === 0 ? PALETTE.rockFloor : PALETTE.rockFloorAlt;
  env.ctx.fillRect(p.sx, p.sy, s, s);
}

function drawFloor(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const line = s * GROUT_WIDTH;
  ctx.fillStyle = PALETTE.floorTile;
  ctx.fillRect(p.sx, p.sy, s, s);
  ctx.strokeStyle = PALETTE.floorGrout;
  ctx.lineWidth = line;
  ctx.strokeRect(p.sx + line / 2, p.sy + line / 2, s - line, s - line);
}

function drawIndoorRoom(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  env.ctx.fillStyle = PALETTE.indoorTint;
  env.ctx.fillRect(p.sx, p.sy, s, s);
}

export const terrain: Readonly<Record<TerrainId, TileDrawer>> = {
  soil: drawSoil,
  rockFloor: drawRockFloor,
};

export const floor: TileDrawer = drawFloor;
export const indoorRoom: TileDrawer = drawIndoorRoom;
