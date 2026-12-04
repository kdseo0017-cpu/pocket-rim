/**
 * Natural / map object, ground item and shadow drawers (ARCH-16). Positions come only from
 * `env.projection.tileToScreen`; sizes from `lengthToScreen`.
 */

import type { ItemKindId } from '../../sim/items/types';
import type { GrowingCropId, MapObjectId } from '../../sim/map/types';
import type { DrawEnv, TileDrawer } from '../types';
import { PALETTE, RESOURCE_COLOURS } from './palette';

const TAU = Math.PI * 2;
const STEAM_PERIOD_MS = 2000;

function drawRockHill(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const inset = s * 0.06;
  const size = s - inset * 2;
  ctx.fillStyle = PALETTE.rockHill;
  ctx.fillRect(p.sx + inset, p.sy + inset, size, size);
  ctx.fillStyle = PALETTE.rockHillLight;
  ctx.fillRect(p.sx + inset + size * 0.12, p.sy + inset + size * 0.12, size * 0.4, size * 0.28);
}

function drawSteelVein(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const inset = s * 0.06;
  const size = s - inset * 2;
  ctx.fillStyle = PALETTE.steelVein;
  ctx.fillRect(p.sx + inset, p.sy + inset, size, size);
  ctx.strokeStyle = PALETTE.steelVeinLight;
  ctx.lineWidth = s * 0.05;
  ctx.beginPath();
  ctx.moveTo(p.sx + inset + size * 0.15, p.sy + inset + size * 0.2);
  ctx.lineTo(p.sx + inset + size * 0.6, p.sy + inset + size * 0.8);
  ctx.moveTo(p.sx + inset + size * 0.5, p.sy + inset + size * 0.2);
  ctx.lineTo(p.sx + inset + size * 0.9, p.sy + inset + size * 0.55);
  ctx.stroke();
}

function drawRuin(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const inset = s * 0.08;
  ctx.fillStyle = PALETTE.ruin;
  ctx.fillRect(p.sx + inset, p.sy + inset, s - inset * 2, s - inset * 2);
  ctx.fillStyle = PALETTE.ruinDark;
  ctx.fillRect(p.sx + inset + (s - inset * 2) * 0.55, p.sy + inset + (s - inset * 2) * 0.5, (s - inset * 2) * 0.45, (s - inset * 2) * 0.5);
  ctx.fillStyle = PALETTE.ruin;
  ctx.fillRect(p.sx + inset, p.sy + inset, (s - inset * 2) * 0.55, (s - inset * 2) * 0.45);
}

function drawTree(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const cx = p.sx + s / 2;
  const trunkWidth = s * 0.14;
  ctx.fillStyle = PALETTE.treeTrunk;
  ctx.fillRect(cx - trunkWidth / 2, p.sy + s * 0.5, trunkWidth, s * 0.32);
  ctx.fillStyle = PALETTE.treeCanopy;
  ctx.beginPath();
  ctx.arc(cx, p.sy + s * 0.38, s * 0.26, 0, TAU);
  ctx.fill();
}

function drawBerryBush(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const cx = p.sx + s / 2;
  const cy = p.sy + s * 0.57;
  ctx.fillStyle = PALETTE.berryBush;
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.24, 0, TAU);
  ctx.fill();
  ctx.fillStyle = PALETTE.berry;
  for (const [dx, dy] of [
    [-0.1, -0.06],
    [0.08, -0.02],
    [0, 0.1],
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx + s * dx, cy + s * dy, s * 0.045, 0, TAU);
    ctx.fill();
  }
}

function drawBerryBushRegrowing(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const cx = p.sx + s / 2;
  const cy = p.sy + s * 0.57;
  ctx.fillStyle = PALETTE.berryBush;
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.24, 0, TAU);
  ctx.fill();
}

