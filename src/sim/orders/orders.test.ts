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
  getPowerSavingReservations,
  musterBattleFormation,
  refreshShelterZone,
  registerManualOnReservation,
  removeSafeZoneTiles,
  repositionDeployedColonist,
} from './index';
import type {
  BattleFormationState,
  GridTileKind,
  MusterCandidate,
  OrdersApi,
  OrdersGrid,
  OrdersState,
  PowerDevice,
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

// --- battle formation -------------------------------------------------------

function presetOf(slots: Record<string, TilePos>): BattleFormationState {
  let s = createOrdersState().battleFormation;
  for (const [id, tile] of Object.entries(slots)) s = assignFormationSlot(s, id, tile);
  return s;
}
const fit = (id: string): MusterCandidate => ({ id, isPatient: false });
const patient = (id: string): MusterCandidate => ({ id, isPatient: true });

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
    });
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
      powerSaving: { active: false, manualOnExemptions: [] },
      battleFormation: { preset: [], active: false, deployment: [] },
      shelter: { active: false, mode: 'auto', safeZone: [] },
    });
    expect(getActiveOrders(s)).toEqual([]);
  });

  it('getActiveOrders lists active orders in fixed ORDER_IDS order', () => {
    const base = createOrdersState();
    const s: OrdersState = {
      ...base,
      shelter: activateShelter(base.shelter, ROOM),
      emergencyWork: activateEmergencyWork(base.emergencyWork, { activePresetId: 'day' }, cfg).state,
      battleFormation: musterBattleFormation(base.battleFormation, []),
    };
    expect(getActiveOrders(s)).toEqual(['emergencyWork', 'battleFormation', 'shelter']);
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
    expect(r.state).toEqual({ active: true, manualOnExemptions: [] });
    expect(r.reservations).toEqual([off('lamp1'), off('bench'), off('lamp2')]);
  });

  it('a manual ON reservation while active exempts that device from the cutoff', () => {
    const on = activatePowerSaving(idle, DEVICES, cfg).state;
    const s = registerManualOnReservation(on, 'bench');
    expect(s).toEqual({ active: true, manualOnExemptions: ['bench'] });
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
    const offState = deactivatePowerSaving(s);
    expect(offState).toEqual({ active: false, manualOnExemptions: [] });
    expect(getPowerSavingReservations(offState, DEVICES, cfg)).toEqual([]);
    expect(deactivatePowerSaving(offState)).toEqual(offState);

    const reactivated = activatePowerSaving(offState, DEVICES, cfg);
    expect(reactivated.reservations).toEqual([off('lamp1'), off('bench'), off('lamp2')]);
  });

  it('does not mutate inputs', () => {
    const s = deepFreeze({ ...idle, manualOnExemptions: [...idle.manualOnExemptions] });
    const devices = deepFreeze(DEVICES.map((d) => ({ ...d })));
    const on = activatePowerSaving(s, devices, cfg);
    const frozenOn = deepFreeze({ ...on.state, manualOnExemptions: [...on.state.manualOnExemptions] });
    expect(() => registerManualOnReservation(frozenOn, 'bench')).not.toThrow();
    expect(() => deactivatePowerSaving(frozenOn)).not.toThrow();
    expect(s).toEqual(idle);
    expect(frozenOn.manualOnExemptions).toEqual([]);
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
  });

  it('muster drafts everyone with a slot to their kill-zone tile, skipping patients and unassigned recruits', () => {
    const s = presetOf(PRESET);
    // d, a: fit + slot => deployed; b: patient; n: new recruit with no slot; c: has a slot but is not present.
    const m = musterBattleFormation(s, [fit('d'), fit('a'), patient('b'), fit('n')]);
    expect(m.active).toBe(true);
    expect(m.deployment).toEqual([
      { colonistId: 'd', tile: p(4, 1) },
      { colonistId: 'a', tile: p(1, 1) },
    ]);
    expect(m.preset).toEqual(s.preset);
  });

  it('after muster a deployed colonist can be moved by hand; the preset stays fixed', () => {
    const m = musterBattleFormation(presetOf(PRESET), [fit('a'), fit('d')]);
    const moved = repositionDeployedColonist(m, 'a', p(9, 9));
    expect(moved.deployment).toEqual([
      { colonistId: 'a', tile: p(9, 9) },
      { colonistId: 'd', tile: p(4, 1) },
    ]);
    expect(moved.preset).toEqual(m.preset);

    // re-mustering while active keeps the manual position
    expect(musterBattleFormation(moved, [fit('a'), fit('d')])).toEqual(moved);
  });

  it('cannot reposition colonists that are not deployed, or before muster', () => {
    const s = presetOf(PRESET);
    expect(repositionDeployedColonist(s, 'a', p(9, 9))).toEqual(s);
    const m = musterBattleFormation(s, [fit('a'), patient('b')]);
    expect(repositionDeployedColonist(m, 'b', p(9, 9))).toEqual(m);
    expect(repositionDeployedColonist(m, 'n', p(9, 9))).toEqual(m);
  });

  it('dismiss clears the deployment but keeps the preset; the next muster starts from the preset again', () => {
    const m = repositionDeployedColonist(musterBattleFormation(presetOf(PRESET), [fit('a')]), 'a', p(9, 9));
    const d = dismissBattleFormation(m);
    expect(d).toEqual({ preset: m.preset, active: false, deployment: [] });
    expect(dismissBattleFormation(d)).toEqual(d);
    expect(musterBattleFormation(d, [fit('a')]).deployment).toEqual([{ colonistId: 'a', tile: p(1, 1) }]);
  });

  it('editing the preset while mustered does not move deployed colonists', () => {
    const m = musterBattleFormation(presetOf(PRESET), [fit('a')]);
    const edited = assignFormationSlot(m, 'a', p(7, 7));
    expect(edited.deployment).toEqual(m.deployment);
    expect(edited.active).toBe(true);
    expect(edited.preset[0]).toEqual({ colonistId: 'a', tile: p(7, 7) });
  });

  it('does not mutate inputs', () => {
    const s = deepFreeze(presetOf(PRESET));
    const roster = deepFreeze([fit('a'), patient('b')]);
    const m = deepFreeze(musterBattleFormation(s, roster));
    expect(() => repositionDeployedColonist(m, 'a', p(0, 0))).not.toThrow();
    expect(() => assignFormationSlot(m, 'z', p(0, 0))).not.toThrow();
    expect(() => clearFormationSlot(m, 'a')).not.toThrow();
    expect(() => dismissBattleFormation(m)).not.toThrow();
    expect(m.deployment).toEqual([{ colonistId: 'a', tile: p(1, 1) }]);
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
