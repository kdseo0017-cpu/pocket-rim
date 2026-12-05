import type { MapConfig, MapState, OrbitalBeamNodeFootprint } from './types';

/**
 * MAP-16. One footprint per `map.orbitalBeamNodeAnchors` entry, in the same order. A node is a full
 * `config.orbitalBeamNodes.size` rectangle when the rectangle from its anchor lies inside the grid and every tile
 * holds 'orbitalBeamNode'; otherwise it is reported as a legacy 1x1 node. Pure; never mutates `map`.
 */
export function getOrbitalBeamNodeFootprints(
  map: MapState,
  config: MapConfig,
): readonly OrbitalBeamNodeFootprint[] {
  const width = map.width;
  const height = map.height;
  const { w, h } = config.orbitalBeamNodes.size;
  const footprints: OrbitalBeamNodeFootprint[] = [];

  for (const anchor of map.orbitalBeamNodeAnchors) {
    const x = anchor % width;
    const y = (anchor - x) / width;

    let full2x2 = x + w <= width && y + h <= height;
    for (let dy = 0; dy < h && full2x2; dy++) {
      for (let dx = 0; dx < w; dx++) {
        if (map.objects[(y + dy) * width + (x + dx)] !== 'orbitalBeamNode') {
          full2x2 = false;
          break;
        }
      }
    }

    footprints.push(full2x2 ? { anchor, w, h } : { anchor, w: 1, h: 1 });
  }

  return footprints;
}
