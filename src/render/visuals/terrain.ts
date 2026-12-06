/**
 * Ground and floor drawers (ARCH-16). All coordinates go through `env.projection`; only sizes are
 * scaled with `lengthToScreen`.
 */

import type { TerrainId } from '../../sim/map/types';
import { VIEW_CONFIG } from '../../data/viewConfig';
import type { DrawEnv, TileDrawer } from '../types';
import { PALETTE } from './palette';

const GROUT_WIDTH = 0.05;

function hashTile(x: number, y: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = (h ^ (h >>> 16)) >>> 0;
  return h;
}

function unitAt(h: number, shift: number): number {
  return ((h >>> shift) & 0xff) / 255;
}

function frac(v: number): number {
  return v - Math.floor(v);
}

function drawSoil(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.fillStyle = (x + y) % 2 === 0 ? PALETTE.soil : PALETTE.soilAlt;
  ctx.fillRect(p.sx, p.sy, s, s);
  if (s < VIEW_CONFIG.art.terrainDetailMinTilePx) return;
  const h = hashTile(x, y);
  const grassCount = Math.min(2, Math.floor(unitAt(h, 0) * 3));
  const pebbleCount = Math.min(2, Math.floor(unitAt(h, 11) * 3));
  if (grassCount > 0) {
    const a = unitAt(h, 5);
    const b = unitAt(h, 13);
    const c = unitAt(h, 21);
    const d = unitAt(h, 2);
    ctx.strokeStyle = PALETTE.soilGrass;
    ctx.lineWidth = s * 0.035;
    ctx.beginPath();
    for (let i = 0; i < grassCount; i++) {
      const fu = 0.28 + 0.44 * frac(c + i * 0.423 + a * 0.31);
      const fv = 0.3 + 0.42 * frac(d + i * 0.617 + b * 0.29);
      const base = env.projection.tileToScreen(x + fu, y + fv);
      const left = env.projection.tileToScreen(x + fu - 0.045, y + fv - 0.11);
      const mid = env.projection.tileToScreen(x + fu, y + fv - 0.13);
      const right = env.projection.tileToScreen(x + fu + 0.045, y + fv - 0.11);
      ctx.moveTo(base.sx, base.sy);
      ctx.lineTo(left.sx, left.sy);
      ctx.moveTo(base.sx, base.sy);
      ctx.lineTo(mid.sx, mid.sy);
      ctx.moveTo(base.sx, base.sy);
      ctx.lineTo(right.sx, right.sy);
    }
    ctx.stroke();
  }
  if (pebbleCount > 0) {
    const a = unitAt(h, 7);
    const b = unitAt(h, 17);
    const c = unitAt(h, 3);
    const d = unitAt(h, 23);
    ctx.fillStyle = PALETTE.soilPebble;
    ctx.beginPath();
    for (let i = 0; i < pebbleCount; i++) {
      const fu = 0.2 + 0.6 * frac(a + i * 0.517 + c * 0.43);
      const fv = 0.2 + 0.6 * frac(b + i * 0.379 + d * 0.47);
      const centre = env.projection.tileToScreen(x + fu, y + fv);
      const rx = s * (0.03 + 0.025 * frac(c + i * 0.211 + b * 0.13));
      const ry = s * (0.022 + 0.018 * frac(d + i * 0.337 + a * 0.19));
      ctx.moveTo(centre.sx + rx, centre.sy);
      ctx.ellipse(centre.sx, centre.sy, rx, ry, 0, 0, Math.PI * 2);
    }
    ctx.fill();
  }
}

function drawRockFloor(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.fillStyle = (x + y) % 2 === 0 ? PALETTE.rockFloor : PALETTE.rockFloorAlt;
  ctx.fillRect(p.sx, p.sy, s, s);
  if (s < VIEW_CONFIG.art.terrainDetailMinTilePx) return;
  const h = hashTile(x, y);
  const count = 1 + Math.min(2, Math.floor(unitAt(h, 0) * 3));
  const a = unitAt(h, 7);
  const b = unitAt(h, 17);
  const c = unitAt(h, 3);
  const d = unitAt(h, 23);
  ctx.fillStyle = PALETTE.soilPebble;
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const fu = 0.2 + 0.6 * frac(a + i * 0.517 + c * 0.43);
    const fv = 0.2 + 0.6 * frac(b + i * 0.379 + d * 0.47);
    const centre = env.projection.tileToScreen(x + fu, y + fv);
    const r = s * (0.03 + 0.02 * frac(c + i * 0.211 + b * 0.13));
    ctx.moveTo(centre.sx + r, centre.sy);
    ctx.arc(centre.sx, centre.sy, r, 0, Math.PI * 2);
  }
  ctx.fill();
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
