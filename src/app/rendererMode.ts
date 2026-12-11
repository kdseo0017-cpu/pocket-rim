/**
 * Day-2 `?renderer=gl` spike (plan 4-A, PR #41): world renderer selection from the URL query. The Canvas 2D renderer
 * stays the default; only the exact value `gl` opts into the WebGL2 world layer (with the 2D renderer as its overlay
 * and its fallback when WebGL2 is unavailable or the context is lost).
 */

export type RendererMode = '2d' | 'gl';

export function rendererFromQuery(search: string): RendererMode {
  return new URLSearchParams(search).get('renderer') === 'gl' ? 'gl' : '2d';
}
