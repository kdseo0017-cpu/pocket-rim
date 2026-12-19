/**
 * 개편 R5 world integration (docs/spec/world.md §4-22 WLD-200 ~ WLD-213; map.md MAP-120~126, power.md PWR-70~74,
 * orders.md ORD-70~74, storyteller.md STY-60~64): the combat locker hub, the power panel lever, the gear swap / return
 * routine, locker crafting, `[이설]` / tier upgrade through construction, the first-raid gate wiring and the save shape.
 *
 * Oracles come from config, the map / power / pathfinding / storyteller domain APIs and plain state reads — never from the
 * world implementation under test. Tick counts: 1 real second = 10 ticks at 1× (gearSwapTicks 20, gearReturnTicks 15,
 * leverTicks 10). Every value comes from `cfg`; nothing here pins a balance number.
 *
 * Fixed 1B interpretations these tests encode (see docs/handoff/R5-stage2.md):
 * - the gear swap of an individual draft (ORD-74) is assigned by the setColonistDrafted command itself (a gearSwap job);
 *   a deployment's gear swap follows its needsGearSwap flag (ORD-70). A colonist written as drafted directly in state
 *   (no command, no deployment) is never sent to a locker.
 * - the swap stage lasts exactly gearSwapTicks steps: the first step in stage 'swap' already counts (workDone 1) and the
 *   step whose workDone reaches gearSwapTicks completes it (same for gearReturnTicks / leverTicks in stage 'work').
 */
import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../../data/raidPresetConfig';
import { createHealthState } from '../health';
import { completeHarvest, completeHubBlueprint, placeBuildingBlueprint, placeRelocationBlueprint, toIndex } from '../map';
import type { BuildingId, BuildingKindId, BuildingStateValue, TileIndex, TilePos } from '../map/types';
import { findPathToAny } from '../pathfinding';
import { getPowerRole, readPowerSlots } from '../power';
import { createStorytellerState } from '../storyteller';
import * as worldApi from './index';
import {
  canSwapAtLocker,
  createRaidPresetWorld,
  deserializeSave,
  getCombatPowerSwitchUi,
  getFirstRaidLockerWarning,
  getHighestLockerTier,
  hasCompletedCombatLocker,
  hasCompletedPowerPanel,
  isGearReleaseImmediate,
  isLockerCraftPaused,
  readLockerCraftSlots,
  serializeWorld,
} from './index';
import { tileIndexAt } from './jobPrimitives';
import { assignOne } from './jobCandidates';
import {
  accessTilesOf,
  at,
  cfg,
  eventsOf,
  must,
  run,
  runUntil,
  step,
  W0,
  withBuildingPatch,
  withBuildings,
  withoutRaids,
  withoutWork,
  withPriorities,
  withResearch,
  withSlots,
  withStorage,
} from './testHelpers';
import { CURRENT_SCHEMA_VERSION, SAVE_FORMAT } from './types';
import type { ColonistId, LockerWorldApi, SimCommand, SimEvent, WorldState } from './types';

// ---------------------------------------------------------------------------
// Contract conformance
// ---------------------------------------------------------------------------

const LOCKER_API: LockerWorldApi = worldApi;

// ---------------------------------------------------------------------------
// Fixtures (state construction only)
// ---------------------------------------------------------------------------

const cw = cfg.combatWorld;
/** The raid preset (T1 locker inside the powered room, batteries + solar, no power panel) with no raid pending. */
const P0: WorldState = withoutRaids(createRaidPresetWorld(cfg, RAID_PRESET_CONFIG));
const [C1, C2, C3, C4] = P0.colonistIds as [ColonistId, ColonistId, ColonistId, ColonistId];
const lockerOf = (w: WorldState): BuildingId =>
  must(Object.values(w.map.buildingsById).find((b) => cw.lockerKinds.includes(b.kind))).id;
const LOCKER = lockerOf(P0);
/** W0 (no locker, no panel) off every hourly bucket. */
const B: WorldState = { ...W0, tick: 10 };

const rejected = (events: readonly SimEvent[], command: SimCommand['type']): string[] =>
  eventsOf(events, 'commandRejected')
    .filter((e) => e.payload.command === command)
    .map((e) => e.payload.reason);

const muster = (combatPowerSwitch = false): SimCommand => ({
  type: 'musterBattleFormation',
  combatPowerSwitch,
  evacuateNonCombatants: false,
});

/** The build config with every maxPerBase lifted (a relocation ignores it — MAP-123), for spot searches only. */
const BUILD_NO_CAP = {
  ...cfg.build,
  buildings: Object.fromEntries(Object.entries(cfg.build.buildings).map(([k, s]) => [k, { ...s, maxPerBase: null }])),
} as typeof cfg.build;

/** First anchor (ring search from radius `from` around the hatch) where `kind` can be placed (maxPerBase ignored). */
function spotFor(w: WorldState, kind: BuildingKindId, from: number): TilePos {
  for (let r = from; r < 30; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const pos = at(dx, dy);
        if (placeBuildingBlueprint(w.map, kind, pos, 0, cfg.map, BUILD_NO_CAP).placed !== null) return pos;
      }
    }
  }
  throw new Error(`setup: no spot for ${kind}`);
}

/** A completed power panel (outside the preset room — radius 8 and beyond). */
function withPanel(w: WorldState, from = 8): { world: WorldState; panelId: BuildingId } {
  const r = withBuildings(w, [{ kind: 'powerPanel', pos: spotFor(w, 'powerPanel', from) }]);
  return { world: r.world, panelId: must(r.ids[0]) };
}

function withLockerState(w: WorldState, patch: Record<string, BuildingStateValue>, id: BuildingId = LOCKER): WorldState {
  const b = must(w.map.buildingsById[id]);
  return withBuildingPatch(w, id, { state: { ...b.state, ...patch } });
}
const withTier = (w: WorldState, tier: number): WorldState => withLockerState(w, { tier });

function withGeared(w: WorldState, ids: readonly ColonistId[], geared = true): WorldState {
  const gearedById = { ...w.combat.gearedById };
  for (const id of ids) gearedById[id] = geared;
  return { ...w, combat: { ...w.combat, gearedById } };
}

/** Only `ids` keep their preset formation slot. */
function slotsOnly(w: WorldState, ids: readonly ColonistId[]): WorldState {
  return { ...w, battleFormation: { ...w.battleFormation, preset: w.battleFormation.preset.filter((s) => ids.includes(s.colonistId)) } };
}

function slotTile(w: WorldState, id: ColonistId): TileIndex {
  const s = must(w.battleFormation.preset.find((p) => p.colonistId === id)).tile;
  return toIndex(w.map.width, s.x, s.y);
}

const tileOfC = (w: WorldState, id: ColonistId): TileIndex => tileIndexAt(w.map.width, must(w.positionById[id]));

/**
 * WLD-154: `id`'s climb / descend wait was restarted this tick (same edge, `readyAtTick` pushed). A job that flips
 * inside one tick shows only this way — the job kind at the end of every tick looks unchanged.
 */
function edgeWaitRestarted(prev: WorldState, next: WorldState, id: ColonistId): boolean {
  const a = prev.movementById[id]?.edgeWait;
  const b = next.movementById[id]?.edgeWait;
  return a !== undefined && b !== undefined && a.from === b.from && a.to === b.to && a.readyAtTick !== b.readyAtTick;
}

/** Every power source switched off and the shelter battery exhausted → 0⚡ / 0🔋 (WLD-204). */
function blackout(w: WorldState): WorldState {
  let out = w;
  for (const b of Object.values(w.map.buildingsById)) {
    const role = getPowerRole(b.kind, cfg.power, cfg.build);
    if (role === 'battery' || role === 'solar' || role === 'fuelGenerator') out = withBuildingPatch(out, b.id, { enabled: false });
  }
  const shelterGone = cfg.power.shelterBattery.durationHours * cfg.world.ticksPerGameHour;
  return out.tick >= shelterGone ? out : { ...out, tick: shelterGone };
}

/** WLD-202 operator oracle: among `candidates`, the shortest path (tile count) to the panel access tiles; ties = order. */
function nearestOperator(w: WorldState, panelId: BuildingId, candidates: readonly ColonistId[]): ColonistId | null {
  const access = accessTilesOf(w, panelId);
  let best: { id: ColonistId; len: number } | null = null;
  for (const id of candidates) {
    const from = tileOfC(w, id);
    const len = access.includes(from) ? 0 : findPathToAny(w.nav, from, access).length;
    if (!access.includes(from) && len === 0) continue;
    if (best === null || len < best.len) best = { id, len };
  }
  return best?.id ?? null;
}

function withCombatMode(w: WorldState, on: boolean): WorldState {
  return { ...w, combat: { ...w.combat, combatPowerMode: on } };
}

const slotsOf = (w: WorldState, id: BuildingId = LOCKER) => readLockerCraftSlots(must(w.map.buildingsById[id]));
const buildingOfKind = (w: WorldState, kind: BuildingKindId) =>
  must(Object.values(w.map.buildingsById).find((b) => b.kind === kind));
const powered = (w: WorldState, id: BuildingId) => readPowerSlots(must(w.map.buildingsById[id]), cfg.power);
/** Runs to the end of the next integrating power step (WLD-165: every ticksPerStep ticks). */
const throughPowerStep = (w: WorldState): WorldState => run(w, cfg.world.realtime.ticksPerStep).world;

// ---------------------------------------------------------------------------

