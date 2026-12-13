import { describe, expect, it } from 'vitest';
import { glDevFromQuery, rendererFromQuery } from './rendererMode';

describe('rendererFromQuery (W2: the GL world layer is the default, director 2026-12-13)', () => {
  it('defaults to the WebGL2 world layer', () => {
    expect(rendererFromQuery('')).toBe('gl');
    expect(rendererFromQuery('?preset=raid')).toBe('gl');
    expect(rendererFromQuery('?renderer=')).toBe('gl');
    expect(rendererFromQuery('?renderer=gl')).toBe('gl');
    expect(rendererFromQuery('?preset=raid&renderer=gl')).toBe('gl');
    expect(rendererFromQuery('?renderer=webgl')).toBe('gl');
    expect(rendererFromQuery('?renderer=2D')).toBe('gl');
  });

  it('opts out to the Canvas 2D renderer only with renderer=2d', () => {
    expect(rendererFromQuery('?renderer=2d')).toBe('2d');
    expect(rendererFromQuery('?preset=raid&renderer=2d')).toBe('2d');
  });
});

describe('glDevFromQuery (W0 GL-only dev / review queries)', () => {
  it('reads nothing by default', () => {
    expect(glDevFromQuery('')).toEqual({ hour: null, camera: null });
    expect(glDevFromQuery('?renderer=gl&preset=raid')).toEqual({ hour: null, camera: null });
  });

  it('glHour: a plain decimal hour', () => {
    expect(glDevFromQuery('?glHour=0').hour).toBe(0);
    expect(glDevFromQuery('?glHour=18.5').hour).toBe(18.5);
    expect(glDevFromQuery('?glHour=-1').hour).toBe(-1);
    for (const bad of ['', 'noon', '1e3', '12h', ' 12', 'Infinity', '.5']) {
      expect(glDevFromQuery(`?glHour=${encodeURIComponent(bad)}`).hour, bad).toBeNull();
    }
  });

  it('glCam: x, y and a positive zoom, all plain decimals', () => {
    expect(glDevFromQuery('?glCam=40.5,30,64').camera).toEqual({ x: 40.5, y: 30, zoom: 64 });
    const both = glDevFromQuery('?renderer=gl&glCam=0,0,10&glHour=12');
    expect(both).toEqual({ hour: 12, camera: { x: 0, y: 0, zoom: 10 } });
    for (const bad of ['', '1,2', '1,2,3,4', '1,2,0', '1,2,-5', 'a,2,3', '1,,3', '1,2,3x']) {
      expect(glDevFromQuery(`?glCam=${encodeURIComponent(bad)}`).camera, bad).toBeNull();
    }
  });
});
