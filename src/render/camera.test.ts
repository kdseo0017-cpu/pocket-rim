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
  presetZoom,
  setZoomPreset,
  snapCameraToPixels,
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

/** Expected zoom of a preset (spec of presetZoom, derived from config). */
function expectedPresetZoom(id: (typeof ZOOM_PRESET_IDS)[number], map: MapSize, vp: Viewport): number {
  const spec = view.zoomPresets[id];
  const raw = spec === 'fitMapWidth' ? vp.width / map.width : spec;
  return Math.min(Math.max(raw, view.minZoom), view.maxZoom);
}

const GAME_MAP: MapSize = { width: MAP_CONFIG.width, height: MAP_CONFIG.height };
/** The base preset is a fixed zoom (not fitMapWidth). */
const BASE_ZOOM: number = typeof view.zoomPresets.base === 'number' ? view.zoomPresets.base : Number.NaN;

describe('ARCH-16 camera: 3 zoom presets', () => {
  it('presets are ordered tactical > base > strategic and inside [minZoom, maxZoom] on both reference viewports', () => {
    expect(ZOOM_PRESET_IDS).toEqual(['tactical', 'base', 'strategic']);
    for (const vp of VIEWPORTS) {
      const z = (id: (typeof ZOOM_PRESET_IDS)[number]): number => presetZoom(id, GAME_MAP, vp, view);
      expect(z('tactical')).toBeGreaterThan(z('base'));
      expect(z('base')).toBeGreaterThan(z('strategic'));
      for (const id of ZOOM_PRESET_IDS) {
        expect(z(id)).toBeGreaterThanOrEqual(view.minZoom);
        expect(z(id)).toBeLessThanOrEqual(view.maxZoom);
      }
    }
  });

  it('presetZoom: fixed presets are their number; fitMapWidth = viewport width / map width; both clamped', () => {
    for (const vp of [...VIEWPORTS, { width: 1920, height: 1080 }, { width: 320, height: 200 }, { width: 100000, height: 50 }]) {
      for (const map of [GAME_MAP, MAP, { width: 128, height: 128 }]) {
        for (const id of ZOOM_PRESET_IDS) expect(presetZoom(id, map, vp, view)).toBeCloseTo(expectedPresetZoom(id, map, vp), 12);
      }
    }
    // Pure function of its inputs.
    expect(presetZoom('strategic', GAME_MAP, VP, view)).toBe(presetZoom('strategic', GAME_MAP, VP, view));
  });

  it('setZoomPreset(strategic) shows exactly the whole map width: centred, no black side bars', () => {
    for (const vp of VIEWPORTS) {
      const cam = createCamera(GAME_MAP, vp, { x: 20.5, y: 30.5 }, view);
      const next = setZoomPreset(cam, 'strategic', GAME_MAP, vp, view);
      expect(next.preset).toBe('strategic');
      expect(next.zoom).toBeCloseTo(vp.width / GAME_MAP.width, 12);
      expect(next.centerX).toBeCloseTo(GAME_MAP.width / 2, 9);
      expect(next.centerY).toBeCloseTo(clampAxis(cam.centerY, vp.height, GAME_MAP.height, next.zoom), 9);
      const projection = createTopDownProjection(next, vp);
      expect(projection.tileToScreen(0, 0).sx).toBeCloseTo(0, 6);
      expect(projection.tileToScreen(GAME_MAP.width, 0).sx).toBeCloseTo(vp.width, 6);
    }
  });

  it('createCamera starts on the base preset centred on the focus (clamped)', () => {
    expect(BASE_ZOOM).toBe(expectedPresetZoom('base', MAP, VP));
    const cam = createCamera(MAP, VP, { x: 28.5, y: 28.5 }, view);
    expect(cam).toEqual({ centerX: 28.5, centerY: 28.5, zoom: BASE_ZOOM, preset: 'base' });

    const corner = createCamera(MAP, VP, { x: 0, y: 0 }, view);
    expect(corner.centerX).toBeCloseTo(clampAxis(0, VP.width, MAP.width, BASE_ZOOM), 9);
    expect(corner.centerY).toBeCloseTo(clampAxis(0, VP.height, MAP.height, BASE_ZOOM), 9);
  });

  it('setZoomPreset applies the preset zoom, keeps the centre and clamps', () => {
    for (const vp of VIEWPORTS) {
      const cam = createCamera(MAP, vp, { x: 28, y: 28 }, view);
      for (const id of ZOOM_PRESET_IDS) {
        const next = setZoomPreset(cam, id, MAP, vp, view);
        expect(next.zoom).toBeCloseTo(expectedPresetZoom(id, MAP, vp), 12);
        expect(next.preset).toBe(id);
        const centreX = view.zoomPresets[id] === 'fitMapWidth' ? MAP.width / 2 : 28;
        expect(next.centerX).toBeCloseTo(clampAxis(centreX, vp.width, MAP.width, next.zoom), 9);
        expect(next.centerY).toBeCloseTo(clampAxis(28, vp.height, MAP.height, next.zoom), 9);
      }
    }
  });
});

