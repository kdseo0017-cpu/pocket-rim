/**
 * W2-1 lens overlay drawers for the detailed registry (ARCH-16, UX-04).
 * Positions only via `env.projection`; colours are presentation constants from the palette.
 */

import type { DrawEnv, PowerLensState, PowerNetStatus, VisualRegistry } from '../types';
import { PALETTE } from './palette';

const NET_FILL: Readonly<Record<PowerNetStatus, string>> = {
  ok: PALETTE.lensNetOk,
  deficit: PALETTE.lensNetDeficit,
};

const BUILDING_COLOUR: Readonly<Record<PowerLensState, string>> = {
  producing: PALETTE.lensProducing,
  consuming: PALETTE.lensConsuming,
  shed: PALETTE.lensShed,
  broken: PALETTE.lensBroken,
  off: PALETTE.lensOff,
  idle: PALETTE.lensIdle,
  battery: PALETTE.lensBattery,
};

function drawNetTile(env: DrawEnv, x: number, y: number, status: PowerNetStatus): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  env.ctx.fillStyle = NET_FILL[status];
  env.ctx.fillRect(p.sx, p.sy, s, s);
}

function drawLensBuilding(env: DrawEnv, x: number, y: number, w: number, h: number, state: PowerLensState): void {
  const p = env.projection.tileToScreen(x, y);
  const width = env.projection.lengthToScreen(w);
  const height = env.projection.lengthToScreen(h);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const colour = BUILDING_COLOUR[state];
  ctx.strokeStyle = colour;
  ctx.lineWidth = s * 0.08;
  ctx.strokeRect(p.sx, p.sy, width, height);
  const dot = s * 0.22;
  ctx.fillStyle = colour;
  ctx.fillRect(p.sx, p.sy, dot, dot);
}

export function drawRoomTile(env: DrawEnv, x: number, y: number, safe: boolean, edges: number) {
  const { sx, sy } = env.projection.tileToScreen(x, y),
    s = env.projection.lengthToScreen(1),
    ctx = env.ctx;
  if (!safe) {
    ctx.fillStyle = PALETTE.lensHot;
    ctx.fillRect(sx, sy, s, s);
    return;
  }
  const w = Math.max(1, s * 0.08);
  ctx.fillStyle = PALETTE.lensLabelText;
  if (edges & 1) ctx.fillRect(sx, sy, s, w);
  if (edges & 2) ctx.fillRect(sx, sy, w, s);
  if (edges & 4) ctx.fillRect(sx + s - w, sy, w, s);
  if (edges & 8) ctx.fillRect(sx, sy + s - w, s, w);
}

export const lens: VisualRegistry['lens'] = {
  netTile: drawNetTile,
  building: drawLensBuilding,
  roomTile: drawRoomTile,
};
