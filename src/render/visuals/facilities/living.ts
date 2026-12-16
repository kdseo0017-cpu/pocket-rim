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

type LocalPoint = readonly [number, number];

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

export const LIVING_FACILITY_ART: Readonly<
  Record<'hvac' | 'bed', FacilityArt>
> = {

  hvac: { rotates: false, draw: drawHeater },

  bed: { rotates: true, draw: drawBed },
};
