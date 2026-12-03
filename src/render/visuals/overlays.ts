/**
 * Designation, build preview drawers (ARCH-16). Positions only via `env.projection`.
 */

import type { DesignationKind } from '../../sim/map/types';
import type { DrawEnv, TileDrawer } from '../types';
import { PALETTE } from './palette';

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

function drawPreview(env: DrawEnv, x: number, y: number, valid: boolean): void {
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
}

export const designation: Readonly<Record<DesignationKind, TileDrawer>> = {
  mine: drawDesignation(PALETTE.designationMine),
  chop: drawDesignation(PALETTE.designationChop),
  deconstruct: drawDesignation(PALETTE.designationDeconstruct),
  demolish: drawDesignation(PALETTE.designationDemolish),
  // W2-2 phase-1 compile stub: forage reuses the chop marker until phase 2 adds its own colour.
  forage: drawDesignation(PALETTE.designationChop),
};

export const preview = drawPreview;
