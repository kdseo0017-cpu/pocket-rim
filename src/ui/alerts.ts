/**
 * W2-5 P1a-02 cause chips (UX-04 / UX-05) and the colonistDied emergency banner + auto pause (UX-05 / UX-06).
 * docs/spec/world.md WLD-117~119.
 *
 * Pure (ARCH-01 / ARCH-12 / ARCH-17): no input mutation, no randomness, no clocks, no globals. Every number comes from
 * `view` / `config`; every text comes from the KO catalog. Contract: `AlertsUiApi` in ./types.
 */

import { CHIP_CAUSE_KEYS, CHIP_LEVELS } from '../data/viewConfig';
import type { ChipCauseKey, ChipLevel, ViewConfig } from '../data/viewConfig';
import type { SimCommand, SimEvent, WorldConfig, WorldState } from '../sim/world/types';
import { formatTemplate } from './hudModel';
import { KO } from './i18n/ko';
import type {
  AlertFocus,
  AlertsUiApi,
  CauseChipModel,
  CauseChipTap,
  ChipDismissals,
  DeathAlert,
  DeathBannerModel,
  DeathBannerState,
  EmergencyReaction,
} from './types';

/** red (index 0) > yellow > green: lower index = higher level. */
function levelRank(level: ChipLevel): number {
  return CHIP_LEVELS.indexOf(level);
}

function isChipCauseKey(value: string): value is ChipCauseKey {
  return (CHIP_CAUSE_KEYS as readonly string[]).includes(value);
}

/** Tile index -> continuous tile centre (x + 0.5, y + 0.5). */
function tileCentre(tileIndex: number, width: number): { x: number; y: number } {
  return { x: (tileIndex % width) + 0.5, y: Math.floor(tileIndex / width) + 0.5 };
}

/** WLD-118 event focus: payload tile -> building anchor -> colonist position -> hatch centre (first match). */
export function eventFocus(event: SimEvent, world: WorldState): AlertFocus {
  const payload = event.payload as Readonly<Record<string, unknown>>;

  const x = payload['x'];
  const y = payload['y'];
  if (typeof x === 'number' && typeof y === 'number') {
    return { at: { x: x + 0.5, y: y + 0.5 }, colonistId: null };
  }

  const buildingId = payload['buildingId'];
  if (typeof buildingId === 'number') {
    const building = world.map.buildingsById[buildingId];
    if (building !== undefined) {
      return { at: tileCentre(building.anchorTile, world.map.width), colonistId: null };
    }
  }

  const colonistId = payload['colonistId'];
  if (typeof colonistId === 'string') {
    const position = world.positionById[colonistId];
    if (position !== undefined) {
      return { at: { x: position.x, y: position.y }, colonistId };
    }
  }

  return { at: tileCentre(world.map.hatchIndex, world.map.width), colonistId: null };
}

/** One cause group while scanning the event log. Local accumulator only — inputs are never touched. */
interface ChipGroup {
  count: number;
  level: ChipLevel;
  latestId: number;
  target: SimEvent;
  targetLevel: ChipLevel;
}

/** WLD-117 chips of world.eventLog: level desc -> latestId desc, at most view.causeChips.maxVisible. */
export function causeChips(world: WorldState, dismissals: ChipDismissals, view: ViewConfig): CauseChipModel[] {
  const levels = view.causeChips.levelByKind;
  const groups = new Map<ChipCauseKey, ChipGroup>();

  for (const event of world.eventLog) {
    const level = levels[event.kind];
    if (level === undefined) continue;
    if (!isChipCauseKey(event.causeKey)) continue;
    if (event.id <= (dismissals[event.causeKey] ?? 0)) continue;

    const group = groups.get(event.causeKey);
    if (group === undefined) {
      groups.set(event.causeKey, { count: 1, level, latestId: event.id, target: event, targetLevel: level });
      continue;
    }

    group.count += 1;
    if (levelRank(level) < levelRank(group.level)) group.level = level;
    if (event.id > group.latestId) group.latestId = event.id;
    if (
      levelRank(level) < levelRank(group.targetLevel) ||
      (levelRank(level) === levelRank(group.targetLevel) && event.id > group.target.id)
    ) {
      group.target = event;
      group.targetLevel = level;
    }
  }

  const chips: CauseChipModel[] = [];
  for (const [causeKey, group] of groups) {
    chips.push({
      causeKey,
      count: group.count,
      level: group.level,
      latestId: group.latestId,
      targetEventId: group.target.id,
      targetKind: group.target.kind,
      focus: eventFocus(group.target, world),
    });
  }

  chips.sort((a, b) => levelRank(a.level) - levelRank(b.level) || b.latestId - a.latestId);
  return chips.slice(0, view.causeChips.maxVisible);
}

