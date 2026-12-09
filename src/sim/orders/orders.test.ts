import { describe, expect, it } from 'vitest';
import { ORDERS_CONFIG } from '../../data/ordersConfig';
import * as orders from './index';
import {
  activateEmergencyWork,
  activatePowerSaving,
  activateShelter,
  addSafeZoneTiles,
  assignFormationSlot,
  clearFormationSlot,
  computeAutoSafeZone,
  createOrdersState,
  deactivateEmergencyWork,
  deactivatePowerSaving,
  deactivateShelter,
  dismissBattleFormation,
  getActiveOrders,
  getEffectiveFoodPolicy,
  getPowerSavingReservations,
  musterBattleFormation,
  refreshShelterZone,
  registerManualOnReservation,
  removeSafeZoneTiles,
  repositionDeployedColonist,
  setColonistDrafted,
  setRationOverride,
} from './index';
import { ORDER_IDS } from './types';
import type {
  BattleFormationState,
  DeployedColonist,
  FoodPolicy,
  GridTileKind,
  MusterCandidate,
  MusterGear,
  OrdersApi,
  OrdersGrid,
  OrdersState,
  PowerDevice,
  RationOverrideState,
  ScheduleState,
  ShelterState,
  TilePos,
} from './types';

// ---------------------------------------------------------------------------
// Test helpers (no implementation logic — only state construction)
// ---------------------------------------------------------------------------

const cfg = ORDERS_CONFIG;
const EMERGENCY = cfg.emergencyWork.presetId;

function deepFreeze<T extends object>(obj: T): T {
  for (const value of Object.values(obj)) {
    if (value !== null && typeof value === 'object') deepFreeze(value as object);
  }
  return Object.freeze(obj);
}

/** ASCII map: '.' open, '#' wall, '+' door. */
function grid(rows: readonly string[]): OrdersGrid {
  const width = rows[0]?.length ?? 0;
  const tiles: GridTileKind[] = [];
  for (const row of rows) {
    for (const ch of row) tiles.push(ch === '#' ? 'wall' : ch === '+' ? 'door' : 'open');
  }
  return { width, height: rows.length, tiles };
}

/** Positions of `marker` in an ASCII mask, row-major (by y, then x). */
function marked(rows: readonly string[], marker = 'S'): TilePos[] {
  const out: TilePos[] = [];
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch === marker) out.push({ x, y });
    });
  });
  return out;
}

const p = (x: number, y: number): TilePos => ({ x, y });

// --- shelter maps -----------------------------------------------------------

const ROOM = grid([
  '.......',
  '.#####.',
  '.#...#.',
  '.#...#.',
  '.#####.',
  '.......',
]);
const ROOM_SAFE = marked([
  '.......',
  '.......',
  '..SSS..',
  '..SSS..',
  '.......',
  '.......',
]);

const ROOM_WITH_DOOR = grid([
  '.......',
  '.#####.',
  '.#...#.',
  '.#...+.',
  '.#####.',
  '.......',
]);
const ROOM_WITH_DOOR_SAFE = marked([
  '.......',
  '.......',
  '..SSS..',
  '..SSSS.',
  '.......',
  '.......',
]);

/** Gap in the wall: the "inside" is reachable from outside, so nothing is indoor. */
const OPEN_U = grid([
  '.......',
  '.##.##.',
  '.#...#.',
  '.#####.',
  '.......',
]);

/** One building, two rooms joined by an internal door, no exterior door. */
const TWO_ROOMS_ONE_BUILDING = grid([
  '.........',
  '.#######.',
  '.#..+..#.',
  '.#######.',
  '.........',
]);
const TWO_ROOMS_ONE_BUILDING_SAFE = marked([
  '.........',
  '.........',
  '..SSSSS..',
  '.........',
  '.........',
]);

/** Two separate buildings whose doors face each other across 3 outdoor tiles. */
const TWO_BUILDINGS = grid([
  '.............',
  '.####...####.',
  '.#..+...+..#.',
  '.####...####.',
  '.............',
]);
const TWO_BUILDINGS_SAFE = marked([
  '.............',
  '.............',
  '..SSSSSSSSS..',
  '.............',
  '.............',
]);

