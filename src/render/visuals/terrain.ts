/**
 * Ground and floor drawers (ARCH-16). All coordinates go through `env.projection`; only sizes are
 * scaled with `lengthToScreen`.
 *
 * PR-W3-3V: keeps the v4.0 base fill contract (shapes[0] = low-contrast base/alt) while layering
 * smooth macro-scale organic biome patches, two-tone grass tufts, weathered rock strata/cracks,
 * and an optional Layer-1 `terrainOverlay` pass for organic soil-to-rock transitions, bedrock cliff
 * ambient occlusion shadows, and worn canyon approach trail weathering.
 */

import type { TerrainId } from '../../sim/map/types';
import { VIEW_CONFIG } from '../../data/viewConfig';
import type { DrawEnv, TileDrawer } from '../types';
import { PALETTE } from './palette';

const GROUT_WIDTH = 0.05;
const TAU = Math.PI * 2;
const BIT_N = 1;
const BIT_E = 2;
const BIT_S = 4;
const BIT_W = 8;

function hashTile(x: number, y: number, salt = 0): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(salt | 0, 2147483647)) | 0;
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

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Smooth 2D value noise over a `cellSize`-tile macro grid (0..1, deterministic, breaks up checker repetition). */
function macroNoise(x: number, y: number, cellSize: number, salt: number): number {
  const gx = Math.floor(x / cellSize);
  const gy = Math.floor(y / cellSize);
  const fx = (x - gx * cellSize) / cellSize;
  const fy = (y - gy * cellSize) / cellSize;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const n00 = unitAt(hashTile(gx, gy, salt), 0);
  const n10 = unitAt(hashTile(gx + 1, gy, salt), 0);
  const n01 = unitAt(hashTile(gx, gy + 1, salt), 0);
  const n11 = unitAt(hashTile(gx + 1, gy + 1, salt), 0);
  const nx0 = n00 + (n10 - n00) * ux;
  const nx1 = n01 + (n11 - n01) * ux;
  return nx0 + (nx1 - nx0) * uy;
}

function drawSoil(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  // Base fill (shapes[0] contract: exact base/alt parity fill).
  ctx.fillStyle = (x + y) % 2 === 0 ? PALETTE.soil : PALETTE.soilAlt;
  ctx.fillRect(p.sx, p.sy, s, s);
  if (s < VIEW_CONFIG.art.terrainDetailMinTilePx) return;

  const h = hashTile(x, y);
  // Macro-scale organic biome patch tint (meadows, cool moss hollows, sun-warmed dry earth).
  const macro = macroNoise(x, y, 5, 19);
  if (macro > 0.62) {
    ctx.fillStyle = PALETTE.soilPatchWarm;
    ctx.fillRect(p.sx, p.sy, s, s);
  } else if (macro < 0.36) {
    ctx.fillStyle = PALETTE.soilPatchCool;
    ctx.fillRect(p.sx, p.sy, s, s);
  } else if (macroNoise(x, y, 7, 41) > 0.72) {
    ctx.fillStyle = PALETTE.soilPatchDry;
    ctx.fillRect(p.sx, p.sy, s, s);
  }

  // Occasional soft organic moss clump inside cool hollows.
  if (macro < 0.42 && unitAt(h, 19) > 0.55) {
    const mx = p.sx + s * (0.28 + 0.44 * unitAt(h, 4));
    const my = p.sy + s * (0.3 + 0.4 * unitAt(h, 12));
    const rx = s * (0.14 + 0.08 * unitAt(h, 20));
    const ry = s * (0.1 + 0.06 * unitAt(h, 8));
    ctx.fillStyle = PALETTE.soilMossPatch;
    ctx.beginPath();
    ctx.ellipse(mx, my, rx, ry, 0, 0, TAU);
    ctx.fill();
  }

  const grassCount = Math.min(2, Math.floor(unitAt(h, 0) * 3));
  const pebbleCount = Math.min(2, Math.floor(unitAt(h, 11) * 3));
  if (grassCount > 0) {
    const a = unitAt(h, 5);
    const b = unitAt(h, 13);
    const c = unitAt(h, 21);
    const d = unitAt(h, 2);
    ctx.strokeStyle = PALETTE.soilGrass;
    ctx.lineWidth = s * 0.036;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < grassCount; i++) {
      const fu = 0.26 + 0.48 * frac(c + i * 0.423 + a * 0.31);
      const fv = 0.3 + 0.44 * frac(d + i * 0.617 + b * 0.29);
      const base = env.projection.tileToScreen(x + fu, y + fv);
      const left = env.projection.tileToScreen(x + fu - 0.055, y + fv - 0.11);
      const mid = env.projection.tileToScreen(x + fu + 0.008, y + fv - 0.14);
      const right = env.projection.tileToScreen(x + fu + 0.055, y + fv - 0.1);
      ctx.moveTo(base.sx, base.sy);
      ctx.lineTo(left.sx, left.sy);
      ctx.moveTo(base.sx, base.sy);
      ctx.lineTo(mid.sx, mid.sy);
      ctx.moveTo(base.sx, base.sy);
      ctx.lineTo(right.sx, right.sy);
    }
    ctx.stroke();

    // Sunlit tip highlight on the primary grass tuft.
    const fu0 = 0.26 + 0.48 * frac(c + a * 0.31);
    const fv0 = 0.3 + 0.44 * frac(d + b * 0.29);
    const mid0 = env.projection.tileToScreen(x + fu0 + 0.008, y + fv0 - 0.14);
    const stem0 = env.projection.tileToScreen(x + fu0 + 0.004, y + fv0 - 0.06);
    ctx.strokeStyle = PALETTE.soilGrassHi;
    ctx.lineWidth = s * 0.022;
    ctx.beginPath();
    ctx.moveTo(stem0.sx, stem0.sy);
    ctx.lineTo(mid0.sx, mid0.sy);
    ctx.stroke();
  }
  if (pebbleCount > 0) {
    const a = unitAt(h, 7);
    const b = unitAt(h, 17);
    const c = unitAt(h, 3);
    const d = unitAt(h, 23);
    for (let i = 0; i < pebbleCount; i++) {
      const fu = 0.2 + 0.6 * frac(a + i * 0.517 + c * 0.43);
      const fv = 0.2 + 0.6 * frac(b + i * 0.379 + d * 0.47);
      const centre = env.projection.tileToScreen(x + fu, y + fv);
      const rx = s * (0.032 + 0.024 * frac(c + i * 0.211 + b * 0.13));
      const ry = s * (0.022 + 0.018 * frac(d + i * 0.337 + a * 0.19));
      ctx.fillStyle = PALETTE.soilPebbleDark;
      ctx.beginPath();
      ctx.ellipse(centre.sx + rx * 0.25, centre.sy + ry * 0.3, rx, ry, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = PALETTE.soilPebble;
      ctx.beginPath();
      ctx.ellipse(centre.sx, centre.sy, rx, ry, 0, 0, TAU);
      ctx.fill();
    }
  }
}

