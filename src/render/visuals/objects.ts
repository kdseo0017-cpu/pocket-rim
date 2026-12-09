/**
 * Natural / map object, ground item and shadow drawers (ARCH-16). Positions come only from
 * `env.projection.tileToScreen`; sizes from `lengthToScreen`.
 *
 * PR-2.5B-1 (art master DB v4.0): no-outline 2.5D inside the tile / footprint — top light face + darker side tone,
 * no border stroke around the silhouette, no shadow of its own (Layer 3 casts it).
 */

import { VIEW_CONFIG } from '../../data/viewConfig';
import type { ItemKindId } from '../../sim/items/types';
import type { GrowingCropId } from '../../sim/map/types';
import { GROUND_RESOURCE_GROUP_BY_ITEM } from '../types';
import type { DrawEnv, FootprintDrawer, TileDrawer, TileObjectId } from '../types';
import { drawDebris } from './defense';
import { PALETTE } from './palette';

const TAU = Math.PI * 2;
const BEAM_PERIOD_MS = 1600;

/** Tile origin (top-left) + tile size, always through the projection. */
interface TileFrame {
  readonly sx: number;
  readonly sy: number;
  readonly s: number;
}

function frame(env: DrawEnv, x: number, y: number): TileFrame {
  const p = env.projection.tileToScreen(x, y);
  return { sx: p.sx, sy: p.sy, s: env.projection.lengthToScreen(1) };
}

// ---------------------------------------------------------------------------
// B-04a / B-04b — rock hill and steel vein (host rock #7C8280 / #4E5351 / #A8AEAC)
// ---------------------------------------------------------------------------

function drawRockHill(env: DrawEnv, x: number, y: number): void {
  const { sx, sy, s } = frame(env, x, y);
  const ctx = env.ctx;
  const cx = sx + s * 0.5;

  // Shaded underside / side tone (bottom-right shadow side, no outline).
  ctx.fillStyle = PALETTE.rockSide;
  ctx.beginPath();
  ctx.ellipse(cx, sy + s * 0.6, s * 0.34, s * 0.26, 0, 0, TAU);
  ctx.fill();

  // Secondary boulder, low on the left.
  ctx.fillStyle = PALETTE.rockBase;
  ctx.beginPath();
  ctx.ellipse(sx + s * 0.3, sy + s * 0.66, s * 0.17, s * 0.13, 0, 0, TAU);
  ctx.fill();

  // Main rock body (multi-layer silhouette).
  ctx.fillStyle = PALETTE.rockBase;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.34, sy + s * 0.72);
  ctx.lineTo(cx - s * 0.27, sy + s * 0.47);
  ctx.lineTo(cx - s * 0.11, sy + s * 0.32);
  ctx.lineTo(cx + s * 0.12, sy + s * 0.34);
  ctx.lineTo(cx + s * 0.28, sy + s * 0.5);
  ctx.lineTo(cx + s * 0.34, sy + s * 0.72);
  ctx.closePath();
  ctx.fill();

  // Upper light face (top-left light source).
  ctx.fillStyle = PALETTE.rockHi;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.2, sy + s * 0.45);
  ctx.lineTo(cx - s * 0.07, sy + s * 0.35);
  ctx.lineTo(cx + s * 0.1, sy + s * 0.37);
  ctx.lineTo(cx + s * 0.18, sy + s * 0.46);
  ctx.lineTo(cx + s * 0.02, sy + s * 0.5);
  ctx.closePath();
  ctx.fill();

  // Moss points at the damp base.
  ctx.fillStyle = PALETTE.moss;
  ctx.beginPath();
  ctx.arc(cx - s * 0.24, sy + s * 0.69, s * 0.045, 0, TAU);
  ctx.arc(cx + s * 0.15, sy + s * 0.72, s * 0.035, 0, TAU);
  ctx.arc(cx + s * 0.25, sy + s * 0.63, s * 0.025, 0, TAU);
  ctx.fill();
}

function drawSteelVein(env: DrawEnv, x: number, y: number): void {
  const { sx, sy, s } = frame(env, x, y);
  const ctx = env.ctx;
  const cx = sx + s * 0.5;

  // Same grey host rock as the rock hill.
  ctx.fillStyle = PALETTE.rockSide;
  ctx.beginPath();
  ctx.ellipse(cx, sy + s * 0.62, s * 0.34, s * 0.25, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = PALETTE.rockBase;
  ctx.beginPath();
  ctx.ellipse(cx, sy + s * 0.6, s * 0.32, s * 0.22, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = PALETTE.rockHi;
  ctx.beginPath();
  ctx.ellipse(cx - s * 0.1, sy + s * 0.5, s * 0.14, s * 0.07, 0, 0, TAU);
  ctx.fill();

  // Oxide fissure bleeding out of the cracks.
  ctx.strokeStyle = PALETTE.ironOxide;
  ctx.lineWidth = s * 0.045;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.26, sy + s * 0.72);
  ctx.lineTo(cx - s * 0.06, sy + s * 0.52);
  ctx.lineTo(cx + s * 0.16, sy + s * 0.62);
  ctx.moveTo(cx - s * 0.26, sy + s * 0.72);
  ctx.lineTo(cx + s * 0.04, sy + s * 0.74);
  ctx.stroke();

  // Three angular metal crystals embedded in the host rock.
  const shards: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [-0.2, 0.62, -0.14, 0.3, -0.02],
    [0.04, 0.66, 0.1, 0.34, 0.2],
    [0.16, 0.72, 0.24, 0.48, 0.3],
  ];
  for (const [ax, ay, tx, ty, bx] of shards) {
    ctx.fillStyle = PALETTE.ironCrystal;
    ctx.beginPath();
    ctx.moveTo(cx + s * ax, sy + s * ay);
    ctx.lineTo(cx + s * tx, sy + s * ty);
    ctx.lineTo(cx + s * bx, sy + s * ay);
    ctx.closePath();
    ctx.fill();
    // Metal highlight on the upper-left facet.
    ctx.fillStyle = PALETTE.ironCrystalHi;
    ctx.beginPath();
    ctx.moveTo(cx + s * ax, sy + s * ay);
    ctx.lineTo(cx + s * tx, sy + s * ty);
    ctx.lineTo(cx + s * (ax + (bx - ax) * 0.4), sy + s * (ay - 0.04));
    ctx.closePath();
    ctx.fill();
  }
}

