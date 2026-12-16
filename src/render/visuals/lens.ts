/**
 * W2-1 lens overlay drawers for the detailed registry (ARCH-16, UX-04).
 * Positions only via `env.projection`; colours are presentation constants from the palette.
 */

import type { DrawEnv, PowerLensState, PowerNetStatus, TempBand, VisualRegistry } from '../types';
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

const ROOM_FILL: Readonly<Record<TempBand, string>> = {
  cold: PALETTE.lensCold,
  comfort: PALETTE.lensComfort,
  hot: PALETTE.lensHot,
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

function drawRoomTile(env: DrawEnv, x: number, y: number, band: TempBand): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  env.ctx.fillStyle = ROOM_FILL[band];
  env.ctx.fillRect(p.sx, p.sy, s, s);
}

function drawRoomLabel(env: DrawEnv, x: number, y: number, tempC: number, _band: TempBand): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const text = String(Math.round(tempC));
  ctx.save();
  ctx.font = `bold ${s * 0.55}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = s * 0.1;
  ctx.strokeStyle = PALETTE.lensLabelOutline;
  ctx.strokeText(text, p.sx + s / 2, p.sy + s / 2);
  ctx.fillStyle = PALETTE.lensLabelText;
  ctx.fillText(text, p.sx + s / 2, p.sy + s / 2);
  ctx.restore();
}

export const lens: VisualRegistry['lens'] = {
  netTile: drawNetTile,
  building: drawLensBuilding,
  roomTile: drawRoomTile,
  roomLabel: drawRoomLabel,
};
