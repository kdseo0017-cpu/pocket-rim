/**
 * W2-5 P1a-02 cause chips (UX-04 / UX-05) and the 개편 R1 defeat banner + auto pause (UX-05 / UX-06).
 * docs/spec/world.md WLD-117~118, WLD-176 (replaces the WLD-119 death queue). View models only (rendering is checked by viewport-audit in phase 2).
 * Expected values are derived from config / the catalog; the [F] values are pinned once in the config spec block.
 */
import { describe, expect, it } from 'vitest';
import { CHIP_CAUSE_KEYS, CHIP_LEVELS, VIEW_CONFIG } from '../data/viewConfig';
import type { ChipCauseKey, ChipLevel } from '../data/viewConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import type { IncapacitationCause } from '../sim/health/types';
import type { BuildingInstance } from '../sim/map/types';
import { createWorld } from '../sim/world';
import { EVENT_LOG_EXCLUDED_KINDS } from '../sim/world/types';
import type { ColonistId, SimEvent, SimEventKind, WorldState } from '../sim/world/types';
import * as alertsModule from './alerts';
import { formatTemplate } from './hudModel';
import { CAUSE_CHIP_ICONS, ICONS } from './icons';
import { KO } from './i18n/ko';
import type { AlertsUiApi, CauseChipModel, ChipDismissals } from './types';

/** W2-5 phase-1 contract: src/ui/alerts.ts is a placeholder until phase 2. */
const ui = alertsModule as unknown as AlertsUiApi;
const cfg = SIM_CONFIG;
const view = VIEW_CONFIG;
const chipsCfg = view.causeChips;
const speeds = cfg.world.speedOptions;
const S1 = speeds[0] as number;
const S6 = speeds[2] as number;
const SMAX = speeds[speeds.length - 1] as number;

const W0: WorldState = { ...createWorld(20261206, cfg), paused: false };
const WIDTH = W0.map.width;
const HATCH_AT = { x: (W0.map.hatchIndex % WIDTH) + 0.5, y: Math.floor(W0.map.hatchIndex / WIDTH) + 0.5 };
const [C1, C2, C3] = W0.colonistIds as readonly [ColonistId, ColonistId, ColonistId];
const posOf = (id: ColonistId): { x: number; y: number } => W0.positionById[id] as { x: number; y: number };

const STOVE_ID = 5;
const STOVE_TILE = { x: 30, y: 40 };
const STOVE: BuildingInstance = {
  id: STOVE_ID,
  kind: 'electricStove',
  anchorTile: STOVE_TILE.y * WIDTH + STOVE_TILE.x,
  rotation: 0,
  enabled: true,
  state: {},
};
const W_STOVE: WorldState = { ...W0, map: { ...W0.map, buildingsById: { ...W0.map.buildingsById, [STOVE_ID]: STOVE } } };

const withLog = (events: readonly SimEvent[], base: WorldState = W0): WorldState => ({ ...base, eventLog: events });
const LEVEL_RANK: Readonly<Record<ChipLevel, number>> = { red: 3, yellow: 2, green: 1 };
const levelOf = (kind: SimEventKind): ChipLevel => {
  const level = chipsCfg.levelByKind[kind];
  if (level === undefined) throw new Error(`${kind} is not a chip kind`);
  return level;
};