/** Chain A - B - C: C must be connected through B, not by a detour from A. */
const THREE_BUILDINGS = grid([
  '...................',
  '.####..#####..####.',
  '.#..+..+...+..+..#.',
  '.####..#####..####.',
  '...................',
]);
const THREE_BUILDINGS_SAFE = marked([
  '...................',
  '...................',
  '..SSSSSSSSSSSSSSS..',
  '...................',
  '...................',
]);

/** Left building has a door; right building is fully walled (unreachable, still indoor). */
const DOORLESS_NEIGHBOUR = grid([
  '...........',
  '.###...###.',
  '.#.+...#.#.',
  '.###...###.',
  '...........',
]);
const DOORLESS_NEIGHBOUR_SAFE = marked([
  '...........',
  '...........',
  '..SS....S..',
  '...........',
  '...........',
]);

// --- power devices ----------------------------------------------------------

const DEVICES: readonly PowerDevice[] = [
  { id: 'lamp1', kind: 'lamp' },
  { id: 'cool1', kind: 'cooler' },
  { id: 'bench', kind: 'researchBench' },
  { id: 'heat1', kind: 'heater' },
  { id: 'lamp2', kind: 'lamp' },
];
const off = (deviceId: string) => ({ deviceId, target: 'off' as const });
const on = (deviceId: string) => ({ deviceId, target: 'on' as const });
/** Device ids the order cuts off for DEVICES (everything but cooler/heater), in input order. */
const CUT = ['lamp1', 'bench', 'lamp2'];

// --- battle formation -------------------------------------------------------

function presetOf(slots: Record<string, TilePos>): BattleFormationState {
  let s = createOrdersState().battleFormation;
  for (const [id, tile] of Object.entries(slots)) s = assignFormationSlot(s, id, tile);
  return s;
}
const fit = (id: string): MusterCandidate => ({ id, isPatient: false, hasCombatOutfit: true });
const patient = (id: string): MusterCandidate => ({ id, isPatient: true, hasCombatOutfit: true });
/** Fit colonist with no combat outfit preset. */
const plain = (id: string): MusterCandidate => ({ id, isPatient: false, hasCombatOutfit: false });
const LOCKER: MusterGear = { hasCombatLocker: true };
const NO_LOCKER: MusterGear = { hasCombatLocker: false };
const dep = (colonistId: string, tile: TilePos, needsGearSwap = true): DeployedColonist => ({
  colonistId,
  tile,
  needsGearSwap,
});

// ---------------------------------------------------------------------------

describe('contract & config', () => {
  it('module implements OrdersApi and default config matches the confirmed spec', () => {
    const api: OrdersApi = orders;
    expect(typeof api.computeAutoSafeZone).toBe('function');

    expect(cfg.categories).toEqual({
      emergencyWork: 'labor',
      powerSaving: 'power',
      battleFormation: 'combat',
      shelter: 'safety',
      rationOverride: 'food',
    });
    expect(ORDER_IDS).toEqual(['emergencyWork', 'powerSaving', 'battleFormation', 'shelter', 'rationOverride']);
    expect([...cfg.powerSaving.exemptDeviceKinds].sort()).toEqual(['cooler', 'heater']);
    expect(typeof EMERGENCY).toBe('string');
    expect(EMERGENCY.length).toBeGreaterThan(0);
  });
});

describe('aggregate state', () => {
  it('createOrdersState starts with every order inactive', () => {
    const s: OrdersState = createOrdersState();
    expect(s).toEqual({
      emergencyWork: { active: false, previousPresetId: null },
      powerSaving: { active: false, manualOnExemptions: [], cutOffDeviceIds: [] },
      battleFormation: { preset: [], active: false, deployment: [], drafted: [] },
      shelter: { active: false, mode: 'auto', safeZone: [] },
      rationOverride: { mode: 'none' },
    });
    expect(getActiveOrders(s)).toEqual([]);
  });

  it('getActiveOrders lists active orders in fixed ORDER_IDS order', () => {
    const base = createOrdersState();
    const s: OrdersState = {
      ...base,
      shelter: activateShelter(base.shelter, ROOM),
      emergencyWork: activateEmergencyWork(base.emergencyWork, { activePresetId: 'day' }, cfg).state,
      battleFormation: musterBattleFormation(base.battleFormation, [], LOCKER),
    };
    expect(getActiveOrders(s)).toEqual(['emergencyWork', 'battleFormation', 'shelter']);

    const fed: OrdersState = { ...s, rationOverride: setRationOverride(base.rationOverride, 'survival') };
    expect(getActiveOrders(fed)).toEqual(['emergencyWork', 'battleFormation', 'shelter', 'rationOverride']);
    const released: OrdersState = { ...fed, rationOverride: setRationOverride(fed.rationOverride, 'none') };
    expect(getActiveOrders(released)).toEqual(['emergencyWork', 'battleFormation', 'shelter']);
  });

  it('individual drafts alone do not make the battle formation order active', () => {
    const base = createOrdersState();
    const s: OrdersState = { ...base, battleFormation: setColonistDrafted(base.battleFormation, 'a', true) };
    expect(getActiveOrders(s)).toEqual([]);
  });
});

