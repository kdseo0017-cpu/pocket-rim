/**
 * Designation, build preview drawers (ARCH-16). Positions only via `env.projection`.
 *
 * CoC build UI (director 2026-12-13): facility placement floor + translucent ghost art, screen-fixed arrow handles,
 * the [줄 선택] highlight and the shared white range circle. Arrow sizes are CSS px (zoom independent) handed in by
 * the renderer from ViewConfig.buildHandles; every position still goes through the Projection.
 */

import type { BuildingKindId, DesignationKind, Rotation } from '../../sim/map/types';
import type { Vec2 } from '../../sim/world/types';
import { previewLook } from '../cardArt';
import type { Dir4, DrawEnv, FacilityLook, HandleTone, TileDrawer } from '../types';
import { PALETTE } from './palette';

const TAU = Math.PI * 2;
/** CoC build UI: opacity of the placement ghost art. [T] Claude (task: ~60%). */
const GHOST_ALPHA = 0.6;
/** Placement rim band width outside the footprint, in tiles (at least 3 CSS px). */
const PLACEMENT_RIM = 0.14;

function drawDesignation(colour: string): TileDrawer {
  return (env: DrawEnv, x: number, y: number): void => {
    const p = env.projection.tileToScreen(x, y);
    const s = env.projection.lengthToScreen(1);
    const ctx = env.ctx;
    const inset = s * 0.08;
    const size = s - inset * 2;
    ctx.strokeStyle = colour;
    ctx.lineWidth = s * 0.06;
    ctx.setLineDash([s * 0.14, s * 0.1]);
    ctx.strokeRect(p.sx + inset, p.sy + inset, size, size);
    ctx.setLineDash([]);
    ctx.fillStyle = colour;
    ctx.fillRect(p.sx + inset, p.sy + inset, s * 0.16, s * 0.16);
  };
}

/** PR-S S2 outward band depth (fraction of a tile) and its teeth (count per edge) on a rampart / gate preview tile. */
const OUTWARD_BAND = 0.2;
const OUTWARD_TEETH = 3;

function drawPreview(env: DrawEnv, x: number, y: number, valid: boolean, outward = 0): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const inset = s * 0.03;
  const size = s - inset * 2;
  ctx.fillStyle = valid ? PALETTE.previewValidFill : PALETTE.previewInvalidFill;
  ctx.fillRect(p.sx + inset, p.sy + inset, size, size);
  ctx.strokeStyle = valid ? PALETTE.previewValidStroke : PALETTE.previewInvalidStroke;
  ctx.lineWidth = s * 0.05;
  ctx.strokeRect(p.sx + inset, p.sy + inset, size, size);
  if (outward !== 0) drawOutwardBand(env, p.sx, p.sy, s, outward);
}

/**
 * PR-S S2: the outward (crenel) side of a rampart / gate preview tile — a band along each outward edge with teeth
 * pointing out, so the drag shows which side becomes the firing face before it is confirmed (MAP-77).
 */
function drawOutwardBand(env: DrawEnv, sx: number, sy: number, s: number, outward: number): void {
  const ctx = env.ctx;
  const band = s * OUTWARD_BAND;
  const tooth = s / (OUTWARD_TEETH * 2);
  ctx.fillStyle = PALETTE.previewOutward;
  // N=1 E=2 S=4 W=8: [x, y, w, h] of the band, and the teeth step along the edge.
  const sides: readonly (readonly [number, number, number, number, number, boolean])[] = [
    [1, sx, sy, s, band, true],
    [2, sx + s - band, sy, band, s, false],
    [4, sx, sy + s - band, s, band, true],
    [8, sx, sy, band, s, false],
  ];
  for (const [bit, bx, by, bw, bh, horizontal] of sides) {
    if ((outward & bit) === 0) continue;
    ctx.fillRect(bx, by, bw, bh);
    // Teeth: small merlons sticking out past the edge (crenel rhythm).
    for (let k = 0; k < OUTWARD_TEETH; k++) {
      const offset = tooth * (2 * k + 0.5);
      if (horizontal) ctx.fillRect(bx + offset, bit === 1 ? by - band * 0.5 : by + bh, tooth, band * 0.5);
      else ctx.fillRect(bit === 8 ? bx - band * 0.5 : bx + bw, by + offset, band * 0.5, tooth);
    }
  }
}

/** CoC build UI: facility placement floor tile — deep green / deep red, alpha ~0.5 fill + crisp border. */
/**
 * One footprint tile of the placement ghost: deep green / red floor, and on the footprint's OUTER sides (`edges`,
 * N=1 E=2 S=4 W=8) a solid rim band just outside the tile with a crisp outer line — the building art covers the floor,
 * so the rim keeps "green = can place / red = cannot" readable around it (CoC base pad).
 */
