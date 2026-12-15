/**
 * Overhaul R0 MAP-94 GenRadial offset table (docs/spec/map.md §4-12).
 * Built once at module load: every (dx, dy) with dx² + dy² <= 15², sorted d² → dy → dx.
 */
import type { RadialLut } from './types';
import { RADIAL_LUT_MAX_RADIUS } from './types';

function buildRadialLut(): RadialLut {
  const maxRadius = RADIAL_LUT_MAX_RADIUS;
  const maxSq = maxRadius * maxRadius;
  const entries: { dx: number; dy: number; d: number }[] = [];
  for (let dy = -maxRadius; dy <= maxRadius; dy++) {
    for (let dx = -maxRadius; dx <= maxRadius; dx++) {
      const d = dx * dx + dy * dy;
      if (d <= maxSq) entries.push({ dx, dy, d });
    }
  }
  entries.sort((a, b) => a.d - b.d || a.dy - b.dy || a.dx - b.dx);

  const dx = new Int8Array(entries.length);
  const dy = new Int8Array(entries.length);
  entries.forEach((e, k) => {
    dx[k] = e.dx;
    dy[k] = e.dy;
  });

  const countWithin = new Uint16Array(maxRadius + 1);
  for (let r = 0; r <= maxRadius; r++) {
    const rSq = r * r;
    let count = 0;
    while (count < entries.length && (entries[count] as { d: number }).d <= rSq) count++;
    countWithin[r] = count;
  }
  return { dx, dy, countWithin };
}

/** MAP-94 shared offset table (see RadialLut). */
export const RADIAL_LUT: RadialLut = buildRadialLut();

/** MAP-94 number of table offsets inside radius `radius` (RangeError unless an integer in 0..RADIAL_LUT_MAX_RADIUS). */
export function radialOffsetCount(radius: number): number {
  if (!Number.isInteger(radius) || radius < 0 || radius > RADIAL_LUT_MAX_RADIUS) {
    throw new RangeError(`radialOffsetCount: radius must be an integer in 0..${RADIAL_LUT_MAX_RADIUS}, got ${radius}`);
  }
  return RADIAL_LUT.countWithin[radius] as number;
}

/**
 * Number of leading table offsets with d² <= range² for a possibly non-integer `range`
 * (RangeError unless 0 <= range <= RADIAL_LUT_MAX_RADIUS).
 */
export function radialPrefixCount(range: number): number {
  if (!(range >= 0) || range > RADIAL_LUT_MAX_RADIUS) {
    throw new RangeError(`radialPrefixCount: range must be within 0..${RADIAL_LUT_MAX_RADIUS}, got ${range}`);
  }
  const rangeSq = range * range;
  let count = radialOffsetCount(Math.floor(range));
  while (count < RADIAL_LUT.dx.length) {
    const x = RADIAL_LUT.dx[count] as number;
    const y = RADIAL_LUT.dy[count] as number;
    if (x * x + y * y > rangeSq) break;
    count++;
  }
  return count;
}
