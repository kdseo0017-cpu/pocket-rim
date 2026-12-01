/**
 * Camera state for the top-down renderer (ARCH-16). Pure: clamps to the map and the zoom range,
 * and only this file (besides `projection.ts`) may scale by the zoom.
 */

import { ZOOM_PRESET_IDS } from '../data/viewConfig';
import type { ViewConfig, ZoomPresetId } from '../data/viewConfig';
import type { Vec2 } from '../sim/world/types';
import { createTopDownProjection } from './projection';
import type { CameraState, MapSize, ScreenPoint, Viewport } from './types';

function clampZoom(zoom: number, view: ViewConfig): number {
  return Math.min(Math.max(zoom, view.minZoom), view.maxZoom);
}

function clampAxis(center: number, viewportPx: number, mapTiles: number, zoom: number, view: ViewConfig): number {
  const half = viewportPx / (2 * zoom);
  const lo = half - view.edgeMarginTiles;
  const hi = mapTiles - half + view.edgeMarginTiles;
  if (lo > hi) return mapTiles / 2;
  return Math.min(Math.max(center, lo), hi);
}

export function clampCamera(
  camera: CameraState,
  map: MapSize,
  viewport: Viewport,
  view: ViewConfig,
): CameraState {
  const zoom = clampZoom(camera.zoom, view);
  return {
    centerX: clampAxis(camera.centerX, viewport.width, map.width, zoom, view),
    centerY: clampAxis(camera.centerY, viewport.height, map.height, zoom, view),
    zoom,
    preset: camera.preset,
  };
}

export function createCamera(map: MapSize, viewport: Viewport, focus: Vec2, view: ViewConfig): CameraState {
  return clampCamera(
    { centerX: focus.x, centerY: focus.y, zoom: view.zoomPresets.default, preset: 'default' },
    map,
    viewport,
    view,
  );
}

export function setZoomPreset(
  camera: CameraState,
  preset: ZoomPresetId,
  map: MapSize,
  viewport: Viewport,
  view: ViewConfig,
): CameraState {
  return clampCamera(
    { centerX: camera.centerX, centerY: camera.centerY, zoom: view.zoomPresets[preset], preset },
    map,
    viewport,
    view,
  );
}

export function nextZoomPreset(preset: ZoomPresetId | null): ZoomPresetId {
  if (preset === null) return 'default';
  const index = ZOOM_PRESET_IDS.indexOf(preset);
  return ZOOM_PRESET_IDS[(index + 1) % ZOOM_PRESET_IDS.length] ?? 'default';
}

export function panByScreen(
  camera: CameraState,
  dx: number,
  dy: number,
  map: MapSize,
  viewport: Viewport,
  view: ViewConfig,
): CameraState {
  return clampCamera(
    {
      centerX: camera.centerX - dx / camera.zoom,
      centerY: camera.centerY - dy / camera.zoom,
      zoom: camera.zoom,
      preset: camera.preset,
    },
    map,
    viewport,
    view,
  );
}

export function zoomAt(
  camera: CameraState,
  factor: number,
  anchor: ScreenPoint,
  map: MapSize,
  viewport: Viewport,
  view: ViewConfig,
): CameraState {
  const zoom = clampZoom(camera.zoom * factor, view);
  const anchorTile = createTopDownProjection(camera, viewport).screenToTile(anchor.sx, anchor.sy);
  return clampCamera(
    {
      centerX: anchorTile.x - (anchor.sx - viewport.width / 2) / zoom,
      centerY: anchorTile.y - (anchor.sy - viewport.height / 2) / zoom,
      zoom,
      preset: null,
    },
    map,
    viewport,
    view,
  );
}
