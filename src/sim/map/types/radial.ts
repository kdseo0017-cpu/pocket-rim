// ---------------------------------------------------------------------------
// Overhaul R0 MAP-94 GenRadial offset table (docs/spec/map.md §4-12)
// ---------------------------------------------------------------------------

/**
 * MAP-94 largest radius of the shared offset table (structural constant, not a balance value: it bounds the table,
 * every caller passes its own radius from config — roof support 6, EMP 3, magnet snap, drop search, locker queue).
 */
export const RADIAL_LUT_MAX_RADIUS = 15;

/**
 * MAP-94 static radial offset table, built once at module load. Offsets = every (dx, dy) with dx² + dy² <=
 * RADIAL_LUT_MAX_RADIUS², sorted by dx² + dy² ascending, then dy ascending, then dx ascending. `countWithin[r]` (r = 0 ..
 * RADIAL_LUT_MAX_RADIUS) = number of offsets with dx² + dy² <= r² — the first countWithin[r] offsets are exactly the
 * disc of radius r, nearest first. Never mutated by callers.
 */
export interface RadialLut {
  readonly dx: Readonly<Int8Array>;
  readonly dy: Readonly<Int8Array>;
  /** Length RADIAL_LUT_MAX_RADIUS + 1. */
  readonly countWithin: Readonly<Uint16Array>;
}
