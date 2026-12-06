/**
 * Power facility art (PR-2.5B-1, art master DB v4.0 B-01a~B-01d).
 *
 * No-outline 2.5D (ART_PIPELINE v4.0 §3): every detail is designed in the unrotated local layout (u, v) and drawn
 * through the FacilityFrame projection. The dispatcher owns the four-signal overlay, so these bodies never paint the
 * state colours, shadows or the legacy facility tokens.
 */

import { PALETTE } from '../palette';
import type { FacilityArt, FacilityBodyArgs, FacilityFrame } from './common';
import { drawSlab } from './common';

const TAU = Math.PI * 2;

/** Filled local-axis rect (corner (u, v), size w x h in tiles) through the projection. */
function fillLocal(f: FacilityFrame, u: number, v: number, w: number, h: number, colour: string): void {
  const r = f.rect(u, v, w, h);
  f.ctx.fillStyle = colour;
  f.ctx.fillRect(r.x, r.y, r.w, r.h);
}

/** Filled local ellipse; rx / ry swap on an odd rotation so the ellipse follows the local axes. */
function fillLocalEllipse(
  f: FacilityFrame,
  u: number,
  v: number,
  rx: number,
  ry: number,
  colour: string,
): void {
  const p = f.pt(u, v);
  const rxPx = f.len(rx);
  const ryPx = f.len(ry);
  const swapped = f.rotation % 2 === 1;
  f.ctx.fillStyle = colour;
  f.ctx.beginPath();
  f.ctx.ellipse(p.sx, p.sy, swapped ? ryPx : rxPx, swapped ? rxPx : ryPx, 0, 0, TAU);
  f.ctx.fill();
}

/** Filled polygon from local points. */
function fillLocalPolygon(f: FacilityFrame, points: readonly (readonly [number, number])[], colour: string): void {
  const { ctx } = f;
  const first = points[0];
  if (first === undefined) return;
  const start = f.pt(first[0], first[1]);
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(start.sx, start.sy);
  for (let i = 1; i < points.length; i++) {
    const point = points[i];
    if (point === undefined) continue;
    const p = f.pt(point[0], point[1]);
    ctx.lineTo(p.sx, p.sy);
  }
  ctx.closePath();
  ctx.fill();
}

/** B-01a 1x1 power panel: steel box in the centre, insulated bundles to all four sides, large yellow bolt. */
function drawPowerPanel(args: FacilityBodyArgs): void {
  const { f } = args;
  const boxU = 0.18;
  const boxV = 0.15;
  const boxW = 0.64;
  const boxH = 0.57;
  const boxRight = boxU + boxW;
  const boxBottom = boxV + boxH;

  // Short thick insulated wire bundles, two per side, running from the box to the four tile edges.
  const wire = PALETTE.facIronDark;
  const thick = 0.065;
  fillLocal(f, 0, 0.28, boxU, thick, wire);
  fillLocal(f, 0, 0.55, boxU, thick, wire);
  fillLocal(f, boxRight, 0.28, 1 - boxRight, thick, wire);
  fillLocal(f, boxRight, 0.55, 1 - boxRight, thick, wire);
  fillLocal(f, 0.30, 0, thick, boxV, wire);
  fillLocal(f, 0.60, 0, thick, boxV, wire);
  fillLocal(f, 0.30, boxBottom, thick, 1 - boxBottom, wire);
  fillLocal(f, 0.60, boxBottom, thick, 1 - boxBottom, wire);

  // Central steel box: darker body first, then the lit top face leaving a side strip at the bottom.
  fillLocal(f, boxU, boxV, boxW, boxH, PALETTE.facSteelSide);
  fillLocal(f, boxU, boxV, boxW, boxH - 0.13, PALETTE.facSteelTop);

  // Large yellow lightning bolt on the box face.
  fillLocalPolygon(
    f,
    [
      [0.56, 0.19],
      [0.39, 0.43],
      [0.48, 0.43],
      [0.42, 0.67],
      [0.64, 0.38],
      [0.54, 0.38],
    ],
    PALETTE.facBoltYellow,
  );
}