describe('개편 R5 config spec — combat world (the only place these values are pinned)', () => {
  it('WLD-202 / 205 / 207 / 206 [F] / [T] values', () => {
    expect(cw.gearSwapTicks).toBe(20);
    expect(cw.gearReturnTicks).toBe(15);
    expect(cw.leverTicks).toBe(10);
    expect(cw.powerPanelKinds).toEqual(['powerPanel']);
    expect(cw.lockerKinds).toEqual(['combatLocker']);
    expect(cw.armorLockerTier).toEqual({ workwear: 1, lightArmor: 2, lightHelmet: 2 });
    expect(cw.lockerCraft).toEqual({
      maxCount: 99,
      recipes: {
        parts: { input: { steel: 3 }, output: { kind: 'item', item: 'parts', amount: 1 }, workTicks: 300, research: 'componentCrafting' },
        empAmmo: { input: { steel: 2, parts: 1 }, output: { kind: 'ammo', ammo: 'emp', amount: 10 }, workTicks: 300, research: null },
        firstAidKit: {
          input: { textile: 3 },
          output: { kind: 'item', item: 'firstAidKit', amount: 1 },
          workTicks: 300,
          research: 'medicineRefining',
        },
      },
    });
  });

  it('LockerWorldApi conformance (implemented in ./lockerWorld.ts)', () => {
    for (const name of Object.keys({
      hasCompletedCombatLocker: 0,
      hasCompletedPowerPanel: 0,
      getHighestLockerTier: 0,
      readLockerCraftSlots: 0,
      canSwapAtLocker: 0,
      isGearReleaseImmediate: 0,
      isLockerCraftPaused: 0,
      getCombatPowerSwitchUi: 0,
      getFirstRaidLockerWarning: 0,
    }) as (keyof LockerWorldApi)[]) {
      expect(typeof LOCKER_API[name], name).toBe('function');
    }
  });
});

describe('LockerWorldApi queries (pure)', () => {
  it('WLD-200 / 208 hasCompletedCombatLocker / hasCompletedPowerPanel: completed buildings only (blueprints never count)', () => {
    expect(hasCompletedCombatLocker(B, cfg)).toBe(false);
    expect(hasCompletedCombatLocker(P0, cfg)).toBe(true);
    expect(hasCompletedPowerPanel(P0, cfg)).toBe(false);
    expect(hasCompletedPowerPanel(withPanel(P0).world, cfg)).toBe(true);
    const bp = placeBuildingBlueprint(B.map, 'combatLocker', spotFor(B, 'combatLocker', 3), 0, cfg.map, cfg.build);
    expect(hasCompletedCombatLocker({ ...B, map: bp.map }, cfg)).toBe(false);
  });

  it('WLD-202 / 207 getHighestLockerTier: 0 without a locker, else the locker tier', () => {
    expect(getHighestLockerTier(B, cfg)).toBe(0);
    expect(getHighestLockerTier(P0, cfg)).toBe(1);
    expect(getHighestLockerTier(withTier(P0, 2), cfg)).toBe(2);
  });

  it('WLD-206 readLockerCraftSlots reads the six state keys; wrong values read null / 0', () => {
    expect(slotsOf(P0)).toEqual([
      { recipe: null, count: 0, workDone: 0 },
      { recipe: null, count: 0, workDone: 0 },
    ]);
    const w = withLockerState(P0, { craft0Recipe: 'empAmmo', craft0Count: 4, craft0WorkDone: 12.5, craft1Recipe: 'dragon', craft1Count: -2, craft1WorkDone: 'x' });
    expect(slotsOf(w)).toEqual([
      { recipe: 'empAmmo', count: 4, workDone: 12.5 },
      { recipe: null, count: 0, workDone: 0 },
    ]);
  });

  it('WLD-203 canSwapAtLocker: tier 1 without a pending lever → true; pending target true → false', () => {
    expect(canSwapAtLocker(P0, cfg, LOCKER)).toBe(true);
    const pending: WorldState = { ...P0, combat: { ...P0.combat, powerLever: { target: true, source: 'muster', operatorId: null } } };
    expect(canSwapAtLocker(pending, cfg, LOCKER)).toBe(false);
    const pendingOff: WorldState = { ...P0, combat: { ...P0.combat, powerLever: { target: false, source: 'dismiss', operatorId: null } } };
    expect(canSwapAtLocker(pendingOff, cfg, LOCKER)).toBe(true);
    expect(canSwapAtLocker(P0, cfg, 999)).toBe(false);
  });

  it('WLD-203 / 204 canSwapAtLocker at tier 2: needs combatPowerMode AND the locker powered (PWR-74)', () => {
    const t2 = withTier(P0, 2);
    expect(canSwapAtLocker(withSlots(t2, LOCKER, { powered: true }), cfg, LOCKER)).toBe(false);
    expect(canSwapAtLocker(withCombatMode(withSlots(t2, LOCKER, { powered: false }), true), cfg, LOCKER)).toBe(false);
    expect(canSwapAtLocker(withCombatMode(withSlots(t2, LOCKER, { powered: true }), true), cfg, LOCKER)).toBe(true);
  });

  it('WLD-205 isGearReleaseImmediate: incapacitated ∨ convalesce ∨ bleeding ∨ severe injury', () => {
    expect(isGearReleaseImmediate(P0, cfg, C1)).toBe(false);
    const down: WorldState = {
      ...P0,
      healthById: { ...P0.healthById, [C1]: { ...createHealthState(cfg.health), hp: 0 } },
      lifeById: { ...P0.lifeById, [C1]: 'incapacitated' },
    };
    expect(isGearReleaseImmediate(down, cfg, C1)).toBe(true);
    const resting: WorldState = { ...P0, activityPolicyById: { ...P0.activityPolicyById, [C1]: 'convalesce' } };
    expect(isGearReleaseImmediate(resting, cfg, C1)).toBe(true);
    const bleeding: WorldState = {
      ...P0,
      healthById: { ...P0.healthById, [C1]: { ...must(P0.healthById[C1]), bleedRatePerHour: 1 } },
    };
    expect(isGearReleaseImmediate(bleeding, cfg, C1)).toBe(true);
    const leg: WorldState = {
      ...P0,
      healthById: { ...P0.healthById, [C1]: { ...must(P0.healthById[C1]), severeInjury: 'leg' } },
    };
    expect(isGearReleaseImmediate(leg, cfg, C1)).toBe(true);
  });

  it('WLD-206 isLockerCraftPaused = battleFormation.active ∨ combatPowerMode', () => {
    expect(isLockerCraftPaused(P0)).toBe(false);
    expect(isLockerCraftPaused(withCombatMode(P0, true))).toBe(true);
    expect(isLockerCraftPaused({ ...P0, battleFormation: { ...P0.battleFormation, active: true } })).toBe(true);
  });

  it('ORD-72 getCombatPowerSwitchUi: hidden without a panel; locked at tier >= 2; else optional', () => {
    expect(getCombatPowerSwitchUi(P0, cfg)).toBe('hidden');
    expect(getCombatPowerSwitchUi(withTier(P0, 2), cfg)).toBe('hidden');
    const { world } = withPanel(P0);
    expect(getCombatPowerSwitchUi(world, cfg)).toBe('optional');
    expect(getCombatPowerSwitchUi(withTier(world, 2), cfg)).toBe('locked');
  });

  it('WLD-208 getFirstRaidLockerWarning = STY-63 on the calendar day of the tick', () => {
    const { ticksPerGameHour: tph, hoursPerGameDay, startHour } = cfg.world;
    const dayStart = (day: number): number => ((day - 1) * hoursPerGameDay - startHour) * tph;
    const fresh: WorldState = { ...B, storyteller: createStorytellerState() };
    const warn = cfg.storyteller.lockerGate.warnFromDay;
    expect(getFirstRaidLockerWarning({ ...fresh, tick: dayStart(warn) }, cfg)).toBe(true);
    expect(getFirstRaidLockerWarning({ ...fresh, tick: dayStart(warn) - 1 }, cfg)).toBe(false);
    const withLocker = withBuildings(fresh, [{ kind: 'combatLocker', pos: spotFor(fresh, 'combatLocker', 3) }]).world;
    expect(getFirstRaidLockerWarning({ ...withLocker, tick: dayStart(warn) }, cfg)).toBe(false);
    const launched: WorldState = { ...fresh, tick: dayStart(warn), storyteller: { ...fresh.storyteller, raidsLaunched: 1 } };
    expect(getFirstRaidLockerWarning(launched, cfg)).toBe(false);
  });
});

