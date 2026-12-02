import { describe, expect, it } from 'vitest';
import { MAP_CONFIG } from '../data/mapConfig';
import { VIEW_CONFIG, ZOOM_PRESET_IDS } from '../data/viewConfig';
import type { ViewConfig } from '../data/viewConfig';
import {
  centerOn,
  clampCamera,
  createCamera,
  isPointOnScreen,
  panByScreen,
  setZoomPreset,
  stepInertia,
  zoomAt,
} from './camera';
import { createTopDownProjection } from './projection';
import type { CameraInertia, CameraState, MapSize, Viewport } from './types';

const view: ViewConfig = VIEW_CONFIG;
const MAP: MapSize = { width: 56, height: 56 };
const VIEWPORTS: readonly Viewport[] = [
  { width: 852, height: 393 },
  { width: 780, height: 360 },
];
const VP = VIEWPORTS[0] as Viewport;

/** Expected clamp of one axis (spec of clampCamera, derived from config). */
function clampAxis(center: number, viewportPx: number, mapTiles: number, zoom: number): number {
  const half = viewportPx / (2 * zoom);
  const lo = half - view.edgeMarginTiles;
  const hi = mapTiles - half + view.edgeMarginTiles;
  if (lo > hi) return mapTiles / 2;
  return Math.min(Math.max(center, lo), hi);
}

describe('ARCH-16 camera: 3 zoom presets', () => {
  it('presets are ordered tactical > base > strategic and inside [minZoom, maxZoom]', () => {
    expect(ZOOM_PRESET_IDS).toEqual(['tactical', 'base', 'strategic']);
    const z = view.zoomPresets;
    expect(z.tactical).toBeGreaterThan(z.base);
    expect(z.base).toBeGreaterThan(z.strategic);
    for (const id of ZOOM_PRESET_IDS) {
      expect(z[id]).toBeGreaterThanOrEqual(view.minZoom);
      expect(z[id]).toBeLessThanOrEqual(view.maxZoom);
    }
  });

  it('createCamera starts on the base preset centred on the focus (clamped)', () => {
    const cam = createCamera(MAP, VP, { x: 28.5, y: 28.5 }, view);
    expect(cam).toEqual({ centerX: 28.5, centerY: 28.5, zoom: view.zoomPresets.base, preset: 'base' });

    const corner = createCamera(MAP, VP, { x: 0, y: 0 }, view);
    expect(corner.centerX).toBeCloseTo(clampAxis(0, VP.width, MAP.width, view.zoomPresets.base), 9);
    expect(corner.centerY).toBeCloseTo(clampAxis(0, VP.height, MAP.height, view.zoomPresets.base), 9);
  });

  it('setZoomPreset applies the preset zoom, keeps the centre and clamps', () => {
    for (const vp of VIEWPORTS) {
      const cam = createCamera(MAP, vp, { x: 28, y: 28 }, view);
      for (const id of ZOOM_PRESET_IDS) {
        const next = setZoomPreset(cam, id, MAP, vp, view);
        expect(next.zoom).toBe(view.zoomPresets[id]);
        expect(next.preset).toBe(id);
        expect(next.centerX).toBeCloseTo(clampAxis(28, vp.width, MAP.width, next.zoom), 9);
        expect(next.centerY).toBeCloseTo(clampAxis(28, vp.height, MAP.height, next.zoom), 9);
      }
    }
  });
});

