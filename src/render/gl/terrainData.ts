/**
 * Map -> RGBA8 data texture of the GL ground shader (one texel per tile, row-major, y south). Pure.
 * - R: soil (255) / rock floor (0)   — sampled bilinear, noise-warped into organic soil edges.
 * - G: rock occupancy (255)          — sampled bilinear, sharpened into rounded cliffs.
 * - B: completed floor 255 / steel vein 128 (fetched per tile: concrete plates / ore streaks; never both).
 * - A: rock height as a fraction of the bedrock height (255 = bedrock). Bilinear A / bilinear G = the occupancy-weighted
 *      material height, so one texture fetch gives the whole heightfield.
 */

import type { GlRendererConfig } from '../../data/glRendererConfig';
import type { MapState } from '../../sim/map/types';

export const TERRAIN_VEIN = 128;

/** The objects the ground shader draws as heightfield rock (never sprites). */
export function isShaderRock(object: string | null | undefined): boolean {
  return object === 'bedrock' || object === 'rockHill' || object === 'steelVein';
}

export function buildTerrainData(map: MapState, rock: GlRendererConfig['rock']): Uint8Array {
  const hill = Math.round((255 * rock.hillHeightTiles) / rock.bedrockHeightTiles);
  const out = new Uint8Array(map.width * map.height * 4);
  for (let i = 0; i < map.width * map.height; i++) {
    const o = i * 4;
    const object = map.objects[i];
    out[o] = map.terrain[i] === 'soil' ? 255 : 0;
    out[o + 1] = isShaderRock(object) ? 255 : 0;
    const floor = map.structures.floor[i];
    out[o + 2] = floor !== null && floor !== undefined ? 255 : object === 'steelVein' ? TERRAIN_VEIN : 0;
    out[o + 3] = object === 'bedrock' ? 255 : isShaderRock(object) ? hill : 0;
  }
  return out;
}
