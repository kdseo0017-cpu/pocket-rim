/**
 * W0 (graphics track) day / night light of the `?renderer=gl` world — pure functions of lighting.ts:
 * - config sanity of the new GL_RENDERER_CONFIG blocks (ambient keys, vein, fallback tone) and the one place that pins
 *   the director's picks of the PR #44 review (ground.rockFloorGreyMix, vein.streakStrength; no basalt cliff block);
 * - ambientAt: keys hit exactly, neutral noon / dark blue midnight / warm twilights at the sim's daylight window
 *   (PWR-13 sunrise / sunset, the window RES-22 reuses), the mobile readability floor, continuity over the whole day
 *   and across midnight, hour wrapping, the light-map day gains;
 * - frameHour: the interpolated world clock (TMP-10 hourOfDay, consistent with the WLD-16 HUD clock);
 * - glintPhase: the deterministic, periodic steel vein glint clock;
 * - fallbackToneHues: the DEVELOP cool / warm hues at luma 1.
 * Values come from GL_RENDERER_CONFIG / SIM_CONFIG / POWER_CONFIG; nothing is pinned twice.
 */

import { describe, expect, it } from 'vitest';
import type { GlAmbientKey, GlRendererConfig } from '../../data/glRendererConfig';
import { GL_RENDERER_CONFIG } from '../../data/glRendererConfig';
import { POWER_CONFIG } from '../../data/powerConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import { hourOfDay } from '../../sim/world/calendar';
import { getGameTime } from '../../sim/world';
import type { GlAmbient } from './drawTypes';
import { ambientAt, fallbackToneHues, frameHour, glintPhase } from './lighting';
import type { Rgb } from './lighting';

const G = GL_RENDERER_CONFIG;
const AMB = G.ambient;
const CAL = SIM_CONFIG.world;
const SOLAR = (() => {
  const spec = POWER_CONFIG.solarPanels.solarPanel;
  if (spec === undefined) throw new Error('solar panel spec missing');
  return spec;
})();

const luma = (c: Rgb): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
/** The tint a key ends up with: lifted to the luma floor when darker. */
const lifted = (tint: Rgb, floor: number): Rgb => {
  const l = luma(tint);
  if (l >= floor) return tint;
  const k = floor / l;
  return [tint[0] * k, tint[1] * k, tint[2] * k];
};
const fields = (a: GlAmbient): number[] => [...a.tint, a.darkness, a.sunShadow, a.lightGain, a.emissiveGain];
const expectRgb = (got: Rgb, want: Rgb, digits = 9): void => {
  got.forEach((v, k) => expect(v, `channel ${k}`).toBeCloseTo(want[k] as number, digits));
};

describe('W0 lighting: config', () => {
  it('ambient keys: hours strictly ascending in [0, 24), darkness / sun shadow in [0, 1], positive tints, a day and a night', () => {
    expect(AMB.keys.length).toBeGreaterThan(1);
    AMB.keys.forEach((k, i) => {
      expect(k.hour).toBeGreaterThanOrEqual(0);
      expect(k.hour).toBeLessThan(24);
      if (i > 0) expect(k.hour).toBeGreaterThan((AMB.keys[i - 1] as GlAmbientKey).hour);
      expect(k.darkness).toBeGreaterThanOrEqual(0);
      expect(k.darkness).toBeLessThanOrEqual(1);
      expect(k.sunShadow).toBeGreaterThanOrEqual(0);
      expect(k.sunShadow).toBeLessThanOrEqual(1);
      expect(Math.min(...k.tint)).toBeGreaterThan(0);
    });
    expect(AMB.keys.some((k) => k.darkness === 0)).toBe(true);
    expect(AMB.keys.some((k) => k.darkness === 1)).toBe(true);
    expect(AMB.minLuma).toBeGreaterThan(0);
    expect(AMB.minLuma).toBeLessThan(1);
    expect(AMB.lightPickup).toBeGreaterThan(0);
    for (const gain of [AMB.buildingLightDayGain, AMB.emissiveDayGain]) {
      expect(gain).toBeGreaterThanOrEqual(0);
      expect(gain).toBeLessThan(1);
    }
  });

  it('vein / rock dust / fallback tone: shares in [0, 1], positive sizes and period', () => {
    const v = G.vein;
    for (const share of [v.blotchMix, v.streakStrength, v.streakWidth, v.oxide, v.glintShare, G.ground.rockFloorGreyMix]) {
      expect(share).toBeGreaterThanOrEqual(0);
      expect(share).toBeLessThanOrEqual(1);
    }
    for (const size of [v.streaksPerTile, v.glintCellsPerTile, v.glintPeriodMs, v.glintSharpness]) expect(size).toBeGreaterThan(0);
    const t = G.fallbackTone;
    expect(t.strength).toBeGreaterThanOrEqual(0);
    expect(t.strength).toBeLessThanOrEqual(1);
    expect(t.width).toBeGreaterThan(0);
  });
});

