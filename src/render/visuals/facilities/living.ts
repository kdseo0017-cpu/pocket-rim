/**
 * Living facility art (PR-2.5B-1, art master DB v4.0 rows B-02a~B-02f).
 *
 * No-outline 2.5D: a darker side tone under a lighter top face, every detail designed in the UNROTATED local layout
 * (u, v) and drawn only through the FacilityFrame projection, so rotation works automatically. The dispatcher paints the
 * four-signal state overlay itself; these drawers never paint the state / shadow tokens.
 */

import { PALETTE } from '../palette';
import type { FacilityArt, FacilityBodyArgs, FacilityFrame } from './common';
import { drawSlab } from './common';

const TAU = Math.PI * 2;
type LocalPoint = readonly [number, number];

/** Filled circle at local (u, v) with a radius in tiles. */
function fillCircle(f: FacilityFrame, u: number, v: number, radius: number, colour: string): void {
  const p = f.pt(u, v);
  f.ctx.fillStyle = colour;
  f.ctx.beginPath();
  f.ctx.arc(p.sx, p.sy, f.len(radius), 0, TAU);
  f.ctx.fill();
}

/** Filled axis-aligned local rect (rotation safe through f.rect). */
function fillLocalRect(
  f: FacilityFrame,
  u: number,
  v: number,
  w: number,
  h: number,
  colour: string,
): void {
  const r = f.rect(u, v, w, h);
  f.ctx.fillStyle = colour;
  f.ctx.fillRect(r.x, r.y, r.w, r.h);
}

/** Filled rounded local rect (pillow / cushion). */
function fillLocalRoundRect(
  f: FacilityFrame,
  u: number,
  v: number,
  w: number,
  h: number,
  radius: number,
  colour: string,
): void {
  const r = f.rect(u, v, w, h);
  const rad = Math.min(f.len(radius), Math.min(r.w, r.h) / 2);
  f.ctx.fillStyle = colour;
  f.ctx.beginPath();
  f.ctx.roundRect(r.x, r.y, r.w, r.h, rad);
  f.ctx.fill();
}

/** Struck polyline through local points (louver / fin / coil / seam). */
function strokeLocal(
  f: FacilityFrame,
  points: readonly LocalPoint[],
  colour: string,
  lineWidthTiles: number,
): void {
  const ctx = f.ctx;
  ctx.strokeStyle = colour;
  ctx.lineWidth = f.len(lineWidthTiles);
  ctx.beginPath();
  points.forEach(([u, v], index) => {
    const p = f.pt(u, v);
    if (index === 0) ctx.moveTo(p.sx, p.sy);
    else ctx.lineTo(p.sx, p.sy);
  });
  ctx.stroke();
}

/** Filled polygon through local points (fan blades / angular details). */
function fillLocalPolygon(f: FacilityFrame, points: readonly LocalPoint[], colour: string): void {
  const ctx = f.ctx;
  ctx.fillStyle = colour;
  ctx.beginPath();
  points.forEach(([u, v], index) => {
    const p = f.pt(u, v);
    if (index === 0) ctx.moveTo(p.sx, p.sy);
    else ctx.lineTo(p.sx, p.sy);
  });
  ctx.closePath();
  ctx.fill();
}

// ---------------------------------------------------------------------------------------------------------------
// B-02a cooler — wall-embedded, rotates. Direction by shape (CoC build UI, director 2026-12-13): the FRONT half (cold,
// room side) is a blue fan grille with white frost, the BACK half (hot, outdoor side) an orange / red radiator with
// heat waves, split by the dark wall seam — the two sides read apart even as a 1-tile insert at zoom 20.
// ---------------------------------------------------------------------------------------------------------------

