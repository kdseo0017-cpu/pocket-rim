/**
 * W0 (graphics track) day / night light of the `?renderer=gl` world: pure functions (ARCH-16 — the clock comes from
 * the world tick and frame.timeMs only, never Date.now / Math.random). buildWorldDrawList puts their results on the
 * draw list (WorldDrawList.ambient / glintPhase); glWorld.ts only turns them into uniforms.
 */

import type { GlAmbientKey, GlRendererConfig } from '../../data/glRendererConfig';
import { hourOfDay } from '../../sim/world/calendar';
import type { CalendarConfig } from '../../sim/world/types';
import type { GlAmbient } from './drawTypes';

export type Rgb = readonly [number, number, number];

/**
 * Game hour in [0, 24) of the interpolated world clock: tick = prevTick + (currTick - prevTick) x alpha when
 * currTick >= prevTick, else currTick (a clock going back = a loaded / new world), then sim/temp
 * `hourOfDay(tick, calendar)` (TMP-10 continuous hour, the same calendar as WLD-16 getGameTime).
 */
export function frameHour(prevTick: number, currTick: number, alpha: number, calendar: CalendarConfig): number {
  const tick = currTick >= prevTick ? prevTick + (currTick - prevTick) * alpha : currTick;
  return hourOfDay(tick, calendar);
}

/** Rec.709 luma of sRGB-encoded channels (the readability floor and the toning hues are measured with it). */
function luma(c: Rgb): number {
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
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
  const h = ((hour % 24) + 24) % 24;
  const keys = cfg.keys;
  const first = keys[0];
  const last = keys[keys.length - 1];
  if (first === undefined || last === undefined) throw new Error('ambientAt: no ambient keys');
  let k = -1;
  for (let i = 0; i < keys.length; i++) if ((keys[i] as GlAmbientKey).hour <= h) k = i;
  // Segment a -> b around h; the curve wraps through midnight (last key -> first key of the next day).
  const a = k === -1 ? last : (keys[k] as GlAmbientKey);
  const b = k === -1 ? first : k === keys.length - 1 ? first : (keys[k + 1] as GlAmbientKey);
  const aHour = k === -1 ? last.hour - 24 : a.hour;
  const bHour = k === keys.length - 1 ? first.hour + 24 : b.hour;
  const t = (h - aHour) / (bHour - aHour);
  const s = t * t * (3 - 2 * t);
  const ease = (from: number, to: number): number => from + (to - from) * s;
  const raw: Rgb = [ease(a.tint[0], b.tint[0]), ease(a.tint[1], b.tint[1]), ease(a.tint[2], b.tint[2])];
  const l = luma(raw);
  const lift = l < cfg.minLuma ? cfg.minLuma / l : 1;
  const darkness = ease(a.darkness, b.darkness);
  return {
    hour: h,
    tint: lift === 1 ? raw : [raw[0] * lift, raw[1] * lift, raw[2] * lift],
    darkness,
    sunShadow: ease(a.sunShadow, b.sunShadow),
    lightGain: cfg.buildingLightDayGain + (1 - cfg.buildingLightDayGain) * darkness,
    emissiveGain: cfg.emissiveDayGain + (1 - cfg.emissiveDayGain) * darkness,
  };
}

/** Steel vein glint clock: (((timeMs mod periodMs) + periodMs) mod periodMs) / periodMs, in [0, 1). */
export function glintPhase(timeMs: number, periodMs: number): number {
  return (((timeMs % periodMs) + periodMs) % periodMs) / periodMs;
}

/**
 * Cool / warm hues of the fallback split toning (GlRendererConfig.fallbackTone): toon.shadowMul and toon.litMul (the
 * DEVELOP colour temperature, tools/art/studio/config.py) each divided by its Rec.709 luma, so the toning shifts the hue
 * without changing the brightness.
 */
export function fallbackToneHues(toon: GlRendererConfig['toon']): { readonly cool: Rgb; readonly warm: Rgb } {
  const unit = (c: Rgb): Rgb => {
    const l = luma(c);
    return [c[0] / l, c[1] / l, c[2] / l];
  };
  return { cool: unit(toon.shadowMul), warm: unit(toon.litMul) };
}