describe('1. emergency work (labor)', () => {
  const idle = createOrdersState().emergencyWork;
  const day: ScheduleState = { activePresetId: 'day' };

  it('activation remembers the current preset and switches to the emergency preset', () => {
    const r = activateEmergencyWork(idle, day, cfg);
    expect(r.state).toEqual({ active: true, previousPresetId: 'day' });
    expect(r.schedule).toEqual({ activePresetId: EMERGENCY });
  });

  it('deactivation restores the previous preset', () => {
    const on = activateEmergencyWork(idle, day, cfg);
    const r = deactivateEmergencyWork(on.state, on.schedule);
    expect(r.schedule).toEqual({ activePresetId: 'day' });
    expect(r.state).toEqual({ active: false, previousPresetId: null });
  });

  it('activating twice does not overwrite the remembered preset with the emergency preset', () => {
    const on = activateEmergencyWork(idle, day, cfg);
    const again = activateEmergencyWork(on.state, on.schedule, cfg);
    expect(again.state).toEqual(on.state);
    expect(again.schedule).toEqual(on.schedule);
    expect(deactivateEmergencyWork(again.state, again.schedule).schedule).toEqual(day);
  });

  it('restores the pre-activation preset even if the schedule was changed while active', () => {
    const on = activateEmergencyWork(idle, day, cfg);
    const r = deactivateEmergencyWork(on.state, { activePresetId: 'night' });
    expect(r.schedule).toEqual(day);
  });

  it('deactivating an inactive order changes nothing', () => {
    const r = deactivateEmergencyWork(idle, day);
    expect(r.state).toEqual(idle);
    expect(r.schedule).toEqual(day);
  });

  it('does not mutate inputs', () => {
    const s = deepFreeze({ ...idle });
    const sch = deepFreeze({ ...day });
    const on = activateEmergencyWork(s, sch, cfg);
    expect(() => deactivateEmergencyWork(deepFreeze({ ...on.state }), deepFreeze({ ...on.schedule }))).not.toThrow();
    expect(s).toEqual(idle);
    expect(sch).toEqual(day);
  });
});

