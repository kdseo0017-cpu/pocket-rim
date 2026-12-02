/**
 * Static terrain cache (ARCH-16, W2-0). The whole map's ground + completed floors are pre-drawn once on an offscreen
 * surface at a fixed cache scale; the renderer then blits only the visible part. The surface is rebuilt only when the
 * terrain / floor arrays, the map size or the registry's terrain / floor drawers change (structural sharing keeps the
 * references stable for unrelated edits, MAP-29).
 */

import type { MapState } from '../sim/map/types';
import { createCacheProjection } from './projection';
import type { CacheSurface, CacheSurfaceFactory, TerrainCache, VisualRegistry } from './types';

interface CacheKey {
  readonly terrain: MapState['terrain'];
  readonly floor: MapState['structures']['floor'];
  readonly width: number;
  readonly height: number;
  readonly terrainDrawers: VisualRegistry['terrain'];
  readonly floorDrawer: VisualRegistry['floor'];
}

export function createTerrainCache(factory: CacheSurfaceFactory, pxPerTile: number): TerrainCache {
  const cacheProj = createCacheProjection(pxPerTile);
  let surface: CacheSurface | null = null;
  let key: CacheKey | null = null;
  let builds = 0;

  function surfaceFor(map: MapState, registry: VisualRegistry): CacheSurface {
    const next: CacheKey = {
      terrain: map.terrain,
      floor: map.structures.floor,
      width: map.width,
      height: map.height,
      terrainDrawers: registry.terrain,
      floorDrawer: registry.floor,
    };
    const unchanged =
      surface !== null &&
      key !== null &&
      key.terrain === next.terrain &&
      key.floor === next.floor &&
      key.width === next.width &&
      key.height === next.height &&
      key.terrainDrawers === next.terrainDrawers &&
      key.floorDrawer === next.floorDrawer;

    let current = surface;
    if (current === null || key === null || key.width !== next.width || key.height !== next.height) {
      current = factory(cacheProj.lengthToScreen(next.width), cacheProj.lengthToScreen(next.height));
      surface = current;
    }

    if (!unchanged) {
      current.ctx.clearRect(0, 0, current.widthPx, current.heightPx);
      const env = { ctx: current.ctx, projection: cacheProj, timeMs: 0 };
      for (let y = 0; y < next.height; y++) {
        for (let x = 0; x < next.width; x++) {
          const i = y * next.width + x;
          const terrain = next.terrain[i];
          if (terrain !== undefined) next.terrainDrawers[terrain](env, x, y);
          const floor = next.floor[i];
          if (floor !== null && floor !== undefined) next.floorDrawer(env, x, y);
        }
      }
      builds += 1;
      key = next;
    }

    return current;
  }

  return {
    pxPerTile,
    surfaceFor,
    buildCount: (): number => builds,
  };
}