describe('ARCH-16 camera: pan / pinch / clamp', () => {
  const base: CameraState = { centerX: 28, centerY: 28, zoom: BASE_ZOOM, preset: 'base' };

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
    // 852 px / 4.5 px = 189 tiles > 56 + 2 * margin -> centred.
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

describe('[T] view config spec (presets, PR-D 2026-12-02; map 120×90 since overhaul R0 — the only place these values are fixed)', () => {
  it('zoom presets / range / LOD / inertia / double tap values', () => {
    expect(view.zoomPresets).toEqual({ tactical: 32, base: 20, strategic: 'fitMapWidth' });
    expect(view.minZoom).toBe(4.5);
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

  it('[F] director intent on both reference viewports of the 120×90 map (overhaul R0 MAP-90)', () => {
    expect(GAME_MAP).toEqual({ width: 120, height: 90 });
    const fit = { 852: 7.1, 780: 6.5 } as const;
    for (const vp of VIEWPORTS) {
      const z = (id: (typeof ZOOM_PRESET_IDS)[number]): number => presetZoom(id, GAME_MAP, vp, view);
      // tactical: defence line + enemy marksmen, at least 22 tiles across
      expect(vp.width / z('tactical')).toBeGreaterThanOrEqual(22);
      // strategic: the map width fills the screen width exactly (no side bars): 852 -> 7.1, 780 -> 6.5 px
      expect(z('strategic')).toBeCloseTo(fit[vp.width as 852 | 780], 12);
      expect(GAME_MAP.width * z('strategic')).toBeCloseTo(vp.width, 9);
      // minZoom 4.5 accepts the fit-width zoom of both reference viewports (no clamping)
      expect(view.minZoom).toBeLessThanOrEqual(z('strategic'));
      // base: at least the gate semicircle diameter (2 × 9 tiles, GDD §4-2-1) top to bottom
      expect(vp.height / z('base')).toBeGreaterThanOrEqual(18);
      // only the strategic preset uses the simplified LOD visuals
      expect(z('strategic')).toBeLessThan(view.lod.simpleBelowZoom);
      expect(z('base')).toBeGreaterThanOrEqual(view.lod.simpleBelowZoom);
      expect(z('tactical')).toBeGreaterThanOrEqual(view.lod.simpleBelowZoom);
    }
  });
});

describe('camera follow / base return helpers', () => {
  const BIG: MapSize = { width: 128, height: 128 };
  const cam: CameraState = { centerX: 64, centerY: 64, zoom: BASE_ZOOM, preset: 'base' };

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
  const cam: CameraState = { centerX: 64, centerY: 64, zoom: BASE_ZOOM, preset: 'base' };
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

describe('PR-W3-3A snapCameraToPixels (draw-only pixel snap)', () => {
  const zooms = [view.zoomPresets.base, view.zoomPresets.tactical].filter((z): z is number => typeof z === 'number');

  it('puts every tile edge on the device-pixel grid at the integer presets, moving the centre by < 1 device px', () => {
    expect(zooms.length).toBeGreaterThan(0);
    for (const zoom of zooms) {
      for (const dpr of [1, 2, 3]) {
        const camera: CameraState = { centerX: 17.37, centerY: 9.913, zoom, preset: null };
        const snapped = snapCameraToPixels(camera, VP, dpr);
        const projection = createTopDownProjection(snapped, VP);
        for (const [x, y] of [
          [0, 0],
          [5, 7],
          [23, 11],
        ] as const) {
          const p = projection.tileToScreen(x, y);
          expect(Math.abs(p.sx * dpr - Math.round(p.sx * dpr))).toBeLessThan(1e-6);
          expect(Math.abs(p.sy * dpr - Math.round(p.sy * dpr))).toBeLessThan(1e-6);
        }
        const original = createTopDownProjection(camera, VP).tileToScreen(0, 0);
        const moved = projection.tileToScreen(0, 0);
        expect(Math.abs(moved.sx - original.sx)).toBeLessThanOrEqual(0.5 / dpr + 1e-9);
        expect(Math.abs(moved.sy - original.sy)).toBeLessThanOrEqual(0.5 / dpr + 1e-9);
        expect({ zoom: snapped.zoom, preset: snapped.preset }).toEqual({ zoom: camera.zoom, preset: camera.preset });
      }
    }
  });

  it('is idempotent, pure, and leaves a degenerate dpr / zoom alone', () => {
    const camera: CameraState = { centerX: 3.21, centerY: 4.56, zoom: zooms[0] ?? 20, preset: 'base' };
    const frozen = { ...camera };
    const once = snapCameraToPixels(camera, VP, 2);
    expect(snapCameraToPixels(once, VP, 2)).toEqual(once);
    expect(camera).toEqual(frozen);
    expect(snapCameraToPixels(camera, VP, 0)).toBe(camera);
    expect(snapCameraToPixels({ ...camera, zoom: 0 }, VP, 2)).toEqual({ ...camera, zoom: 0 });
  });
});
