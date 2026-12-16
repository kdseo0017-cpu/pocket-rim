/**
 * PR-W3-3V visual upgrade tests: C-01 4-way connected cover + repair-lock feedback,
 * C-02c 4-way connected basalt bedrock cliffs, and Layer-1 terrainOverlay (biome edges,
 * bedrock cliff cast shadows, canyon trail dusting).
 */

import { describe, expect, it } from 'vitest';
import {
  expectArtInvariants,
  expectInsideBox,
  fullSignature,
  paintedColours,
  record,
  screenBox,
} from './testHelpers';
import { VISUALS } from './visuals';
import { PALETTE } from './visuals/palette';

const PX = 32;
const X0 = 8;
const Y0 = 10;

describe('PR-W3-3V C-01 connected cover and repair-lock feedback', () => {
  it('barricade (overhaul R0 deleted the sandbag): all 16 neighbor masks stay inside the tile, palette-only, no transforms/shadow', () => {
    for (const kind of ['barricade'] as const) {
      const drawer = VISUALS.buildings[kind];
      expect(drawer).toBeDefined();
      if (drawer === undefined) continue;
      const standalone = fullSignature(record(PX, (env) => drawer(env, X0, Y0, 0, 0)));
      const connected = fullSignature(record(PX, (env) => drawer(env, X0, Y0, 5, 0)));
      expect(connected, `${kind} N+S mask differs from standalone`).not.toBe(standalone);
      for (let mask = 0; mask < 16; mask++) {
        for (const px of [12, PX]) {
          const calls = record(px, (env) => drawer(env, X0, Y0, mask, 0));
          const label = `${kind} m${mask} px${px}`;
          expectArtInvariants(calls, label);
          expectInsideBox(calls, screenBox(px, X0, Y0, 1, 1), label);
          expect(paintedColours(calls).has(PALETTE.shadow), `${label} no shadow`).toBe(false);
        }
      }
    }
  });

  it('barricade repair-lock flag paints textless orange corner brackets and impact sparks', () => {
    const drawer = VISUALS.buildings.barricade;
    expect(drawer).toBeDefined();
    if (drawer === undefined) return;
    const normal = paintedColours(record(PX, (env) => drawer(env, X0, Y0, 5, 0)));
    const locked = paintedColours(record(PX, (env) => drawer(env, X0, Y0, 5, 1)));
    expect(normal.has(PALETTE.repairLockPulse)).toBe(false);
    expect(locked.has(PALETTE.repairLockPulse)).toBe(true);
    expect(locked.has(PALETTE.impactSpark)).toBe(true);
  });
});

describe('PR-W3-3V C-02c 4-way connected basalt bedrock', () => {
  it('all 16 masks keep art invariants inside the tile (including asymmetric sx >> sy); interior omits south cliff', () => {
    for (const [tx, ty] of [[X0, Y0], [30, 2]] as const) {
      for (let mask = 0; mask < 16; mask++) {
        for (const px of [16, PX]) {
          const calls = record(px, (env) => VISUALS.objects.bedrock(env, tx, ty, mask));
          const label = `bedrock (${tx},${ty}) m${mask} px${px}`;
          expectArtInvariants(calls, label);
          expectInsideBox(calls, screenBox(px, tx, ty, 1, 1), label);
          expect(paintedColours(calls).has(PALETTE.shadow), `${label} no shadow`).toBe(false);
        }
      }
    }
    const interior = paintedColours(record(PX, (env) => VISUALS.objects.bedrock(env, X0, Y0, 15)));
    const southEdge = paintedColours(record(PX, (env) => VISUALS.objects.bedrock(env, X0, Y0, 11)));
    expect(interior.has(PALETTE.bedrockSide)).toBe(false);
    expect(southEdge.has(PALETTE.bedrockSide)).toBe(true);
  });
});

describe('PR-W3-3V Layer-1 terrainOverlay (biome transitions, cliff shadows, canyon trail)', () => {
  it('keeps art invariants, stays deterministic, and renders biome edges, cliff shadows, and trail dusting', () => {
    const overlay = VISUALS.terrainOverlay;
    expect(overlay).toBeDefined();
    if (overlay === undefined) return;

    const cases: ReadonlyArray<readonly [string, number, number, number]> = [
      ['soilEdge-W', 8, 0, 0],
      ['soilEdge-all', 15, 0, 0],
      ['cliff-N', 0, 1, 0],
      ['cliff-NW', 0, 9, 0],
      ['trail', 0, 0, 0.85],
      ['combined', 9, 9, 0.7],
    ];
    for (const [label, soilMask, cliffMask, trail] of cases) {
      const a = record(PX, (env) => overlay(env, X0, Y0, soilMask, cliffMask, trail), 0);
      const b = record(PX, (env) => overlay(env, X0, Y0, soilMask, cliffMask, trail), 99_999);
      expectArtInvariants(a, label);
      expect(fullSignature(b), `${label} deterministic`).toBe(fullSignature(a));
    }

    expect(paintedColours(record(PX, (env) => overlay(env, X0, Y0, 8, 0, 0))).has(PALETTE.terrainEdgeSoil)).toBe(true);
    expect(paintedColours(record(PX, (env) => overlay(env, X0, Y0, 0, 1, 0))).has(PALETTE.bedrockRimShadow)).toBe(true);
    expect(paintedColours(record(PX, (env) => overlay(env, X0, Y0, 0, 0, 0.8))).has(PALETTE.canyonTrailDust)).toBe(true);
  });
});
