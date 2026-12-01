/**
 * Pure HUD model: status-bar signals, clock text, speed cycling and colonist picking (ARCH-15, ARCH-16).
 * Thresholds and the pick radius come from ViewConfig; no player-facing text here (ARCH-17).
 */

import type { ViewConfig } from '../data/viewConfig';
import type { GameTime } from '../host/types';
import type { ColonistId, Vec2, WorldState } from '../sim/world/types';
import type { SignalLevel } from './types';

/** Resource amount: >= yellowBelow green, >= redBelow yellow, otherwise red. */
export function resourceSignal(amount: number, view: ViewConfig): SignalLevel {
  const { resource } = view.signals;
  if (amount >= resource.yellowBelow) return 'green';
  if (amount >= resource.redBelow) return 'yellow';
  return 'red';
}

/** Indoor room count: >= yellowBelow green, otherwise yellow (never red in week 1). */
export function roomsSignal(indoorRooms: number, view: ViewConfig): SignalLevel {
  return indoorRooms >= view.signals.indoorRooms.yellowBelow ? 'green' : 'yellow';
}

/** Running = green, paused = yellow. */
export function clockSignal(paused: boolean): SignalLevel {
  return paused ? 'yellow' : 'green';
}

/** Number of rooms flagged indoor. */
export function indoorRoomCount(world: WorldState): number {
  return world.map.rooms.filter((room) => room.indoor).length;
}

/** Two-digit zero-padded `HH:MM`. */
export function formatClock(time: GameTime): string {
  const hour = String(time.hour).padStart(2, '0');
  const minute = String(time.minute).padStart(2, '0');
  return `${hour}:${minute}`;
}

/** The option after `current`, wrapping to the first; unknown current => the first option. */
export function nextSpeed(current: number, options: readonly number[]): number {
  const index = options.indexOf(current);
  if (index < 0) return options[0] ?? current;

  const next = options[(index + 1) % options.length];
  return next ?? current;
}

/** Nearest colonist within the pick radius (ties keep the earlier id), else null. */
export function pickColonist(
  ids: readonly ColonistId[],
  positions: Readonly<Record<ColonistId, Vec2>>,
  point: Vec2,
  view: ViewConfig,
): ColonistId | null {
  let best: ColonistId | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const id of ids) {
    const position = positions[id];
    if (position === undefined) continue;

    const dx = position.x - point.x;
    const dy = position.y - point.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance <= view.pickRadiusTiles && distance < bestDistance) {
      best = id;
      bestDistance = distance;
    }
  }
  return best;
}