// --- event factories (ids are explicit; tick = id for readability) ---------------------------------------------
const shed = (id: number, x = 10, y = 12): SimEvent => ({
  id,
  tick: id,
  kind: 'powerShed',
  causeKey: 'power',
  payload: { x, y, buildingId: 1, building: 'alarmRadar' },
});
const shelterLow = (id: number): SimEvent => ({
  id,
  tick: id,
  kind: 'shelterBatteryLow',
  causeKey: 'power',
  payload: { hoursLeft: 3 },
});
const restored = (id: number): SimEvent => ({
  id,
  tick: id,
  kind: 'powerRestored',
  causeKey: 'power',
  payload: { x: 1, y: 1, buildingId: 1, building: 'alarmRadar' },
});
const illness = (id: number, colonistId: ColonistId): SimEvent => ({
  id,
  tick: id,
  kind: 'temperatureIllness',
  causeKey: 'temp',
  payload: { colonistId, illness: 'hypothermia', stage: 1, severity: 0.2 },
});
const spoiled = (id: number, x = 50, y = 60): SimEvent => ({
  id,
  tick: id,
  kind: 'foodSpoiled',
  causeKey: 'food',
  payload: { itemKind: 'wood', amount: 3, where: 'ground', x, y },
});
const cropDied = (id: number, x = 44, y = 33): SimEvent => ({
  id,
  tick: id,
  kind: 'cropDied',
  causeKey: 'food',
  payload: { crop: 'rice', x, y },
});
const cookFailed = (id: number, buildingId: number, colonistId: ColonistId): SimEvent => ({
  id,
  tick: id,
  kind: 'cookingFailed',
  causeKey: 'food',
  payload: { buildingId, recipe: 'simpleMeal', colonistId },
});
const moodCritical = (id: number, colonistId: ColonistId): SimEvent => ({
  id,
  tick: id,
  kind: 'moodCritical',
  causeKey: 'mood',
  payload: { colonistId, mood: 20 },
});
const incapacitated = (id: number, colonistId: ColonistId): SimEvent => ({
  id,
  tick: id,
  kind: 'colonistIncapacitated',
  causeKey: 'injury',
  payload: { colonistId, causes: ['hpDepleted'] },
});
/** 개편 R1 WLD-170: a down with explicit causes / cause key (the old colonistDied helper's place in the chip tests). */
const died = (
  id: number,
  colonistId: ColonistId,
  causes: readonly IncapacitationCause[] = ['hpDepleted'],
  causeKey: 'injury' | 'temp' | 'food' = 'injury',
  tick: number = id,
): SimEvent => ({ id, tick, kind: 'colonistIncapacitated', causeKey, payload: { colonistId, causes } });
/** 개편 R1 WLD-171 colonyDefeated. */
const defeated = (id: number, colonistCount: number): SimEvent => ({
  id,
  tick: id,
  kind: 'colonyDefeated',
  causeKey: 'injury',
  payload: { colonistCount },
});
const labor = (id: number): SimEvent => ({
  id,
  tick: id,
  kind: 'buildingCompleted',
  causeKey: 'labor',
  payload: { building: 'bed', buildingId: 2, x: 3, y: 3, colonistId: C1 },
});
const weather = (id: number): SimEvent => ({ id, tick: id, kind: 'weatherChanged', causeKey: 'temp', payload: { weather: 'coldSnap' } });
const research = (id: number): SimEvent => ({ id, tick: id, kind: 'researchCompleted', causeKey: 'labor', payload: { nodeId: 'electricCooking' } });

const chipOf = (chips: readonly CauseChipModel[], cause: ChipCauseKey): CauseChipModel => {
  const chip = chips.find((c) => c.causeKey === cause);
  if (chip === undefined) throw new Error(`no ${cause} chip`);
  return chip;
};

describe('W2-5 config spec (UX-04 / UX-05, WLD-117~118): pinned once here', () => {
  it('[F] at most 3 chips; causes power · temp · food · mood · injury; tap lenses power / temp / none / none / none (overhaul R0: no zone lens)', () => {
    expect(chipsCfg.maxVisible).toBe(3);
    expect(CHIP_CAUSE_KEYS).toEqual(['power', 'temp', 'food', 'mood', 'injury']);
    expect(CHIP_LEVELS).toEqual(['red', 'yellow', 'green']);
    expect(chipsCfg.lensByCause).toEqual({ power: 'power', temp: 'temp', food: null, mood: null, injury: null });
  });

  it('[T] chip kinds: problems / crises only, every one kept by the event log (WLD-19), defeat and incapacitation red', () => {
    const kinds = Object.keys(chipsCfg.levelByKind) as SimEventKind[];
    expect(kinds.length).toBeGreaterThan(0);
    for (const kind of kinds) {
      expect(EVENT_LOG_EXCLUDED_KINDS.includes(kind), `${kind} must reach eventLog`).toBe(false);
      expect(CHIP_LEVELS).toContain(chipsCfg.levelByKind[kind]);
    }
    // Normal completions, recoveries, weather changes and research never become chips (UX-05 / UX-11).
    for (const kind of ['powerRestored', 'buildingRepaired', 'weatherChanged', 'researchCompleted', 'buildingCompleted', 'roomFormed'] as const) {
      expect(chipsCfg.levelByKind[kind], kind).toBeUndefined();
    }
    expect(chipsCfg.levelByKind.colonyDefeated).toBe('red');
    expect(chipsCfg.levelByKind.colonistIncapacitated).toBe('red');
  });

  it('ARCH-17 every cause has a chip icon in the icon catalog', () => {
    expect(Object.keys(CAUSE_CHIP_ICONS).sort()).toEqual([...CHIP_CAUSE_KEYS].sort());
    for (const cause of CHIP_CAUSE_KEYS) expect(ICONS[CAUSE_CHIP_ICONS[cause]], cause).toBeDefined();
  });
});

