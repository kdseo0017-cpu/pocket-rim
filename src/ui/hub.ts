/**
 * Management hub time control (UX-13 / UX-14): auto pause on open, restore the pre-hub time state on close.
 * Pure functions returning SimCommands; the input time controls are never mutated.
 */

import type { SimCommand, WorldState } from '../sim/world/types';

type TimeControls = Pick<WorldState, 'paused' | 'speed'>;

/** Opening the hub pauses a running world; an already paused world needs no command. */
export function hubOpenCommands(world: TimeControls): SimCommand[] {
  return world.paused ? [] : [{ type: 'togglePause' }];
}

/** Restore the speed first (when it changed), then the pause state (when it differs). */
export function hubCloseCommands(current: TimeControls, before: TimeControls): SimCommand[] {
  const commands: SimCommand[] = [];
  if (current.speed !== before.speed) commands.push({ type: 'setSpeed', speed: before.speed });
  if (current.paused !== before.paused) commands.push({ type: 'togglePause' });
  return commands;
}