/** B-01b 2x2 wood generator: left log intake, centre boiler, right outdoor chimney with steam. */
function drawWoodGenerator(args: FacilityBodyArgs): void {
  const { f, look, state } = args;
  drawSlab(f, PALETTE.facIron, PALETTE.facIronDark);

  // Left third: open dark intake.
  fillLocal(f, 0.08, 0.38, 0.66, 1.34, PALETTE.facIronDark);
  fillLocal(f, 0.10, 0.40, 0.62, 0.06, PALETTE.facIron);

  // Stacked logs: one bark rect + one round cut end per log, count follows the fuel.
  const logCount = Math.round((look.fillRatio ?? 0) * 4);
  const logU = 0.12;
  const logW = 0.50;
  const logH = 0.16;
  const logGap = 0.16;
  for (let i = 0; i < logCount; i++) {
    const v = 0.50 + i * (logH + logGap);
    fillLocal(f, logU, v, logW, logH, PALETTE.facLogBark);
    fillLocalEllipse(f, logU + logW, v + logH / 2, 0.085, logH / 2, PALETTE.facLogCut);
  }

  // Centre: boiler drum with a lit steel top, a copper pipe and an amber firebox window.
  fillLocal(f, 0.78, 0.55, 0.58, 0.90, PALETTE.facSteelSide);
  fillLocal(f, 0.83, 0.60, 0.48, 0.68, PALETTE.facSteelTop);
  fillLocal(f, 1.00, 0.28, 0.10, 0.32, PALETTE.facCopper);
  if (state !== 'off') {
    fillLocal(f, 0.90, 1.02, 0.30, 0.24, PALETTE.facAmberGlow);
  }

  // Right: outdoor chimney with a red band and steam puffs.
  fillLocal(f, 1.52, 0.18, 0.34, 1.05, PALETTE.facStackBody);
  fillLocal(f, 1.52, 0.52, 0.34, 0.12, PALETTE.facStackBand);

  const { ctx } = f;
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = PALETTE.facStackBody;
  const puff = (u: number, v: number, r: number): void => {
    const p = f.pt(u, v);
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, f.len(r), 0, TAU);
    ctx.fill();
  };
  puff(1.63, 0.16, 0.065);
  puff(1.73, 0.10, 0.05);
  puff(1.57, 0.08, 0.042);
  ctx.restore();
}

/** B-01c 2x2 solar panel: thin steel frame, 2x3 navy cell grid and a top-left reflection band. */
function drawSolarPanel(args: FacilityBodyArgs): void {
  const { f } = args;
  drawSlab(f, PALETTE.facSteelTop, PALETTE.facSteelSide);

  const panelU = 0.22;
  const panelV = 0.22;
  const panelW = 1.56;
  const panelH = 1.56;
  const gap = 0.07;

  // Grid backing shows through as the cell separation lines.
  fillLocal(f, panelU, panelV, panelW, panelH, PALETTE.facSolarGrid);

  const cellW = (panelW - 3 * gap) / 2;
  const cellH = (panelH - 4 * gap) / 3;
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 2; col++) {
      const u = panelU + gap + col * (cellW + gap);
      const v = panelV + gap + row * (cellH + gap);
      fillLocal(f, u, v, cellW, cellH, PALETTE.facSolarCell);
    }
  }

  // Top-left diagonal reflection band.
  const { ctx } = f;
  const p1 = f.pt(panelU + 0.02, panelV + 0.34);
  const p2 = f.pt(panelU + 0.32, panelV + 0.02);
  const p3 = f.pt(panelU + 0.48, panelV + 0.02);
  const p4 = f.pt(panelU + 0.02, panelV + 0.52);
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = PALETTE.facApplianceTop;
  ctx.beginPath();
  ctx.moveTo(p1.sx, p1.sy);
  ctx.lineTo(p2.sx, p2.sy);
  ctx.lineTo(p3.sx, p3.sy);
  ctx.lineTo(p4.sx, p4.sy);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** B-01d 1x2 rotating battery: front terminals, a 4-cell charge gauge and a centre bolt. */
function drawBattery(args: FacilityBodyArgs): void {
  const { f, look } = args;
  drawSlab(f, PALETTE.facBatteryBody, PALETTE.facIronDark);

  // Front end (v near 0): two matte steel terminals of different sizes, one with a copper cap.
  fillLocal(f, 0.14, 0.09, 0.28, 0.20, PALETTE.facSteelSide);
  fillLocal(f, 0.18, 0.13, 0.20, 0.12, PALETTE.facSteelTop);
  fillLocal(f, 0.56, 0.06, 0.32, 0.26, PALETTE.facSteelSide);
  fillLocal(f, 0.60, 0.10, 0.24, 0.18, PALETTE.facSteelTop);
  fillLocal(f, 0.64, 0.14, 0.16, 0.10, PALETTE.facCopper);

  // 4-cell charge gauge stacked along v from the back end toward the front.
  const lit = Math.round((look.fillRatio ?? 0) * 4);
  const litColour = lit === 1 ? PALETTE.facBatteryLow : PALETTE.facBatteryOk;
  const gaugeU = 0.26;
  const gaugeW = 0.48;
  const cellH = 0.22;
  const cellGap = 0.10;
  for (let i = 0; i < 4; i++) {
    const v = 1.68 - i * (cellH + cellGap);
    fillLocal(f, gaugeU, v, gaugeW, cellH, i < lit ? litColour : PALETTE.facIronDark);
  }

  // Small yellow bolt over the gauge centre.
  fillLocalPolygon(
    f,
    [
      [0.54, 0.84],
      [0.43, 1.00],
      [0.49, 1.00],
      [0.45, 1.16],
      [0.60, 0.97],
      [0.53, 0.97],
    ],
    PALETTE.facBoltYellow,
  );
}

export const POWER_FACILITY_ART: Readonly<
  Record<'powerPanel' | 'woodGenerator' | 'solarPanel' | 'battery', FacilityArt>
> = {
  powerPanel: { rotates: false, draw: drawPowerPanel },
  woodGenerator: { rotates: false, draw: drawWoodGenerator },
  solarPanel: { rotates: false, draw: drawSolarPanel },
  battery: { rotates: true, draw: drawBattery },
};
