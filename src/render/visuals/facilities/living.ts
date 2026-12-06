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
// B-02a cooler — wall-embedded, rotates. Indoor slot on the FRONT, outdoor propeller on the BACK.
// ---------------------------------------------------------------------------------------------------------------

function drawCooler({ f }: FacilityBodyArgs): void {
  drawSlab(f, PALETTE.facApplianceTop, PALETTE.facApplianceSide);

  // FRONT indoor air outlet: the widest possible horizontal cool-blue slot with 3 louver lines.
  fillLocalRect(f, 0.10, 0.10, 0.80, 0.20, PALETTE.facCoolBlue);
  for (let i = 0; i < 3; i++) {
    const v = 0.145 + i * 0.055;
    strokeLocal(f, [[0.13, v], [0.87, v]], PALETTE.facApplianceSide, 0.03);
  }

  // BACK outdoor unit: a dark round housing with a static 3-blade propeller.
  const hubU = 0.5;
  const hubV = 0.68;
  fillCircle(f, hubU, hubV, 0.3, PALETTE.facIronDark);
  for (let i = 0; i < 3; i++) {
    const angle = -Math.PI / 2 + (i * TAU) / 3;
    const dirU = Math.cos(angle);
    const dirV = Math.sin(angle);
    const perpU = -dirV;
    const perpV = dirU;
    fillLocalPolygon(
      f,
      [
        [hubU + dirU * 0.07 + perpU * 0.045, hubV + dirV * 0.07 + perpV * 0.045],
        [hubU + dirU * 0.15 + perpU * 0.065, hubV + dirV * 0.15 + perpV * 0.065],
        [hubU + dirU * 0.26, hubV + dirV * 0.26],
        [hubU + dirU * 0.15 - perpU * 0.065, hubV + dirV * 0.15 - perpV * 0.065],
        [hubU + dirU * 0.07 - perpU * 0.045, hubV + dirV * 0.07 - perpV * 0.045],
      ],
      PALETTE.facSteelTop,
    );
  }
  fillCircle(f, hubU, hubV, 0.075, PALETTE.facIron);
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
// B-02c vent — wall-embedded, rotates. Off-white frame, round exhaust toward the back, three vertical grille bars.
// ---------------------------------------------------------------------------------------------------------------

function drawVent({ f }: FacilityBodyArgs): void {
  drawSlab(f, PALETTE.facApplianceTop, PALETTE.facApplianceSide);

  // Mounting lip along the indoor FRONT edge (asymmetry so the four facings differ).
  fillLocalRect(f, 0.08, 0.08, 0.84, 0.08, PALETTE.facSteelSide);

  // Enlarged round exhaust, pushed slightly toward the outdoor BACK.
  fillCircle(f, 0.5, 0.56, 0.3, PALETTE.facIronDark);

  // Three widely spaced vertical grille bars over the exhaust.
  for (const u of [0.3, 0.5, 0.7]) {
    fillLocalRect(f, u - 0.035, 0.32, 0.07, 0.48, PALETTE.facApplianceSide);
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