/** WLD-118 tap: camera jump + lens + colonist selection, nothing else. */
export function causeChipTap(chip: CauseChipModel, view: ViewConfig): CauseChipTap {
  return {
    at: chip.focus.at,
    lens: view.causeChips.lensByCause[chip.causeKey],
    selectColonistId: chip.focus.colonistId,
  };
}

/** WLD-118 long press tooltip: KO.alerts.texts.chipTip with {cause} {n} {event}. */
export function causeChipTip(chip: CauseChipModel): string {
  return formatTemplate(KO.alerts.texts.chipTip, {
    cause: KO.alerts.chips[chip.causeKey].label,
    n: chip.count,
    event: KO.events[chip.targetKind],
  });
}

/** WLD-118 swipe: dismissals[causeKey] = max(previous, chip.latestId); new object, inputs untouched. */
export function dismissCauseChip(dismissals: ChipDismissals, chip: CauseChipModel): ChipDismissals {
  return {
    ...dismissals,
    [chip.causeKey]: Math.max(dismissals[chip.causeKey] ?? 0, chip.latestId),
  };
}

/** WLD-119 the empty banner state `{ queue: [] }` (a new object each call). */
export function emptyDeathBanner(): DeathBannerState {
  return { queue: [] };
}

/** WLD-119 / UX-06 time controls of an emergency: 1× first (when the speed differs), then pause (when running). */
export function emergencyTimeCommands(time: Pick<WorldState, 'paused' | 'speed'>, config: WorldConfig): SimCommand[] {
  const s1 = config.speedOptions[0];
  if (s1 === undefined) return [];

  const commands: SimCommand[] = [];
  if (time.speed !== s1) commands.push({ type: 'setSpeed', speed: s1 });
  if (!time.paused) commands.push({ type: 'togglePause' });
  return commands;
}

/** WLD-119 every new colonistDied of `events` joins the queue; when at least one did, add the emergency commands. */
export function reactToFrameEvents(
  banner: DeathBannerState,
  events: readonly SimEvent[],
  world: WorldState,
  config: WorldConfig,
): EmergencyReaction {
  const seen = new Set<number>(banner.queue.map((alert) => alert.eventId));
  const added: DeathAlert[] = [];

  for (const event of events) {
    if (event.kind !== 'colonistDied') continue;
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    added.push({
      eventId: event.id,
      tick: event.tick,
      colonistId: event.payload.colonistId,
      causes: event.payload.causes,
      at: eventFocus(event, world).at,
    });
  }

  if (added.length === 0) return { banner, commands: [] };
  return {
    banner: { queue: [...banner.queue, ...added] },
    commands: emergencyTimeCommands(world, config),
  };
}

/** WLD-119 [확인]: drops the head (no command); an empty banner is returned unchanged. */
export function dismissDeathAlert(banner: DeathBannerState): DeathBannerState {
  if (banner.queue.length === 0) return banner;
  return { queue: banner.queue.slice(1) };
}

/** WLD-119 the shown banner, null when the queue is empty. */
export function deathBannerModel(banner: DeathBannerState, world: WorldState): DeathBannerModel | null {
  const alert = banner.queue[0];
  if (alert === undefined) return null;

  const index = world.colonistIds.indexOf(alert.colonistId);
  const name =
    index < 0 ? alert.colonistId : formatTemplate(KO.templates.colonistName, { n: index + 1 });
  const causeText = alert.causes.map((cause) => KO.deathCauses[cause]).join(' · ');

  return { alert, name, causeText, more: banner.queue.length - 1 };
}

const _api: AlertsUiApi = {
  eventFocus,
  causeChips,
  causeChipTap,
  causeChipTip,
  dismissCauseChip,
  emptyDeathBanner,
  emergencyTimeCommands,
  reactToFrameEvents,
  dismissDeathAlert,
  deathBannerModel,
};
void _api;
