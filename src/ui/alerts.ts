/**
 * W2-5 P1a-02 cause chips (UX-04 / UX-05) and the 개편 R1 defeat banner + auto pause (UX-05 / UX-06).
 * docs/spec/world.md WLD-117~118, WLD-176.
 *
 * Pure (ARCH-01 / ARCH-12 / ARCH-17): no input mutation, no randomness, no clocks, no globals. Every number comes from
 * `view` / `config`; every text comes from the KO catalog. Contract: `AlertsUiApi` in ./types.
 */

import { CHIP_CAUSE_KEYS, CHIP_LEVELS } from '../data/viewConfig';
import type { ChipCauseKey, ChipLevel, ViewConfig } from '../data/viewConfig';
import { FOOD_ITEM_IDS } from '../sim/items/types';
import { getPowerSummary } from '../sim/power';
import { getFirstRaidLockerWarning, isCitadelSealedWithoutGate, isColonyDefeated } from '../sim/world';
import type { SimCommand, SimConfig, SimEvent, WorldConfig, WorldState } from '../sim/world/types';
import { formatTemplate } from './hudModel';
import { KO } from './i18n/ko';
import type {
  AlertFocus,
  AlertsUiApi,
  CauseChipModel,
  CauseChipTap,
  ChipDismissals,
  CrisisChipModel,
  CrisisChipsUiApi,
  DefeatBannerModel,
  LockerWarningChipModel,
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

/** WLD-119 / UX-06 time controls of an emergency: 1× first (when the speed differs), then pause (when running). */
export function emergencyTimeCommands(time: Pick<WorldState, 'paused' | 'speed'>, config: WorldConfig): SimCommand[] {
  const s1 = config.speedOptions[0];
  if (s1 === undefined) return [];

  const commands: SimCommand[] = [];
  if (time.speed !== s1) commands.push({ type: 'setSpeed', speed: s1 });
  if (!time.paused) commands.push({ type: 'togglePause' });
  return commands;
}

/** WLD-176 a frame with a colonyDefeated event: 1× + pause (the same commands as an emergency). */
export function defeatFrameCommands(events: readonly SimEvent[], world: WorldState, config: WorldConfig): SimCommand[] {
  if (!events.some((event) => event.kind === 'colonyDefeated')) return [];
  return emergencyTimeCommands(world, config);
}

/** WLD-176 the banner while every colonist is incapacitated (a derived query, so a loaded defeated save shows it). */
export function defeatBannerModel(world: WorldState): DefeatBannerModel | null {
  if (!isColonyDefeated(world)) return null;
  return { title: KO.alerts.texts.defeatTitle, colonistCount: world.colonistIds.length };
}

const _api: AlertsUiApi = {
  eventFocus,
  causeChips,
  causeChipTap,
  causeChipTip,
  dismissCauseChip,
  emergencyTimeCommands,
  defeatFrameCommands,
  defeatBannerModel,
};
void _api;

/** 개편 R5 WLD-208 / WLD-213 the first-raid locker warning chip. */
export function firstRaidWarningChip(world: WorldState, config: SimConfig): LockerWarningChipModel | null {
  return getFirstRaidLockerWarning(world, config)
    ? { level: 'yellow', tip: KO.combat.texts.firstRaidLockerWarning }
    : null;
}

/** 개편 R6 ORD-82: the "성문 없음" warning chip while the citadel is sealed without a gate. */
export function citadelGateWarningChip(world: WorldState, config: SimConfig): LockerWarningChipModel | null {
  return isCitadelSealedWithoutGate(world, config)
    ? { level: 'yellow', tip: KO.alerts.texts.gateWarning }
    : null;
}

/** 개편 R8 WRP-02 / 03 food / power crisis chips (pure views of the world). */
export function crisisChips(world: WorldState, config: SimConfig, view: ViewConfig): CrisisChipModel[] {
  const at = { x: (world.map.hatchIndex % world.map.width) + 0.5, y: Math.floor(world.map.hatchIndex / world.map.width) + 0.5 };
  const chips: CrisisChipModel[] = [];
  // WRP-02 (R8 독립 검수 D1): hatch + every ground stack (racks / freezer racks included) — the food indicator's scope;
  // perishables rank freezer rack 3 > hatch 2 (WLD-191), so a hatch-only count would stay red in a stocked base.
  const foodKinds: ReadonlySet<string> = new Set(FOOD_ITEM_IDS);
  let meals = 0;
  for (const kind of FOOD_ITEM_IDS) meals += world.storage[kind] ?? 0;
  for (const item of Object.values(world.items)) if (foodKinds.has(item.itemKind)) meals += item.amount;
  if (meals < world.colonistIds.length * view.alerts.foodCrisisMealsPerColonist) chips.push({ kind: 'food', at, lens: null });
  const summary = getPowerSummary(world.map, world.tick, config.world.ticksPerGameHour, config.power, config.build, {
    hvacCoverage: world.hvacCoverage,
    functionalRooms: world.functionalRooms,
    roomLights: world.roomLights,
  });
  if (summary.shedCount > 0 && summary.stored <= 0) chips.push({ kind: 'power', at, lens: 'power' });
  return chips;
}

const _crisisApi: CrisisChipsUiApi = { crisisChips };
void _crisisApi;
