/**
 * Pure HUD model: status-bar signals, clock text, speed cycling and colonist picking (ARCH-15, ARCH-16).
 * Thresholds and the pick radius come from ViewConfig; no player-facing text here (ARCH-17).
 */

import type { ViewConfig } from '../data/viewConfig';
import type { GameTime } from '../host/types';
import { RESOURCE_IDS } from '../sim/map/types';
import type { ResourceAmounts, ResourceId } from '../sim/map/types';
import type { ColonistId, SimConfig, Vec2, WorldState } from '../sim/world/types';
import { KO } from './i18n/ko';
import { TOOL_SPECS } from './tools';
import { SPEED_ICON_IDS } from './types';
import type { SignalLevel, SpeedIconId, ToolId } from './types';

/** Resource amount: >= yellowBelow green, >= redBelow yellow, otherwise red. */
export function resourceSignal(amount: number, view: ViewConfig): SignalLevel {
  const { resource } = view.signals;
  if (amount >= resource.yellowBelow) return 'green';
  if (amount >= resource.redBelow) return 'yellow';
  return 'red';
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

/** Replace every `{name}` whose name is a key of `vars`; unknown placeholders stay unchanged. */
export function formatTemplate(template: string, vars: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{([^{}]+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}

/** Current-speed icon by option index (UX-06); an unknown speed => null. */
export function speedIcon(speed: number, options: readonly number[]): SpeedIconId | null {
  return SPEED_ICON_IDS[options.indexOf(speed)] ?? null;
}

/** Blueprint resource bar preview (UX-03): per-tile cost x valid tiles, only resources with a cost. */
export function previewCost(tool: ToolId, validCount: number, config: SimConfig): ResourceAmounts {
  const action = TOOL_SPECS[tool].action;
  if (action.kind !== 'blueprint') return {};

  const cost = config.build.structures[action.structure].cost;
  const preview: Partial<Record<ResourceId, number>> = {};
  for (const id of RESOURCE_IDS) {
    const perTile = cost[id] ?? 0;
    if (perTile > 0 && validCount > 0) preview[id] = perTile * validCount;
  }
  return preview;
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

/** AI-44 HUD calendar (WLD-16): `Day N · HH:MM`. */
export function formatDayClock(time: GameTime): string {
  return formatTemplate(KO.templates.dayClock, { day: time.day, clock: formatClock(time) });
}
