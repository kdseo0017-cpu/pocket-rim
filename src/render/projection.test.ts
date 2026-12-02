import { describe, expect, it } from 'vitest';
import { createTopDownProjection, screenToTilePos, visibleTileBounds } from './projection';
import type { CameraState, MapSize, Viewport } from './types';

const VIEWPORT: Viewport = { width: 852, height: 393 };
const MAP: MapSize = { width: 56, height: 56 };
/** Any fixed zoom (px per tile); the projection does not read the view config. */
const ZOOM = 20;
const CAMERA: CameraState = { centerX: 28, centerY: 28, zoom: ZOOM, preset: 'base' };

describe('ARCH-16 Projection (top-down)', () => {
  const projection = createTopDownProjection(CAMERA, VIEWPORT);

  it('maps the camera centre to the viewport centre', () => {
    const p = projection.tileToScreen(CAMERA.centerX, CAMERA.centerY);
    expect(p.sx).toBeCloseTo(VIEWPORT.width / 2, 9);
    expect(p.sy).toBeCloseTo(VIEWPORT.height / 2, 9);
  });

  it('one tile step equals lengthToScreen(1) = zoom on both axes', () => {
    const a = projection.tileToScreen(10, 20);
    const b = projection.tileToScreen(11, 21);
    expect(b.sx - a.sx).toBeCloseTo(projection.lengthToScreen(1), 9);
    expect(b.sy - a.sy).toBeCloseTo(projection.lengthToScreen(1), 9);
    expect(projection.lengthToScreen(1)).toBeCloseTo(ZOOM, 9);
    expect(projection.lengthToScreen(0.25)).toBeCloseTo(ZOOM / 4, 9);
  });

  it('screenToTile is the exact inverse of tileToScreen (round trip)', () => {
    const points = [
      [0, 0],
      [55.999, 55.999],
      [12.25, 40.5],
      [28, 28],
      [-3.5, 61.25],
    ] as const;
    for (const [x, y] of points) {
      const s = projection.tileToScreen(x, y);
      const t = projection.screenToTile(s.sx, s.sy);
      expect(t.x).toBeCloseTo(x, 9);
      expect(t.y).toBeCloseTo(y, 9);
    }
    for (const [sx, sy] of [
      [0, 0],
      [852, 393],
      [431.5, 17.25],
    ] as const) {
      const t = projection.screenToTile(sx, sy);
      const s = projection.tileToScreen(t.x, t.y);
      expect(s.sx).toBeCloseTo(sx, 9);
      expect(s.sy).toBeCloseTo(sy, 9);
    }
  });

  it('follows the camera (centre and zoom)', () => {
    const other = createTopDownProjection({ centerX: 10, centerY: 5, zoom: ZOOM * 2, preset: null }, VIEWPORT);
    const c = other.tileToScreen(10, 5);
    expect(c.sx).toBeCloseTo(VIEWPORT.width / 2, 9);
    expect(c.sy).toBeCloseTo(VIEWPORT.height / 2, 9);
    expect(other.lengthToScreen(1)).toBeCloseTo(ZOOM * 2, 9);
  });

  it('screenToTilePos floors to the tile under the point; null outside the map', () => {
    const s = projection.tileToScreen(12.75, 30.01);
    expect(screenToTilePos(projection, s.sx, s.sy, MAP)).toEqual({ x: 12, y: 30 });
    const out = projection.tileToScreen(-0.5, 10);
    expect(screenToTilePos(projection, out.sx, out.sy, MAP)).toBeNull();
    const out2 = projection.tileToScreen(10, 56);
    expect(screenToTilePos(projection, out2.sx, out2.sy, MAP)).toBeNull();
  });

  it('visibleTileBounds: floor(left) .. ceil(right) - 1, clamped to the map', () => {
    const halfW = VIEWPORT.width / (2 * ZOOM);
    const halfH = VIEWPORT.height / (2 * ZOOM);
    const bounds = visibleTileBounds(projection, VIEWPORT, MAP);
    expect(bounds).toEqual({
      minX: Math.floor(CAMERA.centerX - halfW),
      minY: Math.floor(CAMERA.centerY - halfH),
      maxX: Math.ceil(CAMERA.centerX + halfW) - 1,
      maxY: Math.ceil(CAMERA.centerY + halfH) - 1,
    });

    // Whole map in view -> clamped to 0..size-1.
    const far = createTopDownProjection({ centerX: 28, centerY: 28, zoom: 4, preset: null }, VIEWPORT);
    expect(visibleTileBounds(far, VIEWPORT, MAP)).toEqual({ minX: 0, minY: 0, maxX: 55, maxY: 55 });

    // Map entirely off screen -> null.
    const away = createTopDownProjection({ centerX: 500, centerY: 500, zoom: ZOOM, preset: null }, VIEWPORT);
    expect(visibleTileBounds(away, VIEWPORT, MAP)).toBeNull();
  });

  it('an exact integer right edge does not include the next tile', () => {
    // Left edge exactly at tile 10, right edge exactly at tile 20 (10 tiles of 32 px = 320 px).
    const vp: Viewport = { width: 320, height: 320 };
    const p = createTopDownProjection({ centerX: 15, centerY: 15, zoom: 32, preset: null }, vp);
    expect(visibleTileBounds(p, vp, MAP)).toEqual({ minX: 10, minY: 10, maxX: 19, maxY: 19 });
  });
});