function drawPlacementTile(env: DrawEnv, x: number, y: number, valid: boolean, edges = 0): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.fillStyle = valid ? PALETTE.placementValidFill : PALETTE.placementInvalidFill;
  ctx.fillRect(p.sx, p.sy, s, s);
  if (edges === 0) return;
  const rim = Math.max(3, s * PLACEMENT_RIM);
  const line = Math.max(1.5, s * 0.06);
  const n = (edges & 1) !== 0;
  const e = (edges & 2) !== 0;
  const so = (edges & 4) !== 0;
  const w = (edges & 8) !== 0;
  // Band rectangles outside the tile; a corner square joins two outer sides.
  const x0 = p.sx - (w ? rim : 0);
  const x1 = p.sx + s + (e ? rim : 0);
  const y0 = p.sy - (n ? rim : 0);
  const y1 = p.sy + s + (so ? rim : 0);
  ctx.fillStyle = valid ? PALETTE.placementValidRim : PALETTE.placementInvalidRim;
  if (n) ctx.fillRect(x0, p.sy - rim, x1 - x0, rim);
  if (so) ctx.fillRect(x0, p.sy + s, x1 - x0, rim);
  if (w) ctx.fillRect(p.sx - rim, p.sy, rim, s);
  if (e) ctx.fillRect(p.sx + s, p.sy, rim, s);
  ctx.strokeStyle = valid ? PALETTE.placementValidStroke : PALETTE.placementInvalidStroke;
  ctx.lineWidth = line;
  ctx.beginPath();
  const h = line / 2;
  if (n) {
    ctx.moveTo(x0, y0 + h);
    ctx.lineTo(x1, y0 + h);
  }
  if (so) {
    ctx.moveTo(x0, y1 - h);
    ctx.lineTo(x1, y1 - h);
  }
  if (w) {
    ctx.moveTo(x0 + h, y0);
    ctx.lineTo(x0 + h, y1);
  }
  if (e) {
    ctx.moveTo(x1 - h, y0);
    ctx.lineTo(x1 - h, y1);
  }
  ctx.stroke();
}

type FacilityDrawer = (
  env: DrawEnv,
  x: number,
  y: number,
  w: number,
  h: number,
  kind: BuildingKindId,
  look: FacilityLook,
) => void;

/** Ghost look: switched on, powered, full (battery / generator gauges full), nobody working. */

/** CoC build UI: the placement ghost — the given LOD's facility art drawn at GHOST_ALPHA over the rotated footprint. */
export function makePlacementGhost(facility: FacilityDrawer) {
  return (env: DrawEnv, x: number, y: number, w: number, h: number, kind: BuildingKindId, rotation: Rotation): void => {
    const ctx = env.ctx;
    ctx.save();
    ctx.globalAlpha = GHOST_ALPHA;
    facility(env, x, y, w, h, kind, previewLook(rotation));
    ctx.restore();
  };
}

/** Unit vector of a screen direction. */
function dirVector(dir: Dir4): readonly [number, number] {
  switch (dir) {
    case 'up':
      return [0, -1];
    case 'right':
      return [1, 0];
    case 'down':
      return [0, 1];
    case 'left':
      return [-1, 0];
  }
}

/**
 * CoC build UI: a bold arrow (triangle head + short shaft) centred at (sx, sy), `sizePx` long, pointing `dir`, with a
 * dark rim so it reads on any ground. tone 'move' = green, 'extend' = cyan.
 */
function drawHandleArrow(env: DrawEnv, sx: number, sy: number, dir: Dir4, sizePx: number, tone: HandleTone): void {
  const ctx = env.ctx;
  const [ux, uy] = dirVector(dir);
  const px = -uy;
  const py = ux;
  const half = sizePx / 2;
  const headLen = sizePx * 0.55;
  const headHalf = sizePx * 0.5;
  const shaftHalf = sizePx * 0.2;
  const tipX = sx + ux * half;
  const tipY = sy + uy * half;
  const baseX = tipX - ux * headLen;
  const baseY = tipY - uy * headLen;
  const tailX = sx - ux * half;
  const tailY = sy - uy * half;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(baseX + px * headHalf, baseY + py * headHalf);
  ctx.lineTo(baseX + px * shaftHalf, baseY + py * shaftHalf);
  ctx.lineTo(tailX + px * shaftHalf, tailY + py * shaftHalf);
  ctx.lineTo(tailX - px * shaftHalf, tailY - py * shaftHalf);
  ctx.lineTo(baseX - px * shaftHalf, baseY - py * shaftHalf);
  ctx.lineTo(baseX - px * headHalf, baseY - py * headHalf);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, sizePx * 0.14);
  ctx.strokeStyle = tone === 'move' ? PALETTE.handleMoveRim : PALETTE.handleExtendRim;
  ctx.stroke();
  ctx.fillStyle = tone === 'move' ? PALETTE.handleMove : PALETTE.handleExtend;
  ctx.fill();
  ctx.lineJoin = 'miter';
}

/** CoC build UI: one tile of the [줄 선택] picked line (warm white wash + solid border). */
function drawLineHighlight(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.fillStyle = PALETTE.lineHighlightFill;
  ctx.fillRect(p.sx, p.sy, s, s);
  const line = Math.max(1.5, s * 0.08);
  ctx.strokeStyle = PALETTE.lineHighlightStroke;
  ctx.lineWidth = line;
  ctx.strokeRect(p.sx + line / 2, p.sy + line / 2, s - line, s - line);
}

/** CoC build UI shared range circle: faint white interior + crisp white line (2 CSS px), no glow. */
function drawRangeCircle(env: DrawEnv, center: Vec2, radius: number): void {
  const c = env.projection.tileToScreen(center.x, center.y);
  const r = env.projection.lengthToScreen(radius);
  if (r <= 0) return;
  const ctx = env.ctx;
  ctx.beginPath();
  ctx.arc(c.sx, c.sy, r, 0, TAU);
  ctx.fillStyle = PALETTE.rangeFill;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = PALETTE.rangeStroke;
  ctx.stroke();
}

export const placementTile = drawPlacementTile;
export const handleArrow = drawHandleArrow;
export const lineHighlight = drawLineHighlight;
export const rangeCircle = drawRangeCircle;

export const designation: Readonly<Record<DesignationKind, TileDrawer>> = {
  mine: drawDesignation(PALETTE.designationMine),
  chop: drawDesignation(PALETTE.designationChop),
  deconstruct: drawDesignation(PALETTE.designationDeconstruct),
  demolish: drawDesignation(PALETTE.designationDemolish),
  // W2-2 phase-1 compile stub: forage reuses the chop marker until phase 2 adds its own colour.
  forage: drawDesignation(PALETTE.designationChop),
};

export const preview = drawPreview;
