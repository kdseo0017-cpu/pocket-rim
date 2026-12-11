/**
 * W0 (graphics track) day / night light of the `?renderer=gl` world: pure functions (ARCH-16 — the clock comes from
 * the world tick and frame.timeMs only, never Date.now / Math.random). buildWorldDrawList puts their results on the
 * draw list (WorldDrawList.ambient / glintPhase); glWorld.ts only turns them into uniforms.
 *
 * STAGE-1 COMPILE STUB (CLAUDE.md 1B): the bodies below return neutral values that keep the current picture (no
 * ambient, full light gains, no glints, no toning) so the RED tests of lighting.test.ts describe the stage-2 work.
 */

import type { GlRendererConfig } from '../../data/glRendererConfig';
import { hourOfDay } from '../../sim/temp';
import type { CalendarConfig } from '../../sim/world/types';
import type { GlAmbient } from './drawTypes';

export type Rgb = readonly [number, number, number];

/**
 * Game hour in [0, 24) of the interpolated world clock: tick = prevTick + (currTick - prevTick) x alpha when
 * currTick >= prevTick, else currTick (a clock going back = a loaded / new world), then sim/temp
 * `hourOfDay(tick, calendar)` (TMP-10 continuous hour, the same calendar as WLD-16 getGameTime).
 */
export function frameHour(prevTick: number, currTick: number, alpha: number, calendar: CalendarConfig): number {
  void prevTick;
  void alpha;
  return hourOfDay(currTick, calendar);
}

/**
 * Ambient at `hour`, first wrapped into [0, 24) (it is echoed as `hour`). With the keys sorted by hour, k = the last key
 * at or before the hour and k + 1 the next one (after the last key: the first one + 24 h; before the first key: from the
 * last one - 24 h), every key field (tint channels, darkness, sunShadow) = a + (b - a) x s, s = smoothstep(0, 1, t),
 * t = the fraction of the way from key k to key k + 1. One key = constant. Then the tint is scaled by minLuma / luma
 * when its Rec.709 luma (0.2126 r + 0.7152 g + 0.0722 b) is below minLuma (hue kept).
 * lightGain = buildingLightDayGain + (1 - buildingLightDayGain) x darkness;
 * emissiveGain = emissiveDayGain + (1 - emissiveDayGain) x darkness.
 */
export function ambientAt(hour: number, cfg: GlRendererConfig['ambient']): GlAmbient {
  void cfg;
  return { hour, tint: [1, 1, 1], darkness: 0, sunShadow: 1, lightGain: 1, emissiveGain: 1 };
}

/** Steel vein glint clock: (((timeMs mod periodMs) + periodMs) mod periodMs) / periodMs, in [0, 1). */
export function glintPhase(timeMs: number, periodMs: number): number {
  void timeMs;
  void periodMs;
  return 0;
}

/**
 * Cool / warm hues of the fallback split toning (GlRendererConfig.fallbackTone): toon.shadowMul and toon.litMul (the
 * DEVELOP colour temperature, tools/art/studio/config.py) each divided by its Rec.709 luma, so the toning shifts the hue
 * without changing the brightness.
 */
export function fallbackToneHues(toon: GlRendererConfig['toon']): { readonly cool: Rgb; readonly warm: Rgb } {
  void toon;
  return { cool: [1, 1, 1], warm: [1, 1, 1] };
}
