/**
 * Frame pacing of the GL mode (pure): idle frames at GlRendererConfig.idleFps, raid / live juice frames at combatFps,
 * and an immediate frame whenever the drawn camera or the viewport changed (pan / pinch stay at the display rate).
 * Clock = the host frame time (ARCH-16: no performance.now in render).
 */

import type { GlRendererConfig } from '../../data/glRendererConfig';

export interface PacingState {
  readonly lastDrawMs: number | null;
  readonly viewKey: string;
}

export interface PacingInput {
  readonly timeMs: number;
  /** Drawn camera + viewport + dpr (any change forces a frame). */
  readonly viewKey: string;
  readonly animating: boolean;
  /** Something asked for one more frame (texture uploaded, fallback cell rendered, context restored). */
  readonly dirty: boolean;
}

export const INITIAL_PACING: PacingState = { lastDrawMs: null, viewKey: '' };

export function framePacing(
  state: PacingState,
  input: PacingInput,
  config: Pick<GlRendererConfig, 'idleFps' | 'combatFps' | 'pacingSlackMs'>,
): { readonly draw: boolean; readonly state: PacingState } {
  const fps = input.animating ? config.combatFps : config.idleFps;
  const interval = 1000 / fps - config.pacingSlackMs;
  const due =
    state.lastDrawMs === null ||
    input.dirty ||
    input.viewKey !== state.viewKey ||
    input.timeMs - state.lastDrawMs >= interval ||
    input.timeMs < state.lastDrawMs;
  if (!due) return { draw: false, state };
  return { draw: true, state: { lastDrawMs: input.timeMs, viewKey: input.viewKey } };
}
