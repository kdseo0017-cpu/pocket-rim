/**
 * W2-1 lens overlay + embedded-side drawers for the detailed registry (ARCH-16, UX-04/UX-07).
 * Positions only via `env.projection`; colours are presentation constants from the palette.
 */

import type { GrowingCropId, StockpilePriority, ZoneKind } from '../../sim/map/types';
import type { DrawEnv, PowerLensState, PowerNetStatus, TempBand, VisualRegistry, ZoneEdgeMask } from '../types';
import { VIEW_CONFIG } from '../../data/viewConfig';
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

function drawEmbedSide(env: DrawEnv, x: number, y: number, side: 'front' | 'back'): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const cx = p.sx + s / 2;
  ctx.fillStyle = side === 'front' ? PALETTE.lensFront : PALETTE.lensBack;
  ctx.beginPath();
  if (side === 'front') {
    ctx.moveTo(cx, p.sy + s * 0.2);
    ctx.lineTo(cx + s * 0.28, p.sy + s * 0.72);
    ctx.lineTo(cx - s * 0.28, p.sy + s * 0.72);
  } else {
    ctx.moveTo(cx, p.sy + s * 0.8);
    ctx.lineTo(cx + s * 0.28, p.sy + s * 0.28);
    ctx.lineTo(cx - s * 0.28, p.sy + s * 0.28);
  }
  ctx.closePath();
  ctx.fill();
}

function drawZoneTile(
  env: DrawEnv,
  x: number,
  y: number,
  zone: ZoneKind,
  priority: StockpilePriority | null,
  crop: GrowingCropId | null,
  edges: ZoneEdgeMask,
): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.fillStyle = zoneFill(zone, priority, crop);
  ctx.fillRect(p.sx, p.sy, s, s);
  if (s < VIEW_CONFIG.art.zoneBorderMinTilePx) return;
  if (!edges.top && !edges.right && !edges.bottom && !edges.left) return;
  ctx.strokeStyle = zone === 'stockpile' ? PALETTE.zoneStockpileBorder : PALETTE.zoneGrowingBorder;
  const lw = s * 0.08;
  ctx.lineWidth = lw;
  ctx.setLineDash([s * 0.18, s * 0.12]);
  const half = lw / 2;
  ctx.beginPath();
  if (edges.top) {
    ctx.moveTo(p.sx, p.sy + half);
    ctx.lineTo(p.sx + s, p.sy + half);
  }
  if (edges.bottom) {
    ctx.moveTo(p.sx, p.sy + s - half);
    ctx.lineTo(p.sx + s, p.sy + s - half);
  }
  if (edges.left) {
    ctx.moveTo(p.sx + half, p.sy);
    ctx.lineTo(p.sx + half, p.sy + s);
  }
  if (edges.right) {
    ctx.moveTo(p.sx + s - half, p.sy);
    ctx.lineTo(p.sx + s - half, p.sy + s);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

export function zoneFill(
  zone: ZoneKind,
  priority: StockpilePriority | null,
  crop: GrowingCropId | null,
): string {
  if (zone === 'stockpile') {
    if (priority === 'high') return PALETTE.zoneStockpileHigh;
    if (priority === 'low') return PALETTE.zoneStockpileLow;
    return PALETTE.zoneStockpileNormal;
  }
  if (crop === 'rice') return PALETTE.zoneGrowingRice;
  if (crop === 'sweetPotato') return PALETTE.zoneGrowingSweetPotato;
  return PALETTE.zoneGrowingFallow;
}

export const lens: VisualRegistry['lens'] = {
  netTile: drawNetTile,
  building: drawLensBuilding,
  roomTile: drawRoomTile,
  roomLabel: drawRoomLabel,
  embedSide: drawEmbedSide,
  zoneTile: drawZoneTile,
};
