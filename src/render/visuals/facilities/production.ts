/**
 * Production facility drawings (PR-2.5B-1, art master DB v4.0 B-03a~b). No-outline 2.5D: a lit top face over a darker
 * side, then per-kind details in the UNROTATED local layout (u in [0, 2], v in [0, 1], v = 0 the front / colonist side).
 * Every position goes through `FacilityFrame` (ARCH-16), so a rotating kind turns automatically.
 */

import { PALETTE } from '../palette';
import type { FacilityArt, FacilityBodyArgs, FacilityFrame } from './common';
import { drawSlab } from './common';

const TAU = Math.PI * 2;
/** Needle resting deflection (left, -120 deg from up). */
const NEEDLE_REST = (-120 * Math.PI) / 180;
/** Needle working deflection (right, +35 deg from up). */
const NEEDLE_WORKING = (35 * Math.PI) / 180;

type LocalPoint = readonly [number, number];

function fillCircle(f: FacilityFrame, u: number, v: number, r: number, colour: string): void {
  const { ctx } = f;
  const p = f.pt(u, v);
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.arc(p.sx, p.sy, f.len(r), 0, TAU);
  ctx.fill();
}

function strokeCircle(
  f: FacilityFrame,
  u: number,
  v: number,
  r: number,
  colour: string,
  widthTiles: number,
): void {
  const { ctx } = f;
  const p = f.pt(u, v);
  ctx.strokeStyle = colour;
  ctx.lineWidth = f.len(widthTiles);
  ctx.beginPath();
  ctx.arc(p.sx, p.sy, f.len(r), 0, TAU);
  ctx.stroke();
}

function fillLocalRect(
  f: FacilityFrame,
  u: number,
  v: number,
  w: number,
  h: number,
  colour: string,
): void {
  const { ctx } = f;
  const r = f.rect(u, v, w, h);
  ctx.fillStyle = colour;
  ctx.fillRect(r.x, r.y, r.w, r.h);
}

function fillPolygon(f: FacilityFrame, points: readonly LocalPoint[], colour: string): void {
  const { ctx } = f;
  ctx.fillStyle = colour;
  ctx.beginPath();
  let first = true;
  for (const [u, v] of points) {
    const p = f.pt(u, v);
    if (first) {
      ctx.moveTo(p.sx, p.sy);
      first = false;
    } else {
      ctx.lineTo(p.sx, p.sy);
    }
  }
  ctx.closePath();
  ctx.fill();
}

function strokeLocalLine(
  f: FacilityFrame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  colour: string,
  widthTiles: number,
): void {
  const { ctx } = f;
  const a = f.pt(u0, v0);
  const b = f.pt(u1, v1);
  ctx.strokeStyle = colour;
  ctx.lineWidth = f.len(widthTiles);
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy);
  ctx.lineTo(b.sx, b.sy);
  ctx.stroke();
}

/** B-03a electric stove: front knobs, a stew pot over the left burner, a cutting board with knife + ingredients right. */
function drawElectricStove({ f, look, state, timeMs }: FacilityBodyArgs): void {
  drawSlab(f, PALETTE.facStoveTop, PALETTE.facStoveSide);

  // FRONT oven-door handle across the whole width (direction by shape, CoC build UI 2026-12-13).
  fillLocalRect(f, 0.1, 0.02, 1.8, 0.06, PALETTE.facSteelTop);

  // Two control knobs along the FRONT edge (v ~ 0.12) of the left half.
  for (const u of [0.18, 0.34]) {
    fillCircle(f, u, 0.12, 0.065, PALETTE.facIronDark);
    fillCircle(f, u, 0.12, 0.032, PALETTE.facIron);
  }

  // LEFT half: burner ring (lit only while powered) under the stew pot.
  fillCircle(f, 0.62, 0.58, 0.31, PALETTE.facIronDark);
  if (state !== 'off') {
    strokeCircle(f, 0.62, 0.58, 0.27, PALETTE.facHeatCoil, 0.05);
  }
  fillLocalRect(f, 0.31, 0.55, 0.07, 0.07, PALETTE.facIronDark);
  fillLocalRect(f, 0.86, 0.55, 0.07, 0.07, PALETTE.facIronDark);
  fillCircle(f, 0.62, 0.58, 0.22, PALETTE.facIron);
  fillCircle(f, 0.62, 0.58, 0.16, PALETTE.facStewWarm);
  // Simmering chunks in the stew.
  fillCircle(f, 0.57, 0.55, 0.04, PALETTE.facCopper);
  fillCircle(f, 0.67, 0.61, 0.035, PALETTE.treeHi);

  // RIGHT half: wooden cutting board with a darker front edge.
  fillLocalRect(f, 1.16, 0.30, 0.70, 0.44, PALETTE.facWoodSide);
  fillLocalRect(f, 1.16, 0.26, 0.70, 0.44, PALETTE.facBoardLight);
  // Kitchen knife: steel blade quad + wooden handle quad.
  fillPolygon(
    f,
    [
      [1.28, 0.45],
      [1.62, 0.41],
      [1.64, 0.47],
      [1.30, 0.51],
    ],
    PALETTE.facSteelTop,
  );
  fillPolygon(
    f,
    [
      [1.62, 0.415],
      [1.78, 0.405],
      [1.79, 0.465],
      [1.64, 0.475],
    ],
    PALETTE.facWoodSide,
  );
  // 2-3 ingredients waiting on the board.
  fillCircle(f, 1.28, 0.60, 0.055, PALETTE.potatoSkin);
  fillCircle(f, 1.43, 0.63, 0.045, PALETTE.treeHi);
  fillCircle(f, 1.57, 0.59, 0.05, PALETTE.riceRipe);

  // Rising steam only while the colonist is working (deterministic sway from timeMs).
  if (look.working) {
    const { ctx } = f;
    ctx.save();
    ctx.globalAlpha = 0.5;
    const wisps: readonly { readonly u: number; readonly v: number; readonly r: number; readonly phase: number }[] = [
      { u: 0.5, v: 0.16, r: 0.045, phase: 0 },
      { u: 0.62, v: 0.22, r: 0.05, phase: 2.1 },
      { u: 0.74, v: 0.15, r: 0.04, phase: 4.2 },
    ];
    for (const wisp of wisps) {
      const sway = Math.sin(timeMs / 320 + wisp.phase) * 0.02;
      fillCircle(f, wisp.u + sway, wisp.v, wisp.r, PALETTE.facApplianceTop);
    }
    ctx.restore();
  }
}

