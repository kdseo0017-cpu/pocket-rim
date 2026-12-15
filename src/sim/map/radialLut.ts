/**
 * Overhaul R0 MAP-94 GenRadial offset table — 1B COMPILE STUB (empty table); the 2nd stage builds the real table.
 */
import type { RadialLut } from './types';
import { RADIAL_LUT_MAX_RADIUS } from './types';

/** MAP-94 shared offset table (see RadialLut). */
export const RADIAL_LUT: RadialLut = {
  dx: new Int8Array(0),
  dy: new Int8Array(0),
  countWithin: new Uint16Array(RADIAL_LUT_MAX_RADIUS + 1),
};

/** MAP-94 number of table offsets inside radius `radius` (RangeError unless an integer in 0..RADIAL_LUT_MAX_RADIUS). */
export function radialOffsetCount(radius: number): number {
  void radius;
  return 0;
}