describe('WLD-200 commands', () => {
  it('WLD-200 musterBattleFormation without a completed locker → noCombatLocker, nothing changes (even while active)', () => {
    const r = step(B, [muster()]);
    expect(rejected(r.events, 'musterBattleFormation')).toEqual(['noCombatLocker']);
    expect(r.world.battleFormation).toEqual(B.battleFormation);
    expect(r.world.shelter).toEqual(B.shelter);
    const active: WorldState = { ...B, battleFormation: { ...B.battleFormation, active: true } };
    expect(rejected(step(active, [muster()]).events, 'musterBattleFormation')).toEqual(['noCombatLocker']);
    expect(rejected(step(P0, [muster()]).events, 'musterBattleFormation')).toEqual([]);
  });

  it('WLD-200 setColonistDrafted true without a locker → noCombatLocker (after unknownColonist / colonistUnavailable); false is allowed', () => {
    const r = step(B, [
      { type: 'setColonistDrafted', colonistId: 'nobody', drafted: true },
      { type: 'setColonistDrafted', colonistId: must(B.colonistIds[0]), drafted: true },
    ]);
    expect(rejected(r.events, 'setColonistDrafted')).toEqual(['unknownColonist', 'noCombatLocker']);
    expect(r.world.battleFormation.drafted).toEqual([]);
    const id = must(B.colonistIds[0]);
    const drafted: WorldState = { ...B, battleFormation: { ...B.battleFormation, drafted: [id] } };
    const off = step(drafted, [{ type: 'setColonistDrafted', colonistId: id, drafted: false }]);
    expect(rejected(off.events, 'setColonistDrafted')).toEqual([]);
    expect(off.world.battleFormation.drafted).toEqual([]);
  });

  it('WLD-200 / 202 toggleCombatPower: noPowerPanel without a panel; a manual lever request otherwise; same as the mode = no-op', () => {
    expect(rejected(step(P0, [{ type: 'toggleCombatPower', on: true }]).events, 'toggleCombatPower')).toEqual(['noPowerPanel']);
    const { world } = withPanel(P0);
    const r = step(world, [{ type: 'toggleCombatPower', on: true }]);
    expect(rejected(r.events, 'toggleCombatPower')).toEqual([]);
    expect(r.world.combat.powerLever).toMatchObject({ target: true, source: 'manual' });
    const same = step(world, [{ type: 'toggleCombatPower', on: false }]);
    expect(rejected(same.events, 'toggleCombatPower')).toEqual([]);
    expect(same.world.combat.powerLever).toBeNull();
  });

  it('WLD-202 a request whose target equals combatPowerMode clears the pending request', () => {
    const { world } = withPanel(P0);
    const pending: WorldState = { ...world, combat: { ...world.combat, powerLever: { target: true, source: 'manual', operatorId: null } } };
    const r = step(pending, [{ type: 'toggleCombatPower', on: false }]);
    expect(r.world.combat.powerLever).toBeNull();
    expect(r.world.combat.combatPowerMode).toBe(false);
  });

  it('WLD-200 placeRelocation: unknownBuilding → the MAP-123 reason; accepted → a relocation blueprint', () => {
    const r = step(P0, [
      { type: 'placeRelocation', buildingId: 999, x: 0, y: 0, rotation: 0 },
      { type: 'placeRelocation', buildingId: buildingOfKind(P0, 'bed').id, x: 0, y: 0, rotation: 0 },
    ]);
    expect(rejected(r.events, 'placeRelocation')).toEqual(['unknownBuilding', 'notRelocatable']);
    const pos = spotFor(P0, 'combatLocker', 8);
    const ok = step(P0, [{ type: 'placeRelocation', buildingId: LOCKER, x: pos.x, y: pos.y, rotation: 0 }]);
    expect(rejected(ok.events, 'placeRelocation')).toEqual([]);
    const key = `building:${toIndex(P0.map.width, pos.x, pos.y)}`;
    expect(ok.world.map.blueprints[key]).toMatchObject({ kind: 'combatLocker', relocateFromBuildingId: LOCKER, workDone: 0 });
    expect(ok.world.map.buildingsById[LOCKER]).toEqual(P0.map.buildingsById[LOCKER]);
  });

  it('WLD-200 upgradeHub: unknownBuilding → MAP-125 reasons (powerPanelCompleted = a completed panel exists)', () => {
    const r = step(P0, [
      { type: 'upgradeHub', buildingId: 999 },
      { type: 'upgradeHub', buildingId: LOCKER },
    ]);
    expect(rejected(r.events, 'upgradeHub')).toEqual(['unknownBuilding', 'requiresPowerPanel']);
    const { world } = withPanel(P0);
    const ok = step(world, [{ type: 'upgradeHub', buildingId: LOCKER }]);
    expect(rejected(ok.events, 'upgradeHub')).toEqual([]);
    const locker = must(world.map.buildingsById[LOCKER]);
    expect(ok.world.map.blueprints[`building:${locker.anchorTile}`]).toMatchObject({ upgradeBuildingId: LOCKER, upgradeTier: 2 });
  });

  it('WLD-200 / 206 setLockerCraft rejection order: unknownBuilding → notApplicable → invalidSlot → invalidRecipe → invalidCount → researchLocked', () => {
    const bed = buildingOfKind(P0, 'bed').id;
    const noMedicine = withResearch(P0, { completed: P0.research.completed.filter((n) => n !== cw.lockerCraft.recipes.firstAidKit.research) });
    const r = step(noMedicine, [
      { type: 'setLockerCraft', buildingId: 999, slot: 0, recipe: 'empAmmo', count: 1 },
      { type: 'setLockerCraft', buildingId: bed, slot: 0, recipe: 'empAmmo', count: 1 },
      { type: 'setLockerCraft', buildingId: LOCKER, slot: 2, recipe: 'empAmmo', count: 1 },
      { type: 'setLockerCraft', buildingId: LOCKER, slot: 0.5, recipe: 'empAmmo', count: 1 },
      { type: 'setLockerCraft', buildingId: LOCKER, slot: 0, recipe: 'dragon' as never, count: 1 },
      { type: 'setLockerCraft', buildingId: LOCKER, slot: 0, recipe: 'empAmmo', count: -1 },
      { type: 'setLockerCraft', buildingId: LOCKER, slot: 0, recipe: 'empAmmo', count: 1.5 },
      { type: 'setLockerCraft', buildingId: LOCKER, slot: 0, recipe: 'empAmmo', count: cw.lockerCraft.maxCount + 1 },
      { type: 'setLockerCraft', buildingId: LOCKER, slot: 0, recipe: 'firstAidKit', count: 1 },
    ]);
    expect(rejected(r.events, 'setLockerCraft')).toEqual([
      'unknownBuilding',
      'notApplicable',
      'invalidSlot',
      'invalidSlot',
      'invalidRecipe',
      'invalidCount',
      'invalidCount',
      'invalidCount',
      'researchLocked',
    ]);
    expect(slotsOf(r.world)).toEqual(slotsOf(P0));
  });

  it('WLD-206 setLockerCraft stores recipe + count; null recipe or count 0 empties (no research check when emptying)', () => {
    const a = step(P0, [{ type: 'setLockerCraft', buildingId: LOCKER, slot: 1, recipe: 'empAmmo', count: 3 }]);
    expect(rejected(a.events, 'setLockerCraft')).toEqual([]);
    expect(slotsOf(a.world)[1]).toEqual({ recipe: 'empAmmo', count: 3, workDone: 0 });
    expect(slotsOf(a.world)[0]).toEqual({ recipe: null, count: 0, workDone: 0 });
    const noMedicine = withResearch(a.world, { completed: [] });
    const emptied = step(noMedicine, [
      { type: 'setLockerCraft', buildingId: LOCKER, slot: 1, recipe: 'firstAidKit', count: 0 },
    ]);
    expect(rejected(emptied.events, 'setLockerCraft')).toEqual([]);
    expect(slotsOf(emptied.world)[1]).toEqual({ recipe: null, count: 0, workDone: 0 });
    const nulled = step(a.world, [{ type: 'setLockerCraft', buildingId: LOCKER, slot: 1, recipe: null, count: 5 }]);
    expect(slotsOf(nulled.world)[1]).toEqual({ recipe: null, count: 0, workDone: 0 });
  });

  it('WLD-207 setCombatOutfit: researchLocked first, then lockerTierLocked when armorLockerTier > max(1, locker tier)', () => {
    const armor = { weapon: 'pistol', armor: ['lightArmor'] } as const;
    const noArmorResearch = withResearch(P0, { completed: [] });
    expect(rejected(step(noArmorResearch, [{ type: 'setCombatOutfit', colonistId: C1, outfit: armor }]).events, 'setCombatOutfit')).toEqual([
      'researchLocked',
    ]);
    // the preset has the armour research: a T1 locker refuses tier-2 armour
    expect(rejected(step(P0, [{ type: 'setCombatOutfit', colonistId: C1, outfit: armor }]).events, 'setCombatOutfit')).toEqual([
      'lockerTierLocked',
    ]);
    const t2 = step(withTier(P0, 2), [{ type: 'setCombatOutfit', colonistId: C1, outfit: armor }]);
    expect(rejected(t2.events, 'setCombatOutfit')).toEqual([]);
    expect(must(t2.world.combat.colonistById[C1]).combatOutfit).toEqual(armor);
    // no locker at all: max(1, 0) = 1
    const bare = withResearch(B, { completed: P0.research.completed });
    expect(rejected(step(bare, [{ type: 'setCombatOutfit', colonistId: must(B.colonistIds[0]), outfit: armor }]).events, 'setCombatOutfit')).toEqual([
      'lockerTierLocked',
    ]);
    const workwear = { weapon: 'pistol', armor: ['workwear'] } as const;
    expect(rejected(step(bare, [{ type: 'setCombatOutfit', colonistId: must(B.colonistIds[0]), outfit: workwear }]).events, 'setCombatOutfit')).toEqual([]);
  });
});