describe('WLD-117 cause chips from world.eventLog (P1a-02)', () => {
  it('C1 no chip without problem events: empty log, labor / recovery / weather / research events', () => {
    expect(ui.causeChips(W0, {}, view)).toEqual([]);
    expect(ui.causeChips(withLog([labor(1), restored(2), weather(3), research(4)]), {}, view)).toEqual([]);
  });

  it('C2 one chip per causeKey: count, highest level, latestId (non-chip events ignored)', () => {
    const log = [shed(1), shelterLow(2), restored(3), shed(4), shelterLow(5), illness(6, C2), illness(7, C3)];
    const chips = ui.causeChips(withLog(log), {}, view);
    expect(chips.map((c) => c.causeKey)).toEqual(['power', 'temp']);
    const power = chipOf(chips, 'power');
    expect(power.count).toBe(4);
    expect(power.level).toBe([levelOf('powerShed'), levelOf('shelterBatteryLow')].sort((a, b) => LEVEL_RANK[b] - LEVEL_RANK[a])[0]);
    expect(power.latestId).toBe(5);
    const temp = chipOf(chips, 'temp');
    expect(temp.count).toBe(2);
    expect(temp.level).toBe(levelOf('temperatureIllness'));
    expect(temp.latestId).toBe(7);
  });

  it('C3 grouping follows each event causeKey: a cold death is temp, starvation food, a wound injury', () => {
    const log = [died(1, C1, ['hypothermia'], 'temp'), died(2, C2, ['starvation'], 'food'), died(3, C3, ['hpDepleted'], 'injury')];
    const chips = ui.causeChips(withLog(log), {}, view);
    expect(chips.map((c) => [c.causeKey, c.count, c.targetEventId])).toEqual([
      ['injury', 1, 3],
      ['food', 1, 2],
      ['temp', 1, 1],
    ]);
  });

  it('C4 order = level desc, then latestId desc; at most maxVisible chips', () => {
    // power red @5, injury red @2, temp yellow @9, mood yellow @4, food green @10.
    const log = [incapacitated(2, C1), moodCritical(4, C2), shed(5), illness(9, C3), spoiled(10)];
    expect(levelOf('foodSpoiled')).toBe('green');
    const all = [...CHIP_CAUSE_KEYS];
    const chips = ui.causeChips(withLog(log), {}, view);
    expect(chips).toHaveLength(Math.min(chipsCfg.maxVisible, all.length));
    const expected = (['power', 'injury', 'temp', 'mood', 'food'] as const).slice(0, chipsCfg.maxVisible);
    expect(chips.map((c) => c.causeKey)).toEqual(expected);
  });

  it('C5 target = highest level, then highest id; the chip focus is the target event focus', () => {
    // batteryLow-like yellow @7 is the latest, but the red shed @5 wins; shed @3 is older.
    const log = [shed(3, 1, 1), shed(5, 20, 8), shelterLow(7)];
    const power = chipOf(ui.causeChips(withLog(log), {}, view), 'power');
    expect(power.latestId).toBe(7);
    expect(power.targetEventId).toBe(5);
    expect(power.targetKind).toBe('powerShed');
    expect(power.focus).toEqual({ at: { x: 20.5, y: 8.5 }, colonistId: null });
  });

  it('C6 swipe-hide watermark: the hidden chip returns only with a newer event, counting only newer events', () => {
    const log = [shed(3), shelterLow(7), illness(8, C1)];
    const before = ui.causeChips(withLog(log), {}, view);
    const power = chipOf(before, 'power');
    const empty: ChipDismissals = {};
    const dismissed = ui.dismissCauseChip(empty, power);
    expect(empty).toEqual({});
    expect(dismissed).toEqual({ power: 7 });
    expect(ui.causeChips(withLog(log), dismissed, view).map((c) => c.causeKey)).toEqual(['temp']);
    // A new power event (id 9 > 7) brings the chip back with only the new event.
    const back = chipOf(ui.causeChips(withLog([...log, shelterLow(9)]), dismissed, view), 'power');
    expect(back.count).toBe(1);
    expect(back.level).toBe(levelOf('shelterBatteryLow'));
    expect(back.latestId).toBe(9);
    expect(back.targetEventId).toBe(9);
    // The watermark never moves back (dismissing an older chip keeps the larger id).
    expect(ui.dismissCauseChip({ power: 12 }, power)).toEqual({ power: 12 });
    expect(ui.dismissCauseChip({ temp: 4 }, power)).toEqual({ temp: 4, power: 7 });
  });

  it('C7 pure: world, log and dismissals untouched', () => {
    const world = withLog([shed(1), illness(2, C1), died(3, C2)]);
    const dismissals: ChipDismissals = { food: 1 };
    const frozenLog = JSON.stringify(world.eventLog);
    const frozenDismissals = JSON.stringify(dismissals);
    const chips = ui.causeChips(world, dismissals, view);
    ui.dismissCauseChip(dismissals, chips[0] as CauseChipModel);
    expect(JSON.stringify(world.eventLog)).toBe(frozenLog);
    expect(JSON.stringify(dismissals)).toBe(frozenDismissals);
  });
});

