/**
 * Top-down tile <-> screen projection (ARCH-16). The ONLY place that converts between
 * continuous tile space and screen CSS px; everything else must go through `Projection`.
 */

import type { TilePos } from '../sim/map/types';
import type { Vec2 } from '../sim/world/types';
import type { CameraState, MapSize, Projection, ScreenPoint, TileBounds, Viewport } from './types';

export function createTopDownProjection(camera: CameraState, viewport: Viewport): Projection {
  const { centerX, centerY, zoom } = camera;
  return {
    tileToScreen(x: number, y: number): ScreenPoint {
      return {
        sx: viewport.width / 2 + (x - centerX) * zoom,
        sy: viewport.height / 2 + (y - centerY) * zoom,
      };
    },
    screenToTile(sx: number, sy: number): Vec2 {
      return {
        x: centerX + (sx - viewport.width / 2) / zoom,
        y: centerY + (sy - viewport.height / 2) / zoom,
      };
    },
    lengthToScreen(tiles: number): number {
      return tiles * zoom;
    },
  };
}

/**
 * Fixed-scale projection for the offscreen terrain cache (ARCH-16): `pxPerTile` cache px per tile with the origin at
 * (0, 0). Only the cache / its blit use it; the screen renderer keeps its camera projection.
 */
export function createCacheProjection(pxPerTile: number): Projection {
  return {
    tileToScreen(x: number, y: number): ScreenPoint {
      return { sx: x * pxPerTile, sy: y * pxPerTile };
    },
    screenToTile(sx: number, sy: number): Vec2 {
      return { x: sx / pxPerTile, y: sy / pxPerTile };
    },
    lengthToScreen(tiles: number): number {
      return tiles * pxPerTile;
    },
  };
}

export function visibleTileBounds(
  projection: Projection,
  viewport: Viewport,
  map: MapSize,
): TileBounds | null {
  const left = projection.screenToTile(0, 0);
  const right = projection.screenToTile(viewport.width, viewport.height);

  const minX = Math.floor(left.x);
  const maxX = Math.ceil(right.x) - 1;
  const minY = Math.floor(left.y);
  const maxY = Math.ceil(right.y) - 1;

  if (maxX < 0 || minX > map.width - 1 || maxY < 0 || minY > map.height - 1) return null;

  return {
    minX: Math.max(minX, 0),
    minY: Math.max(minY, 0),
    maxX: Math.min(maxX, map.width - 1),
    maxY: Math.min(maxY, map.height - 1),
  };
}

export function screenToTilePos(
  projection: Projection,
  sx: number,
  sy: number,
  map: MapSize,
): TilePos | null {
  const tile = projection.screenToTile(sx, sy);
  const x = Math.floor(tile.x);
  const y = Math.floor(tile.y);
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
  return { x, y };
}