describe('W0 director picks (PR #44 review, tools/art/review/w0/w0-revise-options.webp)', () => {
  it('pinned here only: director picks rock floor grey dust (2) = 0.35, vein iron streaks (B) = 0.85; no basalt cliff', () => {
    expect(G.ground.rockFloorGreyMix).toBe(0.35);
    expect(G.vein.streakStrength).toBe(0.85);
    expect(Object.keys(G)).not.toContain('cliff');
  });
});

describe('W0 lighting: ambientAt', () => {
  it('at every key hour: that key (tint lifted to the luma floor), the light-map gains from its darkness, the hour echoed', () => {
    for (const k of AMB.keys) {
      const a = ambientAt(k.hour, AMB);
      expect(a.hour).toBeCloseTo(k.hour, 12);
      expectRgb(a.tint, lifted(k.tint, AMB.minLuma));
      expect(a.darkness).toBeCloseTo(k.darkness, 12);
      expect(a.sunShadow).toBeCloseTo(k.sunShadow, 12);
      expect(a.lightGain).toBeCloseTo(AMB.buildingLightDayGain + (1 - AMB.buildingLightDayGain) * k.darkness, 12);
      expect(a.emissiveGain).toBeCloseTo(AMB.emissiveDayGain + (1 - AMB.emissiveDayGain) * k.darkness, 12);
    }
  });

  it("follows the sim's daylight window (PWR-13 sunrise / sunset): neutral midday, warm twilights, dark blue midnight", () => {
    const midday = (SOLAR.sunriseHour + SOLAR.sunsetHour) / 2;
    const noon = ambientAt(midday, AMB);
    expect(noon.darkness).toBe(0);
    expectRgb(noon.tint, [1, 1, 1]);
    expect(noon.sunShadow).toBe(1);
    expect(noon.lightGain).toBeCloseTo(AMB.buildingLightDayGain, 12);
    expect(noon.emissiveGain).toBeCloseTo(AMB.emissiveDayGain, 12);

    const night = ambientAt((midday + 12) % 24, AMB);
    expect(night.darkness).toBe(1);
    expect(night.tint[2]).toBeGreaterThan(night.tint[0]);
    expect(luma(night.tint)).toBeLessThan(luma(noon.tint));
    expect(luma(night.tint)).toBeGreaterThanOrEqual(AMB.minLuma - 1e-12);
    expect(night.sunShadow).toBeLessThan(1);
    expect(night.lightGain).toBeCloseTo(1, 12);
    expect(night.emissiveGain).toBeCloseTo(1, 12);

    for (const hour of [SOLAR.sunriseHour, SOLAR.sunsetHour]) {
      const twilight = ambientAt(hour, AMB);
      expect(twilight.tint[0], `hour ${hour}`).toBeGreaterThan(twilight.tint[2]);
      expect(twilight.darkness).toBeGreaterThan(0);
      expect(twilight.darkness).toBeLessThan(1);
      expect(luma(twilight.tint)).toBeGreaterThan(luma(night.tint));
      expect(luma(twilight.tint)).toBeLessThan(luma(noon.tint));
      expect(twilight.lightGain).toBeGreaterThan(noon.lightGain);
      expect(twilight.lightGain).toBeLessThan(night.lightGain);
    }
  });

  it('never drops below the readability floor and keeps the gains tied to the darkness, all day long', () => {
    for (let h = 0; h < 24; h += 0.05) {
      const a = ambientAt(h, AMB);
      expect(luma(a.tint), `hour ${h}`).toBeGreaterThanOrEqual(AMB.minLuma - 1e-12);
      expect(a.darkness).toBeGreaterThanOrEqual(0);
      expect(a.darkness).toBeLessThanOrEqual(1);
      expect(a.lightGain).toBeCloseTo(AMB.buildingLightDayGain + (1 - AMB.buildingLightDayGain) * a.darkness, 12);
      expect(a.emissiveGain).toBeCloseTo(AMB.emissiveDayGain + (1 - AMB.emissiveDayGain) * a.darkness, 12);
    }
  });

  it('is continuous over the day and across midnight (no visible jump within 1/1000 h)', () => {
    const step = 1e-3;
    let prev = fields(ambientAt(0, AMB));
    let worst = 0;
    for (let i = 1; i <= 24 / step; i++) {
      const next = fields(ambientAt(i * step, AMB));
      worst = Math.max(worst, ...next.map((v, k) => Math.abs(v - (prev[k] as number))));
      prev = next;
    }
    expect(worst).toBeLessThan(0.02);
    const beforeMidnight = fields(ambientAt(24 - 1e-6, AMB));
    const midnight = fields(ambientAt(0, AMB));
    beforeMidnight.forEach((v, k) => expect(Math.abs(v - (midnight[k] as number))).toBeLessThan(1e-4));
  });

  it('wraps the hour into [0, 24) and does not touch its config', () => {
    const before = JSON.stringify(AMB);
    expect(ambientAt(36, AMB)).toEqual(ambientAt(12, AMB));
    expect(ambientAt(-1, AMB)).toEqual(ambientAt(23, AMB));
    expect(ambientAt(-1, AMB).hour).toBeCloseTo(23, 12);
    expect(ambientAt(24, AMB)).toEqual(ambientAt(0, AMB));
    expect(ambientAt(7.25, AMB)).toEqual(ambientAt(7.25, AMB));
    expect(JSON.stringify(AMB)).toBe(before);
  });

  it('a too dark key is lifted to the luma floor with its hue kept; a single key is constant', () => {
    const dark: GlRendererConfig['ambient'] = {
      ...AMB,
      keys: [{ hour: 3, tint: [0.1, 0.15, 0.3], darkness: 1, sunShadow: 0 }],
    };
    for (const h of [0, 3, 11.5, 23.9]) {
      const a = ambientAt(h, dark);
      expect(luma(a.tint)).toBeCloseTo(AMB.minLuma, 12);
      expect(a.tint[0] / a.tint[2]).toBeCloseTo(0.1 / 0.3, 12);
      expect(a.tint[1] / a.tint[2]).toBeCloseTo(0.15 / 0.3, 12);
      expect(a.darkness).toBe(1);
      expect(a.sunShadow).toBe(0);
    }
  });

  it('eases between two keys with smoothstep (half way = the mean, a quarter = 0.15625 of the span)', () => {
    const two: GlRendererConfig['ambient'] = {
      ...AMB,
      minLuma: 0.01,
      keys: [
        { hour: 10, tint: [1, 1, 1], darkness: 0, sunShadow: 1 },
        { hour: 14, tint: [0.6, 0.6, 0.6], darkness: 1, sunShadow: 0.2 },
      ],
    };
    expect(ambientAt(12, two).darkness).toBeCloseTo(0.5, 12);
    expect(ambientAt(11, two).darkness).toBeCloseTo(0.15625, 12);
    expectRgb(ambientAt(12, two).tint, [0.8, 0.8, 0.8]);
    expect(ambientAt(12, two).sunShadow).toBeCloseTo(0.6, 12);
    // wrap segment 14 -> 10 (+24): 20 h long, half way at 0:00
    expect(ambientAt(0, two).darkness).toBeCloseTo(0.5, 12);
    expect(ambientAt(9.999999, two).darkness).toBeCloseTo(0, 5);
  });
});