function drawCrop(env: DrawEnv, x: number, y: number, crop: GrowingCropId, growth: number, frost: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const g = Math.min(Math.max(growth, 0), 1);
  const ripe = growth >= 1;
  const base = crop === 'rice' ? PALETTE.cropRice : PALETTE.cropSweetPotato;
  const ripeColour = crop === 'rice' ? PALETTE.cropRiceRipe : PALETTE.cropSweetPotatoRipe;
  const h = s * (0.2 + 0.5 * g);
  const baseY = p.sy + s * 0.85;
  const cx = p.sx + s / 2;
  ctx.strokeStyle = PALETTE.cropStem;
  ctx.lineWidth = Math.max(s * 0.04, 1);
  ctx.beginPath();
  for (const dx of [-0.18, 0, 0.18]) {
    ctx.moveTo(cx + s * dx * 0.4, baseY);
    ctx.lineTo(cx + s * dx, baseY - h);
  }
  ctx.stroke();
  ctx.fillStyle = ripe ? ripeColour : base;
  for (const dx of [-0.18, 0, 0.18]) {
    ctx.beginPath();
    ctx.arc(cx + s * dx, baseY - h, s * (ripe ? 0.09 : 0.06), 0, TAU);
    ctx.fill();
  }
  const f = Math.min(Math.max(frost, 0), 1);
  if (f > 0) {
    ctx.save();
    ctx.globalAlpha = f * 0.6;
    ctx.fillStyle = PALETTE.cropFrost;
    ctx.fillRect(p.sx + s * 0.1, p.sy + s * 0.1, s * 0.8, s * 0.8);
    ctx.restore();
  }
}

function drawGeyser(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const cx = p.sx + s / 2;
  const cy = p.sy + s / 2;
  const phase = (env.timeMs % STEAM_PERIOD_MS) / STEAM_PERIOD_MS;
  ctx.fillStyle = PALETTE.geyser;
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.18, 0, TAU);
  ctx.fill();
  ctx.save();
  ctx.globalAlpha = 1 - phase;
  ctx.strokeStyle = PALETTE.geyserSteam;
  ctx.lineWidth = s * 0.05;
  ctx.beginPath();
  ctx.arc(cx, cy, s * (0.24 + 0.22 * phase), 0, TAU);
  ctx.stroke();
  ctx.restore();
}

function drawShelterHatch(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const inset = s * 0.1;
  const size = s - inset * 2;
  ctx.fillStyle = PALETTE.shelterSteel;
  ctx.fillRect(p.sx + inset, p.sy + inset, size, size);
  ctx.strokeStyle = PALETTE.hazardYellow;
  ctx.lineWidth = s * 0.08;
  ctx.setLineDash([s * 0.1, s * 0.1]);
  ctx.strokeRect(p.sx + inset, p.sy + inset, size, size);
  ctx.setLineDash([]);
}

function drawGroundItem(env: DrawEnv, x: number, y: number, itemKind: ItemKindId, _amount: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const size = s * 0.5;
  const ox = p.sx + (s - size) / 2;
  const oy = p.sy + (s - size) / 2;
  ctx.fillStyle = RESOURCE_COLOURS[itemKind];
  ctx.fillRect(ox, oy, size, size);
  ctx.strokeStyle = PALETTE.crateLine;
  ctx.lineWidth = s * 0.03;
  ctx.strokeRect(ox, oy, size, size);
  ctx.beginPath();
  ctx.moveTo(ox, oy);
  ctx.lineTo(ox + size, oy + size);
  ctx.stroke();
}

function drawTileShadow(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.fillStyle = PALETTE.shadow;
  ctx.beginPath();
  ctx.ellipse(p.sx + s * 0.58, p.sy + s * 0.6, s * 0.4, s * 0.22, 0, 0, TAU);
  ctx.fill();
}

export const objects: Readonly<Record<MapObjectId, TileDrawer>> = {
  rockHill: drawRockHill,
  steelVein: drawSteelVein,
  ruin: drawRuin,
  tree: drawTree,
  berryBush: drawBerryBush,
  geyser: drawGeyser,
  shelterHatch: drawShelterHatch,
};

export const berryBushRegrowing: TileDrawer = drawBerryBushRegrowing;
export const crop = drawCrop;

export const groundItem = drawGroundItem;
export const shadowObject: TileDrawer = drawTileShadow;