describe('WLD-118 focus, tap, long press (UX-05: jump + lens only, no prescription)', () => {
  it('F1 eventFocus order: payload tile -> building anchor -> colonist position -> hatch centre', () => {
    expect(ui.eventFocus(shed(1, 7, 9), W0)).toEqual({ at: { x: 7.5, y: 9.5 }, colonistId: null });
    expect(ui.eventFocus(cropDied(2, 44, 33), W0)).toEqual({ at: { x: 44.5, y: 33.5 }, colonistId: null });
    // cookingFailed names both the stove and the cook: the stove (site) wins.
    expect(ui.eventFocus(cookFailed(3, STOVE_ID, C1), W_STOVE)).toEqual({
      at: { x: STOVE_TILE.x + 0.5, y: STOVE_TILE.y + 0.5 },
      colonistId: null,
    });
    // The stove is gone: the cook is the next step.
    expect(ui.eventFocus(cookFailed(4, 999, C1), W_STOVE)).toEqual({ at: posOf(C1), colonistId: C1 });
    expect(ui.eventFocus(died(5, C2), W0)).toEqual({ at: posOf(C2), colonistId: C2 });
    expect(ui.eventFocus(moodCritical(6, C3), W0)).toEqual({ at: posOf(C3), colonistId: C3 });
    // No position at all (shelter battery) or an unknown colonist: the hatch.
    expect(ui.eventFocus(shelterLow(7), W0)).toEqual({ at: HATCH_AT, colonistId: null });
    expect(ui.eventFocus(illness(8, 'c999'), W0)).toEqual({ at: HATCH_AT, colonistId: null });
  });

  it('F2 tap = camera jump + lensByCause + colonist selection, and nothing else (no command / prescription)', () => {
    const log = [shed(1, 4, 6), illness(2, C1), cropDied(3, 11, 12), moodCritical(4, C2), incapacitated(5, C3)];
    const world = withLog(log);
    const chips = ui.causeChips({ ...world }, {}, { ...view, causeChips: { ...chipsCfg, maxVisible: CHIP_CAUSE_KEYS.length } });
    expect(chips).toHaveLength(CHIP_CAUSE_KEYS.length);
    const expectations: ReadonlyArray<readonly [ChipCauseKey, { x: number; y: number }, ColonistId | null]> = [
      ['power', { x: 4.5, y: 6.5 }, null],
      ['temp', posOf(C1), C1],
      ['food', { x: 11.5, y: 12.5 }, null],
      ['mood', posOf(C2), C2],
      ['injury', posOf(C3), C3],
    ];
    for (const [cause, at, colonistId] of expectations) {
      const tap = ui.causeChipTap(chipOf(chips, cause), view);
      expect(Object.keys(tap).sort(), cause).toEqual(['at', 'lens', 'selectColonistId']);
      expect(tap, cause).toEqual({ at, lens: chipsCfg.lensByCause[cause], selectColonistId: colonistId });
    }
  });

  it('F3 long press tooltip = chipTip template with the cause label, the count and the target event text', () => {
    const power = chipOf(ui.causeChips(withLog([shed(1), shelterLow(2), shed(3)]), {}, view), 'power');
    const tip = ui.causeChipTip(power);
    expect(tip).toBe(
      formatTemplate(KO.alerts.texts.chipTip, { cause: KO.alerts.chips.power.label, n: 3, event: KO.events.powerShed }),
    );
    expect(tip).not.toMatch(/[{}]/);
  });
});