describe('WLD-202 power panel lever', () => {
  it('WLD-202 muster with the switch at tier 1 + a panel → lever request (target true, source muster); no switch → none', () => {
    const { world } = withPanel(slotsOnly(P0, [C1]));
    const on = step(world, [muster(true)]);
    expect(on.world.combat.powerLever).toMatchObject({ target: true, source: 'muster' });
    const off = step(world, [muster(false)]);
    expect(off.world.combat.powerLever).toBeNull();
  });

  it('WLD-202 a tier-2 locker forces the switch (effective = flag ∨ tier >= 2); no panel → no request and the muster still runs', () => {
    const { world } = withPanel(slotsOnly(withTier(P0, 2), [C1]));
    expect(step(world, [muster(false)]).world.combat.powerLever).toMatchObject({ target: true, source: 'muster' });
    const noPanel = step(slotsOnly(P0, [C1]), [muster(true)]);
    expect(noPanel.world.combat.powerLever).toBeNull();
    expect(noPanel.world.battleFormation.active).toBe(true);
  });

  it('WLD-202 combatPowerMode already on → the muster requests nothing', () => {
    const { world } = withPanel(slotsOnly(P0, [C1]));
    expect(step(withCombatMode(world, true), [muster(true)]).world.combat.powerLever).toBeNull();
  });

  it('WLD-202 muster operator: the non-combatant with the shortest path to the panel access tiles gets an operateLever job', () => {
    const { world, panelId } = withPanel(slotsOnly(P0, [C1]));
    const expected = must(nearestOperator(world, panelId, [C2, C3, C4]));
    const r = step(world, [muster(true)]);
    expect(r.world.combat.powerLever?.operatorId).toBe(expected);
    expect(r.world.jobById[expected]).toMatchObject({ kind: 'operateLever', panelId, reservedKey: `lever:${panelId}` });
  });

  it('WLD-202 everyone deployed → the drafted colonist with the shortest path operates the lever', () => {
    const { world, panelId } = withPanel(P0);
    const expected = must(nearestOperator(world, panelId, world.colonistIds));
    const r = step(world, [muster(true)]);
    expect(r.world.combat.powerLever?.operatorId).toBe(expected);
  });

  it('개편 R8 (review finding): care dispatch does not take the lever operator — the switch completes and the patient is tended', () => {
    const { world } = withPanel(slotsOnly(P0, [C4]));
    const mustered = step(world, [muster(true)]).world;
    const op = must(mustered.combat.powerLever?.operatorId);
    expect(mustered.jobById[op]?.kind).toBe('operateLever');
    // a non-combatant drops bleeding while the operator heads for the panel; the operator is the only regular doctor
    const patient = must([C1, C2, C3].find((id) => id !== op));
    const prios = Object.fromEntries(
      mustered.colonistIds.map((id) => [id, { ...must(mustered.workPrioritiesById[id]), doctor: id === op ? 1 : 0 }]),
    ) as WorldState['workPrioritiesById'];
    const setup: WorldState = {
      ...mustered,
      workPrioritiesById: prios,
      lifeById: { ...mustered.lifeById, [patient]: 'incapacitated' },
      jobById: { ...mustered.jobById, [patient]: null },
      healthById: { ...mustered.healthById, [patient]: { ...must(mustered.healthById[patient]), bleedRatePerHour: 1 } },
    };
    // before the fix: dispatchCare took the operator (tend), the next tick the lever re-picked the same operator (WLD-202)
    // and so on every tick — neither the switch nor the tend ever finished
    const switched = runUntil(setup, (_w, events) => events.some((e) => e.kind === 'combatPowerSwitched'), 3000);
    expect(switched.world.combat.combatPowerMode).toBe(true);
    // the operator kept the lever job to the end (someone else may tend meanwhile — selectCaregiver fallback)
    expect(eventsOf(switched.events, 'combatPowerSwitched').length).toBe(1);
    runUntil(switched.world, (w) => must(w.healthById[patient]).bleedRatePerHour === 0, 3000);
  });

  it('WLD-202 completion: combatPowerMode = target, powerLever null, combatPowerSwitched { on } after leverTicks at the panel', () => {
    const { world } = withPanel(slotsOnly(P0, [C1]));
    const r = runUntil(world, (_w, events) => events.some((e) => e.kind === 'combatPowerSwitched'), 3000, [muster(true)]);
    const ev = must(eventsOf(r.events, 'combatPowerSwitched')[0]);
    expect(ev.payload.on).toBe(true);
    expect(r.world.combat.combatPowerMode).toBe(true);
    expect(r.world.combat.powerLever).toBeNull();
  });

  it('WLD-202 the lever stay lasts exactly leverTicks steps in stage work', () => {
    const { world } = withPanel(slotsOnly(P0, [C1]));
    let w = step(world, [muster(true)]).world;
    const op = must(w.combat.powerLever?.operatorId ?? null);
    let firstWork: number | null = null;
    for (let i = 0; i < 3000 && !w.combat.combatPowerMode; i++) {
      const r = step(w);
      w = r.world;
      const job = w.jobById[op];
      if (firstWork === null && job?.kind === 'operateLever' && job.stage === 'work') {
        expect(job.workDone).toBe(1);
        firstWork = w.tick;
      }
    }
    expect(w.combat.combatPowerMode).toBe(true);
    expect(w.tick - must(firstWork)).toBe(cw.leverTicks - 1);
  });

  it('PWR-73 the switch tick re-dispatches at once: priority-4 consumers are stopped in the same step', () => {
    const { world } = withPanel(slotsOnly(P0, [C1]));
    const warm = throughPowerStep(world);
    const stove = buildingOfKind(warm, 'electricStove').id;
    expect(powered(warm, stove).powered).toBe(true);
    const r = runUntil(warm, (_w, events) => events.some((e) => e.kind === 'combatPowerSwitched'), 3000, [muster(true)]);
    expect(powered(r.world, stove)).toMatchObject({ powered: false, shed: false });
  });

  it('WLD-202 / ORD-73 dismiss with combatPowerMode on → lever target false (dismiss); the panel is restored automatically', () => {
    const { world } = withPanel(slotsOnly(P0, [C1]));
    const switched = runUntil(world, (w) => w.combat.combatPowerMode, 3000, [muster(true)]).world;
    const d = step(switched, [{ type: 'dismissBattleFormation' }]);
    expect(d.world.combat.powerLever).toMatchObject({ target: false, source: 'dismiss' });
    const restored = runUntil(d.world, (w) => !w.combat.combatPowerMode, 3000).world;
    expect(restored.combat.powerLever).toBeNull();
  });

  it('WLD-202 dismiss while a target-true request is still pending → it becomes target false (dismiss)', () => {
    const { world } = withPanel(slotsOnly(P0, [C1]));
    const m = step(world, [muster(true)]).world;
    expect(m.combat.powerLever?.target).toBe(true);
    const d = step(m, [{ type: 'dismissBattleFormation' }]);
    // target false equals the current mode (false) → the request is cleared (WLD-202 first rule)
    expect(d.world.combat.powerLever).toBeNull();
    expect(d.world.combat.combatPowerMode).toBe(false);
  });

  it('WLD-202 / ORD-74 an individual draft at tier 2 requests the lever; an individual undraft never does', () => {
    const { world } = withPanel(withTier(P0, 2));
    const r = step(world, [{ type: 'setColonistDrafted', colonistId: C1, drafted: true }]);
    expect(r.world.combat.powerLever).toMatchObject({ target: true, source: 'muster' });
    const on = withGeared(withCombatMode({ ...world, battleFormation: { ...world.battleFormation, drafted: [C1] } }, true), [C1]);
    const undraft = step(on, [{ type: 'setColonistDrafted', colonistId: C1, drafted: false }]);
    expect(undraft.world.combat.powerLever).toBeNull();
    expect(undraft.world.combat.combatPowerMode).toBe(true);
  });
});

describe('WLD-203 / 204 gear swap', () => {
  it('WLD-203 T1 without a lever: the swap lasts gearSwapTicks steps; weapon / armour = combatOutfit; geared; then the slot', () => {
    let w = step(slotsOnly(P0, [C1]), [muster(false)]).world;
    expect(w.battleFormation.deployment).toEqual([expect.objectContaining({ colonistId: C1, needsGearSwap: true })]);
    let firstSwap: number | null = null;
    for (let i = 0; i < 3000 && w.combat.gearedById[C1] !== true; i++) {
      w = step(w).world;
      const job = w.jobById[C1];
      if (firstSwap === null && job?.kind === 'gearSwap' && job.stage === 'swap') {
        expect(job.workDone).toBe(1);
        firstSwap = w.tick;
      }
    }
    expect(w.combat.gearedById[C1]).toBe(true);
    expect(w.tick - must(firstSwap)).toBe(cw.gearSwapTicks - 1);
    const cs = must(w.combat.colonistById[C1]);
    const outfit = must(cs.combatOutfit);
    expect(cs.weapon).toBe(outfit.weapon);
    expect(cs.armor).toEqual([...outfit.armor]);
    expect(w.battleFormation.deployment[0]?.needsGearSwap).toBe(false);
    const there = runUntil(w, (x) => tileOfC(x, C1) === slotTile(x, C1), 3000).world;
    expect(there.combat.gearedById[C1]).toBe(true);
  });

  it('WLD-203 without a combat outfit the swap puts on colonistLoadout', () => {
    const noOutfit: WorldState = {
      ...P0,
      combat: { ...P0.combat, colonistById: { ...P0.combat.colonistById, [C1]: { ...must(P0.combat.colonistById[C1]), combatOutfit: null, weapon: 'smg' as never } } },
    };
    const w = runUntil(step(slotsOnly(noOutfit, [C1]), [muster(false)]).world, (x) => x.combat.gearedById[C1] === true, 3000).world;
    const cs = must(w.combat.colonistById[C1]);
    expect(cs.weapon).toBe(cw.colonistLoadout.weapon);
    expect(cs.armor).toEqual([...cw.colonistLoadout.armor]);
  });

  it('WLD-203 lever pending: early arrivals wait at the locker, then all start the swap on the same tick', () => {
    // far panel so the lever is slower than the walk to the locker
    const { world } = withPanel(slotsOnly(P0, [C1, C2]), 12);
    let w = step(world, [muster(true)]).world;
    const firstSwap: Partial<Record<ColonistId, number>> = {};
    let sawWait = false;
    let switchTick: number | null = null;
    for (let i = 0; i < 4000 && (firstSwap[C1] === undefined || firstSwap[C2] === undefined); i++) {
      const r = step(w);
      w = r.world;
      if (r.events.some((e) => e.kind === 'combatPowerSwitched')) switchTick = w.tick;
      for (const id of [C1, C2]) {
        const job = w.jobById[id];
        if (job?.kind === 'gearSwap' && job.stage === 'wait') sawWait = true;
        if (job?.kind === 'gearSwap' && job.stage === 'swap' && firstSwap[id] === undefined) firstSwap[id] = w.tick;
      }
    }
    expect(sawWait).toBe(true);
    expect(firstSwap[C1]).toBe(firstSwap[C2]);
    expect(must(firstSwap[C1])).toBeGreaterThan(must(switchTick));
  });

  it('WLD-203 lever pending: waiters before and after the operator in colonistIds start the swap on the same tick', () => {
    const base = withPanel(slotsOnly(P0, [C1, C3]), 12);
    const operator = must(nearestOperator(base.world, base.panelId, [C2, C4]));
    const other = operator === C2 ? C4 : C2;
    const world: WorldState = { ...base.world, colonistIds: [C1, operator, C3, other] };
    let w = step(world, [muster(true)]).world;
    expect(w.combat.powerLever?.operatorId).toBe(operator);
    const firstSwap: Partial<Record<ColonistId, number>> = {};
    let switchTick: number | null = null;
    for (let i = 0; i < 4000 && (firstSwap[C1] === undefined || firstSwap[C3] === undefined); i++) {
      const r = step(w);
      w = r.world;
      if (r.events.some((e) => e.kind === 'combatPowerSwitched')) switchTick = w.tick;
      for (const id of [C1, C3]) {
        const job = w.jobById[id];
        if (job?.kind === 'gearSwap' && job.stage === 'swap' && firstSwap[id] === undefined) firstSwap[id] = w.tick;
      }
    }
    expect(firstSwap[C1]).toBe(firstSwap[C3]);
    expect(must(firstSwap[C1])).toBeGreaterThan(must(switchTick));
  });

  it('WLD-204 T2 in a blackout (0⚡ / 0🔋): canSwapAtLocker stays false and nobody is geared (no sortie)', () => {
    const dark = withCombatMode(blackout(withTier(slotsOnly(P0, [C1]), 2)), true);
    const w = run(dark, 600, [muster(false)]).world;
    expect(canSwapAtLocker(w, cfg, LOCKER)).toBe(false);
    expect(w.combat.gearedById[C1]).toBe(false);
    expect(w.jobById[C1]).toMatchObject({ kind: 'gearSwap' });
    expect(tileOfC(w, C1)).not.toBe(slotTile(w, C1));
  });

  it('WLD-203 / ORD-74 an individual draft of a non-geared colonist gets a gearSwap job in the command step, then stands at the locker', () => {
    const r = step(P0, [{ type: 'setColonistDrafted', colonistId: C1, drafted: true }]);
    expect(r.world.jobById[C1]).toMatchObject({ kind: 'gearSwap', lockerId: LOCKER });
    const w = runUntil(r.world, (x) => x.combat.gearedById[C1] === true, 3000).world;
    const settled = run(w, 30).world;
    expect(settled.jobById[C1] ?? null).toBeNull();
    expect(accessTilesOf(settled, LOCKER)).toContain(tileOfC(settled, C1));
  });

  it('WLD-203 a colonist written as drafted directly (no command, no deployment) is never sent to a locker', () => {
    const w = run({ ...P0, battleFormation: { ...P0.battleFormation, drafted: [C1] } }, 50).world;
    expect(w.jobById[C1]?.kind).not.toBe('gearSwap');
  });

  it('DAG ③-3 / WLD-204 invariant: during a full T1 muster no deployed colonist stands on its slot before it is geared', () => {
    let w = step(P0, [muster(false)]).world;
    const deployed = w.battleFormation.deployment.map((d) => d.colonistId);
    expect(deployed.length).toBe(P0.colonistIds.length);
    for (let i = 0; i < 4000; i++) {
      w = step(w).world;
      for (const id of deployed) {
        if (tileOfC(w, id) === slotTile(w, id)) expect(w.combat.gearedById[id], `${id} tick ${w.tick}`).toBe(true);
      }
      if (deployed.every((id) => tileOfC(w, id) === slotTile(w, id))) break;
    }
    expect(deployed.every((id) => w.combat.gearedById[id] === true)).toBe(true);
  });
});