describe('2. power saving (power)', () => {
  const idle = createOrdersState().powerSaving;

  it('activation reserves switch-OFF for every electric device except cooler/heater, in input order', () => {
    const r = activatePowerSaving(idle, DEVICES, cfg);
    expect(r.state).toEqual({ active: true, manualOnExemptions: [], cutOffDeviceIds: CUT });
    expect(r.reservations).toEqual([off('lamp1'), off('bench'), off('lamp2')]);
  });

  it('a manual ON reservation while active exempts that device from the cutoff', () => {
    const on = activatePowerSaving(idle, DEVICES, cfg).state;
    const s = registerManualOnReservation(on, 'bench');
    expect(s).toEqual({ active: true, manualOnExemptions: ['bench'], cutOffDeviceIds: ['lamp1', 'lamp2'] });
    expect(getPowerSavingReservations(s, DEVICES, cfg)).toEqual([off('lamp1'), off('lamp2')]);
  });

  it('the exemption stays while the order remains active', () => {
    let s = activatePowerSaving(idle, DEVICES, cfg).state;
    s = registerManualOnReservation(s, 'bench');
    s = registerManualOnReservation(s, 'lamp2');
    s = registerManualOnReservation(s, 'bench'); // duplicate => no-op
    expect(s.manualOnExemptions).toEqual(['bench', 'lamp2']);

    const again = activatePowerSaving(s, DEVICES, cfg); // already active => no new reservations
    expect(again.state).toEqual(s);
    expect(again.reservations).toEqual([]);
    expect(getPowerSavingReservations(again.state, DEVICES, cfg)).toEqual([off('lamp1')]);
  });

  it('manual ON reservations made while the order is inactive create no exemption', () => {
    expect(registerManualOnReservation(idle, 'bench')).toEqual(idle);
    const r = activatePowerSaving(registerManualOnReservation(idle, 'bench'), DEVICES, cfg);
    expect(r.reservations).toEqual([off('lamp1'), off('bench'), off('lamp2')]);
  });

  it('deactivation clears exemptions; an inactive order demands no cutoff', () => {
    let s = activatePowerSaving(idle, DEVICES, cfg).state;
    s = registerManualOnReservation(s, 'bench');
    const offState = deactivatePowerSaving(s).state;
    expect(offState).toEqual({ active: false, manualOnExemptions: [], cutOffDeviceIds: [] });
    expect(getPowerSavingReservations(offState, DEVICES, cfg)).toEqual([]);
    expect(deactivatePowerSaving(offState)).toEqual({ state: offState, reservations: [] });

    const reactivated = activatePowerSaving(offState, DEVICES, cfg);
    expect(reactivated.reservations).toEqual([off('lamp1'), off('bench'), off('lamp2')]);
    expect(reactivated.state.cutOffDeviceIds).toEqual(CUT);
  });

  it('deactivation reserves switch-ON for every device the order cut off, in cutoff order (ORD-25)', () => {
    const r = deactivatePowerSaving(activatePowerSaving(idle, DEVICES, cfg).state);
    expect(r.state).toEqual({ active: false, manualOnExemptions: [], cutOffDeviceIds: [] });
    expect(r.reservations).toEqual([on('lamp1'), on('bench'), on('lamp2')]);
  });

  it('manually exempted devices are already on: no duplicate restore reservation', () => {
    let s = activatePowerSaving(idle, DEVICES, cfg).state;
    s = registerManualOnReservation(s, 'lamp2');
    s = registerManualOnReservation(s, 'lamp1');
    expect(s.cutOffDeviceIds).toEqual(['bench']);
    expect(deactivatePowerSaving(s).reservations).toEqual([on('bench')]);
  });

  it('temperature devices are never cut off, so never restored, even with a manual ON reservation', () => {
    const s = registerManualOnReservation(activatePowerSaving(idle, DEVICES, cfg).state, 'cool1');
    expect(s.manualOnExemptions).toEqual(['cool1']);
    expect(s.cutOffDeviceIds).toEqual(CUT);
    expect(deactivatePowerSaving(s).reservations).toEqual([on('lamp1'), on('bench'), on('lamp2')]);
  });

  it('the cutoff list is fixed at activation; devices passed later are not restored by this order', () => {
    const s = activatePowerSaving(idle, DEVICES, cfg).state;
    const more: readonly PowerDevice[] = [...DEVICES, { id: 'lamp3', kind: 'lamp' }];
    // the current demand covers the new device ...
    expect(getPowerSavingReservations(s, more, cfg)).toEqual([off('lamp1'), off('bench'), off('lamp2'), off('lamp3')]);
    // ... and a repeated activation changes nothing
    expect(activatePowerSaving(s, more, cfg)).toEqual({ state: s, reservations: [] });
    expect(deactivatePowerSaving(s).reservations).toEqual([on('lamp1'), on('bench'), on('lamp2')]);
  });

  it('does not mutate inputs', () => {
    const s = deepFreeze({ ...idle, manualOnExemptions: [...idle.manualOnExemptions] });
    const devices = deepFreeze(DEVICES.map((d) => ({ ...d })));
    const on = activatePowerSaving(s, devices, cfg);
    const frozenOn = deepFreeze({
      ...on.state,
      manualOnExemptions: [...on.state.manualOnExemptions],
      cutOffDeviceIds: [...on.state.cutOffDeviceIds],
    });
    expect(() => registerManualOnReservation(frozenOn, 'bench')).not.toThrow();
    expect(() => deactivatePowerSaving(frozenOn)).not.toThrow();
    expect(s).toEqual(idle);
    expect(frozenOn.manualOnExemptions).toEqual([]);
    expect(frozenOn.cutOffDeviceIds).toEqual(CUT);
  });
});

