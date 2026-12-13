/**
 * World renderer selection from the URL query (plan 4-A, PR #41 spike). W2 acceleration (director 2026-12-13, ahead
 * of ART_PIPELINE §5 Gate A): the WebGL2 world layer is the DEFAULT; only the exact value `?renderer=2d` opts out to the
 * Canvas 2D renderer. In GL mode the 2D renderer stays the overlay and the safety net: without WebGL2, before the atlas
 * pages are uploaded, after a context loss or at the far (non-detailed) zoom levels every frame is drawn in 2D
 * (GameCanvas.tsx).
 */

export type RendererMode = '2d' | 'gl';

export function rendererFromQuery(search: string): RendererMode {
  return new URLSearchParams(search).get('renderer') === '2d' ? '2d' : 'gl';
}

/**
 * W0 GL-only dev / review queries (the app reads them only in GL mode; players never set them):
 * - `glHour=<h>`: the GL frame light uses this game hour instead of the world clock (the simulation never sees it);
 * - `glCam=<x>,<y>,<zoom>`: the first camera centre (tiles) and free zoom (CSS px per tile), clamped like any camera.
 * Numbers are plain decimals (`-?digits[.digits]`); anything else, a missing part or a zoom <= 0 -> null.
 */
export interface GlDevQuery {
  readonly hour: number | null;
  readonly camera: { readonly x: number; readonly y: number; readonly zoom: number } | null;
}

const DECIMAL = /^-?\d+(\.\d+)?$/;

function decimal(raw: string | undefined): number | null {
  return raw !== undefined && DECIMAL.test(raw) ? Number(raw) : null;
}

function devCamera(raw: string | null): GlDevQuery['camera'] {
  const parts = (raw ?? '').split(',');
  if (parts.length !== 3) return null;
  const x = decimal(parts[0]);
  const y = decimal(parts[1]);
  const zoom = decimal(parts[2]);
  if (x === null || y === null || zoom === null || zoom <= 0) return null;
  return { x, y, zoom };
}

export function glDevFromQuery(search: string): GlDevQuery {
  const params = new URLSearchParams(search);
  return { hour: decimal(params.get('glHour') ?? undefined), camera: devCamera(params.get('glCam')) };
}