// ---------------------------------------------------------------------------
// B-04c — weathered concrete ruin with rusty rebar, riveted plate and faded paint line
// ---------------------------------------------------------------------------

function drawRuin(env: DrawEnv, x: number, y: number): void {
  const { sx, sy, s } = frame(env, x, y);
  const ctx = env.ctx;
  const inset = s * 0.08;
  const size = s - inset * 2;

  // Broken concrete slab.
  ctx.fillStyle = PALETTE.ruinConcrete;
  ctx.fillRect(sx + inset, sy + inset, size, size);

  // Collapsed dark chunk on the lower right (side tone).
  ctx.fillStyle = PALETTE.ruinConcreteDark;
  ctx.beginPath();
  ctx.moveTo(sx + s * 0.52, sy + s * 0.6);
  ctx.lineTo(sx + s * 0.92, sy + s * 0.54);
  ctx.lineTo(sx + s * 0.92, sy + s * 0.86);
  ctx.lineTo(sx + s * 0.6, sy + s * 0.9);
  ctx.closePath();
  ctx.fill();

  // Riveted iron plate on the top-left corner.
  const plateX = sx + s * 0.14;
  const plateY = sy + s * 0.16;
  const plateW = s * 0.36;
  const plateH = s * 0.24;
  ctx.fillStyle = PALETTE.facIron;
  ctx.fillRect(plateX, plateY, plateW, plateH);
  ctx.fillStyle = PALETTE.ruinConcreteDark;
  for (const [rx, ry] of [
    [0.06, 0.06],
    [0.3, 0.06],
    [0.06, 0.18],
    [0.3, 0.18],
  ] as const) {
    ctx.beginPath();
    ctx.arc(plateX + s * rx, plateY + s * ry, s * 0.016, 0, TAU);
    ctx.fill();
  }

  // Rusty rebar poking out of the broken edge.
  ctx.strokeStyle = PALETTE.wreckRust;
  ctx.lineWidth = s * 0.035;
  ctx.beginPath();
  ctx.moveTo(sx + s * 0.16, sy + s * 0.72);
  ctx.lineTo(sx + s * 0.4, sy + s * 0.6);
  ctx.lineTo(sx + s * 0.46, sy + s * 0.48);
  ctx.moveTo(sx + s * 0.2, sy + s * 0.84);
  ctx.lineTo(sx + s * 0.44, sy + s * 0.78);
  ctx.stroke();

  // Faded yellow paint line along the base (alpha 0.6, restored).
  ctx.save();
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = PALETTE.facRulerYellow;
  ctx.fillRect(sx + s * 0.16, sy + s * 0.66, s * 0.3, s * 0.035);
  ctx.fillRect(sx + s * 0.52, sy + s * 0.66, s * 0.24, s * 0.035);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// B-04d / B-04e — wild tree and berry bush
// ---------------------------------------------------------------------------

function drawTree(env: DrawEnv, x: number, y: number): void {
  const { sx, sy, s } = frame(env, x, y);
  const ctx = env.ctx;
  const cx = sx + s * 0.5;

  // Brown pillar exposed in the bottom 46% of the tile.
  ctx.fillStyle = PALETTE.trunkBark;
  ctx.fillRect(cx - s * 0.055, sy + s * 0.54, s * 0.11, s * 0.39);

  // Three-tier round canopy (each tier lighter / smaller toward the top).
  ctx.fillStyle = PALETTE.treeCanopy;
  ctx.beginPath();
  ctx.ellipse(cx, sy + s * 0.36, s * 0.2, s * 0.18, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx - s * 0.1, sy + s * 0.26, s * 0.14, 0, TAU);
  ctx.arc(cx + s * 0.1, sy + s * 0.26, s * 0.14, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, sy + s * 0.16, s * 0.12, 0, TAU);
  ctx.fill();

  // Sun-lit upper-left highlight.
  ctx.fillStyle = PALETTE.treeHi;
  ctx.beginPath();
  ctx.arc(cx - s * 0.09, sy + s * 0.24, s * 0.07, 0, TAU);
  ctx.fill();
}

/** Low bush body shared by the ripe and the regrowing bush (no trunk). */
function berryBushBody(env: DrawEnv, sx: number, sy: number, s: number): void {
  const ctx = env.ctx;
  const cx = sx + s * 0.5;
  ctx.fillStyle = PALETTE.treeCanopy;
  ctx.beginPath();
  ctx.ellipse(cx, sy + s * 0.62, s * 0.26, s * 0.17, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx - s * 0.18, sy + s * 0.58, s * 0.13, 0, TAU);
  ctx.arc(cx + s * 0.18, sy + s * 0.58, s * 0.13, 0, TAU);
  ctx.fill();
  ctx.fillStyle = PALETTE.treeHi;
  ctx.beginPath();
  ctx.arc(cx - s * 0.1, sy + s * 0.52, s * 0.06, 0, TAU);
  ctx.fill();
}

function drawBerryBush(env: DrawEnv, x: number, y: number): void {
  const { sx, sy, s } = frame(env, x, y);
  const ctx = env.ctx;
  berryBushBody(env, sx, sy, s);
  const cx = sx + s * 0.5;

  // EXACTLY five ripe berries (separate filled arcs, colour PALETTE.berryRed).
  const berries: ReadonlyArray<readonly [number, number]> = [
    [-0.14, -0.04],
    [0.1, -0.08],
    [0.0, 0.04],
    [0.16, 0.04],
    [-0.08, -0.12],
  ];
  for (const [dx, dy] of berries) {
    const bx = cx + s * dx;
    const by = sy + s * (0.58 + dy);
    ctx.fillStyle = PALETTE.berryRed;
    ctx.beginPath();
    ctx.arc(bx, by, s * 0.035, 0, TAU);
    ctx.fill();
    // Tiny cool highlight (never berryRed).
    ctx.fillStyle = PALETTE.rockHi;
    ctx.beginPath();
    ctx.arc(bx - s * 0.009, by - s * 0.009, s * 0.011, 0, TAU);
    ctx.fill();
  }
}

function drawBerryBushRegrowing(env: DrawEnv, x: number, y: number): void {
  const { sx, sy, s } = frame(env, x, y);
  berryBushBody(env, sx, sy, s);
  const ctx = env.ctx;
  const cx = sx + s * 0.5;

  // Fresh sprouts instead of ripe berries (no berryRed at all).
  for (const [dx, dy, colour] of [
    [-0.14, 0.48, PALETTE.treeHi],
    [0.06, 0.5, PALETTE.potatoLeaf],
    [0.18, 0.54, PALETTE.treeHi],
  ] as const) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.ellipse(cx + s * dx, sy + s * dy, s * 0.035, s * 0.022, 0, 0, TAU);
    ctx.fill();
  }
}