describe('WLD-205 physical return (DAG ③-5)', () => {
  /** Mustered, geared and standing at the slot (C1 only). */
  const formed = (): WorldState =>
    runUntil(step(slotsOnly(P0, [C1]), [muster(false)]).world, (w) => w.combat.gearedById[C1] === true && tileOfC(w, C1) === slotTile(w, C1), 4000).world;

  it('WLD-205 dismiss: a healthy geared colonist walks back (gearReturn, travel character work), stays gearReturnTicks, puts on colonistLoadout', () => {
    let w = step(formed(), [{ type: 'dismissBattleFormation' }]).world;
    expect(w.jobById[C1]).toMatchObject({ kind: 'gearReturn', lockerId: LOCKER });
    let firstWork: number | null = null;
    for (let i = 0; i < 4000 && w.combat.gearedById[C1] === true; i++) {
      w = step(w).world;
      const job = w.jobById[C1];
      if (firstWork === null && job?.kind === 'gearReturn' && job.stage === 'work') {
        expect(job.workDone).toBe(1);
        firstWork = w.tick;
      }
    }
    expect(w.combat.gearedById[C1]).toBe(false);
    expect(w.tick - must(firstWork)).toBe(cw.gearReturnTicks - 1);
    const cs = must(w.combat.colonistById[C1]);
    expect(cs.weapon).toBe(cw.colonistLoadout.weapon);
    expect(cs.armor).toEqual([...cw.colonistLoadout.armor]);
  });

  it('개편 R8 (batch-sim finding): dismissed hungry on the rampart, the colonist climbs down and eats first, then returns the gear — no job flip', () => {
    // C1 stands on its rampart slot (a descend edge to the hatch); hunger at 0 makes the AI-25 meal layer fire at once.
    const hungry = (w: WorldState): WorldState => ({
      ...w,
      needsById: { ...w.needsById, [C1]: { ...must(w.needsById[C1]), hunger: 0 } },
    });
    let w = step(hungry(formed()), [{ type: 'dismissBattleFormation' }]).world;
    let ate = false;
    let restarts = 0;
    for (let i = 0; i < 3000 && (w.combat.gearedById[C1] === true || !ate); i++) {
      const next = step(w).world;
      if (edgeWaitRestarted(w, next, C1)) restarts += 1;
      w = next;
      if (must(w.needsById[C1]).hunger > 0) ate = true;
    }
    expect(ate).toBe(true);
    expect(w.combat.gearedById[C1]).toBe(false);
    // before the fix the job flipped eat → gearReturn → eat inside every tick, so the descend wait restarted every tick
    expect(restarts).toBeLessThanOrEqual(1);
  });

  it('개편 R8 (late-base finding): dismissed on the rampart while a downed colonist bleeds, the doctor climbs down and tends first, then returns the gear — no job flip', () => {
    // C1 (the only regular doctor) stands on its rampart slot (a descend edge to the hatch); C2 lies downed and bleeding,
    // so WLD-173 ① (Stabilize Here) dispatches C1 the moment the dismiss frees it.
    const f = formed();
    const doctor = (id: ColonistId, level: 0 | 1) => ({ ...must(f.workPrioritiesById[id]), doctor: level });
    const setup: WorldState = {
      ...f,
      workPrioritiesById: { ...f.workPrioritiesById, [C1]: doctor(C1, 1), [C2]: doctor(C2, 0), [C3]: doctor(C3, 0), [C4]: doctor(C4, 0) },
      lifeById: { ...f.lifeById, [C2]: 'incapacitated' },
      jobById: { ...f.jobById, [C2]: null },
      healthById: { ...f.healthById, [C2]: { ...must(f.healthById[C2]), bleedRatePerHour: 1 } },
    };
    let w = step(setup, [{ type: 'dismissBattleFormation' }]).world;
    let restarts = 0;
    let tendedAt: number | null = null;
    for (let i = 0; i < 4000 && (w.combat.gearedById[C1] === true || tendedAt === null); i++) {
      const next = step(w).world;
      if (edgeWaitRestarted(w, next, C1)) restarts += 1;
      w = next;
      if (tendedAt === null && must(w.healthById[C2]).bleedRatePerHour === 0) {
        tendedAt = w.tick;
        // the gear is still on: the return waits for the care job (WLD-205 개편 R8 정정)
        expect(w.combat.gearedById[C1]).toBe(true);
      }
    }
    expect(tendedAt).not.toBeNull();
    expect(w.combat.gearedById[C1]).toBe(false);
    // before the fix the job flipped tend → gearReturn → tend inside every tick, so the descend wait restarted every tick
    expect(restarts).toBeLessThanOrEqual(1);
  });

  it('개편 R8 (review finding): undrafted alone during an evacuating muster, the colonist walks into the safe zone first — the return does not cancel the evacuation move', () => {
    const evacuating = runUntil(
      step(slotsOnly(P0, [C1, C2]), [{ type: 'musterBattleFormation', combatPowerSwitch: false, evacuateNonCombatants: true }]).world,
      (x) => x.combat.gearedById[C1] === true && tileOfC(x, C1) === slotTile(x, C1),
      4000,
    ).world;
    expect(evacuating.shelter.active).toBe(true);
    const zone = new Set(evacuating.shelter.safeZone.map((p) => toIndex(evacuating.map.width, p.x, p.y)));
    expect(zone.has(tileOfC(evacuating, C1))).toBe(false);
    let w = step(evacuating, [{ type: 'setColonistDrafted', colonistId: C1, drafted: false }]).world;
    let restarts = 0;
    for (let i = 0; i < 2000 && !zone.has(tileOfC(w, C1)); i++) {
      const next = step(w).world;
      if (edgeWaitRestarted(w, next, C1)) restarts += 1;
      w = next;
    }
    expect(zone.has(tileOfC(w, C1))).toBe(true);
    // before the fix stage 3 swapped move → gearReturn → move (enforceEvacuation) inside every tick on the rampart
    expect(restarts).toBeLessThanOrEqual(1);
  });

  it('개편 R8 (review finding): a player move order of a geared undrafted colonist is not cancelled by the return (AI-25 step 2)', () => {
    let w = step(formed(), [{ type: 'dismissBattleFormation' }]).world;
    w = runUntil(w, (x) => x.combat.gearedById[C1] === false, 4000).world;
    // geared again but undrafted (the return still pending), then a player move order to the hatch
    w = withGeared(w, [C1]);
    const hatch = w.map.hatchIndex;
    const r = step(w, [{ type: 'moveColonist', colonistId: C1, x: hatch % w.map.width, y: Math.floor(hatch / w.map.width) }]);
    expect(rejected(r.events, 'moveColonist')).toEqual([]);
    // before the fix the same tick's stage-3 return cancelled the order (gearReturn)
    expect(r.world.jobById[C1]?.kind).toBe('move');
    const arrived = runUntil(r.world, (x) => (x.jobById[C1]?.kind ?? null) !== 'move', 4000).world;
    expect(tileOfC(arrived, C1)).toBe(hatch);
  });

  it('R8 review B2: an injured geared colonist in the middle of a meal is still released at once (WLD-205)', () => {
    let w = step(formed(), [{ type: 'dismissBattleFormation' }]).world;
    // put C1 into a running meal, then make it bleed: the immediate release must not wait for the meal to end
    w = {
      ...w,
      jobById: { ...w.jobById, [C1]: { kind: 'eat', reservedKey: null, source: { kind: 'storage' }, itemKind: 'simpleMeal', stage: 'travel', progress: 0, unitsEaten: 0, resumeSleep: false } },
      healthById: { ...w.healthById, [C1]: { ...must(w.healthById[C1]), bleedRatePerHour: 5 } },
    };
    w = step(w).world;
    expect(w.combat.gearedById[C1]).toBe(false);
    expect(w.jobById[C1]?.kind).toBe('eat');
  });

  it('WLD-205 the return needs no power (T2 in a blackout, combatPowerMode off)', () => {
    const f = formed();
    const dark = blackout(withTier(f, 2));
    const w = runUntil(step(dark, [{ type: 'dismissBattleFormation' }]).world, (x) => x.combat.gearedById[C1] === false, 4000).world;
    expect(must(w.combat.colonistById[C1]).weapon).toBe(cw.colonistLoadout.weapon);
  });

  it('WLD-205 a wounded colonist (bleeding) drops the gear in the dismiss step', () => {
    const f = formed();
    const bleeding: WorldState = { ...f, healthById: { ...f.healthById, [C1]: { ...must(f.healthById[C1]), bleedRatePerHour: 1 } } };
    const w = step(bleeding, [{ type: 'dismissBattleFormation' }]).world;
    expect(w.combat.gearedById[C1]).toBe(false);
    expect(must(w.combat.colonistById[C1]).weapon).toBe(cw.colonistLoadout.weapon);
    expect(w.jobById[C1]?.kind).not.toBe('gearReturn');
  });

  it('WLD-205 an individual undraft returns that colonist only', () => {
    const both = runUntil(
      step(slotsOnly(P0, [C1, C2]), [muster(false)]).world,
      (w) => w.combat.gearedById[C1] === true && w.combat.gearedById[C2] === true,
      4000,
    ).world;
    const w = step(both, [{ type: 'setColonistDrafted', colonistId: C1, drafted: false }]).world;
    expect(w.jobById[C1]).toMatchObject({ kind: 'gearReturn' });
    expect(w.jobById[C2]?.kind).not.toBe('gearReturn');
    expect(w.combat.gearedById[C2]).toBe(true);
  });

  it('WLD-205 re-drafted during the return: the return is cancelled and no new swap is needed (still geared)', () => {
    const returning = step(formed(), [{ type: 'dismissBattleFormation' }]).world;
    expect(returning.jobById[C1]?.kind).toBe('gearReturn');
    const r = step(returning, [{ type: 'setColonistDrafted', colonistId: C1, drafted: true }]);
    expect(r.world.jobById[C1]?.kind ?? null).not.toBe('gearReturn');
    expect(r.world.jobById[C1]?.kind ?? null).not.toBe('gearSwap');
    expect(r.world.combat.gearedById[C1]).toBe(true);
  });
});