describe('ARCH-16 camera: pan / pinch / clamp', () => {
  const base: CameraState = { centerX: 28, centerY: 28, zoom: view.zoomPresets.base, preset: 'base' };

  it('panByScreen moves the content with the finger (centre -= delta / zoom)', () => {
    const next = panByScreen(base, 64, -32, MAP, VP, view);
    expect(next.centerX).toBeCloseTo(28 - 64 / base.zoom, 9);
    expect(next.centerY).toBeCloseTo(28 + 32 / base.zoom, 9);
    expect(next.zoom).toBe(base.zoom);
    expect(next.preset).toBe('base');
  });

  it('panByScreen clamps at the map edge (+ edge margin)', () => {
    const far = panByScreen(base, 100000, 100000, MAP, VP, view);
    expect(far.centerX).toBeCloseTo(clampAxis(-1e9, VP.width, MAP.width, base.zoom), 9);
    expect(far.centerY).toBeCloseTo(clampAxis(-1e9, VP.height, MAP.height, base.zoom), 9);
    const other = panByScreen(base, -100000, -100000, MAP, VP, view);
    expect(other.centerX).toBeCloseTo(clampAxis(1e9, VP.width, MAP.width, base.zoom), 9);
    expect(other.centerY).toBeCloseTo(clampAxis(1e9, VP.height, MAP.height, base.zoom), 9);
  });

  it('an axis where the map is narrower than the view stays centred on the map', () => {
    const cam = clampCamera({ centerX: 3, centerY: 40, zoom: view.minZoom, preset: null }, MAP, VP, view);
    // 852 px / 8 px = 106.5 tiles > 56 + 2 * margin -> centred.
    expect(cam.centerX).toBe(MAP.width / 2);
    expect(cam.centerY).toBeCloseTo(clampAxis(40, VP.height, MAP.height, view.minZoom), 9);
  });

  it('clampCamera clamps the zoom to [minZoom, maxZoom] and never mutates its input', () => {
    const input: CameraState = { centerX: 28, centerY: 28, zoom: 1000, preset: null };
    const frozen = JSON.stringify(input);
    expect(clampCamera(input, MAP, VP, view).zoom).toBe(view.maxZoom);
    expect(clampCamera({ ...input, zoom: 0.01 }, MAP, VP, view).zoom).toBe(view.minZoom);
    expect(JSON.stringify(input)).toBe(frozen);
  });

  it('zoomAt keeps the tile under the anchor fixed (pinch / wheel) and leaves the preset', () => {
    const anchor = { sx: 600, sy: 200 };
    const before = createTopDownProjection(base, VP).screenToTile(anchor.sx, anchor.sy);
    const next = zoomAt(base, 1.25, anchor, MAP, VP, view);
    expect(next.zoom).toBeCloseTo(base.zoom * 1.25, 9);
    expect(next.preset).toBeNull();
    const after = createTopDownProjection(next, VP).screenToTile(anchor.sx, anchor.sy);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });

  it('zoomAt clamps the zoom range', () => {
    expect(zoomAt(base, 100, { sx: 400, sy: 200 }, MAP, VP, view).zoom).toBe(view.maxZoom);
    expect(zoomAt(base, 0.001, { sx: 400, sy: 200 }, MAP, VP, view).zoom).toBe(view.minZoom);
  });
});

describe('[T] view config spec (128×128 presets, PR-C 2026-12-02 — the only place these values are fixed)', () => {
  it('zoom presets / range / LOD / inertia / double tap values', () => {
    expect(view.zoomPresets).toEqual({ tactical: 32, base: 20, strategic: 6 });
    expect(view.minZoom).toBe(5);
    expect(view.maxZoom).toBe(64);
    expect(view.lod).toEqual({ simpleBelowZoom: 10, unitMinRadiusPx: 3 });
    expect(view.inertia).toEqual({
      sampleWindowMs: 100,
      minFlingSpeed: 150,
      maxFlingSpeed: 4000,
      friction: 5,
      stopSpeed: 20,
      maxStepMs: 50,
    });
    expect(view.doubleTapMs).toBe(300);
  });

  it('[F] director intent on both reference viewports of the 128×128 map', () => {
    const map = { width: MAP_CONFIG.width, height: MAP_CONFIG.height };
    expect(map).toEqual({ width: 128, height: 128 });
    for (const vp of VIEWPORTS) {
      // tactical: defence line + enemy marksmen, at least 22 tiles across
      expect(vp.width / view.zoomPresets.tactical).toBeGreaterThanOrEqual(22);
      // strategic: the whole map width fits on screen (about 6 px per tile)
      expect(map.width * view.zoomPresets.strategic).toBeLessThanOrEqual(vp.width);
      // base: at least the gate semicircle diameter (2 × 9 tiles, GDD §4-2-1) top to bottom
      expect(vp.height / view.zoomPresets.base).toBeGreaterThanOrEqual(18);
    }
    // minZoom lowered to the 5~6 px range and never above the strategic preset
    expect(view.minZoom).toBeGreaterThanOrEqual(5);
    expect(view.minZoom).toBeLessThanOrEqual(6);
    expect(view.minZoom).toBeLessThanOrEqual(view.zoomPresets.strategic);
    // only the strategic preset uses the simplified LOD visuals
    expect(view.zoomPresets.strategic).toBeLessThan(view.lod.simpleBelowZoom);
    expect(view.zoomPresets.base).toBeGreaterThanOrEqual(view.lod.simpleBelowZoom);
  });
});