describe('WLD-176 defeat banner + auto pause (UX-05 / UX-06; stepWorld itself never pauses)', () => {
  const running = (speed: number): Pick<WorldState, 'paused' | 'speed'> => ({ paused: false, speed });
  const pausedAt = (speed: number): Pick<WorldState, 'paused' | 'speed'> => ({ paused: true, speed });
  const allDown = (world: WorldState): WorldState => ({
    ...world,
    lifeById: Object.fromEntries(world.colonistIds.map((id) => [id, 'incapacitated' as const])),
  });

  it('E1 emergencyTimeCommands: back to 1× (speedOptions[0]) first, then pause; nothing when already paused at 1×', () => {
    expect(ui.emergencyTimeCommands(running(SMAX), cfg.world)).toEqual([{ type: 'setSpeed', speed: S1 }, { type: 'togglePause' }]);
    expect(ui.emergencyTimeCommands(running(S1), cfg.world)).toEqual([{ type: 'togglePause' }]);
    expect(ui.emergencyTimeCommands(pausedAt(S6), cfg.world)).toEqual([{ type: 'setSpeed', speed: S1 }]);
    expect(ui.emergencyTimeCommands(pausedAt(S1), cfg.world)).toEqual([]);
  });

  it('E2 a frame without colonyDefeated (downs included): no command', () => {
    const world: WorldState = { ...W0, speed: SMAX, paused: false };
    expect(ui.defeatFrameCommands([shed(1), incapacitated(2, C1), died(3, C2)], world, cfg.world)).toEqual([]);
  });

  it('E3 a frame with colonyDefeated at 12×: 1× + pause, exactly emergencyTimeCommands(world)', () => {
    const world: WorldState = { ...allDown(W0), speed: SMAX, paused: false };
    const events = [died(16, C3), defeated(17, W0.colonistIds.length)];
    const commands = ui.defeatFrameCommands(events, world, cfg.world);
    expect(commands).toEqual(ui.emergencyTimeCommands(world, cfg.world));
    expect(commands).toEqual([{ type: 'setSpeed', speed: S1 }, { type: 'togglePause' }]);
    // Already paused at 1× (a later frame): nothing more.
    expect(ui.defeatFrameCommands(events, { ...world, speed: S1, paused: true }, cfg.world)).toEqual([]);
  });

  it('E4 banner model = derived query: shown while every colonist is incapacitated (a loaded defeated save too), else null', () => {
    expect(ui.defeatBannerModel(W0)).toBeNull();
    const oneLeft: WorldState = { ...allDown(W0), lifeById: { ...allDown(W0).lifeById, [C2]: 'active' } };
    expect(ui.defeatBannerModel(oneLeft)).toBeNull();
    expect(ui.defeatBannerModel(allDown(W0))).toEqual({
      title: KO.alerts.texts.defeatTitle,
      colonistCount: W0.colonistIds.length,
    });
    expect(KO.alerts.texts.defeatTitle).toBe('전원 행동불능 — 패배');
    // No colonists at all is not a defeat (WLD-171).
    expect(ui.defeatBannerModel({ ...W0, colonistIds: [] })).toBeNull();
  });

  it('E5 pure: events and world untouched', () => {
    const world: WorldState = { ...allDown(W0), speed: SMAX };
    const events = [defeated(50, 3)];
    const frozen = JSON.stringify([events, world.paused, world.speed, world.lifeById]);
    ui.defeatFrameCommands(events, world, cfg.world);
    ui.defeatBannerModel(world);
    expect(JSON.stringify([events, world.paused, world.speed, world.lifeById])).toBe(frozen);
  });
});