describe('WLD-206 locker crafting hub', () => {
  const emp = cw.lockerCraft.recipes.empAmmo;
  /** Only C1 (and optionally C2) do work, crafting only. */
  const crafters = (w: WorldState, ids: readonly ColonistId[]): WorldState =>
    withPriorities(withoutWork(w, w.colonistIds), { crafting: 1 }, ids);
  const withCraft = (w: WorldState, slot: 0 | 1, count: number): WorldState =>
    step(w, [{ type: 'setLockerCraft', buildingId: LOCKER, slot, recipe: 'empAmmo', count }]).world;

  it('WLD-206 a crafter takes the slot (craftSlot:<locker>:<slot>), the inputs leave storage once per unit, EMP rounds reach the ammo stock', () => {
    const base = withCraft(crafters(P0, [C1]), 0, 2);
    const steel0 = base.storage.steel ?? 0;
    const parts0 = base.storage.parts ?? 0;
    const emp0 = base.combat.ammoStock?.emp ?? 0;
    const taken = runUntil(base, (w) => w.jobById[C1]?.kind === 'lockerCraft', 600).world;
    expect(taken.jobById[C1]).toMatchObject({ kind: 'lockerCraft', lockerId: LOCKER, slot: 0, reservedKey: `craftSlot:${LOCKER}:0` });
    const done = runUntil(taken, (w) => (w.combat.ammoStock?.emp ?? 0) > emp0, 6000).world;
    expect(done.combat.ammoStock?.emp).toBe(emp0 + emp.output.amount);
    expect(slotsOf(done)[0]).toEqual({ recipe: 'empAmmo', count: 1, workDone: 0 });
    // one unit consumed, maybe the next unit started (its inputs taken at its first work tick)
    const units = slotsOf(done)[0].workDone > 0 ? 2 : 1;
    expect(steel0 - (done.storage.steel ?? 0)).toBeGreaterThanOrEqual((emp.input.steel ?? 0) * 1);
    expect(steel0 - (done.storage.steel ?? 0)).toBeLessThanOrEqual((emp.input.steel ?? 0) * units + (emp.input.steel ?? 0));
    expect(parts0 - (done.storage.parts ?? 0)).toBeGreaterThanOrEqual(emp.input.parts ?? 0);
  });

  it('WLD-206 the slot workDone grows while the unit is worked (progress lives in the locker state)', () => {
    const base = withCraft(crafters(P0, [C1]), 0, 3);
    const w = runUntil(base, (x) => slotsOf(x)[0].workDone > 0, 3000).world;
    expect(slotsOf(w)[0].workDone).toBeGreaterThan(0);
    expect(slotsOf(w)[0].workDone).toBeLessThan(emp.workTicks);
  });

  it('WLD-206 / DAG 기교 ⑥ two slots are worked by two colonists at once', () => {
    const base = withCraft(withCraft(crafters(P0, [C1, C2]), 0, 3), 1, 3);
    const w = runUntil(
      base,
      (x) => x.jobById[C1]?.kind === 'lockerCraft' && x.jobById[C2]?.kind === 'lockerCraft',
      1500,
    ).world;
    const slotsTaken = [C1, C2].map((id) => {
      const job = w.jobById[id];
      return job?.kind === 'lockerCraft' ? job.slot : -1;
    });
    expect([...slotsTaken].sort()).toEqual([0, 1]);
  });

  it('DAG ④-2 / WLD-206 a muster pauses crafting: the craft job ends and the slot keeps its workDone', () => {
    const base = withCraft(crafters(slotsOnly(P0, [C2]), [C1]), 0, 3);
    const mid = runUntil(base, (x) => slotsOf(x)[0].workDone > 0, 3000).world;
    const kept = slotsOf(mid)[0].workDone;
    const m = step(mid, [muster(false)]).world;
    expect(m.jobById[C1]?.kind).not.toBe('lockerCraft');
    expect(slotsOf(m)[0].workDone).toBe(kept);
    const later = run(m, 100).world;
    expect(later.jobById[C1]?.kind).not.toBe('lockerCraft');
    expect(slotsOf(later)[0].workDone).toBe(kept);
  });

  it('WLD-206 combatPowerMode alone pauses crafting too (no lockerCraft candidate)', () => {
    const peace = withCraft(crafters(P0, [C1]), 0, 3);
    // control: without the mode the same crafter takes the slot
    expect(runUntil(peace, (x) => x.jobById[C1]?.kind === 'lockerCraft', 600).world.jobById[C1]?.kind).toBe('lockerCraft');
    const base = withCombatMode(peace, true);
    const w = run(base, 300).world;
    expect(w.jobById[C1]?.kind).not.toBe('lockerCraft');
    expect(slotsOf(w)[0].workDone).toBe(0);
  });

  it('WLD-206 a cancelled craft job (the crafter is drafted) keeps the slot workDone for the next worker', () => {
    const base = withCraft(crafters(P0, [C1]), 0, 3);
    const mid = runUntil(base, (x) => slotsOf(x)[0].workDone > 0, 3000).world;
    const kept = slotsOf(mid)[0].workDone;
    const d = step(mid, [{ type: 'setColonistDrafted', colonistId: C1, drafted: true }]).world;
    expect(d.jobById[C1]?.kind).not.toBe('lockerCraft');
    expect(slotsOf(d)[0].workDone).toBe(kept);
  });

  it('WLD-206 changing or emptying a slot with workDone > 0 refunds that unit\'s inputs to storage', () => {
    const base = withLockerState(withStorage(P0, { steel: 10, parts: 2 }), { craft0Recipe: 'empAmmo', craft0Count: 2, craft0WorkDone: 50 });
    const emptied = step(base, [{ type: 'setLockerCraft', buildingId: LOCKER, slot: 0, recipe: null, count: 0 }]).world;
    expect(emptied.storage.steel).toBe(10 + (emp.input.steel ?? 0));
    expect(emptied.storage.parts).toBe(2 + (emp.input.parts ?? 0));
    expect(slotsOf(emptied)[0]).toEqual({ recipe: null, count: 0, workDone: 0 });
    const changed = step(base, [{ type: 'setLockerCraft', buildingId: LOCKER, slot: 0, recipe: 'parts', count: 1 }]).world;
    expect(changed.storage.steel).toBe(10 + (emp.input.steel ?? 0));
    expect(slotsOf(changed)[0]).toEqual({ recipe: 'parts', count: 1, workDone: 0 });
    // the same recipe with a new count keeps the progress (no refund)
    const recount = step(base, [{ type: 'setLockerCraft', buildingId: LOCKER, slot: 0, recipe: 'empAmmo', count: 5 }]).world;
    expect(recount.storage.steel).toBe(10);
    expect(slotsOf(recount)[0]).toEqual({ recipe: 'empAmmo', count: 5, workDone: 50 });
  });

  it('WLD-206 / PWR-74 a tier-2 locker progresses only while powered (blackout → workDone stays 0)', () => {
    const lit = withCraft(crafters(withTier(P0, 2), [C1]), 0, 3);
    // control: powered, the same tier-2 slot progresses
    expect(slotsOf(runUntil(lit, (x) => slotsOf(x)[0].workDone > 0, 3000).world)[0].workDone).toBeGreaterThan(0);
    const dark = blackout(lit);
    const w = run(dark, 1200).world;
    expect(slotsOf(w)[0].workDone).toBe(0);
    expect(w.combat.ammoStock?.emp).toBe(dark.combat.ammoStock?.emp);
  });

  it('WLD-206 preemptBench: a higher-priority crafter preempts a lockerCraft slot below protectProgressAt and keeps the slot workDone', () => {
    const recipe = cw.lockerCraft.recipes.empAmmo;
    const occupied = (workDone: number): WorldState => {
      let w = withPriorities(withoutWork(P0, P0.colonistIds), { crafting: 3 }, [C1, C2]);
      w = withPriorities(w, { crafting: 1 }, [C3]);
      w = withLockerState(w, {
        craft0Recipe: 'empAmmo',
        craft0Count: 3,
        craft0WorkDone: workDone,
        craft1Recipe: 'empAmmo',
        craft1Count: 3,
        craft1WorkDone: workDone,
      });
      return {
        ...w,
        jobById: {
          ...w.jobById,
          [C1]: { kind: 'lockerCraft', reservedKey: `craftSlot:${LOCKER}:0`, lockerId: LOCKER, slot: 0, stage: 'work' },
          [C2]: { kind: 'lockerCraft', reservedKey: `craftSlot:${LOCKER}:1`, lockerId: LOCKER, slot: 1, stage: 'work' },
        },
        reservations: {
          ...w.reservations,
          [`craftSlot:${LOCKER}:0`]: C1,
          [`craftSlot:${LOCKER}:1`]: C2,
        },
      };
    };
    const below = occupied((recipe.workTicks * cfg.work.protectProgressAt) / 2);
    const preempted = assignOne(below, C3, cfg);
    expect(preempted.jobById[C1]).toBeNull();
    expect(preempted.jobById[C3]).toMatchObject({
      kind: 'lockerCraft',
      slot: 0,
      reservedKey: `craftSlot:${LOCKER}:0`,
    });
    expect(slotsOf(preempted)[0].workDone).toBe(slotsOf(below)[0].workDone);

    const half = occupied(recipe.workTicks * cfg.work.protectProgressAt);
    const kept = assignOne(half, C3, cfg);
    expect(kept.jobById[C1]).not.toBeNull();
    expect(kept.jobById[C3] ?? null).toBeNull();
  });
});