function drawRockFloor(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  // Base fill (shapes[0] contract: exact base/alt parity fill).
  ctx.fillStyle = (x + y) % 2 === 0 ? PALETTE.rockFloor : PALETTE.rockFloorAlt;
  ctx.fillRect(p.sx, p.sy, s, s);
  if (s < VIEW_CONFIG.art.terrainDetailMinTilePx) return;

  const h = hashTile(x, y);
  // Macro-scale geological strata bands (breaks up grey checker monotony across canyon floor).
  const strata = macroNoise(x, y, 4, 73);
  if (strata > 0.6) {
    ctx.fillStyle = PALETTE.rockStrataLight;
    ctx.fillRect(p.sx, p.sy, s, s);
  } else if (strata < 0.38) {
    ctx.fillStyle = PALETTE.rockStrataDark;
    ctx.fillRect(p.sx, p.sy, s, s);
  }

  // Occasional weathered rock hairline crack (~15% of tiles, varied directions).
  if (unitAt(h, 19) < 0.15) {
    const flip = unitAt(h, 6) > 0.5;
    const u0 = 0.18 + 0.2 * unitAt(h, 2);
    const u1 = 0.44 + 0.16 * unitAt(h, 15);
    const u2 = 0.64 + 0.2 * unitAt(h, 5);
    const x0 = p.sx + s * (flip ? 1 - u0 : u0);
    const y0 = p.sy + s * (0.2 + 0.26 * unitAt(h, 9));
    const x1 = p.sx + s * (flip ? 1 - u1 : u1);
    const y1 = p.sy + s * (0.44 + 0.2 * unitAt(h, 21));
    const x2 = p.sx + s * (flip ? 1 - u2 : u2);
    const y2 = p.sy + s * (0.6 + 0.22 * unitAt(h, 13));
    ctx.strokeStyle = PALETTE.rockCrack;
    ctx.lineWidth = Math.max(0.8, s * 0.02);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Varied scree / gravel pebbles.
  const count = 1 + Math.min(2, Math.floor(unitAt(h, 0) * 3));
  const a = unitAt(h, 7);
  const b = unitAt(h, 17);
  const c = unitAt(h, 3);
  const d = unitAt(h, 23);
  for (let i = 0; i < count; i++) {
    const fu = 0.2 + 0.6 * frac(a + i * 0.517 + c * 0.43);
    const fv = 0.2 + 0.6 * frac(b + i * 0.379 + d * 0.47);
    const centre = env.projection.tileToScreen(x + fu, y + fv);
    const r = s * (0.028 + 0.024 * frac(c + i * 0.211 + b * 0.13));
    ctx.fillStyle = i % 2 === 0 ? PALETTE.soilPebble : PALETTE.rockScree;
    ctx.beginPath();
    ctx.arc(centre.sx, centre.sy, r, 0, TAU);
    ctx.fill();
  }
}

/**
 * PR-W3-3V Layer-1 detail overlay (detailed LOD only):
 *  1) `soilEdgeMask` (N=1, E=2, S=4, W=8): organic scalloped soil encroachment on rockFloor bordering soil.
 *  2) `cliffMask` (N=1, W=8): 2-step top-left sunlit cast shadow from adjacent bedrock cliffs onto the floor.
 *  3) `trailFactor` (0..1): subtle weathered footpath/gravel dusting along the eastern canyon approach corridor.
 */
export function drawTerrainOverlay(
  env: DrawEnv,
  x: number,
  y: number,
  soilEdgeMask: number,
  cliffMask: number,
  trailFactor: number,
): void {
  const s = env.projection.lengthToScreen(1);
  if (s < VIEW_CONFIG.art.terrainDetailMinTilePx) return;
  const p = env.projection.tileToScreen(x, y);
  const ctx = env.ctx;
  const sx = p.sx;
  const sy = p.sy;
  const h = hashTile(x, y, 97);

  // 1. Organic scalloped soil-to-rock edge softening (eliminates hard straight green/grey cuts).
  if (soilEdgeMask !== 0) {
    const drawSideLobes = (side: 'N' | 'E' | 'S' | 'W'): void => {
      for (let i = 0; i < 3; i++) {
        const t = (i + 0.5) / 3 + (unitAt(hashTile(x, y, 101 + i * 7), 0) - 0.5) * 0.14;
        const reach = s * (0.12 + 0.12 * unitAt(hashTile(x, y, 131 + i * 5), 4));
        const along = s * (0.2 + 0.08 * unitAt(hashTile(x, y, 157 + i * 3), 8));
        let cx = sx + s * clamp(t, 0.18, 0.82);
        let cy = sy + reach * 0.5;
        let rx = along;
        let ry = reach;
        if (side === 'S') {
          cy = sy + s - reach * 0.5;
        } else if (side === 'W') {
          cx = sx + reach * 0.5;
          cy = sy + s * clamp(t, 0.18, 0.82);
          rx = reach;
          ry = along;
        } else if (side === 'E') {
          cx = sx + s - reach * 0.5;
          cy = sy + s * clamp(t, 0.18, 0.82);
          rx = reach;
          ry = along;
        }
        ctx.fillStyle = PALETTE.terrainEdgeSoilShade;
        ctx.beginPath();
        ctx.ellipse(cx + s * 0.02, cy + s * 0.02, rx, ry, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = PALETTE.terrainEdgeSoil;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx * 0.9, ry * 0.88, 0, 0, TAU);
        ctx.fill();
      }
    };
    if ((soilEdgeMask & BIT_N) !== 0) drawSideLobes('N');
    if ((soilEdgeMask & BIT_S) !== 0) drawSideLobes('S');
    if ((soilEdgeMask & BIT_W) !== 0) drawSideLobes('W');
    if ((soilEdgeMask & BIT_E) !== 0) drawSideLobes('E');
  }

  // 2. Organic weathered canyon approach trail (soft staggered ochre-dust patches + warm gravel specks).
  if (trailFactor > 0.05) {
    ctx.fillStyle = PALETTE.canyonTrailDust;
    const patches = trailFactor > 0.5 ? 2 : 1;
    for (let i = 0; i < patches; i++) {
      const ph = hashTile(x, y, 211 + i * 19);
      const px = sx + s * (0.25 + 0.5 * unitAt(ph, 0));
      const py = sy + s * (0.26 + 0.48 * unitAt(ph, 8));
      const rx = s * (0.34 + 0.18 * trailFactor);
      const ry = s * (0.2 + 0.12 * trailFactor);
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, TAU);
      ctx.fill();
    }
    if (trailFactor > 0.4 && unitAt(h, 12) > 0.42) {
      ctx.fillStyle = PALETTE.canyonTrailRut;
      const gx = sx + s * (0.2 + 0.6 * unitAt(h, 4));
      const gy = sy + s * (0.25 + 0.5 * unitAt(h, 16));
      ctx.beginPath();
      ctx.ellipse(gx, gy, s * 0.14, s * 0.06, 0, 0, TAU);
      ctx.fill();
    }
  }

  // 3. Basalt cliff cast shadow (top-left light -> N bedrock casts S shadow; W bedrock casts E shadow).
  if ((cliffMask & BIT_N) !== 0) {
    ctx.fillStyle = PALETTE.bedrockRimShadowSoft;
    ctx.fillRect(sx, sy, s, s * 0.34);
    ctx.fillStyle = PALETTE.bedrockRimShadow;
    ctx.fillRect(sx, sy, s, s * 0.17);
  }
  if ((cliffMask & BIT_W) !== 0) {
    ctx.fillStyle = PALETTE.bedrockRimShadowSoft;
    ctx.fillRect(sx, sy, s * 0.28, s);
    ctx.fillStyle = PALETTE.bedrockRimShadow;
    ctx.fillRect(sx, sy, s * 0.14, s);
  }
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

export const terrainOverlay = drawTerrainOverlay;
export const floor: TileDrawer = drawFloor;
export const indoorRoom: TileDrawer = drawIndoorRoom;