describe('3. battle formation muster (combat)', () => {
  const PRESET = { a: p(1, 1), b: p(2, 1), c: p(3, 1), d: p(4, 1) };

  it('peacetime preset: one slot per colonist, re-assigning replaces the tile in place', () => {
    let s = presetOf({ a: p(1, 1), b: p(2, 1) });
    s = assignFormationSlot(s, 'a', p(5, 5));
    expect(s.preset).toEqual([
      { colonistId: 'a', tile: p(5, 5) },
      { colonistId: 'b', tile: p(2, 1) },
    ]);
    s = clearFormationSlot(s, 'b');
    expect(s.preset).toEqual([{ colonistId: 'a', tile: p(5, 5) }]);
    expect(clearFormationSlot(s, 'nobody')).toEqual(s);
    expect(s.active).toBe(false);
    expect(s.deployment).toEqual([]);
    expect(s.drafted).toEqual([]);
  });

  it('muster drafts everyone with a slot to their kill-zone tile, skipping patients and unassigned recruits', () => {
    const s = presetOf(PRESET);
    // d, a: fit + slot => deployed; b: patient; n: new recruit with no slot; c: has a slot but is not present.
    const m = musterBattleFormation(s, [fit('d'), fit('a'), patient('b'), fit('n')], LOCKER);
    expect(m.active).toBe(true);
    expect(m.deployment).toEqual([dep('d', p(4, 1)), dep('a', p(1, 1))]);
    expect(m.drafted).toEqual(['d', 'a']);
    expect(m.preset).toEqual(s.preset);
  });

  it('muster always routes through the combat locker gear swap when a locker and an outfit exist (ORD-36)', () => {
    const s = presetOf(PRESET);
    const m = musterBattleFormation(s, [fit('a'), plain('b')], LOCKER);
    // a: locker + outfit => swap first; b: no combat outfit preset => swap skipped automatically
    expect(m.deployment).toEqual([dep('a', p(1, 1), true), dep('b', p(2, 1), false)]);

    // no combat locker in the base => nobody swaps
    const bare = musterBattleFormation(s, [fit('a'), plain('b')], NO_LOCKER);
    expect(bare.deployment).toEqual([dep('a', p(1, 1), false), dep('b', p(2, 1), false)]);
    expect(bare.drafted).toEqual(['a', 'b']);
  });

  it('PR-W3-2A ORD-37 emergency muster: skipGearSwap = true deploys everyone without the gear swap', () => {
    const s = presetOf(PRESET);
    const emergency = musterBattleFormation(s, [fit('a'), plain('b')], LOCKER, { skipGearSwap: true });
    expect(emergency.deployment).toEqual([dep('a', p(1, 1), false), dep('b', p(2, 1), false)]);
    expect(emergency.drafted).toEqual(['a', 'b']);
    expect(emergency.active).toBe(true);
    // absent / false options = the ORD-36 default (swap through the locker)
    const normal = musterBattleFormation(s, [fit('a'), plain('b')], LOCKER);
    expect(musterBattleFormation(s, [fit('a'), plain('b')], LOCKER, {})).toEqual(normal);
    expect(musterBattleFormation(s, [fit('a'), plain('b')], LOCKER, { skipGearSwap: false })).toEqual(normal);
    expect(normal.deployment).toEqual([dep('a', p(1, 1), true), dep('b', p(2, 1), false)]);
  });

  it('PR-W3-2A ORD-37 options are ignored while already mustered (ORD-33 no-op)', () => {
    const m = musterBattleFormation(presetOf(PRESET), [fit('a')], LOCKER);
    expect(musterBattleFormation(m, [fit('a')], LOCKER, { skipGearSwap: true })).toEqual(m);
  });

  it('after muster a deployed colonist can be moved by hand, which cancels its gear swap; the preset stays fixed', () => {
    const m = musterBattleFormation(presetOf(PRESET), [fit('a'), fit('d')], LOCKER);
    const moved = repositionDeployedColonist(m, 'a', p(9, 9));
    expect(moved.deployment).toEqual([dep('a', p(9, 9), false), dep('d', p(4, 1), true)]);
    expect(moved.preset).toEqual(m.preset);
    expect(moved.drafted).toEqual(m.drafted);

    // re-mustering while active keeps the manual position
    expect(musterBattleFormation(moved, [fit('a'), fit('d')], LOCKER)).toEqual(moved);
  });

  it('cannot reposition colonists that are not deployed, or before muster', () => {
    const s = presetOf(PRESET);
    expect(repositionDeployedColonist(s, 'a', p(9, 9))).toEqual(s);
    const m = musterBattleFormation(s, [fit('a'), patient('b')], LOCKER);
    expect(repositionDeployedColonist(m, 'b', p(9, 9))).toEqual(m);
    expect(repositionDeployedColonist(m, 'n', p(9, 9))).toEqual(m);
  });

  it('dismiss clears the deployment and every draft flag but keeps the preset; the next muster starts from the preset again', () => {
    const m = repositionDeployedColonist(musterBattleFormation(presetOf(PRESET), [fit('a')], LOCKER), 'a', p(9, 9));
    const d = dismissBattleFormation(m);
    expect(d).toEqual({ preset: m.preset, active: false, deployment: [], drafted: [] });
    expect(dismissBattleFormation(d)).toEqual(d);
    expect(musterBattleFormation(d, [fit('a')], LOCKER).deployment).toEqual([dep('a', p(1, 1))]);
  });

  it('editing the preset while mustered does not move deployed colonists', () => {
    const m = musterBattleFormation(presetOf(PRESET), [fit('a')], LOCKER);
    const edited = assignFormationSlot(m, 'a', p(7, 7));
    expect(edited.deployment).toEqual(m.deployment);
    expect(edited.drafted).toEqual(m.drafted);
    expect(edited.active).toBe(true);
    expect(edited.preset[0]).toEqual({ colonistId: 'a', tile: p(7, 7) });
  });

  it('does not mutate inputs', () => {
    const s = deepFreeze(presetOf(PRESET));
    const roster = deepFreeze([fit('a'), patient('b')]);
    const gear = deepFreeze({ ...LOCKER });
    const m = deepFreeze(musterBattleFormation(s, roster, gear));
    expect(() => repositionDeployedColonist(m, 'a', p(0, 0))).not.toThrow();
    expect(() => assignFormationSlot(m, 'z', p(0, 0))).not.toThrow();
    expect(() => clearFormationSlot(m, 'a')).not.toThrow();
    expect(() => dismissBattleFormation(m)).not.toThrow();
    expect(() => setColonistDrafted(m, 'a', false)).not.toThrow();
    expect(() => setColonistDrafted(m, 'z', true)).not.toThrow();
    expect(m.deployment).toEqual([dep('a', p(1, 1))]);
    expect(m.drafted).toEqual(['a']);
  });
});