describe('PWR-70~72 through the world dispatch', () => {
  it('PWR-70 the world feeds combat.combatPowerMode to dispatchPower: room lights stay off at night while it is on', () => {
    const night: WorldState = { ...P0, tick: P0.tick + (cfg.power.lighting.startHour + 1 - RAID_PRESET_CONFIG.hour) * cfg.world.ticksPerGameHour };
    const lit = throughPowerStep(night);
    expect(Object.values(lit.roomLights).some((l) => l.powered)).toBe(true);
    const dark = throughPowerStep(withCombatMode(lit, true));
    expect(Object.values(dark.roomLights).some((l) => l.powered)).toBe(false);
  });

  it('PWR-70 / 71 combatPowerMode stops priority-4 consumers (powered false, shed false); back off → powered again', () => {
    const warm = throughPowerStep(P0);
    const stove = buildingOfKind(warm, 'electricStove').id;
    const bench = buildingOfKind(warm, 'researchBench').id;
    expect(powered(warm, stove).powered).toBe(true);
    const on = throughPowerStep(withCombatMode(warm, true));
    expect(powered(on, stove)).toMatchObject({ powered: false, shed: false });
    expect(powered(on, bench)).toMatchObject({ powered: false, shed: false });
    const off = throughPowerStep(withCombatMode(on, false));
    expect(powered(off, stove).powered).toBe(true);
  });

  it('PWR-72 a tier-2 locker: combat demand while combatPowerMode (powered), demand 0 in peace without crafting (powered false, shed false)', () => {
    const t2 = withTier(P0, 2);
    const peace = throughPowerStep(t2);
    expect(powered(peace, LOCKER)).toMatchObject({ powered: false, shed: false });
    const combat = throughPowerStep(withCombatMode(t2, true));
    expect(powered(combat, LOCKER)).toMatchObject({ powered: true, shed: false });
  });

  it('PWR-72 a tier-2 locker with a reserved craft slot draws the craft load (powered)', () => {
    const base = withPriorities(withoutWork(withTier(P0, 2), P0.colonistIds), { crafting: 1 }, [C1]);
    const set = step(base, [{ type: 'setLockerCraft', buildingId: LOCKER, slot: 0, recipe: 'empAmmo', count: 3 }]).world;
    const taken = runUntil(set, (w) => w.jobById[C1]?.kind === 'lockerCraft', 1500).world;
    const w = throughPowerStep(taken);
    expect(w.jobById[C1]?.kind).toBe('lockerCraft');
    expect(powered(w, LOCKER).powered).toBe(true);
  });
});

describe('MAP-124 / 125 through construction (DAG ③-1 · ③-2 · ④-1)', () => {
  /** Builders only (construction + hauling), nobody drafted. */
  const builders = (w: WorldState): WorldState => withPriorities(withoutWork(w, w.colonistIds), { construction: 1, hauling: 1 });

  it('DAG ③-2 / MAP-124 a relocation completes through construction: same id · state, new anchor, hubRelocated, count kept', () => {
    const loaded = withLockerState(P0, { craft1Recipe: 'empAmmo', craft1Count: 4, craft1WorkDone: 33 });
    const pos = spotFor(loaded, 'combatLocker', 8);
    const placed = step(builders(loaded), [{ type: 'placeRelocation', buildingId: LOCKER, x: pos.x, y: pos.y, rotation: 0 }]).world;
    const r = runUntil(placed, (_w, events) => events.some((e) => e.kind === 'hubRelocated'), 8000);
    const moved = must(r.world.map.buildingsById[LOCKER]);
    expect(moved.anchorTile).toBe(toIndex(r.world.map.width, pos.x, pos.y));
    expect(moved.state).toEqual(must(loaded.map.buildingsById[LOCKER]).state);
    expect(Object.values(r.world.map.buildingsById).filter((b) => b.kind === 'combatLocker')).toHaveLength(1);
    const ev = must(eventsOf(r.events, 'hubRelocated')[0]);
    expect(ev.payload).toMatchObject({ buildingId: LOCKER, building: 'combatLocker', x: pos.x, y: pos.y });
    expect(r.world.map.nextBuildingSeq).toBe(placed.map.nextBuildingSeq);
  });

  it('DAG ③-2 / MAP-124 cancelling the relocation blueprint loses nothing', () => {
    const pos = spotFor(P0, 'combatLocker', 8);
    const placed = step(P0, [{ type: 'placeRelocation', buildingId: LOCKER, x: pos.x, y: pos.y, rotation: 0 }]).world;
    expect(Object.values(placed.map.blueprints).some((bp) => bp.relocateFromBuildingId === LOCKER)).toBe(true);
    const c = step(placed, [{ type: 'cancelBlueprints', tiles: [pos] }]).world;
    expect(c.map.buildingsById[LOCKER]).toEqual(P0.map.buildingsById[LOCKER]);
    expect(Object.values(c.map.blueprints).some((bp) => bp.relocateFromBuildingId === LOCKER)).toBe(false);
  });

  it('MAP-126 a pre-existing demolish designation never deletes a relocatableOnly hub, and relocation cleans the new footprint', () => {
    const locker = must(P0.map.buildingsById[LOCKER]);
    const withDemolish = {
      ...P0.map,
      designations: {
        ...P0.map.designations,
        [String(locker.anchorTile)]: { kind: 'demolish' as const, tile: locker.anchorTile, workDone: 0 },
      },
    };
    const prevented = completeHarvest(withDemolish, locker.anchorTile, cfg.map, cfg.build);
    expect(prevented.map.buildingsById[LOCKER]).toEqual(locker);
    expect(prevented.map.designations[String(locker.anchorTile)]).toBeUndefined();

    const pos = spotFor(P0, 'combatLocker', 8);
    const placed = placeRelocationBlueprint(P0.map, LOCKER, pos, 0, cfg.map, cfg.build);
    const key = must(placed.placed);
    const newTile = toIndex(P0.map.width, pos.x, pos.y);
    const withNewDemolish = {
      ...placed.map,
      designations: {
        ...placed.map.designations,
        [String(newTile)]: { kind: 'demolish' as const, tile: newTile, workDone: 0 },
      },
    };
    const done = completeHubBlueprint(withNewDemolish, key, cfg.build);
    expect(done.relocated?.buildingId).toBe(LOCKER);
    expect(done.map.designations[String(newTile)]).toBeUndefined();
    expect(done.map.buildingsById[LOCKER]?.anchorTile).toBe(newTile);
  });

  it('DAG ③-1 / MAP-122 the demolish designation of a hub is refused (designationRejected relocateOnly)', () => {
    const locker = must(P0.map.buildingsById[LOCKER]);
    const p = { x: locker.anchorTile % P0.map.width, y: Math.floor(locker.anchorTile / P0.map.width) };
    const r = step(P0, [{ type: 'designateHarvest', designation: 'demolish', tiles: [p] }]);
    expect(eventsOf(r.events, 'designationRejected').map((e) => e.payload.reason)).toEqual(['relocateOnly']);
    expect(r.world.map.designations[String(locker.anchorTile)]).toBeUndefined();
  });

  it('DAG ④-1 / MAP-125 the tier upgrade completes through construction (tier 2, no parts spent) → hubUpgraded', () => {
    const { world } = withPanel(P0);
    const parts0 = world.storage.parts ?? 0;
    const placed = step(builders(world), [{ type: 'upgradeHub', buildingId: LOCKER }]).world;
    const r = runUntil(placed, (_w, events) => events.some((e) => e.kind === 'hubUpgraded'), 8000);
    expect(must(r.world.map.buildingsById[LOCKER]).state.tier).toBe(2);
    expect(must(eventsOf(r.events, 'hubUpgraded')[0]).payload).toMatchObject({ buildingId: LOCKER, building: 'combatLocker', tier: 2 });
    expect(r.world.storage.parts ?? 0).toBe(parts0);
  });
});

describe('WLD-208 first raid gate wiring (DAG ③-4 · ④-3)', () => {
  const { ticksPerGameHour: tph, hoursPerGameDay, startHour, hourlyOffsets } = cfg.world;
  const dayStart = (day: number): number => ((day - 1) * hoursPerGameDay - startHour) * tph;
  /** The first storyteller bucket of `day` at or after tick 0 (the tick stepWorld will process). */
  const bucketOf = (day: number): number => {
    const t = Math.max(0, dayStart(day));
    return t + ((((hourlyOffsets.storyteller - t) % tph) + tph) % tph);
  };
  const fresh = (w: WorldState, day: number): WorldState => ({ ...w, tick: bucketOf(day), storyteller: createStorytellerState() });

  it('DAG ③-4 / WLD-208 no locker on day 2 → the first raid aims at the forced deadline (STY-62)', () => {
    const w = step(fresh(B, 2)).world;
    const win = must(w.storyteller.firstRaidWindow);
    expect(w.storyteller.lockerReadyTick).toBeNull();
    expect(w.storyteller.nextRaidTick).toBe(win.deadlineTick);
  });

  it('DAG ④-3 / WLD-208 a completed locker latches lockerReadyTick at the bucket (the storyteller gets a flat boolean)', () => {
    const withLocker = withBuildings(B, [{ kind: 'combatLocker', pos: spotFor(B, 'combatLocker', 3) }]).world;
    const w = step(fresh(withLocker, 1)).world;
    expect(w.storyteller.lockerReadyTick).toBe(bucketOf(1));
  });
});

