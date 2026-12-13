import type { BuildingKindId } from '../sim/map/types';
import { createCacheProjection } from './projection';
import type { Rotation } from '../sim/map/types';
import type { FacilityLook, VisualRegistry } from './types';

/**
 * CoC build UI (director 2026-12-13): the look a catalog card / placement ghost draws a facility with — new, switched
 * on and powered, battery full, idle. Rotation 0 on the card (the ghost starts there).
 */
export function previewLook(rotation: Rotation): FacilityLook {
  return { rotation, enabled: true, powered: true, shed: false, broken: false, overdrive: false, fillRatio: 1, working: false };
}

/**
 * Draws a facility card image (2D drawers — the kinds without gl atlas art) centred in a `sizePx` square canvas:
 * the w×h footprint plus `padTiles` of margin fits the square through a fixed-scale projection (no camera).
 */
export function drawBuildingCard(
  ctx: CanvasRenderingContext2D,
  sizePx: number,
  registry: VisualRegistry,
  kind: BuildingKindId,
  w: number,
  h: number,
  padTiles: number,
): void {
  const span = Math.max(w, h) + padTiles;
  const pxPerTile = sizePx / span;
  const projection = createCacheProjection(pxPerTile);
  const x0 = (span - w) / 2;
  const y0 = (span - h) / 2;
  ctx.clearRect(0, 0, sizePx, sizePx);
  registry.facility({ ctx, projection, timeMs: 0 }, x0, y0, w, h, kind, previewLook(0));
}
