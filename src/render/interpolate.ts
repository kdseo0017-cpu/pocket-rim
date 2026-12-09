/**
 * 60 fps interpolation between two simulation ticks (ARCH-16). Pure: inputs are only read and the
 * previous / current positions are never mutated.
 */

import type { ColonistId, EnemyId, Vec2, WorldState } from '../sim/world/types';
import { enemyNextTile } from './look';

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

/**
 * PR-W3-3A continuous raider position inside one world: tile centre + moveProgress x (next tile centre - tile centre)
 * (enemyNextTile; a standing raider is at its tile centre).
 */
export function enemyPositions(world: WorldState): Readonly<Record<EnemyId, Vec2>> {
  const width = world.map.width;
  const out: Record<EnemyId, Vec2> = {};
  for (const enemy of world.combat.enemies) {
    const x = (enemy.tile % width) + 0.5;
    const y = Math.floor(enemy.tile / width) + 0.5;
    const next = enemyNextTile(world, enemy);
    if (next === null || enemy.moveProgress <= 0) {
      out[enemy.id] = { x, y };
      continue;
    }
    const nx = (next % width) + 0.5;
    const ny = Math.floor(next / width) + 0.5;
    out[enemy.id] = { x: x + (nx - x) * enemy.moveProgress, y: y + (ny - y) * enemy.moveProgress };
  }
  return out;
}

/** Interpolated draw position per raider in `curr` (a new raider is drawn at its current position). */
export function interpolateEnemyPositions(
  prev: WorldState,
  curr: WorldState,
  alpha: number,
  snapDistance: number,
): Readonly<Record<EnemyId, Vec2>> {
  const before = enemyPositions(prev);
  const now = enemyPositions(curr);
  const out: Record<EnemyId, Vec2> = {};
  for (const [id, pos] of Object.entries(now)) {
    const was = before[id];
    out[id] = was === undefined ? pos : lerpVec(was, pos, alpha, snapDistance);
  }
  return out;
}
