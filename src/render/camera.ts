/**
 * Camera state for the top-down renderer (ARCH-16). Pure: clamps to the map and the zoom range,
 * and only this file (besides `projection.ts`) may scale by the zoom.
 */

import type { ViewConfig, ZoomPresetId } from '../data/viewConfig';
import type { Vec2 } from '../sim/world/types';
import { createTopDownProjection } from './projection';
import type { CameraInertia, CameraState, InertiaStep, MapSize, ScreenPoint, Viewport } from './types';

function clampZoom(zoom: number, view: ViewConfig): number {
  return Math.min(Math.max(zoom, view.minZoom), view.maxZoom);
}

/** Zoom (CSS px per tile) of a preset: fixed number, or viewport.width / map.width for 'fitMapWidth'; clamped to [minZoom, maxZoom]. */
export function presetZoom(preset: ZoomPresetId, map: MapSize, viewport: Viewport, view: ViewConfig): number {
  const spec = view.zoomPresets[preset];
  return clampZoom(spec === 'fitMapWidth' ? viewport.width / map.width : spec, view);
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
    { centerX: focus.x, centerY: focus.y, zoom: presetZoom('base', map, viewport, view), preset: 'base' },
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
    {
      centerX: view.zoomPresets[preset] === 'fitMapWidth' ? map.width / 2 : camera.centerX,
      centerY: camera.centerY,
      zoom: presetZoom(preset, map, viewport, view),
      preset,
    },
    map,
    viewport,
    view,
  );
}

/** Camera follow / return to base: centre on `focus`, keep the current zoom and preset. */
export function centerOn(
  camera: CameraState,
  focus: Vec2,
  map: MapSize,
  viewport: Viewport,
  view: ViewConfig,
): CameraState {
  return clampCamera(
    { centerX: focus.x, centerY: focus.y, zoom: camera.zoom, preset: camera.preset },
    map,
    viewport,
    view,
  );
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

/** True when the continuous tile point projects inside the viewport rectangle (edges included). */
/**
 * PR-W3-3A draw-only pixel snap: moves the centre by less than one device pixel so the screen position of tile (0, 0)
 * lands on the device-pixel grid. With an integer `zoom × dpr` (the 32 / 20 px presets) every tile edge then sits on a
 * device pixel and adjacent terrain rects stop leaving anti-aliased seams (a visible grid on a fractional camera — e.g.
 * after a jump to a raider centroid or during the combat shake). The interactive camera itself is never snapped.
 */
export function snapCameraToPixels(camera: CameraState, viewport: Viewport, dpr: number): CameraState {
  if (!(dpr > 0) || !(camera.zoom > 0)) return camera;
  const snapAxis = (center: number, viewportPx: number): number => {
    const origin = viewportPx / 2 - center * camera.zoom;
    const snapped = Math.round(origin * dpr) / dpr;
    return (viewportPx / 2 - snapped) / camera.zoom;
  };
  return { ...camera, centerX: snapAxis(camera.centerX, viewport.width), centerY: snapAxis(camera.centerY, viewport.height) };
}

export function isPointOnScreen(camera: CameraState, viewport: Viewport, point: Vec2): boolean {
  const p = createTopDownProjection(camera, viewport).tileToScreen(point.x, point.y);
  // Edges count as on-screen; the epsilon absorbs projection rounding at exactly the edge.
  return p.sx >= -1e-9 && p.sx <= viewport.width + 1e-9 && p.sy >= -1e-9 && p.sy <= viewport.height + 1e-9;
}

/** One frame of camera inertia (fling). Never mutates its inputs. */
export function stepInertia(
  camera: CameraState,
  inertia: CameraInertia,
  dtMs: number,
  map: MapSize,
  viewport: Viewport,
  view: ViewConfig,
): InertiaStep {
  if (dtMs <= 0) return { camera, inertia };

  const dt = Math.min(dtMs, view.inertia.maxStepMs);
  const dx = (inertia.vx * dt) / 1000;
  const dy = (inertia.vy * dt) / 1000;
  const next = panByScreen(camera, dx, dy, map, viewport, view);

  // I3: an axis blocked by the map clamp loses its velocity.
  const intendedX = camera.centerX - dx / camera.zoom;
  const intendedY = camera.centerY - dy / camera.zoom;
  const blockedX = Math.abs(next.centerX - intendedX) > 1e-9;
  const blockedY = Math.abs(next.centerY - intendedY) > 1e-9;

  // I4: exponential friction.
  const decay = Math.exp((-view.inertia.friction * dt) / 1000);
  const vx = (blockedX ? 0 : inertia.vx) * decay;
  const vy = (blockedY ? 0 : inertia.vy) * decay;

  // I5: stop when slow enough.
  if (Math.hypot(vx, vy) < view.inertia.stopSpeed) return { camera: next, inertia: null };
  return { camera: next, inertia: { vx, vy } };
}