describe('3. battle formation — single draft flag & individual toggle (ORD-38)', () => {
  const PRESET = { a: p(1, 1), b: p(2, 1) };
  const idle = createOrdersState().battleFormation;

  it('the individual toggle drafts / undrafts one colonist without mustering', () => {
    const one = setColonistDrafted(idle, 'x', true);
    expect(one).toEqual({ ...idle, drafted: ['x'] });
    expect(one.active).toBe(false);
    expect(setColonistDrafted(one, 'x', true)).toEqual(one); // already drafted => unchanged
    expect(setColonistDrafted(one, 'y', false)).toEqual(one); // not drafted => unchanged
    expect(setColonistDrafted(one, 'x', false)).toEqual(idle);
  });

  it('muster turns the flag ON for every deployed colonist and keeps earlier individual drafts', () => {
    let s = presetOf(PRESET);
    s = setColonistDrafted(s, 'x', true); // individually drafted, no preset slot
    s = setColonistDrafted(s, 'b', true); // individually drafted, has a slot
    const m = musterBattleFormation(s, [fit('a'), fit('b'), fit('x')], LOCKER);
    expect(m.deployment).toEqual([dep('a', p(1, 1)), dep('b', p(2, 1))]);
    expect(m.drafted).toEqual(['x', 'b', 'a']);
  });

  it('undrafting a mustered colonist also removes it from the deployment; the order stays active', () => {
    const m = musterBattleFormation(presetOf(PRESET), [fit('a'), fit('b')], LOCKER);
    const s = setColonistDrafted(m, 'a', false);
    expect(s.active).toBe(true);
    expect(s.drafted).toEqual(['b']);
    expect(s.deployment).toEqual([dep('b', p(2, 1))]);
    expect(s.preset).toEqual(m.preset);
  });

  it('drafting during a muster adds the flag only (no tile is assigned)', () => {
    const m = musterBattleFormation(presetOf(PRESET), [fit('a')], LOCKER);
    const s = setColonistDrafted(m, 'b', true);
    expect(s.drafted).toEqual(['a', 'b']);
    expect(s.deployment).toEqual(m.deployment);
    expect(s.active).toBe(true);
  });

  it('dismissing the muster turns every flag OFF, including individual drafts', () => {
    let s = setColonistDrafted(presetOf(PRESET), 'x', true);
    s = musterBattleFormation(s, [fit('a')], LOCKER);
    expect(s.drafted).toEqual(['x', 'a']);
    expect(dismissBattleFormation(s).drafted).toEqual([]);
  });
});

