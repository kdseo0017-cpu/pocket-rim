/**
 * 60 fps interpolation between two simulation ticks (ARCH-16). Pure: inputs are only read and the
 * previous / current positions are never mutated.
 */

import type { ColonistId, Vec2, WorldState } from '../sim/world/types';

/** Linear interpolation; `t` is clamped to [0, 1]. */
export function lerp(a: number, b: number, t: number): number {
  const clamped = Math.min(Math.max(t, 0), 1);
  return a + (b - a) * clamped;
}

/**
 * Component-wise interpolation between two continuous tile points. A jump longer than `snapDistance`
 * (Euclidean) is a teleport, so it snaps to `b` (the same object).
 */
export function lerpVec(a: Vec2, b: Vec2, t: number, snapDistance: number): Vec2 {
  if (Math.hypot(b.x - a.x, b.y - a.y) > snapDistance) return b;
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

/**
 * Interpolated draw position per colonist that exists in `curr`. A colonist without a previous
 * position is drawn at its current position; colonists removed this tick are not included.
 */
export function interpolateColonistPositions(
  prev: WorldState,
  curr: WorldState,
  alpha: number,
  snapDistance: number,
): Readonly<Record<ColonistId, Vec2>> {
  const out: Record<ColonistId, Vec2> = {};
  for (const id of curr.colonistIds) {
    const currPos = curr.positionById[id];
    if (currPos === undefined) continue;
    const prevPos = prev.positionById[id];
    out[id] = prevPos === undefined ? currPos : lerpVec(prevPos, currPos, alpha, snapDistance);
  }
  return out;
}
