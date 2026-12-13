import type { RangeCircleMark } from '../render/types';
import type { ColonistId, SimConfig, WorldState } from '../sim/world/types';
import { combatPhase } from './combatHud';

/**
 * CoC build UI (director 2026-12-13) — the shared white range circle's first user: the weapon range of one colonist,
 * config.combat.weapons[its weapon].rangeTiles around its interpolated position, while a raid is on (warning or
 * combat phase). null in peace, for no / an unknown / a non-active colonist, or one without a combat state.
 *
 * Kept apart from the combat HUD on purpose: today the map / roster selection feeds it (useSelection); the combat
 * dock's colonist cards (message T) can call it with their own colonist id later.
 */
export function colonistRangeCircle(
  world: WorldState,
  colonistId: ColonistId | null,
  config: Pick<SimConfig, 'combat'>,
): RangeCircleMark | null {
  if (colonistId === null || combatPhase(world) === 'peace') return null;
  if (!world.colonistIds.includes(colonistId) || (world.lifeById[colonistId] ?? 'active') !== 'active') return null;
  const state = world.combat.colonistById[colonistId];
  if (state === undefined) return null;
  return { at: 'colonist', id: colonistId, radius: config.combat.weapons[state.weapon].rangeTiles };
}
