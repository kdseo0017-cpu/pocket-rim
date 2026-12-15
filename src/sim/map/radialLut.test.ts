/**
 * Overhaul R0 MAP-94 GenRadial offset table (docs/spec/map.md §4-12).
 */
import { describe, expect, it } from 'vitest';
import { RADIAL_LUT, radialOffsetCount } from './radialLut';
import { RADIAL_LUT_MAX_RADIUS } from './types';

const R = RADIAL_LUT_MAX_RADIUS;

/** Brute-force oracle: every (dx, dy) with dx² + dy² <= r², sorted d² → dy → dx. */
function oracle(r: number): { dx: number; dy: number }[] {
  const out: { dx: number; dy: number; d: number }[] = [];
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const d = dx * dx + dy * dy;
      // `+ 0` normalises -0 (from `-r` at r = 0): an Int8Array only holds +0.
      if (d <= r * r) out.push({ dx: dx + 0, dy: dy + 0, d });
    }
  }
  out.sort((a, b) => a.d - b.d || a.dy - b.dy || a.dx - b.dx);
  return out.map(({ dx, dy }) => ({ dx, dy }));
}

describe('MAP-94 GenRadial offset table', () => {
  it('max radius 15 (structural constant of the table)', () => {
    expect(RADIAL_LUT_MAX_RADIUS).toBe(15);
  });

  it('holds exactly the disc of radius 15, sorted by d² then dy then dx (Int8Array / Uint16Array)', () => {
    expect(RADIAL_LUT.dx).toBeInstanceOf(Int8Array);
    expect(RADIAL_LUT.dy).toBeInstanceOf(Int8Array);
    expect(RADIAL_LUT.countWithin).toBeInstanceOf(Uint16Array);
    const expected = oracle(R);
    expect(RADIAL_LUT.dx.length).toBe(expected.length);
    expect(RADIAL_LUT.dy.length).toBe(expected.length);
    const actual = Array.from(RADIAL_LUT.dx, (dx, k) => ({ dx, dy: RADIAL_LUT.dy[k] as number }));
    expect(actual).toEqual(expected);
  });

  it('the first offset is the centre; countWithin[r] = the disc size of radius r, so a prefix is a disc', () => {
    expect(RADIAL_LUT.dx[0]).toBe(0);
    expect(RADIAL_LUT.dy[0]).toBe(0);
    expect(RADIAL_LUT.countWithin.length).toBe(R + 1);
    for (let r = 0; r <= R; r++) {
      const disc = oracle(r);
      expect(RADIAL_LUT.countWithin[r], `r=${r}`).toBe(disc.length);
      const prefix = Array.from(RADIAL_LUT.dx.subarray(0, disc.length), (dx, k) => ({ dx, dy: RADIAL_LUT.dy[k] as number }));
      expect(prefix, `r=${r}`).toEqual(disc);
    }
    expect(RADIAL_LUT.countWithin[1]).toBe(5);
    expect(RADIAL_LUT.countWithin[R]).toBe(RADIAL_LUT.dx.length);
  });

  it('radialOffsetCount(r) = countWithin[r]; RangeError outside integers 0..15', () => {
    for (let r = 0; r <= R; r++) expect(radialOffsetCount(r)).toBe(RADIAL_LUT.countWithin[r]);
    for (const bad of [-1, R + 1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => radialOffsetCount(bad), String(bad)).toThrow(RangeError);
    }
  });
});