describe('W0 lighting: frameHour (interpolated world clock)', () => {
  const tph = CAL.ticksPerGameHour;
  const tick = 3 * CAL.hoursPerGameDay * tph + 1234;

  it('is TMP-10 hourOfDay of prevTick + (currTick - prevTick) x alpha', () => {
    expect(frameHour(tick, tick + 10, 1, CAL)).toBeCloseTo(hourOfDay(tick + 10, CAL), 12);
    expect(frameHour(tick, tick + 10, 0, CAL)).toBeCloseTo(hourOfDay(tick, CAL), 12);
    expect(frameHour(tick, tick + 10, 0.5, CAL)).toBeCloseTo(hourOfDay(tick + 5, CAL), 12);
    expect(frameHour(tick, tick + 1, 0.25, CAL)).toBeCloseTo(hourOfDay(tick, CAL) + 0.25 / tph, 12);
  });

  it('crosses midnight smoothly and follows the WLD-16 HUD clock', () => {
    const dayTicks = CAL.hoursPerGameDay * tph;
    const midnight = 5 * dayTicks + (CAL.hoursPerGameDay - CAL.startHour) * tph;
    expect(frameHour(midnight - 2, midnight + 2, 0.5, CAL)).toBeCloseTo(0, 12);
    expect(frameHour(midnight - 2, midnight + 2, 0.25, CAL)).toBeCloseTo(24 - 1 / tph, 12);
    for (const t of [0, 1, tph - 1, tph * 7 + 3, midnight, midnight + 1]) {
      const clock = getGameTime(t, CAL);
      const h = frameHour(t, t, 1, CAL);
      expect(Math.floor(h), `tick ${t}`).toBe(clock.hour);
      expect(Math.floor((h - clock.hour) * 60 + 1e-9)).toBe(clock.minute);
    }
  });

  it('a clock going back (loaded / new world) reads the current tick', () => {
    expect(frameHour(tick + 500, tick, 0.3, CAL)).toBeCloseTo(hourOfDay(tick, CAL), 12);
  });
});

