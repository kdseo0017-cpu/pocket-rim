import { describe, expect, it } from 'vitest';
import { VIEW_CONFIG, ZOOM_PRESET_IDS } from '../data/viewConfig';
import type { ViewConfig } from '../data/viewConfig';
import { clampCamera, createCamera, nextZoomPreset, panByScreen, setZoomPreset, zoomAt } from './camera';
import { createTopDownProjection } from './projection';
import type { CameraState, MapSize, Viewport } from './types';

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
  it('presets are ordered tactical > default > strategic and inside [minZoom, maxZoom]', () => {
    expect(ZOOM_PRESET_IDS).toEqual(['tactical', 'default', 'strategic']);
    const z = view.zoomPresets;
    expect(z.tactical).toBeGreaterThan(z.default);
    expect(z.default).toBeGreaterThan(z.strategic);
    for (const id of ZOOM_PRESET_IDS) {
      expect(z[id]).toBeGreaterThanOrEqual(view.minZoom);
      expect(z[id]).toBeLessThanOrEqual(view.maxZoom);
    }
  });

  it('createCamera starts on the default preset centred on the focus (clamped)', () => {
    const cam = createCamera(MAP, VP, { x: 28.5, y: 28.5 }, view);
    expect(cam).toEqual({ centerX: 28.5, centerY: 28.5, zoom: view.zoomPresets.default, preset: 'default' });

    const corner = createCamera(MAP, VP, { x: 0, y: 0 }, view);
    expect(corner.centerX).toBeCloseTo(clampAxis(0, VP.width, MAP.width, view.zoomPresets.default), 9);
    expect(corner.centerY).toBeCloseTo(clampAxis(0, VP.height, MAP.height, view.zoomPresets.default), 9);
  });

  it('nextZoomPreset cycles tactical -> default -> strategic -> tactical; free zoom -> default', () => {
    expect(nextZoomPreset('tactical')).toBe('default');
    expect(nextZoomPreset('default')).toBe('strategic');
    expect(nextZoomPreset('strategic')).toBe('tactical');
    expect(nextZoomPreset(null)).toBe('default');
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
  const base: CameraState = { centerX: 28, centerY: 28, zoom: view.zoomPresets.default, preset: 'default' };

  it('panByScreen moves the content with the finger (centre -= delta / zoom)', () => {
    const next = panByScreen(base, 64, -32, MAP, VP, view);
    expect(next.centerX).toBeCloseTo(28 - 64 / base.zoom, 9);
    expect(next.centerY).toBeCloseTo(28 + 32 / base.zoom, 9);
    expect(next.zoom).toBe(base.zoom);
    expect(next.preset).toBe('default');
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