describe('WLD-210 save (schemaVersion 1, shape-checked)', () => {
  type Json = Record<string, unknown>;
  const raw = (w: WorldState): Json & { world: Json & { map: Json; combat: Json; storyteller: Json } } =>
    JSON.parse(JSON.stringify(serializeWorld(w))) as Json & { world: Json & { map: Json; combat: Json; storyteller: Json } };
  const envelope = (world: Json): Json => ({ saveFormat: SAVE_FORMAT, schemaVersion: CURRENT_SCHEMA_VERSION, world });
  const roundTrip = (w: WorldState): WorldState => deserializeSave(raw(w), cfg);

  it('WLD-210 round trip ① a relocation in progress (blueprint workDone, the building still in its old place)', () => {
    const pos = spotFor(P0, 'combatLocker', 8);
    const placed = step(P0, [{ type: 'placeRelocation', buildingId: LOCKER, x: pos.x, y: pos.y, rotation: 0 }]).world;
    const key = `building:${toIndex(P0.map.width, pos.x, pos.y)}`;
    const mid: WorldState = {
      ...placed,
      map: { ...placed.map, blueprints: { ...placed.map.blueprints, [key]: { ...must(placed.map.blueprints[key]), workDone: 40 } } },
    };
    const back = roundTrip(mid);
    expect(back.map.blueprints).toEqual(mid.map.blueprints);
    expect(back.map.buildingsById[LOCKER]).toEqual(mid.map.buildingsById[LOCKER]);
  });

  it('WLD-210 round trip ② craft slots keep recipe · count · workDone (and a lockerCraft job)', () => {
    const loaded = withLockerState(P0, { craft0Recipe: 'empAmmo', craft0Count: 3, craft0WorkDone: 123.25, craft1Recipe: 'parts', craft1Count: 1 });
    const withJob: WorldState = {
      ...loaded,
      jobById: { ...loaded.jobById, [C1]: { kind: 'lockerCraft', reservedKey: `craftSlot:${LOCKER}:0`, lockerId: LOCKER, slot: 0, stage: 'travel' } },
    };
    const back = roundTrip(withJob);
    expect(slotsOf(back)).toEqual(slotsOf(withJob));
    expect(back.map.buildingsById[LOCKER]?.state).toEqual(withJob.map.buildingsById[LOCKER]?.state);
    expect(back.jobById[C1]).toEqual(withJob.jobById[C1]);
  });

  it('WLD-210 round trip ③ combat power state: combatPowerMode, a pending powerLever, gearedById (+ lever / swap / return jobs)', () => {
    const { world, panelId } = withPanel(P0);
    const w: WorldState = {
      ...withGeared(world, [C2]),
      combat: {
        ...withGeared(world, [C2]).combat,
        combatPowerMode: true,
        powerLever: { target: false, source: 'dismiss', operatorId: C3 },
      },
      jobById: {
        ...world.jobById,
        [C1]: { kind: 'gearSwap', reservedKey: null, lockerId: LOCKER, stage: 'wait', workDone: 0 },
        [C2]: { kind: 'gearReturn', reservedKey: null, lockerId: LOCKER, stage: 'work', workDone: 4 },
        [C3]: { kind: 'operateLever', reservedKey: `lever:${panelId}`, panelId, stage: 'work', workDone: 3 },
      },
    };
    const back = roundTrip(w);
    expect(back.combat.combatPowerMode).toBe(true);
    expect(back.combat.powerLever).toEqual(w.combat.powerLever);
    expect(back.combat.gearedById).toEqual(w.combat.gearedById);
    for (const id of [C1, C2, C3]) expect(back.jobById[id]).toEqual(w.jobById[id]);
  });

  it('WLD-210 round trip: storyteller lockerReadyTick / firstRaidWindow', () => {
    const w: WorldState = { ...P0, storyteller: { ...P0.storyteller, lockerReadyTick: 300, firstRaidWindow: { naturalTick: 9000, deadlineTick: 20000 } } };
    expect(roundTrip(w).storyteller).toEqual(w.storyteller);
  });

  it('WLD-210 a save without the new fields or with a wrong shape → invalidSave (no migration)', () => {
    const { world: withP } = withPanel(P0);
    const good = raw(withP).world;
    const map = good.map;
    const combat = good.combat;
    const story = good.storyteller;
    const lockerKey = String(LOCKER);
    const buildings = map.buildingsById as Record<string, Json & { state: Json }>;
    const withLockerStateJson = (patch: Json | null): Json => {
      const locker = must(buildings[lockerKey]);
      const state: Json = patch === null ? {} : { ...locker.state, ...patch };
      return { ...good, map: { ...map, buildingsById: { ...buildings, [lockerKey]: { ...locker, state } } } };
    };
    const without = (obj: Json, key: string): Json => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));
    const blueprintAt = (bp: Json): Json => ({ ...good, map: { ...map, blueprints: { ...(map.blueprints as Json), 'building:5': bp } } });
    const bad: readonly [string, Json][] = [
      ['combatPowerMode missing', { ...good, combat: without(combat, 'combatPowerMode') }],
      ['combatPowerMode not a boolean', { ...good, combat: { ...combat, combatPowerMode: 1 } }],
      ['powerLever missing', { ...good, combat: without(combat, 'powerLever') }],
      ['powerLever target not a boolean', { ...good, combat: { ...combat, powerLever: { target: 'on', source: 'manual', operatorId: null } } }],
      ['powerLever unknown source', { ...good, combat: { ...combat, powerLever: { target: true, source: 'radio', operatorId: null } } }],
      ['powerLever operator unknown', { ...good, combat: { ...combat, powerLever: { target: true, source: 'manual', operatorId: 'ghost' } } }],
      ['gearedById missing', { ...good, combat: without(combat, 'gearedById') }],
      ['gearedById value not a boolean', { ...good, combat: { ...combat, gearedById: { ...(combat.gearedById as Json), [C1]: 'yes' } } }],
      ['gearedById missing a colonist', { ...good, combat: { ...combat, gearedById: without(combat.gearedById as Json, C1) } }],
      ['gearedById extra key', { ...good, combat: { ...combat, gearedById: { ...(combat.gearedById as Json), ghost: false } } }],
      ['locker state empty (an older save)', withLockerStateJson(null)],
      ['locker tier 4', withLockerStateJson({ tier: 4 })],
      ['locker tier 1.5', withLockerStateJson({ tier: 1.5 })],
      ['locker recipe unknown', withLockerStateJson({ craft0Recipe: 'dragon' })],
      ['locker count negative', withLockerStateJson({ craft0Count: -1 })],
      ['locker count not an integer', withLockerStateJson({ craft1Count: 0.5 })],
      ['locker workDone negative', withLockerStateJson({ craft0WorkDone: -3 })],
      ['relocation of a non-relocatable building', blueprintAt({ kind: 'bed', tile: 5, rotation: 0, delivered: {}, workDone: 0, relocateFromBuildingId: buildingOfKind(withP, 'bed').id })],
      ['relocation of an unknown building', blueprintAt({ kind: 'combatLocker', tile: 5, rotation: 0, delivered: {}, workDone: 0, relocateFromBuildingId: 999 })],
      ['upgrade of a non-locker', blueprintAt({ kind: 'powerPanel', tile: 5, rotation: 0, delivered: {}, workDone: 0, upgradeBuildingId: buildingOfKind(withP, 'powerPanel').id, upgradeTier: 2 })],
      ['storyteller lockerReadyTick missing', { ...good, storyteller: without(story, 'lockerReadyTick') }],
      ['storyteller lockerReadyTick negative', { ...good, storyteller: { ...story, lockerReadyTick: -1 } }],
      ['storyteller firstRaidWindow missing', { ...good, storyteller: without(story, 'firstRaidWindow') }],
      ['firstRaidWindow natural > deadline', { ...good, storyteller: { ...story, firstRaidWindow: { naturalTick: 10, deadlineTick: 5 } } }],
      ['firstRaidWindow not integers', { ...good, storyteller: { ...story, firstRaidWindow: { naturalTick: 1.5, deadlineTick: 5 } } }],
      [
        'lockerCraft job slot 2',
        { ...good, jobById: { ...(good.jobById as Json), [C1]: { kind: 'lockerCraft', reservedKey: `craftSlot:${LOCKER}:2`, lockerId: LOCKER, slot: 2, stage: 'travel' } } },
      ],
      [
        'gearSwap job unknown stage',
        { ...good, jobById: { ...(good.jobById as Json), [C1]: { kind: 'gearSwap', reservedKey: null, lockerId: LOCKER, stage: 'dance', workDone: 0 } } },
      ],
    ];
    expect(() => deserializeSave(envelope(good), cfg)).not.toThrow();
    for (const [label, world] of bad) {
      expect(() => deserializeSave(envelope(world), cfg), label).toThrow('invalidSave');
    }
  });

  it('WLD-210 two blueprints pointing at the same hub → invalidSave', () => {
    const p1 = spotFor(P0, 'combatLocker', 8);
    const placed = step(P0, [{ type: 'placeRelocation', buildingId: LOCKER, x: p1.x, y: p1.y, rotation: 0 }]).world;
    const r = raw(placed);
    const bps = r.world.map.blueprints as Record<string, Json>;
    const [key, bp] = must(Object.entries(bps).find(([, v]) => v.relocateFromBuildingId === LOCKER));
    const tile = Number(key.split(':')[1]) + 4;
    const twice = { ...r.world, map: { ...r.world.map, blueprints: { ...bps, [`building:${tile}`]: { ...bp, tile } } } };
    expect(() => deserializeSave(envelope(twice), cfg)).toThrow('invalidSave');
  });
});