function drawCooler({ f }: FacilityBodyArgs): void {
  drawSlab(f, PALETTE.facApplianceTop, PALETTE.facApplianceSide);

  // FRONT (cold): blue panel, a round deep-blue fan behind 3 white grille bars, frost along the front lip.
  fillLocalRect(f, 0.07, 0.06, 0.86, 0.4, PALETTE.facCoolBlue);
  fillCircle(f, 0.5, 0.27, 0.17, PALETTE.facCoolDeep);
  for (const v of [0.2, 0.27, 0.34]) strokeLocal(f, [[0.3, v], [0.7, v]], PALETTE.facFrost, 0.035);
  strokeLocal(f, [[0.08, 0.075], [0.92, 0.075]], PALETTE.facFrost, 0.045);
  for (const u of [0.15, 0.85]) {
    fillLocalPolygon(f, [[u, 0.1], [u + 0.05, 0.17], [u, 0.24], [u - 0.05, 0.17]], PALETTE.facFrost);
  }

  // Wall seam between the two halves.
  fillLocalRect(f, 0.04, 0.47, 0.92, 0.06, PALETTE.facIronDark);

  // BACK (hot): dark red radiator body with 5 orange fins and a warm wavy line at the outdoor edge.
  fillLocalRect(f, 0.07, 0.54, 0.86, 0.4, PALETTE.facHotDeep);
  for (let i = 0; i < 5; i++) {
    const u = 0.17 + i * 0.165;
    fillLocalRect(f, u - 0.035, 0.58, 0.07, 0.26, PALETTE.facHotFin);
  }
  const wave: LocalPoint[] = [];
  for (let k = 0; k <= 8; k++) wave.push([0.12 + k * 0.095, 0.895 + (k % 2 === 0 ? -0.025 : 0.025)]);
  strokeLocal(f, wave, PALETTE.facHeatWave, 0.04);
}

// ---------------------------------------------------------------------------------------------------------------
// B-02b heater — fixed. Cast-iron rounded radiator with three orange heating coils.
// ---------------------------------------------------------------------------------------------------------------