describe('W0 lighting: glintPhase (steel vein glint clock)', () => {
  const P = G.vein.glintPeriodMs;

  it('is the fraction of the period, in [0, 1), periodic and deterministic, negative times wrapped', () => {
    expect(glintPhase(0, P)).toBe(0);
    expect(glintPhase(P / 4, P)).toBeCloseTo(0.25, 12);
    expect(glintPhase(P * 7 + P / 2, P)).toBeCloseTo(0.5, 9);
    expect(glintPhase(-P / 4, P)).toBeCloseTo(0.75, 12);
    expect(glintPhase(P, P)).toBe(0);
    for (const t of [0, 1, 999, 12345.6, 9e8 + 17]) {
      const v = glintPhase(t, P);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      expect(glintPhase(t + 3 * P, P)).toBeCloseTo(v, 6);
      expect(glintPhase(t, P)).toBe(v);
    }
  });
});

describe('W0 lighting: fallbackToneHues (DEVELOP colour temperature)', () => {
  it('cool = toon.shadowMul and warm = toon.litMul, each scaled to luma 1; the cool hue is the bluer one', () => {
    const { cool, warm } = fallbackToneHues(G.toon);
    expect(luma(cool)).toBeCloseTo(1, 12);
    expect(luma(warm)).toBeCloseTo(1, 12);
    const s = G.toon.shadowMul;
    const l = G.toon.litMul;
    for (const k of [1, 2] as const) {
      expect(cool[k] / cool[0]).toBeCloseTo(s[k] / s[0], 12);
      expect(warm[k] / warm[0]).toBeCloseTo(l[k] / l[0], 12);
    }
    expect(cool[2] / cool[0]).toBeGreaterThan(warm[2] / warm[0]);
  });
});