describe('camera follow / base return helpers', () => {
  const BIG: MapSize = { width: 128, height: 128 };
  const cam: CameraState = { centerX: 64, centerY: 64, zoom: view.zoomPresets.base, preset: 'base' };

  it('centerOn centres on the focus, keeps zoom and preset, clamps, never mutates', () => {
    const frozen = JSON.stringify(cam);
    const next = centerOn(cam, { x: 40.5, y: 70.5 }, BIG, VP, view);
    expect(next).toEqual({ centerX: 40.5, centerY: 70.5, zoom: cam.zoom, preset: 'base' });
    const corner = centerOn(cam, { x: 0, y: 0 }, BIG, VP, view);
    expect(corner.centerX).toBeCloseTo(clampAxis(0, VP.width, BIG.width, cam.zoom), 9);
    expect(corner.centerY).toBeCloseTo(clampAxis(0, VP.height, BIG.height, cam.zoom), 9);
    expect(JSON.stringify(cam)).toBe(frozen);
  });

  it('isPointOnScreen: inside the viewport rectangle (edges included) through the projection', () => {
    const projection = createTopDownProjection(cam, VP);
    expect(isPointOnScreen(cam, VP, { x: 64, y: 64 })).toBe(true);
    const halfW = VP.width / 2 / cam.zoom;
    const halfH = VP.height / 2 / cam.zoom;
    expect(isPointOnScreen(cam, VP, { x: 64 + halfW, y: 64 })).toBe(true);
    expect(isPointOnScreen(cam, VP, { x: 64 - halfW, y: 64 - halfH })).toBe(true);
    expect(isPointOnScreen(cam, VP, { x: 64 + halfW + 0.01, y: 64 })).toBe(false);
    expect(isPointOnScreen(cam, VP, { x: 64, y: 64 + halfH + 0.01 })).toBe(false);
    const far = projection.tileToScreen(0, 0);
    expect(far.sx < 0 || far.sy < 0).toBe(true);
    expect(isPointOnScreen(cam, VP, { x: 0, y: 0 })).toBe(false);
  });
});

describe('ARCH-16 camera inertia (stepInertia)', () => {
  const BIG: MapSize = { width: 128, height: 128 };
  const cam: CameraState = { centerX: 64, centerY: 64, zoom: view.zoomPresets.base, preset: 'base' };
  const I = view.inertia;

  it('I1 a non-positive dt changes nothing', () => {
    const v: CameraInertia = { vx: 800, vy: -300 };
    expect(stepInertia(cam, v, 0, BIG, VP, view)).toEqual({ camera: cam, inertia: v });
    expect(stepInertia(cam, v, -5, BIG, VP, view)).toEqual({ camera: cam, inertia: v });
  });

  it('I2/I4 pans like a finger moving v·dt, then decays the velocity by exp(-friction·dt)', () => {
    const v: CameraInertia = { vx: 1000, vy: -400 };
    const dt = 16;
    const r = stepInertia(cam, v, dt, BIG, VP, view);
    const expected = panByScreen(cam, (v.vx * dt) / 1000, (v.vy * dt) / 1000, BIG, VP, view);
    expect(r.camera.centerX).toBeCloseTo(expected.centerX, 9);
    expect(r.camera.centerY).toBeCloseTo(expected.centerY, 9);
    expect(r.camera.zoom).toBe(cam.zoom);
    expect(r.camera.preset).toBe('base');
    const decay = Math.exp((-I.friction * dt) / 1000);
    expect(r.inertia?.vx).toBeCloseTo(v.vx * decay, 9);
    expect(r.inertia?.vy).toBeCloseTo(v.vy * decay, 9);
  });

  it('I1 one step integrates at most maxStepMs', () => {
    const v: CameraInertia = { vx: 1000, vy: 0 };
    const long = stepInertia(cam, v, I.maxStepMs * 20, BIG, VP, view);
    const capped = stepInertia(cam, v, I.maxStepMs, BIG, VP, view);
    expect(long).toEqual(capped);
  });

  it('I3 an axis stopped by the map clamp loses its velocity; the other axis keeps gliding', () => {
    const edge = clampCamera({ ...cam, centerX: -1e9 }, BIG, VP, view);
    // Finger moving right = content moves right = centre moves left, which the clamp blocks.
    const r = stepInertia(edge, { vx: 1000, vy: 500 }, 16, BIG, VP, view);
    expect(r.camera.centerX).toBeCloseTo(edge.centerX, 9);
    expect(r.inertia?.vx).toBe(0);
    expect(r.inertia?.vy).toBeGreaterThan(0);
    expect(r.camera.centerY).toBeLessThan(edge.centerY);
  });

  it('I5 the fling ends (null) once the speed drops below stopSpeed, and always ends', () => {
    const slow = stepInertia(cam, { vx: I.stopSpeed * 0.5, vy: 0 }, 16, BIG, VP, view);
    expect(slow.inertia).toBeNull();

    let state: { camera: CameraState; inertia: CameraInertia | null } = { camera: cam, inertia: { vx: I.maxFlingSpeed, vy: 0 } };
    let frames = 0;
    while (state.inertia !== null && frames < 10_000) {
      state = stepInertia(state.camera, state.inertia, 16, BIG, VP, view);
      frames += 1;
    }
    expect(state.inertia).toBeNull();
    expect(frames).toBeLessThan(10_000);
  });

  it('I6 never mutates the camera or the velocity', () => {
    const v: CameraInertia = { vx: 900, vy: 120 };
    const fc = JSON.stringify(cam);
    const fv = JSON.stringify(v);
    stepInertia(cam, v, 16, BIG, VP, view);
    expect(JSON.stringify(cam)).toBe(fc);
    expect(JSON.stringify(v)).toBe(fv);
  });
});
