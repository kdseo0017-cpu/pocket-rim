/**
 * PR-W3-3A combat facility art (MAP-58): the 2x4 combat locker and the 1x1 alarm radar. Same rules as the other
 * facility drawers (PR-2.5B-1): no-outline 2.5D (darker side under a lit top face), designed in the UNROTATED local
 * layout and drawn only through the FacilityFrame projection; never the state / shadow tokens (the dispatcher owns them).
 */

import { PALETTE } from '../palette';
import type { FacilityArt, FacilityBodyArgs, FacilityFrame } from './common';
import { drawSlab } from './common';

const TAU = Math.PI * 2;
/** Radar dish: one revolution per RADAR_PERIOD_MS while running. */
const RADAR_PERIOD_MS = 2400;
/** Radar lamp: on for LAMP_ON_MS of every LAMP_PERIOD_MS while running. */
const LAMP_PERIOD_MS = 1000;
const LAMP_ON_MS = 450;

function fillLocalRect(f: FacilityFrame, u: number, v: number, w: number, h: number, colour: string): void {
  const r = f.rect(u, v, w, h);
  f.ctx.fillStyle = colour;
  f.ctx.fillRect(r.x, r.y, r.w, r.h);
}

function fillCircle(f: FacilityFrame, u: number, v: number, radius: number, colour: string): void {
  const p = f.pt(u, v);
  f.ctx.fillStyle = colour;
  f.ctx.beginPath();
  f.ctx.arc(p.sx, p.sy, f.len(radius), 0, TAU);
  f.ctx.fill();
}

// ---------------------------------------------------------------------------------------------------------------
// MAP-58 combat locker 2x4 — rotates (the footprint is not square). Local layout (rotation 0): u 0..2 across, v 0..4
// deep, v = 0 the front. Two columns of four olive steel lockers (vented doors + brass handles) and an ammo crate
// with a stencil band on the front-right locker.
// ---------------------------------------------------------------------------------------------------------------

function drawCombatLocker({ f }: FacilityBodyArgs): void {
  drawSlab(f, PALETTE.lockerTop, PALETTE.lockerSide);
  for (let col = 0; col < 2; col++) {
    for (let row = 0; row < 4; row++) {
      const u = 0.16 + col * 0.88;
      const v = 0.14 + row * 0.92;
      fillLocalRect(f, u, v, 0.8, 0.78, PALETTE.lockerDoor);
      // Three vent slots + a brass handle.
      for (let k = 0; k < 3; k++) fillLocalRect(f, u + 0.14, v + 0.12 + k * 0.1, 0.42, 0.04, PALETTE.lockerVent);
      fillLocalRect(f, u + 0.64, v + 0.34, 0.06, 0.18, PALETTE.facBrass);
    }
  }
  // Ammo crate on the front-right locker with a stencil band.
  fillLocalRect(f, 1.1, 0.5, 0.72, 0.36, PALETTE.lockerCrate);
  fillLocalRect(f, 1.1, 0.62, 0.72, 0.08, PALETTE.lockerStencil);
  // FRONT kick plate along the access edge (direction by shape, CoC build UI 2026-12-13).
  fillLocalRect(f, 0.08, 0.02, 1.84, 0.08, PALETTE.lockerStencil);
}

// ---------------------------------------------------------------------------------------------------------------
// MAP-58 alarm radar 1x1 — fixed. Steel base, mast, a dish turning with env.timeMs while running and a red lamp
// blinking while running; a faint green sweep sector shows it is scanning.
// ---------------------------------------------------------------------------------------------------------------

function drawAlarmRadar({ f, state, timeMs }: FacilityBodyArgs): void {
  const running = state === 'running' || state === 'overdrive';
  fillCircle(f, 0.5, 0.56, 0.32, PALETTE.facSteelSide);
  fillCircle(f, 0.47, 0.52, 0.26, PALETTE.facSteelTop);
  fillLocalRect(f, 0.45, 0.36, 0.1, 0.22, PALETTE.radarMast);

  const angle = running ? ((timeMs % RADAR_PERIOD_MS) / RADAR_PERIOD_MS) * TAU : Math.PI / 4;
  const centre = f.pt(0.5, 0.36);
  const r = f.len(0.26);
  const ctx = f.ctx;
  if (running) {
    ctx.fillStyle = PALETTE.radarSweep;
    ctx.beginPath();
    ctx.moveTo(centre.sx, centre.sy);
    ctx.arc(centre.sx, centre.sy, r * 1.3, angle - 0.5, angle);
    ctx.closePath();
    ctx.fill();
  }
  // Dish: an ellipse whose width follows the rotation (a 2.5D turn), shaded half behind.
  const w = r * (0.35 + 0.65 * Math.abs(Math.cos(angle)));
  ctx.fillStyle = PALETTE.radarDishShade;
  ctx.beginPath();
  ctx.ellipse(centre.sx, centre.sy, w, r * 0.62, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = PALETTE.radarDish;
  ctx.beginPath();
  ctx.ellipse(centre.sx - w * 0.12, centre.sy - r * 0.08, w * 0.82, r * 0.5, 0, 0, TAU);
  ctx.fill();
  const lampOn = running && timeMs % LAMP_PERIOD_MS < LAMP_ON_MS;
  fillCircle(f, 0.78, 0.2, 0.07, lampOn ? PALETTE.radarLamp : PALETTE.facIron);
}

export const COMBAT_FACILITY_ART: Readonly<Record<'combatLocker' | 'alarmRadar', FacilityArt>> = {
  combatLocker: { rotates: true, draw: drawCombatLocker },
  alarmRadar: { rotates: false, draw: drawAlarmRadar },
};