/** B-03b research bench: notebook + pencil + triangle ruler left, glass burette centre-right, analog ammeter right. */
function drawResearchBench({ f, look }: FacilityBodyArgs): void {
  drawSlab(f, PALETTE.facBoardLight, PALETTE.facWoodSide);

  // FRONT: the researcher's stool tucked under the middle of the front edge (direction by shape, 2026-12-13).
  fillLocalRect(f, 0.72, 0.0, 0.56, 0.2, PALETTE.facWoodSide);
  fillLocalRect(f, 0.76, 0.02, 0.48, 0.12, PALETTE.facIronDark);

  // LEFT: open research notebook (dark cover peeking below two cream pages).
  fillLocalRect(f, 0.15, 0.3, 0.66, 0.4, PALETTE.facWoodSide);
  fillLocalRect(f, 0.16, 0.26, 0.3, 0.4, PALETTE.facPaperCream);
  fillLocalRect(f, 0.5, 0.26, 0.3, 0.4, PALETTE.facPaperCream);
  {
    const { ctx } = f;
    ctx.save();
    ctx.globalAlpha = 0.5;
    fillLocalRect(f, 0.21, 0.34, 0.2, 0.025, PALETTE.facWoodSide);
    fillLocalRect(f, 0.21, 0.41, 0.17, 0.025, PALETTE.facWoodSide);
    fillLocalRect(f, 0.55, 0.34, 0.18, 0.025, PALETTE.facWoodSide);
    ctx.restore();
  }
  // Pencil (yellow body + wooden tip).
  fillPolygon(
    f,
    [
      [0.18, 0.74],
      [0.54, 0.72],
      [0.54, 0.76],
      [0.18, 0.78],
    ],
    PALETTE.facRulerYellow,
  );
  fillPolygon(
    f,
    [
      [0.54, 0.72],
      [0.62, 0.74],
      [0.54, 0.76],
    ],
    PALETTE.facWoodSide,
  );
  // Triangle ruler, translucent yellow.
  {
    const { ctx } = f;
    ctx.save();
    ctx.globalAlpha = 0.7;
    fillPolygon(
      f,
      [
        [0.64, 0.9],
        [0.9, 0.9],
        [0.64, 0.72],
      ],
      PALETTE.facRulerYellow,
    );
    ctx.restore();
  }

  // CENTRE-RIGHT: glass burette on a small iron stand.
  fillLocalRect(f, 1.14, 0.68, 0.3, 0.09, PALETTE.facIron);
  fillLocalRect(f, 1.2, 0.3, 0.04, 0.4, PALETTE.facIronDark);
  fillLocalRect(f, 1.26, 0.14, 0.09, 0.56, PALETTE.facApplianceTop);
  const liquidTop = look.working ? 0.34 : 0.48;
  fillLocalRect(f, 1.27, liquidTop, 0.07, 0.7 - liquidTop, PALETTE.facBuretteLiquid);

  // RIGHT: analog ammeter; the needle rests left when idle and swings right while working.
  fillCircle(f, 1.74, 0.38, 0.17, PALETTE.facIron);
  fillCircle(f, 1.74, 0.38, 0.13, PALETTE.facPaperCream);
  const angle = look.working ? NEEDLE_WORKING : NEEDLE_REST;
  const needleLength = 0.1;
  strokeLocalLine(
    f,
    1.74,
    0.38,
    1.74 + Math.sin(angle) * needleLength,
    0.38 - Math.cos(angle) * needleLength,
    PALETTE.facMeterNeedle,
    0.025,
  );
  fillCircle(f, 1.74, 0.38, 0.022, PALETTE.facIronDark);
}

export const PRODUCTION_FACILITY_ART: Readonly<
  Record<'electricStove' | 'researchBench', FacilityArt>
> = {
  electricStove: { rotates: true, draw: drawElectricStove },
  researchBench: { rotates: true, draw: drawResearchBench },
};
