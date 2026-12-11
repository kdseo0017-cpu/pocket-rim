import { describe, expect, it } from 'vitest';
import { rendererFromQuery } from './rendererMode';

describe('rendererFromQuery (day-2 ?renderer=gl spike)', () => {
  it('defaults to the Canvas 2D renderer', () => {
    expect(rendererFromQuery('')).toBe('2d');
    expect(rendererFromQuery('?preset=raid')).toBe('2d');
    expect(rendererFromQuery('?renderer=')).toBe('2d');
    expect(rendererFromQuery('?renderer=webgl')).toBe('2d');
    expect(rendererFromQuery('?renderer=GL')).toBe('2d');
  });

  it('opts into the GL world layer only with renderer=gl', () => {
    expect(rendererFromQuery('?renderer=gl')).toBe('gl');
    expect(rendererFromQuery('?preset=raid&renderer=gl')).toBe('gl');
  });
});
