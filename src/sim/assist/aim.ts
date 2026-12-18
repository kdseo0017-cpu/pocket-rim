/**
 * AST-10~16 magnetic aim (docs/spec/assist.md). Stub in 1A — implemented in stage 2.
 * Pure and deterministic: no randomness, no clock, inputs are never mutated.
 */
import type { AimConfig, AimResolution, AssistApi, ResolveAimInput } from './types';

function emptyResolution(shape: AimResolution['shape']): AimResolution {
  return { shape, tile: null, targetId: null, dir: null, segment: null };
}

export const resolveAim: AssistApi['resolveAim'] = (input: ResolveAimInput, _config: AimConfig): AimResolution => {
  return emptyResolution(input.shape);
};

export const applyHoldGrace: AssistApi['applyHoldGrace'] = (
  previous: AimResolution | null,
  next: AimResolution,
  _elapsedMs: number,
  _config: AimConfig,
): AimResolution => previous ?? next;