describe('4. shelter in place (safety) — auto safe zone', () => {
  it('a fully walled room: every enclosed indoor tile', () => {
    expect(computeAutoSafeZone(ROOM)).toEqual(ROOM_SAFE);
  });

  it('doors count as enclosure and the door tile belongs to the building; outdoor tiles never do', () => {
    expect(computeAutoSafeZone(ROOM_WITH_DOOR)).toEqual(ROOM_WITH_DOOR_SAFE);
  });

  it('a wall with a gap encloses nothing', () => {
    expect(computeAutoSafeZone(OPEN_U)).toEqual([]);
  });

  it('rooms joined by an internal door form one building (no corridor needed)', () => {
    expect(computeAutoSafeZone(TWO_ROOMS_ONE_BUILDING)).toEqual(TWO_ROOMS_ONE_BUILDING_SAFE);
  });

  it('two separate buildings are joined by the shortest 1-tile corridor', () => {
    expect(computeAutoSafeZone(TWO_BUILDINGS)).toEqual(TWO_BUILDINGS_SAFE);
  });

  it('three buildings in a chain are joined through the middle building', () => {
    expect(computeAutoSafeZone(THREE_BUILDINGS)).toEqual(THREE_BUILDINGS_SAFE);
  });

  it('an unreachable (doorless) building is still indoor but gets no corridor', () => {
    expect(computeAutoSafeZone(DOORLESS_NEIGHBOUR)).toEqual(DOORLESS_NEIGHBOUR_SAFE);
  });

  it('no walls at all => empty safe zone', () => {
    expect(computeAutoSafeZone(grid(['....', '....']))).toEqual([]);
  });

  it('does not mutate the grid', () => {
    const g = deepFreeze({ ...TWO_BUILDINGS, tiles: [...TWO_BUILDINGS.tiles] });
    expect(() => computeAutoSafeZone(g)).not.toThrow();
  });
});