function drawHeater({ f, state }: FacilityBodyArgs): void {
  drawSlab(f, PALETTE.facIron, PALETTE.facIronDark);

  // Vertical cast-iron fins.
  for (const u of [0.24, 0.42, 0.58, 0.76]) {
    strokeLocal(f, [[u, 0.16], [u, 0.84]], PALETTE.facIronDark, 0.05);
  }

  // Three horizontal coils; switched off they read as cold iron.
  const coil = state === 'off' ? PALETTE.facIronDark : PALETTE.facHeatCoil;
  for (let row = 0; row < 3; row++) {
    const baseV = 0.32 + row * 0.18;
    const points: LocalPoint[] = [];
    const steps = 7;
    for (let k = 0; k < steps; k++) {
      const u = 0.2 + (0.6 * k) / (steps - 1);
      const v = baseV + (k % 2 === 0 ? -0.035 : 0.035);
      points.push([u, v]);
    }
    strokeLocal(f, points, coil, 0.05);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// B-02c vent — wall-embedded, rotates. It only equalises the two rooms, so the art is front / back symmetric (CoC build
// UI, director 2026-12-13): a dark duct passage straight through the wall with the same grille on both ends; the
// facing shows which two sides it joins. Closed (off), steel shutters cover both grilles.
// ---------------------------------------------------------------------------------------------------------------

function drawVent({ f, state }: FacilityBodyArgs): void {
  drawSlab(f, PALETTE.facApplianceTop, PALETTE.facApplianceSide);

  // Wall cheeks on both sides of the passage.
  fillLocalRect(f, 0.06, 0.06, 0.18, 0.88, PALETTE.facApplianceSide);
  fillLocalRect(f, 0.76, 0.06, 0.18, 0.88, PALETTE.facApplianceSide);

  // The duct passage, front edge to back edge.
  fillLocalRect(f, 0.28, 0.04, 0.44, 0.92, PALETTE.facVentDuct);

  // The same grille at each end (3 bars across the passage); closed = solid shutters.
  for (const v0 of [0.06, 0.72]) {
    if (state === 'off') {
      fillLocalRect(f, 0.26, v0, 0.48, 0.22, PALETTE.facSteelSide);
      continue;
    }
    for (let k = 0; k < 3; k++) fillLocalRect(f, 0.26, v0 + 0.02 + k * 0.075, 0.48, 0.04, PALETTE.facSteelTop);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// B-02d lamp — fixed. Steel base, bright bulb dome and eight radial light rays (running only).
// ---------------------------------------------------------------------------------------------------------------

function drawLamp({ f, state }: FacilityBodyArgs): void {
  const ctx = f.ctx;
  const lit = state !== 'off';

  // Steel round base: darker rim, then a lit top disc offset slightly up-left.
  fillCircle(f, 0.5, 0.5, 0.3, PALETTE.facSteelSide);
  fillCircle(f, 0.46, 0.46, 0.24, PALETTE.facSteelTop);

  // Bulb dome; switched off it is an unlit appliance cap.
  if (lit) {
    fillCircle(f, 0.44, 0.42, 0.14, PALETTE.facPaperCream);
    fillCircle(f, 0.44, 0.42, 0.08, PALETTE.facBoltYellow);
  } else {
    fillCircle(f, 0.44, 0.42, 0.14, PALETTE.facApplianceSide);
  }

  // Eight short radial rays between the base and the tile edge (kept inside the tile).
  if (lit) {
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.strokeStyle = PALETTE.facBoltYellow;
    ctx.lineWidth = f.len(0.035);
    for (let i = 0; i < 8; i++) {
      const angle = (i * TAU) / 8 + Math.PI / 8;
      const dirU = Math.cos(angle);
      const dirV = Math.sin(angle);
      const inner = f.pt(0.5 + dirU * 0.3, 0.5 + dirV * 0.3);
      const outer = f.pt(0.5 + dirU * 0.44, 0.5 + dirV * 0.44);
      ctx.beginPath();
      ctx.moveTo(inner.sx, inner.sy);
      ctx.lineTo(outer.sx, outer.sy);
      ctx.stroke();
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// B-02e bed — rotates (1x2). Wooden frame, mattress, head pillow on the FRONT and a folded olive blanket at the FOOT.
// ---------------------------------------------------------------------------------------------------------------

function drawBed({ f }: FacilityBodyArgs): void {
  drawSlab(f, PALETTE.facWoodTop, PALETTE.facWoodSide);

  // Mattress inset, leaving the wooden frame visible.
  fillLocalRect(f, 0.1, 0.06, 0.8, 1.88, PALETTE.facPaperCream);

  // Bright pillow at the head (local front).
  fillLocalRoundRect(f, 0.16, 0.12, 0.68, 0.3, 0.07, PALETTE.facBedPillow);

  // Olive blanket over the foot, with a folded-back band and a highlight fold line at its top edge.
  fillLocalRect(f, 0.1, 0.9, 0.8, 1.02, PALETTE.facBedBlanket);
  fillLocalRect(f, 0.1, 0.76, 0.8, 0.14, PALETTE.facBedBlanket);
  strokeLocal(f, [[0.12, 0.9], [0.88, 0.9]], PALETTE.treeHi, 0.03);
}

// ---------------------------------------------------------------------------------------------------------------
// B-02f table — fixed (2x2). A warm wooden top in the centre and four chairs, one on each side.
// ---------------------------------------------------------------------------------------------------------------

interface ChairSpec {
  readonly seat: readonly [number, number, number, number];
  readonly back: readonly [number, number, number, number];
}

const TABLE_CHAIRS: readonly ChairSpec[] = [
  { seat: [0.86, 0.1, 0.28, 0.16], back: [0.84, 0.03, 0.32, 0.08] }, // north
  { seat: [0.86, 1.74, 0.28, 0.16], back: [0.84, 1.89, 0.32, 0.08] }, // south
  { seat: [0.1, 0.86, 0.16, 0.28], back: [0.03, 0.84, 0.08, 0.32] }, // west
  { seat: [1.74, 0.86, 0.16, 0.28], back: [1.89, 0.84, 0.08, 0.32] }, // east
];

function drawTable({ f }: FacilityBodyArgs): void {
  drawSlab(f, PALETTE.facWoodSide, PALETTE.facWoodSide);

  // Four chairs: a top-lit back rest at the outer edge, a darker seat toward the table.
  for (const chair of TABLE_CHAIRS) {
    fillLocalRect(f, chair.back[0], chair.back[1], chair.back[2], chair.back[3], PALETTE.facWoodTop);
    fillLocalRect(f, chair.seat[0], chair.seat[1], chair.seat[2], chair.seat[3], PALETTE.facWoodSide);
  }

  // Warm wooden table top in the centre (2-tone: side body + lit top face).
  fillLocalRect(f, 0.35, 0.35, 1.3, 1.3, PALETTE.facWoodSide);
  fillLocalRect(f, 0.37, 0.35, 1.26, 1.2, PALETTE.facWoodTop);

  // Two plank seams across the top face.
  strokeLocal(f, [[0.4, 0.74], [1.6, 0.74]], PALETTE.facWoodSide, 0.03);
  strokeLocal(f, [[0.4, 1.12], [1.6, 1.12]], PALETTE.facWoodSide, 0.03);
}

export const LIVING_FACILITY_ART: Readonly<
  Record<'cooler' | 'heater' | 'vent' | 'lamp' | 'bed' | 'table', FacilityArt>
> = {
  cooler: { rotates: true, draw: drawCooler },
  heater: { rotates: false, draw: drawHeater },
  vent: { rotates: true, draw: drawVent },
  lamp: { rotates: false, draw: drawLamp },
  bed: { rotates: true, draw: drawBed },
  table: { rotates: false, draw: drawTable },
};
