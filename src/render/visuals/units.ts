/**
 * Colonist, colonist shadow, selection ring and path drawers (ARCH-16). Continuous tile positions are
 * converted only through `env.projection.tileToScreen`.
 */

import type { ColonistLook, DrawEnv } from '../types';
import type { Vec2 } from '../../sim/world/types';
import { PALETTE, RESOURCE_COLOURS } from './palette';

const TAU = Math.PI * 2;
const SPIN_PERIOD_MS = 900;

function bodyColour(look: ColonistLook): string {
  if (look.life === 'dead') return PALETTE.dead;
  if (look.life === 'incapacitated') return PALETTE.incapacitated;
  const colours = PALETTE.colonist;
  return colours[look.index % colours.length] ?? PALETTE.incapacitated;
}

function drawColonist(env: DrawEnv, pos: Vec2, look: ColonistLook): void {
  const p = env.projection.tileToScreen(pos.x, pos.y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const radius = s * 0.3;

  ctx.fillStyle = bodyColour(look);
  ctx.beginPath();
  ctx.arc(p.sx, p.sy, radius, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = PALETTE.colonistOutline;
  ctx.lineWidth = s * 0.05;
  ctx.stroke();

  if (look.life === 'incapacitated') {
    const arm = radius * 0.65;
    ctx.strokeStyle = PALETTE.lifeMark;
    ctx.lineWidth = s * 0.06;
    ctx.beginPath();
    ctx.moveTo(p.sx - arm, p.sy);
    ctx.lineTo(p.sx + arm, p.sy);
    ctx.moveTo(p.sx, p.sy - arm);
    ctx.lineTo(p.sx, p.sy + arm);
    ctx.stroke();
  } else if (look.life === 'dead') {
    const arm = radius * 0.6;
    ctx.strokeStyle = PALETTE.hazardBlack;
    ctx.lineWidth = s * 0.06;
    ctx.beginPath();
    ctx.moveTo(p.sx - arm, p.sy - arm);
    ctx.lineTo(p.sx + arm, p.sy + arm);
    ctx.moveTo(p.sx + arm, p.sy - arm);
    ctx.lineTo(p.sx - arm, p.sy + arm);
    ctx.stroke();
  }

  if (look.activity === 'working') {
    const angle = ((env.timeMs % SPIN_PERIOD_MS) / SPIN_PERIOD_MS) * TAU;
    ctx.strokeStyle = PALETTE.workingArc;
    ctx.lineWidth = s * 0.06;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, radius * 1.35, angle, angle + TAU * 0.3);
    ctx.stroke();
  } else if (look.activity === 'hauling' && look.carrying !== null) {
    const size = s * 0.18;
    ctx.fillStyle = RESOURCE_COLOURS[look.carrying];
    ctx.fillRect(p.sx - size / 2, p.sy - radius - size * 1.4, size, size);
  }
}

function drawColonistShadow(env: DrawEnv, pos: Vec2): void {
  const p = env.projection.tileToScreen(pos.x, pos.y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.fillStyle = PALETTE.shadow;
  ctx.beginPath();
  ctx.ellipse(p.sx, p.sy + s * 0.24, s * 0.22, s * 0.1, 0, 0, TAU);
  ctx.fill();
}

function drawSelection(env: DrawEnv, pos: Vec2): void {
  const p = env.projection.tileToScreen(pos.x, pos.y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  ctx.strokeStyle = PALETTE.selection;
  ctx.lineWidth = s * 0.06;
  ctx.beginPath();
  ctx.arc(p.sx, p.sy, s * 0.42, 0, TAU);
  ctx.stroke();
}

function drawPath(env: DrawEnv, points: readonly Vec2[]): void {
  const first = points[0];
  if (first === undefined || points.length < 2) return;
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const start = env.projection.tileToScreen(first.x, first.y);
  ctx.strokeStyle = PALETTE.path;
  ctx.lineWidth = s * 0.06;
  ctx.setLineDash([s * 0.14, s * 0.1]);
  ctx.beginPath();
  ctx.moveTo(start.sx, start.sy);
  for (let i = 1; i < points.length; i++) {
    const point = points[i];
    if (point === undefined) continue;
    const screen = env.projection.tileToScreen(point.x, point.y);
    ctx.lineTo(screen.sx, screen.sy);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

export const colonist = drawColonist;
export const shadowColonist = drawColonistShadow;
export const selection = drawSelection;
export const path = drawPath;