// ---------------------------------------------------------------------------
// B-04f / B-04g — crops on growing furrows
// ---------------------------------------------------------------------------

function drawCrop(env: DrawEnv, x: number, y: number, crop: GrowingCropId, growth: number, frost: number): void {
  const { sx, sy, s } = frame(env, x, y);
  const ctx = env.ctx;
  const g = Math.min(Math.max(growth, 0), 1);
  const cx = sx + s * 0.5;

  // Tilled soil bed.
  ctx.fillStyle = PALETTE.tilledSoil;
  ctx.fillRect(sx + s * 0.05, sy + s * 0.05, s * 0.9, s * 0.9);

  // Furrow lines.
  ctx.fillStyle = PALETTE.tilledFurrow;
  for (const fy of [0.3, 0.48, 0.66, 0.84]) {
    ctx.fillRect(sx + s * 0.1, sy + s * (fy - 0.018), s * 0.8, s * 0.036);
  }

  const h = s * (0.12 + 0.42 * g); // plant height grows with the crop.
  const baseY = sy + s * 0.82;

  if (crop === 'rice') {
    // Stems then ears: green while growing, golden when ripe.
    ctx.strokeStyle = PALETTE.potatoLeaf;
    ctx.lineWidth = s * 0.028;
    ctx.beginPath();
    for (const dx of [-0.18, -0.06, 0.06, 0.18]) {
      ctx.moveTo(cx + s * dx * 0.7, baseY);
      ctx.lineTo(cx + s * dx, baseY - h);
    }
    ctx.stroke();
    // Leaf blades.
    ctx.fillStyle = PALETTE.treeHi;
    for (const dx of [-0.12, 0.12]) {
      ctx.beginPath();
      ctx.ellipse(cx + s * dx * 1.6, baseY - h * 0.45, s * 0.05, s * 0.02, 0, 0, TAU);
      ctx.fill();
    }
    // Ears.
    ctx.fillStyle = g >= 1 ? PALETTE.riceRipe : PALETTE.treeHi;
    const earR = s * (0.03 + 0.02 * g);
    for (const dx of [-0.18, -0.06, 0.06, 0.18]) {
      ctx.beginPath();
      ctx.ellipse(cx + s * dx, baseY - h - earR * 0.6, earR * 0.7, earR, 0, 0, TAU);
      ctx.fill();
    }
  } else {
    // Sweet potato leaf vines.
    ctx.strokeStyle = PALETTE.potatoLeaf;
    ctx.lineWidth = s * 0.026;
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.2, baseY);
    ctx.lineTo(cx - s * 0.05, baseY - h);
    ctx.lineTo(cx + s * 0.1, baseY - h * 0.7);
    ctx.moveTo(cx + s * 0.16, baseY);
    ctx.lineTo(cx + s * 0.04, baseY - h * 0.8);
    ctx.stroke();
    ctx.fillStyle = PALETTE.potatoLeaf;
    for (const [dx, dy] of [
      [-0.16, 0.78],
      [-0.02, 0.66],
      [0.13, 0.72],
      [0.05, 0.56],
    ] as const) {
      ctx.beginPath();
      ctx.ellipse(cx + s * dx, sy + s * dy, s * 0.06, s * 0.03, 0, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = PALETTE.treeHi;
    ctx.beginPath();
    ctx.ellipse(cx - s * 0.08, sy + s * (0.7 - 0.1 * g), s * 0.035, s * 0.018, 0, 0, TAU);
    ctx.fill();
    // Three purple tubers exposed between the leaves once ripe.
    if (g >= 1) {
      ctx.fillStyle = PALETTE.potatoSkin;
      for (const dx of [-0.14, 0.0, 0.14]) {
        ctx.beginPath();
        ctx.ellipse(cx + s * dx, sy + s * 0.8, s * 0.06, s * 0.075, 0, 0, TAU);
        ctx.fill();
      }
    }
  }

  // Frost-bitten tint only when frosted.
  const f = Math.min(Math.max(frost, 0), 1);
  if (f > 0) {
    ctx.save();
    ctx.globalAlpha = 0.5 + 0.5 * f;
    ctx.fillStyle = PALETTE.frostTint;
    ctx.fillRect(sx + s * 0.06, sy + s * 0.06, s * 0.88, s * 0.88);
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// B-04h — 1x1 shelter hatch (four concentric circles + 4 o'clock LED, no shadow)
// ---------------------------------------------------------------------------

function drawShelterHatch(env: DrawEnv, x: number, y: number): void {
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const c = env.projection.tileToScreen(x + 0.5, y + 0.5);
  const cx = c.sx;
  const cy = c.sy;

  const rings: ReadonlyArray<readonly [string, number]> = [
    [PALETTE.hatchSide, 0.45],
    [PALETTE.hatchCollar, 0.43],
    [PALETTE.hatchMid, 0.35],
    [PALETTE.hatchTop, 0.24],
  ];
  for (const [colour, ratio] of rings) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(cx, cy, ratio * s, 0, TAU);
    ctx.fill();
  }

  // Handles / bolts on the top disk (no outline).
  ctx.fillStyle = PALETTE.hatchDark;
  ctx.fillRect(cx - s * 0.08, cy - s * 0.24, s * 0.16, s * 0.035);
  for (const dx of [-0.08, 0.08]) {
    ctx.beginPath();
    ctx.arc(cx + s * dx, cy - s * 0.22, s * 0.018, 0, TAU);
    ctx.fill();
  }

  // 4 o'clock amber LED (one fixed-px exception: art.hatchLedMinRadiusPx).
  const d = 0.39 * s;
  const ledRadius = Math.max(VIEW_CONFIG.art.hatchLedMinRadiusPx, 0.055 * s);
  ctx.fillStyle = PALETTE.amberGlow;
  ctx.beginPath();
  ctx.arc(cx + d * Math.cos(Math.PI / 6), cy + d * Math.sin(Math.PI / 6), ledRadius, 0, TAU);
  ctx.fill();
}

// ---------------------------------------------------------------------------
// B-04i — abandoned concrete rectifier pad (2x2 or legacy 1x1 footprint)
// ---------------------------------------------------------------------------

function drawOrbitalBeamNode(env: DrawEnv, x: number, y: number, w: number, h: number): void {
  const ctx = env.ctx;
  const tl = env.projection.tileToScreen(x, y);
  const br = env.projection.tileToScreen(x + w, y + h);
  const basis = Math.min(env.projection.lengthToScreen(w), env.projection.lengthToScreen(h));
  const inset = basis * 0.06;
  const left = tl.sx + inset;
  const top = tl.sy + inset;
  const right = br.sx - inset;
  const bottom = br.sy - inset;

  // Shaded pad side (bottom edge, top-left light source).
  ctx.fillStyle = PALETTE.beamConcreteDark;
  ctx.fillRect(left + basis * 0.05, bottom - basis * 0.12, right - left - basis * 0.05, basis * 0.12);

  // Top concrete face with a broken (notched) right edge.
  ctx.fillStyle = PALETTE.beamConcrete;
  ctx.beginPath();
  ctx.moveTo(left, top);
  ctx.lineTo(right, top);
  ctx.lineTo(right, top + basis * 0.3);
  ctx.lineTo(right - basis * 0.07, top + basis * 0.38);
  ctx.lineTo(right, top + basis * 0.46);
  ctx.lineTo(right, bottom - basis * 0.16);
  ctx.lineTo(left, bottom - basis * 0.16);
  ctx.closePath();
  ctx.fill();

  // Recessed grid (dark inset) with verdigris traces.
  const gx0 = left + basis * 0.2;
  const gy0 = top + basis * 0.22;
  const gx1 = right - basis * 0.2;
  const gy1 = bottom - basis * 0.28;
  const gw = gx1 - gx0;
  const gh = gy1 - gy0;
  ctx.fillStyle = PALETTE.beamGrid;
  ctx.fillRect(gx0, gy0, gw, gh);
  ctx.strokeStyle = PALETTE.beamVerdigris;
  ctx.lineWidth = basis * 0.018;
  ctx.beginPath();
  ctx.moveTo(gx0 + gw / 3, gy0);
  ctx.lineTo(gx0 + gw / 3, gy1);
  ctx.moveTo(gx0 + (gw * 2) / 3, gy0);
  ctx.lineTo(gx0 + (gw * 2) / 3, gy1);
  ctx.moveTo(gx0, gy0 + gh / 2);
  ctx.lineTo(gx1, gy0 + gh / 2);
  ctx.stroke();

  // Two copper cables running from the grid out to the pad edge.
  ctx.strokeStyle = PALETTE.beamCopper;
  ctx.lineWidth = basis * 0.03;
  ctx.beginPath();
  ctx.moveTo(gx0 + gw * 0.2, gy1);
  ctx.lineTo(gx0 + gw * 0.2, bottom - basis * 0.06);
  ctx.moveTo(gx1 - gw * 0.15, gy0);
  ctx.lineTo(gx1 - gw * 0.15, top + basis * 0.12);
  ctx.stroke();

  // Warning stripe on the lower-left of the pad.
  ctx.fillStyle = PALETTE.facRulerYellow;
  ctx.fillRect(left + basis * 0.24, bottom - basis * 0.3, basis * 0.26, basis * 0.06);

  // Three bolts.
  ctx.fillStyle = PALETTE.beamGridHi;
  for (const [bx, by] of [
    [left + basis * 0.12, top + basis * 0.12],
    [right - basis * 0.12, top + basis * 0.12],
    [right - basis * 0.12, bottom - basis * 0.24],
  ] as const) {
    ctx.beginPath();
    ctx.arc(bx, by, basis * 0.028, 0, TAU);
    ctx.fill();
  }

  // Amber beacon, pulsing with the animation clock (alpha never 0, restored).
  const bcx = left + (right - left) * 0.5;
  const bcy = top + basis * 0.5;
  const phase = (env.timeMs % BEAM_PERIOD_MS) / BEAM_PERIOD_MS;
  const pulse = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(phase * TAU));
  ctx.save();
  ctx.globalAlpha = pulse;
  ctx.fillStyle = PALETTE.beamBeacon;
  ctx.beginPath();
  ctx.arc(bcx, bcy, basis * 0.09, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = 0.4 * pulse;
  ctx.strokeStyle = PALETTE.beamBeacon;
  ctx.lineWidth = basis * 0.02;
  ctx.beginPath();
  ctx.arc(bcx, bcy, basis * 0.14, 0, TAU);
  ctx.stroke();
  ctx.restore();

  // Tiny flickering spark (deterministic from env.timeMs).
  if ((env.timeMs % 900) < 260) {
    ctx.strokeStyle = PALETTE.facBoltYellow;
    ctx.lineWidth = basis * 0.015;
    ctx.beginPath();
    ctx.moveTo(bcx + basis * 0.1, bcy - basis * 0.12);
    ctx.lineTo(bcx + basis * 0.16, bcy - basis * 0.05);
    ctx.moveTo(bcx + basis * 0.16, bcy - basis * 0.05);
    ctx.lineTo(bcx + basis * 0.12, bcy + basis * 0.02);
    ctx.moveTo(bcx - basis * 0.12, bcy - basis * 0.1);
    ctx.lineTo(bcx - basis * 0.07, bcy - basis * 0.04);
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------
// B-06 — ground resource stacks (10 items, 6 groups)
// ---------------------------------------------------------------------------

function rawFoodProduceColour(kind: ItemKindId): string {
  switch (kind) {
    case 'sweetPotato':
      return PALETTE.potatoSkin;
    case 'wildBerry':
      return PALETTE.berryRed;
    default:
      return PALETTE.riceRipe;
  }
}

function drawGroundItem(env: DrawEnv, x: number, y: number, itemKind: ItemKindId, _amount: number): void {
  const { sx, sy, s } = frame(env, x, y);
  const ctx = env.ctx;
  const cx = sx + s * 0.5;
  const cy = sy + s * 0.5;
  const group = GROUND_RESOURCE_GROUP_BY_ITEM[itemKind];

  if (group === 'wood') {
    // Three stacked logs with pale cut ends.
    for (let i = 0; i < 3; i++) {
      const lx = sx + s * (0.16 + (i === 1 ? 0.04 : 0));
      const ly = sy + s * (0.42 + i * 0.14);
      const lw = s * 0.6;
      const lh = s * 0.11;
      ctx.fillStyle = PALETTE.resWood;
      ctx.beginPath();
      ctx.roundRect(lx, ly, lw, lh, lh * 0.5);
      ctx.fill();
      ctx.fillStyle = PALETTE.resWoodCut;
      ctx.beginPath();
      ctx.ellipse(lx + lw, ly + lh * 0.5, lh * 0.45, lh * 0.5, 0, 0, TAU);
      ctx.fill();
    }
    return;
  }

  if (group === 'stone') {
    // Loose stone pile (dark base + rounded boulders).
    ctx.fillStyle = PALETTE.resStoneDark;
    ctx.beginPath();
    ctx.ellipse(cx, sy + s * 0.68, s * 0.28, s * 0.14, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = PALETTE.resStone;
    for (const [dx, dy, rx, ry] of [
      [-0.1, 0.62, 0.14, 0.11],
      [0.1, 0.64, 0.12, 0.1],
      [0.0, 0.5, 0.11, 0.09],
    ] as const) {
      ctx.beginPath();
      ctx.ellipse(cx + s * dx, sy + s * dy, s * rx, s * ry, 0, 0, TAU);
      ctx.fill();
    }
    return;
  }

  if (group === 'steel') {
    // Three steel bars (parallelograms) with dark end faces.
    for (let i = 0; i < 3; i++) {
      const oy = sy + s * (0.42 + i * 0.13);
      ctx.fillStyle = PALETTE.resSteel;
      ctx.beginPath();
      ctx.moveTo(sx + s * 0.18, oy + s * 0.1);
      ctx.lineTo(sx + s * 0.78, oy + s * 0.03);
      ctx.lineTo(sx + s * 0.82, oy + s * 0.12);
      ctx.lineTo(sx + s * 0.22, oy + s * 0.19);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = PALETTE.resSteelDark;
      ctx.beginPath();
      ctx.moveTo(sx + s * 0.18, oy + s * 0.1);
      ctx.lineTo(sx + s * 0.22, oy + s * 0.19);
      ctx.lineTo(sx + s * 0.25, oy + s * 0.19);
      ctx.lineTo(sx + s * 0.21, oy + s * 0.1);
      ctx.closePath();
      ctx.fill();
    }
    return;
  }

  if (group === 'parts') {
    // Iron gear with teeth + copper coil + yellow bolt.
    const gearX = cx - s * 0.06;
    const gearY = cy - s * 0.02;
    ctx.fillStyle = PALETTE.facIron;
    ctx.beginPath();
    ctx.arc(gearX, gearY, s * 0.12, 0, TAU);
    ctx.fill();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU;
      ctx.fillRect(gearX + Math.cos(a) * s * 0.14 - s * 0.03, gearY + Math.sin(a) * s * 0.14 - s * 0.03, s * 0.06, s * 0.06);
    }
    ctx.fillStyle = PALETTE.facIronDark;
    ctx.beginPath();
    ctx.arc(gearX, gearY, s * 0.045, 0, TAU);
    ctx.fill();
    // Coil.
    ctx.strokeStyle = PALETTE.facCopper;
    ctx.lineWidth = s * 0.025;
    for (let r = 0; r < 3; r++) {
      ctx.beginPath();
      ctx.arc(cx + s * 0.16, cy + s * 0.12, s * (0.06 + r * 0.022), 0, TAU);
      ctx.stroke();
    }
    // Bolt.
    ctx.fillStyle = PALETTE.facRulerYellow;
    ctx.fillRect(cx + s * 0.12, cy - s * 0.18, s * 0.06, s * 0.06);
    return;
  }

  if (group === 'rawFood') {
    // Woven basket with the item's produce on top.
    const produce = rawFoodProduceColour(itemKind);
    ctx.fillStyle = PALETTE.facWoodSide;
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.22, cy - s * 0.02);
    ctx.lineTo(cx + s * 0.22, cy - s * 0.02);
    ctx.lineTo(cx + s * 0.16, cy + s * 0.24);
    ctx.lineTo(cx - s * 0.16, cy + s * 0.24);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.facWoodTop;
    ctx.fillRect(cx - s * 0.24, cy - s * 0.09, s * 0.48, s * 0.08);
    ctx.fillStyle = produce;
    for (const dx of [-0.1, 0.0, 0.1]) {
      ctx.beginPath();
      ctx.arc(cx + s * dx, cy - s * 0.17, s * 0.07, 0, TAU);
      ctx.fill();
    }
    return;
  }

  // meal — tray with warm stew and vegetables.
  ctx.fillStyle = PALETTE.facApplianceSide;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.26, cy + s * 0.06);
  ctx.lineTo(cx + s * 0.26, cy + s * 0.06);
  ctx.lineTo(cx + s * 0.2, cy + s * 0.26);
  ctx.lineTo(cx - s * 0.2, cy + s * 0.26);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = PALETTE.facApplianceTop;
  ctx.beginPath();
  ctx.ellipse(cx, cy + s * 0.06, s * 0.26, s * 0.12, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = PALETTE.facStewWarm;
  ctx.beginPath();
  ctx.ellipse(cx - s * 0.08, cy + s * 0.04, s * 0.1, s * 0.06, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = PALETTE.treeHi;
  ctx.beginPath();
  ctx.arc(cx + s * 0.06, cy + s * 0.02, s * 0.055, 0, TAU);
  ctx.fill();
  ctx.fillStyle = PALETTE.riceRipe;
  ctx.beginPath();
  ctx.ellipse(cx + s * 0.03, cy + s * 0.09, s * 0.07, s * 0.04, 0, 0, TAU);
  ctx.fill();
}

// ---------------------------------------------------------------------------
// PR-W3-0 outer bedrock (MAP-03 / MAP-18)
// ---------------------------------------------------------------------------

function tileHash(gx: number, gy: number, salt = 0): number {
  let h = (Math.imul(gx | 0, 374761393) + Math.imul(gy | 0, 668265263) + Math.imul(salt | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

const BEDROCK_STRIPE_MIN_PX = 16;
const BEDROCK_FAULT_MIN_PX = 14;
const BEDROCK_MINERAL_MIN_PX = 20;

/** Clamp v into [lo, hi] so jittered vertices stay strictly inside the tile box. */
function bedrockClamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * PR-W3-0 outer bedrock: flat-topped, dark, cold basalt mass filling the tile (Antigravity pre-reviewed basalt,
 * outer straight-bevel organic correction). Light from the top-left: pale top platform + light ridge face, dark cliff
 * side along the bottom / right. No outline, no shadow of its own. All variation comes from tileHash(x, y, salt).
 */
function drawBedrock(env: DrawEnv, x: number, y: number): void {
  const { sx, sy, s } = frame(env, x, y);
  const ctx = env.ctx;
  const h0 = tileHash(x, y, 0);
  const h1 = tileHash(x, y, 1);
  const h2 = tileHash(x, y, 2);
  const h3 = tileHash(x, y, 3);
  const h4 = tileHash(x, y, 4);
  const h5 = tileHash(x, y, 5);
  const px = (fx: number): number => bedrockClamp(sx + fx * s, sx, sx + s);
  const py = (fy: number): number => bedrockClamp(sy + fy * s, sy, sy + s);
  const j = (h: number, amt: number): number => (h - 0.5) * amt;

  // Base fill: whole tile top platform.
  ctx.fillStyle = PALETTE.bedrockTop;
  ctx.fillRect(sx, sy, s, s);

  // Organic polygonal basalt ridge / step on the upper-left.
  const rj0 = j(h0, 0.07);
  const rj1 = j(h1, 0.06);
  const rj2 = j(h2, 0.06);
  ctx.fillStyle = PALETTE.bedrockRidge;
  ctx.beginPath();
  ctx.moveTo(px(0.02), py(0.1 + rj0 * 0.5));
  ctx.lineTo(px(0.3 + rj0), py(0.04));
  ctx.lineTo(px(0.58 + rj1), py(0.1));
  ctx.lineTo(px(0.66 + rj1), py(0.3));
  ctx.lineTo(px(0.44 + rj2), py(0.46));
  ctx.lineTo(px(0.08 + rj2 * 0.5), py(0.4));
  ctx.closePath();
  ctx.fill();

  // Light face on the ridge (top-left light).
  ctx.fillStyle = PALETTE.bedrockHi;
  ctx.beginPath();
  ctx.moveTo(px(0.1), py(0.12));
  ctx.lineTo(px(0.3 + rj0 * 0.5), py(0.07));
  ctx.lineTo(px(0.52 + rj1 * 0.5), py(0.12));
  ctx.lineTo(px(0.56), py(0.22));
  ctx.lineTo(px(0.14), py(0.24));
  ctx.closePath();
  ctx.fill();

  // Pale crest highlight on the ridge peak.
  ctx.fillStyle = PALETTE.bedrockRidgePeak;
  ctx.beginPath();
  ctx.moveTo(px(0.22), py(0.08));
  ctx.lineTo(px(0.34 + rj0 * 0.3), py(0.06));
  ctx.lineTo(px(0.3), py(0.14));
  ctx.lineTo(px(0.2), py(0.13));
  ctx.closePath();
  ctx.fill();

  // Stepped rock ledges across the top platform.
  ctx.fillStyle = PALETTE.bedrockTopAlt;
  ctx.beginPath();
  ctx.moveTo(px(0.55), py(0.3));
  ctx.lineTo(px(0.9 + rj1 * 0.5), py(0.28));
  ctx.lineTo(px(0.92), py(0.38));
  ctx.lineTo(px(0.58), py(0.4));
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = PALETTE.bedrockTopDeep;
  ctx.beginPath();
  ctx.moveTo(px(0.3), py(0.44));
  ctx.lineTo(px(0.92 + rj2 * 0.5), py(0.4));
  ctx.lineTo(px(0.95), py(0.52));
  ctx.lineTo(px(0.34), py(0.56));
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = PALETTE.bedrockRidge;
  ctx.beginPath();
  ctx.moveTo(px(0.12), py(0.55));
  ctx.lineTo(px(0.8 + rj0 * 0.5), py(0.52));
  ctx.lineTo(px(0.82), py(0.63));
  ctx.lineTo(px(0.14), py(0.66));
  ctx.closePath();
  ctx.fill();

  // Dark cliff side along the bottom (jittered top edge, not a straight bevel).
  const cj0 = j(h2, 0.06);
  const cj1 = j(h3, 0.06);
  ctx.fillStyle = PALETTE.bedrockSide;
  ctx.beginPath();
  ctx.moveTo(px(0), py(0.68 + cj0));
  ctx.lineTo(px(1), py(0.64 + cj1));
  ctx.lineTo(px(1), py(1));
  ctx.lineTo(px(0), py(1));
  ctx.closePath();
  ctx.fill();

  // Darker cliff face along the right edge.
  const ej = j(h1, 0.05);
  ctx.fillStyle = PALETTE.bedrockSideEast;
  ctx.beginPath();
  ctx.moveTo(px(0.8 + ej), py(0.34));
  ctx.lineTo(px(1), py(0.3));
  ctx.lineTo(px(1), py(1));
  ctx.lineTo(px(0.8 + ej), py(1));
  ctx.closePath();
  ctx.fill();

  // Lowest cold band.
  const dj = j(h0, 0.04);
  ctx.fillStyle = PALETTE.bedrockSideDeep;
  ctx.beginPath();
  ctx.moveTo(px(0), py(0.88 + dj));
  ctx.lineTo(px(1), py(0.86 + dj));
  ctx.lineTo(px(1), py(1));
  ctx.lineTo(px(0), py(1));
  ctx.closePath();
  ctx.fill();

  // Vertical basalt column stripes on the cliff side.
  if (s >= BEDROCK_STRIPE_MIN_PX) {
    const stripeCount = 2 + Math.floor(h2 * 2);
    const stripeW = Math.max(1, s * 0.035);
    ctx.fillStyle = PALETTE.bedrockSideDeep;
    for (let i = 0; i < stripeCount; i++) {
      const f = h3 + i * 0.37 + i * i * 0.11;
      const frac = f - Math.floor(f);
      const fx = 0.1 + 0.78 * frac;
      const rx = bedrockClamp(sx + fx * s, sx, sx + s - stripeW);
      const rw = Math.min(stripeW, sx + s - rx);
      const sf = h4 + i * 0.13;
      const sfrac = sf - Math.floor(sf);
      const ry = py(0.7 + j(sfrac, 0.03));
      const rBottom = sy + s;
      ctx.fillRect(rx, ry, rw, Math.max(0, rBottom - ry));
    }
  }

  // One deterministic fault crack with a highlight edge.
  if (s >= BEDROCK_FAULT_MIN_PX) {
    const fx0 = 0.32 + j(h4, 0.12);
    const fx1 = 0.46 + j(h5, 0.12);
    const fx2 = 0.58 + j(h0, 0.12);
    ctx.strokeStyle = PALETTE.bedrockFault;
    ctx.lineWidth = Math.max(1, s * 0.035);
    ctx.beginPath();
    ctx.moveTo(px(fx0), py(0.14));
    ctx.lineTo(px(fx1), py(0.45));
    ctx.lineTo(px(fx2), py(0.86));
    ctx.stroke();
    const shift = Math.max(1, s * 0.02);
    const hx = (fx: number): number => bedrockClamp(sx + fx * s - shift, sx, sx + s);
    ctx.strokeStyle = PALETTE.bedrockFaultHi;
    ctx.lineWidth = Math.max(1, s * 0.014);
    ctx.beginPath();
    ctx.moveTo(hx(fx0), py(0.14));
    ctx.lineTo(hx(fx1), py(0.45));
    ctx.lineTo(hx(fx2), py(0.86));
    ctx.stroke();
  }

  // Tiny mineral flecks on the top platform.
  if (s >= BEDROCK_MINERAL_MIN_PX) {
    const fleckCount = 1 + Math.floor(h5 * 3);
    for (let i = 0; i < fleckCount; i++) {
      const ff = h4 + i * 0.43 + i * i * 0.07;
      const gf = h5 + i * 0.61;
      const ffrac = ff - Math.floor(ff);
      const gfrac = gf - Math.floor(gf);
      const r = Math.max(s * 0.022, 0.7);
      const mxx = bedrockClamp(sx + (0.15 + 0.7 * ffrac) * s, sx + r, sx + s - r);
      const myy = bedrockClamp(sy + (0.12 + 0.4 * gfrac) * s, sy + r, sy + s - r);
      ctx.fillStyle = i % 2 === 0 ? PALETTE.bedrockRidgePeak : PALETTE.bedrockFaultHi;
      ctx.beginPath();
      ctx.arc(mxx, myy, Math.min(r, s * 0.035), 0, TAU);
      ctx.fill();
    }
  }
}

// ---------------------------------------------------------------------------
// Layer 3 object shadow (unchanged contract)
// ---------------------------------------------------------------------------

function drawTileShadow(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.fillStyle = PALETTE.shadow;
  ctx.beginPath();
  ctx.ellipse(p.sx + s * 0.58, p.sy + s * 0.6, s * 0.4, s * 0.22, 0, 0, TAU);
  ctx.fill();
}

export const objects: Readonly<Record<TileObjectId, TileDrawer>> = {
  rockHill: drawRockHill,
  steelVein: drawSteelVein,
  ruin: drawRuin,
  tree: drawTree,
  berryBush: drawBerryBush,
  shelterHatch: drawShelterHatch,
  bedrock: drawBedrock,
  // PR-W3-3A MAP-57: combat debris art (visuals/defense.ts).
  debris: drawDebris,
};

export const orbitalBeamNode: FootprintDrawer = drawOrbitalBeamNode;
export const berryBushRegrowing: TileDrawer = drawBerryBushRegrowing;
export const crop = drawCrop;

export const groundItem = drawGroundItem;
export const shadowObject: TileDrawer = drawTileShadow;
