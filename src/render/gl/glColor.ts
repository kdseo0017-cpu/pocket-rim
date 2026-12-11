/** '#RRGGBB' palette token -> straight-alpha 0..1 channels (GL uniforms / instance colours). */

import type { Rgba } from './drawTypes';

export function hexToRgba(hex: string, alpha = 1): Rgba {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (m === null) return [1, 0, 1, alpha];
  const v = parseInt(m[1] as string, 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255, alpha];
}

export function hexToRgb(hex: string): readonly [number, number, number] {
  const c = hexToRgba(hex);
  return [c[0], c[1], c[2]];
}