describe('4. shelter in place (safety) — auto vs manual lock', () => {
  const idle: ShelterState = createOrdersState().shelter;

  it('auto mode: activation computes the zone and refresh follows structure changes', () => {
    const on = activateShelter(idle, ROOM);
    expect(on).toEqual({ active: true, mode: 'auto', safeZone: ROOM_SAFE });
    expect(activateShelter(on, TWO_BUILDINGS)).toEqual(on); // already active => unchanged

    const rebuilt = refreshShelterZone(on, ROOM_WITH_DOOR);
    expect(rebuilt).toEqual({ active: true, mode: 'auto', safeZone: ROOM_WITH_DOOR_SAFE });

    // refresh also works while the order is inactive (zone is kept up to date in peacetime)
    expect(refreshShelterZone(idle, ROOM)).toEqual({ active: false, mode: 'auto', safeZone: ROOM_SAFE });
  });

  it('adding a tile switches to manual immediately; the result is unique and row-major sorted', () => {
    const auto = refreshShelterZone(idle, ROOM);
    const s = addSafeZoneTiles(auto, [p(6, 5), p(0, 0), p(6, 5), p(2, 2)]);
    expect(s.mode).toBe('manual');
    expect(s.safeZone).toEqual([p(0, 0), ...ROOM_SAFE, p(6, 5)]);
  });

  it('removing a tile switches to manual immediately', () => {
    const auto = refreshShelterZone(idle, ROOM);
    const s = removeSafeZoneTiles(auto, [p(2, 2), p(4, 3)]);
    expect(s.mode).toBe('manual');
    expect(s.safeZone).toEqual([p(3, 2), p(4, 2), p(2, 3), p(3, 3)]);
  });

  it('any manual edit counts, even one that does not change the tiles', () => {
    const auto = refreshShelterZone(idle, ROOM);
    expect(addSafeZoneTiles(auto, [p(2, 2)])).toEqual({ ...auto, mode: 'manual' });
    expect(removeSafeZoneTiles(auto, [p(0, 0)])).toEqual({ ...auto, mode: 'manual' });
  });

  it('manual mode is permanent: later structure changes never overwrite the zone', () => {
    const manual = addSafeZoneTiles(refreshShelterZone(idle, ROOM), [p(0, 0)]);
    expect(refreshShelterZone(manual, TWO_BUILDINGS)).toEqual(manual);

    const on = activateShelter(manual, THREE_BUILDINGS);
    expect(on).toEqual({ ...manual, active: true });

    const offAgain = deactivateShelter(on);
    expect(offAgain).toEqual(manual);
    expect(deactivateShelter(offAgain)).toEqual(offAgain);
    expect(refreshShelterZone(activateShelter(offAgain, TWO_BUILDINGS), TWO_BUILDINGS).safeZone).toEqual(
      manual.safeZone,
    );
  });

  it('deactivation keeps an auto zone and mode', () => {
    const on = activateShelter(idle, ROOM);
    expect(deactivateShelter(on)).toEqual({ active: false, mode: 'auto', safeZone: ROOM_SAFE });
  });

  it('does not mutate inputs', () => {
    const auto = refreshShelterZone(idle, ROOM);
    const frozen = deepFreeze({ ...auto, safeZone: auto.safeZone.map((t) => ({ ...t })) });
    const tiles = deepFreeze([p(0, 0)]);
    expect(() => addSafeZoneTiles(frozen, tiles)).not.toThrow();
    expect(() => removeSafeZoneTiles(frozen, tiles)).not.toThrow();
    expect(() => activateShelter(frozen, ROOM)).not.toThrow();
    expect(() => refreshShelterZone(frozen, ROOM_WITH_DOOR)).not.toThrow();
    expect(frozen).toEqual(auto);
  });
});


describe('5. ration override (food)', () => {
  const idle: RationOverrideState = createOrdersState().rationOverride;
  const POLICIES: readonly FoodPolicy[] = ['feast', 'standard', 'ration'];

  it('feast and survival are one mutually exclusive order; none releases it (ORD-50~52)', () => {
    const feast = setRationOverride(idle, 'feast');
    expect(feast).toEqual({ mode: 'feast' });
    const survival = setRationOverride(feast, 'survival'); // pressing the other button switches directly
    expect(survival).toEqual({ mode: 'survival' });
    expect(setRationOverride(survival, 'feast')).toEqual({ mode: 'feast' });
    expect(setRationOverride(survival, 'survival')).toEqual(survival);
    expect(setRationOverride(survival, 'none')).toEqual({ mode: 'none' });
    expect(setRationOverride(idle, 'none')).toEqual(idle);
  });

  it('read-time override: feast / survival win over every personal policy; none returns the personal one', () => {
    const feast = setRationOverride(idle, 'feast');
    const survival = setRationOverride(idle, 'survival');
    for (const personal of POLICIES) {
      expect(getEffectiveFoodPolicy(personal, idle)).toBe(personal);
      expect(getEffectiveFoodPolicy(personal, feast)).toBe('feast');
      expect(getEffectiveFoodPolicy(personal, survival)).toBe('ration'); // W2-2: 생존 배급령 -> 절식 (RATION_OVERRIDE_POLICY)
    }
  });

  it('releasing returns everyone to their untouched personal policy at once', () => {
    const personal: Record<string, FoodPolicy> = { a: 'standard', b: 'ration', c: 'feast' };
    const released = setRationOverride(setRationOverride(idle, 'feast'), 'none');
    for (const [id, policy] of Object.entries(personal)) {
      expect(getEffectiveFoodPolicy(policy, released)).toBe(personal[id]);
    }
  });

  it('does not mutate inputs', () => {
    const frozen = deepFreeze({ ...idle });
    expect(() => setRationOverride(frozen, 'survival')).not.toThrow();
    expect(() => getEffectiveFoodPolicy('standard', frozen)).not.toThrow();
    expect(frozen).toEqual(idle);
  });
});
