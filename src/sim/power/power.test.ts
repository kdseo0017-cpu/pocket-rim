import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG as BUILD_CONFIG_REAL } from '../../data/buildConfig';
import { POWER_CONFIG } from '../../data/powerConfig';
import { WEATHER_CONFIG } from '../../data/weatherConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { computeBuildingIdByTile } from '../map';
import type {
  BuildingId,
  BuildingInstance,
  BuildingKindId,
  BuildingStateValue,
  MapState,
  Rotation,
  StructureKind,
  StructureLayer,
} from '../map/types';
import {
  computePowerGrid,
  conductsAt,
  dischargeBatteriesForSupport,
  getPowerRole,
  getSupportAvailableEnergy,
  getPowerSummary,
  getShedOrder,
  readPowerSlots,
  runPowerHour,
  shelterBatteryHoursLeft,
  solarFactor,
  writePowerSlots,
} from './index';
import type { PowerConfig, PowerEventDraft, PowerHourConfig, PowerHourInput, PowerSlots } from './types';

// ---------------------------------------------------------------------------
// Fixtures: a small hand-made map (12 x 10, hatch at (1, 1)).
// ---------------------------------------------------------------------------

/**
 * Overhaul R0 (MAP-92) deleted the lamp (1x1, −1 ⚡, not load-shed protected). These tests keep its role with a
 * fixture stand-in: the alarm radar (1x1, unprotected consumer) with its power delta set to the old lamp value −1.
 * Fixture choice only — the real radar keeps its own delta.
 */
const LAMP: BuildingKindId = 'alarmRadar';
const BUILD_CONFIG = {
  ...BUILD_CONFIG_REAL,
  buildings: { ...BUILD_CONFIG_REAL.buildings, [LAMP]: { ...BUILD_CONFIG_REAL.buildings[LAMP], powerDelta: -1 } },
};

const W = 12;
const H = 10;
const TPH = WORLD_CONFIG.ticksPerGameHour;
const idx = (x: number, y: number): number => y * W + x;
const cfg: PowerHourConfig = { power: POWER_CONFIG, build: BUILD_CONFIG, rain: WEATHER_CONFIG.rain };
const gen = POWER_CONFIG.fuelGenerators.woodGenerator!;
const solar = POWER_CONFIG.solarPanels.solarPanel!;
const bat = POWER_CONFIG.batteries.battery!;
const delta = (kind: BuildingKindId): number => BUILD_CONFIG.buildings[kind].powerDelta;
const SHELTER_GONE = POWER_CONFIG.shelterBattery.durationHours * TPH;
/** PWR-16 (PR-W3-0.5): charge efficiency η and self-discharge k of the battery kind. */
const ETA = bat.efficiency;
const K = bat.selfDischargePerHour;
/** PWR-16: one hour of self-discharge ('누전'), applied before the hour's charge / discharge. */
const leak = (stored: number): number => stored * (1 - K);

function blankMap(): MapState {
  const n = W * H;
  const nulls = (): null[] => new Array<null>(n).fill(null);
  return {
    width: W,
    height: H,
    terrain: new Array(n).fill('soil'),
    objects: nulls(),
    structures: { building: nulls(), floor: nulls(), roof: nulls(), wire: nulls() },
    buildingsById: {},
    nextBuildingSeq: 1,
    buildingIdByTile: new Int32Array(n).fill(-1),
    blueprints: {},
    designations: {},
    ruinParts: {},
    ruinTextile: {},
    ruinClusterByTile: {},
    hatchIndex: idx(1, 1),
    orbitalBeamNodeAnchors: [],
    lastPlacement: [],
    dirtyFlags: { nav: false, room: false, power: false },
    structureHp: {},
    facingByTile: {},
    roomIdByTile: new Int32Array(n).fill(-1),
    rooms: [],
  };
}

function withStructures(map: MapState, layer: StructureLayer, kind: StructureKind, tiles: readonly [number, number][]): MapState {
  const cells = [...map.structures[layer]];
  for (const [x, y] of tiles) cells[idx(x, y)] = kind;
  return { ...map, structures: { ...map.structures, [layer]: cells } };
}

const row = (y: number, x0: number, x1: number): [number, number][] =>
  Array.from({ length: x1 - x0 + 1 }, (_, k) => [x0 + k, y] as [number, number]);

interface Spec {
  readonly kind: BuildingKindId;
  readonly x: number;
  readonly y: number;
  readonly rotation?: Rotation;
  readonly enabled?: boolean;
  readonly state?: Readonly<Record<string, BuildingStateValue>>;
}

function withBuildings(map: MapState, specs: readonly Spec[]): MapState {
  let buildingsById: Record<BuildingId, BuildingInstance> = { ...map.buildingsById };
  let seq = map.nextBuildingSeq;
  for (const s of specs) {
    buildingsById = {
      ...buildingsById,
      [seq]: {
        id: seq,
        kind: s.kind,
        anchorTile: idx(s.x, s.y),
        rotation: s.rotation ?? 0,
        enabled: s.enabled ?? true,
        state: s.state ?? {},
      },
    };
    seq++;
  }
  const next: MapState = { ...map, buildingsById, nextBuildingSeq: seq };
  return { ...next, buildingIdByTile: computeBuildingIdByTile(next, BUILD_CONFIG) };
}

function input(map: MapState, patch: Partial<Omit<PowerHourInput, 'map' | 'grid'>> = {}): PowerHourInput {
  return {
    map,
    grid: computePowerGrid(map, BUILD_CONFIG, POWER_CONFIG),
    tick: 0,
    hourOfDay: 12,
    raining: false,
    ticksPerGameHour: TPH,
    ...patch,
  };
}

const slots = (map: MapState, buildingsById: Readonly<Record<number, BuildingInstance>>, id: number): PowerSlots =>
  readPowerSlots(buildingsById[id] ?? map.buildingsById[id]!, POWER_CONFIG);

const kinds = (events: readonly PowerEventDraft[]): string[] => events.map((e) => e.kind);

/** Hatch net base: wire along y = 1 from x = 2..10 (hatch at (1, 1) conducts), panel at (1, 2). */
function hatchNetBase(): MapState {
  return withStructures(blankMap(), 'wire', 'wire', row(1, 2, 10));
}

// ---------------------------------------------------------------------------

describe('PWR config spec (fixed values live only here)', () => {
  it('PWR [F] values: shelter battery, outputs, overdrive, battery, shedding, rain', () => {
    expect(POWER_CONFIG.shelterBattery.output).toBe(10);
    expect(POWER_CONFIG.shelterBattery.durationHours).toBe(360);
    expect(POWER_CONFIG.shelterBattery.durationHours * TPH).toBe(135_000);
    expect(POWER_CONFIG.shelterBattery.warnHoursLeft).toEqual([72, 24]);
    expect(delta('woodGenerator')).toBe(10);
    expect(delta('solarPanel')).toBe(16);
    expect(gen.overdrive.outputMultiplier).toBe(1.4);
    expect(gen.overdrive.fuelMultiplier).toBe(2);
    expect(gen.heatWarnRatio).toBe(0.8);
    expect(gen.fuelItem).toBe('wood');
    expect(bat.capacity).toBe(120);
    expect(bat.lowWarnRatio).toBe(0.2);
    expect(POWER_CONFIG.loadShed.restartCooldownHours).toBe(1);
    expect(POWER_CONFIG.loadShed.protectedKinds).toEqual(['cooler', 'heater']);
    expect(POWER_CONFIG.loadShed.referenceKinds).toEqual(['powerPanel']);
    expect(WEATHER_CONFIG.rain.solarMultiplier).toBe(0.8);
    expect(WEATHER_CONFIG.rain.batteryShortDamage).toBe(0.3);
  });

  it('PR-W3-0.5 battery physics (director 2026-12-07, OQ-108 revised): η 0.80, self-discharge 1.5%/h, support reserve 20%', () => {
    expect(bat.efficiency).toBe(0.8);
    expect(bat.selfDischargePerHour).toBe(0.015);
    expect(bat.supportReserveRatio).toBe(0.2);
    // OQ-320 revised: at most 96 🔋 of one full battery is usable by the combat [기지 지원].
    expect(bat.capacity * (1 - bat.supportReserveRatio)).toBeCloseTo(96, 9);
    // Natural ceiling E_eq = η × S / k: a steady 1 ⚡ surplus settles near 53.3 🔋 (below one battery's capacity).
    expect((bat.efficiency * 1) / bat.selfDischargePerHour).toBeCloseTo(160 / 3, 9);
  });
});

describe('PWR-01 conduction', () => {
  it('walls, doors, floors, wires, conducting buildings and the hatch conduct; roofs, bare tiles and beds do not', () => {
    let m = withStructures(blankMap(), 'building', 'wall', [[3, 3]]);
    m = withStructures(m, 'building', 'door', [[4, 3]]);
    m = withStructures(m, 'floor', 'floor', [[5, 3]]);
    m = withStructures(m, 'wire', 'wire', [[6, 3]]);
    m = withStructures(m, 'roof', 'roof', [[7, 3]]);
    m = withBuildings(m, [
      { kind: 'woodGenerator', x: 3, y: 6 },
      { kind: 'bed', x: 8, y: 6 },
    ]);
    for (const [x, y] of [[3, 3], [4, 3], [5, 3], [6, 3], [1, 1], [3, 6], [4, 7]] as const) {
      expect(conductsAt(m, idx(x, y), BUILD_CONFIG), `(${x},${y})`).toBe(true);
    }
    for (const [x, y] of [[7, 3], [0, 0], [8, 6], [8, 7]] as const) {
      expect(conductsAt(m, idx(x, y), BUILD_CONFIG), `(${x},${y})`).toBe(false);
    }
  });
});

describe('PWR-02 power grid', () => {
  it('numbers nets by smallest tile, joins 4-neighbours only, lists buildings and picks the reference tile', () => {
    let m = hatchNetBase();
    // A second net: an isolated generator + lamp (no hatch, no panel).
    m = withBuildings(m, [
      { kind: 'powerPanel', x: 1, y: 2 },
      { kind: LAMP, x: 5, y: 2 },
      { kind: 'woodGenerator', x: 2, y: 6 },
      { kind: LAMP, x: 4, y: 6 },
      { kind: LAMP, x: 9, y: 9 }, // alone
    ]);
    // A diagonal-only wire does not connect: (4, 8) is diagonal to the generator tile (3, 7).
    m = withStructures(m, 'wire', 'wire', [[4, 8]]);
    const g = computePowerGrid(m, BUILD_CONFIG, POWER_CONFIG);
    expect(g.netByTile).toBeInstanceOf(Int32Array);
    expect(g.netByTile.length).toBe(W * H);
    expect(g.netByTile[idx(0, 0)]).toBe(-1);

    const hatchNet = g.netByTile[idx(1, 1)]!;
    const genNet = g.netByTile[idx(2, 6)]!;
    const lone = g.netByTile[idx(9, 9)]!;
    const diag = g.netByTile[idx(4, 8)]!;
    expect([hatchNet, genNet, diag, lone]).toEqual([0, 1, 2, 3]);
    expect(g.nets.map((n) => n.id)).toEqual([0, 1, 2, 3]);

    expect(g.netByTile[idx(10, 1)]).toBe(hatchNet);
    expect(g.netByTile[idx(5, 2)]).toBe(hatchNet);
    expect(g.netByTile[idx(4, 6)]).toBe(genNet);
    expect(g.netByTile[idx(3, 7)]).toBe(genNet);

    const n0 = g.nets[0]!;
    expect(n0.hasHatch).toBe(true);
    expect(n0.buildingIds).toEqual([1, 2]);
    expect(n0.referenceTile).toBe(idx(1, 2)); // the panel
    expect(n0.firstTile).toBe(idx(1, 1));
    expect(n0.tileCount).toBe(1 + 9 + 1 + 1); // hatch + wires + panel + lamp

    const n1 = g.nets[1]!;
    expect(n1.hasHatch).toBe(false);
    expect(n1.buildingIds).toEqual([3, 4]);
    expect(n1.referenceTile).toBe(idx(2, 6)); // no panel, no hatch -> first tile
    expect(n1.tileCount).toBe(5);
  });

  it('roofs do not conduct and the hatch is the reference without a panel; pure', () => {
    let m = withStructures(blankMap(), 'wire', 'wire', [[2, 1]]);
    m = withStructures(m, 'roof', 'roof', [[3, 1]]);
    m = withStructures(m, 'wire', 'wire', [[4, 1]]);
    const before = JSON.stringify({ ...m, buildingIdByTile: [...m.buildingIdByTile] });
    const g = computePowerGrid(m, BUILD_CONFIG, POWER_CONFIG);
    expect(g.netByTile[idx(3, 1)]).toBe(-1);
    expect(g.netByTile[idx(2, 1)]).not.toBe(g.netByTile[idx(4, 1)]);
    expect(g.nets[0]!.referenceTile).toBe(idx(1, 1));
    expect(JSON.stringify({ ...m, buildingIdByTile: [...m.buildingIdByTile] })).toBe(before);
    expect(computePowerGrid(m, BUILD_CONFIG, POWER_CONFIG)).toEqual(g);
  });

  it('the reference kind comes from loadShed.referenceKinds, never from the kind id (ARCH-18)', () => {
    const m = withBuildings(hatchNetBase(), [{ kind: 'powerPanel', x: 1, y: 2 }]);
    expect(computePowerGrid(m, BUILD_CONFIG, POWER_CONFIG).nets[0]!.referenceTile).toBe(idx(1, 2));
    const noPanel: PowerConfig = { ...POWER_CONFIG, loadShed: { ...POWER_CONFIG.loadShed, referenceKinds: [] } };
    expect(computePowerGrid(m, BUILD_CONFIG, noPanel).nets[0]!.referenceTile).toBe(idx(1, 1)); // hatch
    const lampRef: PowerConfig = { ...POWER_CONFIG, loadShed: { ...POWER_CONFIG.loadShed, referenceKinds: [LAMP] } };
    const withLamp = withBuildings(hatchNetBase(), [
      { kind: 'powerPanel', x: 1, y: 2 },
      { kind: LAMP, x: 6, y: 2 },
    ]);
    expect(computePowerGrid(withLamp, BUILD_CONFIG, lampRef).nets[0]!.referenceTile).toBe(idx(6, 2));
  });
});

describe('PWR-04/05 roles and slots', () => {
  it('roles come from the registries', () => {
    const role = (k: BuildingKindId) => getPowerRole(k, POWER_CONFIG, BUILD_CONFIG);
    expect(role('woodGenerator')).toBe('fuelGenerator');
    expect(role('solarPanel')).toBe('solar');
    expect(role('battery')).toBe('battery');
    expect(role(LAMP)).toBe('consumer');
    expect(role('cooler')).toBe('consumer');
    expect(role('heater')).toBe('consumer');
    expect(role('electricStove')).toBe('consumer');
    expect(role('powerPanel')).toBe('none');
    expect(role('vent')).toBe('none');
    expect(role('bed')).toBe('none');
  });

  it('missing or wrongly typed slots read as defaults; writes merge and keep identity when unchanged', () => {
    const b: BuildingInstance = { id: 1, kind: 'woodGenerator', anchorTile: 0, rotation: 0, enabled: true, state: { fuel: 'x', heat: 0.5 } };
    expect(readPowerSlots(b, POWER_CONFIG)).toEqual({
      fuel: 0,
      overdrive: false,
      autoRefuel: POWER_CONFIG.autoRefuelDefault,
      heat: 0.5,
      stored: 0,
      durability: 1,
      broken: false,
      repairRequested: false,
      powered: false,
      shed: false,
      restartTick: 0,
      output: 0,
    });
    const w = writePowerSlots(b, { fuel: 7 });
    expect(w).not.toBe(b);
    expect(w.state).toEqual({ fuel: 7, heat: 0.5 });
    expect(b.state).toEqual({ fuel: 'x', heat: 0.5 });
    expect(writePowerSlots(w, { fuel: 7, heat: 0.5 })).toBe(w);
  });
});

describe('PWR-10 shelter battery pack (OQ-121)', () => {
  it('counts down from 360 h by elapsed whole hours and never recharges', () => {
    const left = (t: number) => shelterBatteryHoursLeft(t, TPH, POWER_CONFIG);
    expect(left(0)).toBe(360);
    expect(left(TPH - 1)).toBe(360);
    expect(left(TPH)).toBe(359);
    expect(left(359 * TPH)).toBe(1);
    expect(left(SHELTER_GONE)).toBe(0);
    expect(left(SHELTER_GONE * 3)).toBe(0);
  });

  it('warns at 72 h and 24 h left and reports depletion exactly at hour 360', () => {
    const m = hatchNetBase();
    const at = (h: number) => kinds(runPowerHour(input(m, { tick: h * TPH }), cfg).events);
    expect(at(288)).toEqual(['shelterBatteryLow']);
    expect(runPowerHour(input(m, { tick: 288 * TPH }), cfg).events[0]).toEqual({ kind: 'shelterBatteryLow', payload: { hoursLeft: 72 } });
    expect(runPowerHour(input(m, { tick: 336 * TPH }), cfg).events[0]).toEqual({ kind: 'shelterBatteryLow', payload: { hoursLeft: 24 } });
    expect(at(287)).toEqual([]);
    expect(at(360)).toEqual(['shelterBatteryDepleted']);
    expect(at(361)).toEqual([]);
  });
});

describe('PWR-13 solar daylight curve', () => {
  it('is a half sine between sunrise and sunset and 0 at night', () => {
    expect(solarFactor(12, solar)).toBeCloseTo(1, 12);
    expect(solarFactor(solar.sunriseHour, solar)).toBeCloseTo(0, 12);
    expect(solarFactor(solar.sunsetHour, solar)).toBeCloseTo(0, 12);
    expect(solarFactor(9, solar)).toBeCloseTo(Math.sin(Math.PI / 4), 12);
    expect(solarFactor(0, solar)).toBe(0);
    expect(solarFactor(3, solar)).toBe(0);
    expect(solarFactor(21, solar)).toBe(0);
  });
});

// Load-shedding layout on the hatch net (reference = panel at (1, 2)):
//   A lamp (3,2) d2 · B heater (5,2) d4 · C lamp (7,0) d8 · D heater (9,2) d8 · E lamp (10,0) d11
//   F lamp (6,2) d5 · G lamp (4,0) d5
function shedMap(): MapState {
  return withBuildings(hatchNetBase(), [
    { kind: 'powerPanel', x: 1, y: 2 }, // 1
    { kind: LAMP, x: 3, y: 2 }, // 2 A
    { kind: 'heater', x: 5, y: 2 }, // 3 B
    { kind: LAMP, x: 7, y: 0 }, // 4 C
    { kind: 'heater', x: 9, y: 2 }, // 5 D
    { kind: LAMP, x: 10, y: 0 }, // 6 E
    { kind: LAMP, x: 6, y: 2 }, // 7 F
    { kind: LAMP, x: 4, y: 0 }, // 8 G
  ]);
}

describe('PWR-22 load-shedding order (OQ-120)', () => {
  it('farthest first; equal distance: unprotected before cooler / heater, then larger tile index first', () => {
    const m = shedMap();
    expect(getShedOrder([2, 3, 4, 5, 6, 7, 8], idx(1, 2), m, POWER_CONFIG)).toEqual([6, 4, 5, 7, 8, 3, 2]);
    const ids = [8, 7, 6, 5, 4, 3, 2];
    expect(getShedOrder(ids, idx(1, 2), m, POWER_CONFIG)).toEqual([6, 4, 5, 7, 8, 3, 2]);
    expect(ids).toEqual([8, 7, 6, 5, 4, 3, 2]); // not sorted in place
    expect(getShedOrder([2, 99], idx(1, 2), m, POWER_CONFIG)).toEqual([2]);
  });
});

describe('PWR-20 hourly balance', () => {
  it('with no supply every consumer is shed in shedding order', () => {
    const m = shedMap();
    const r = runPowerHour(input(m, { tick: SHELTER_GONE + 1 * TPH }), cfg);
    const shed = r.events.filter((e) => e.kind === 'powerShed');
    expect(shed.map((e) => (e.payload as { buildingId: number }).buildingId)).toEqual([6, 4, 5, 7, 8, 3, 2]);
    expect(shed[0]).toEqual({ kind: 'powerShed', payload: { buildingId: 6, building: LAMP, x: 10, y: 0 } });
    const t = SHELTER_GONE + TPH;
    for (const id of [2, 3, 4, 5, 6, 7, 8]) {
      const s = slots(m, r.buildingsById, id);
      expect(s.powered).toBe(false);
      expect(s.shed).toBe(true);
      expect(s.restartTick).toBe(t + POWER_CONFIG.loadShed.restartCooldownHours * TPH);
    }
  });

  it('sheds only until the remaining demand fits; the rest is powered', () => {
    const m = shedMap();
    // Supply = shelter 10; demand = 5 lamps + 2 heaters.
    const demand = -5 * delta(LAMP) - 2 * delta('heater');
    expect(demand).toBe(11);
    const r = runPowerHour(input(m), cfg);
    expect(kinds(r.events)).toEqual(['powerShed']);
    expect(slots(m, r.buildingsById, 6).shed).toBe(true);
    for (const id of [2, 3, 4, 5, 7, 8]) {
      expect(slots(m, r.buildingsById, id).powered).toBe(true);
      expect(slots(m, r.buildingsById, id).shed).toBe(false);
    }
    // Panels have no consumer slots.
    expect(r.buildingsById[1]).toBe(m.buildingsById[1]);
  });

  it('a shed consumer stays off until restartTick, then is restored when the power fits', () => {
    const first = runPowerHour(input(shedMap()), cfg);
    // Switch lamp A off: the demand now fits (10).
    const a = first.buildingsById[2]!;
    const map2: MapState = { ...shedMap(), buildingsById: { ...first.buildingsById, 2: { ...a, enabled: false } } };
    const longCooldown: PowerHourConfig = { ...cfg, power: { ...POWER_CONFIG, loadShed: { ...POWER_CONFIG.loadShed, restartCooldownHours: 2 } } };
    // With a 2-hour cooldown E (shed at tick 0 with cooldown 1 -> restartTick 375) ... use the stored restartTick:
    const locked: MapState = {
      ...map2,
      buildingsById: { ...map2.buildingsById, 6: writePowerSlots(map2.buildingsById[6]!, { restartTick: 2 * TPH }) },
    };
    const r1 = runPowerHour(input(locked, { tick: TPH }), longCooldown);
    expect(kinds(r1.events)).toEqual([]);
    expect(slots(locked, r1.buildingsById, 6).shed).toBe(true);
    expect(slots(locked, r1.buildingsById, 6).powered).toBe(false);
    // Disabled lamp A: not powered, not shed.
    expect(slots(locked, r1.buildingsById, 2).powered).toBe(false);
    expect(slots(locked, r1.buildingsById, 2).shed).toBe(false);

    const r2 = runPowerHour(input(map2, { tick: TPH }), cfg); // restartTick 375 <= 375
    expect(r2.events).toEqual([{ kind: 'powerRestored', payload: { buildingId: 6, building: LAMP, x: 10, y: 0 } }]);
    expect(slots(map2, r2.buildingsById, 6).powered).toBe(true);
    expect(slots(map2, r2.buildingsById, 6).shed).toBe(false);
  });

  it('surplus charges working batteries equally (water-filling), deficit discharges them equally', () => {
    const base = withBuildings(hatchNetBase(), [
      { kind: 'battery', x: 2, y: 2, state: { stored: bat.capacity - 2 } }, // 1 (2,2)-(2,3)
      { kind: 'battery', x: 4, y: 2, state: { stored: 0 } }, // 2 (4,2)-(4,3)
    ]);
    const charge = runPowerHour(input(base), cfg);
    // PWR-20 c: both leak first (the empty one loses nothing); then the 10 ⚡ surplus is water-filled with η.
    const out = POWER_CONFIG.shelterBattery.output;
    const room1 = bat.capacity - leak(bat.capacity - 2);
    expect(room1 / ETA).toBeLessThan(out / 2); // premise: battery 1 fills before the even share runs out
    expect(slots(base, charge.buildingsById, 1).stored).toBeCloseTo(bat.capacity, 9);
    expect(slots(base, charge.buildingsById, 2).stored).toBeCloseTo((out - room1 / ETA) * ETA, 9);

    const draining = withBuildings(
      withBuildings(hatchNetBase(), [
        { kind: 'battery', x: 2, y: 2, state: { stored: 1 } },
        { kind: 'battery', x: 4, y: 2, state: { stored: 80 } },
      ]),
      [
        { kind: 'heater', x: 6, y: 2 },
        { kind: LAMP, x: 7, y: 2 },
      ],
    );
    const need = -delta('heater') - delta(LAMP);
    const r = runPowerHour(input(draining, { tick: SHELTER_GONE + TPH }), cfg);
    // Leak first, then the deficit is water-filled from the lower battery up (discharge is lossless).
    expect(slots(draining, r.buildingsById, 1).stored).toBeCloseTo(0, 9);
    expect(slots(draining, r.buildingsById, 2).stored).toBeCloseTo(leak(80) - (need - leak(1)), 9);
    expect(slots(draining, r.buildingsById, 3).powered).toBe(true);
    expect(slots(draining, r.buildingsById, 4).powered).toBe(true);
    expect(kinds(r.events)).toEqual([]);
  });

  it('batteryLow fires once when the net ratio crosses the low threshold', () => {
    const start = bat.capacity * 0.25;
    const m = withBuildings(hatchNetBase(), [
      { kind: 'battery', x: 2, y: 2, state: { stored: start } },
      { kind: 'heater', x: 5, y: 2 },
      { kind: 'heater', x: 6, y: 2 },
      { kind: 'heater', x: 7, y: 2 },
      { kind: LAMP, x: 8, y: 2 },
    ]);
    const need = -3 * delta('heater') - delta(LAMP);
    const r = runPowerHour(input(m, { tick: SHELTER_GONE + TPH }), cfg);
    expect(r.events).toHaveLength(1);
    expect(r.events[0]?.kind).toBe('batteryLow');
    const payload = r.events[0]?.payload as { buildingId: number; x: number; y: number; stored: number; capacity: number };
    expect(payload).toMatchObject({ buildingId: 1, x: 2, y: 2, capacity: bat.capacity });
    expect(payload.stored).toBeCloseTo(leak(start) - need, 9);
    const again: MapState = { ...m, buildingsById: r.buildingsById };
    const r2 = runPowerHour(input(again, { tick: SHELTER_GONE + 2 * TPH }), cfg);
    expect(kinds(r2.events)).not.toContain('batteryLow');
  });

  it('a fuel generator burns fuel for its output; overdrive gives +40% for double fuel and heat', () => {
    const m = withBuildings(blankMap(), [
      { kind: 'woodGenerator', x: 2, y: 6, state: { fuel: gen.fuelCapacity } }, // 1, (2..3, 6..7)
      { kind: LAMP, x: 4, y: 6 }, // 2
    ]);
    const r = runPowerHour(input(m), cfg);
    const s = slots(m, r.buildingsById, 1);
    expect(s.output).toBeCloseTo(delta('woodGenerator'), 9);
    expect(s.fuel).toBeCloseTo(gen.fuelCapacity - gen.fuelPerHour, 9);
    expect(s.heat).toBe(0);
    expect(slots(m, r.buildingsById, 2).powered).toBe(true);

    const od = withBuildings(blankMap(), [{ kind: 'woodGenerator', x: 2, y: 6, state: { fuel: gen.fuelCapacity, overdrive: true } }]);
    const r2 = runPowerHour(input(od), cfg);
    const s2 = slots(od, r2.buildingsById, 1);
    expect(s2.output).toBeCloseTo(delta('woodGenerator') * gen.overdrive.outputMultiplier, 9);
    expect(s2.output).toBeCloseTo(14, 9);
    expect(s2.fuel).toBeCloseTo(gen.fuelCapacity - gen.fuelPerHour * gen.overdrive.fuelMultiplier, 9);
    expect(s2.heat).toBeCloseTo(gen.overdrive.heatPerHour, 9);
  });

  it('partial fuel gives proportional output and reports running out; heat recovers when not in overdrive', () => {
    const half = (gen.fuelPerHour * gen.overdrive.fuelMultiplier) / 2;
    const m = withBuildings(blankMap(), [{ kind: 'woodGenerator', x: 2, y: 6, state: { fuel: half, overdrive: true } }]);
    const r = runPowerHour(input(m), cfg);
    expect(slots(m, r.buildingsById, 1).output).toBeCloseTo(delta('woodGenerator') * gen.overdrive.outputMultiplier * 0.5, 9);
    expect(slots(m, r.buildingsById, 1).fuel).toBe(0);
    expect(r.events).toEqual([{ kind: 'generatorOutOfFuel', payload: { buildingId: 1, x: 2, y: 6 } }]);

    const empty = withBuildings(blankMap(), [{ kind: 'woodGenerator', x: 2, y: 6, state: { fuel: 0, heat: 0.5 } }]);
    const r2 = runPowerHour(input(empty), cfg);
    expect(slots(empty, r2.buildingsById, 1).output).toBe(0);
    expect(slots(empty, r2.buildingsById, 1).heat).toBeCloseTo(0.5 - gen.heatRecoveryPerHour, 9);
    expect(kinds(r2.events)).toEqual([]);
  });

  it('overdrive heat warns on crossing 80% and shuts the generator down at 100% until repaired', () => {
    const warn = withBuildings(blankMap(), [
      { kind: 'woodGenerator', x: 2, y: 6, state: { fuel: gen.fuelCapacity, overdrive: true, heat: gen.heatWarnRatio - gen.overdrive.heatPerHour / 2 } },
    ]);
    const r = runPowerHour(input(warn), cfg);
    expect(kinds(r.events)).toEqual(['generatorOverheatWarning']);
    expect((r.events[0]!.payload as { heat: number }).heat).toBeCloseTo(gen.heatWarnRatio + gen.overdrive.heatPerHour / 2, 9);

    const hot = withBuildings(blankMap(), [
      { kind: 'woodGenerator', x: 2, y: 6, state: { fuel: gen.fuelCapacity, overdrive: true, heat: 1 - gen.overdrive.heatPerHour / 2 } },
    ]);
    const r2 = runPowerHour(input(hot), cfg);
    expect(r2.events).toEqual([{ kind: 'generatorOverheated', payload: { buildingId: 1, x: 2, y: 6 } }]);
    const s = slots(hot, r2.buildingsById, 1);
    expect(s.broken).toBe(true);
    expect(s.heat).toBe(1);

    // A broken generator produces nothing and burns nothing.
    const broken: MapState = { ...hot, buildingsById: r2.buildingsById };
    const r3 = runPowerHour(input(broken, { tick: TPH }), cfg);
    expect(slots(broken, r3.buildingsById, 1).output).toBe(0);
    expect(slots(broken, r3.buildingsById, 1).fuel).toBe(s.fuel);
  });

  it('solar output follows the daylight curve, x0.8 in rain, 0 at night or when switched off', () => {
    const m = withBuildings(blankMap(), [{ kind: 'solarPanel', x: 7, y: 6 }]);
    const out = (patch: Partial<PowerHourInput>, map = m) => slots(map, runPowerHour(input(map, patch), cfg).buildingsById, 1).output;
    expect(out({ hourOfDay: 12 })).toBeCloseTo(delta('solarPanel'), 9);
    expect(out({ hourOfDay: 12, raining: true })).toBeCloseTo(delta('solarPanel') * WEATHER_CONFIG.rain.solarMultiplier, 9);
    expect(out({ hourOfDay: 9 })).toBeCloseTo(delta('solarPanel') * solarFactor(9, solar), 9);
    expect(out({ hourOfDay: 22 })).toBe(0);
    const off = withBuildings(blankMap(), [{ kind: 'solarPanel', x: 7, y: 6, enabled: false }]);
    expect(out({ hourOfDay: 12 }, off)).toBe(0);
  });

  it('rain shorts a battery with an unroofed footprint tile: stored 0, durability -30%, broken (OQ-110 ①)', () => {
    const m = withBuildings(hatchNetBase(), [{ kind: 'battery', x: 2, y: 2, state: { stored: 80 } }]);
    const r = runPowerHour(input(m, { raining: true }), cfg);
    expect(r.events[0]).toEqual({ kind: 'batteryShorted', payload: { buildingId: 1, x: 2, y: 2 } });
    const s = slots(m, r.buildingsById, 1);
    expect(s.stored).toBe(0);
    expect(s.broken).toBe(true);
    expect(s.durability).toBeCloseTo(1 - WEATHER_CONFIG.rain.batteryShortDamage, 9);

    // Half-roofed is still exposed; fully roofed is safe; no rain is safe.
    const half = withStructures(m, 'roof', 'roof', [[2, 2]]);
    expect(kinds(runPowerHour(input(half, { raining: true }), cfg).events)).toContain('batteryShorted');
    const roofed = withStructures(half, 'roof', 'roof', [[2, 3]]);
    const safe = runPowerHour(input(roofed, { raining: true }), cfg);
    expect(kinds(safe.events)).not.toContain('batteryShorted');
    expect(slots(roofed, safe.buildingsById, 1).stored).toBeCloseTo(leak(80) + POWER_CONFIG.shelterBattery.output * ETA, 9);
    expect(kinds(runPowerHour(input(m), cfg).events)).not.toContain('batteryShorted');

    // A broken battery is not shorted again and takes no charge.
    const brokenMap: MapState = { ...m, buildingsById: r.buildingsById };
    const r2 = runPowerHour(input(brokenMap, { raining: true, tick: TPH }), cfg);
    expect(kinds(r2.events)).toEqual([]);
    expect(slots(brokenMap, r2.buildingsById, 1).stored).toBe(0);
    expect(slots(brokenMap, r2.buildingsById, 1).durability).toBeCloseTo(1 - WEATHER_CONFIG.rain.batteryShortDamage, 9);
  });

  it('is pure: inputs untouched, nothing to change keeps the same buildingsById object', () => {
    const m = hatchNetBase();
    const r = runPowerHour(input(m), cfg);
    expect(r.buildingsById).toBe(m.buildingsById);
    expect(r.events).toEqual([]);

    const s = shedMap();
    const snapshot = JSON.stringify(s.buildingsById);
    const a = runPowerHour(input(s), cfg);
    expect(JSON.stringify(s.buildingsById)).toBe(snapshot);
    expect(runPowerHour(input(s), cfg)).toEqual(a);
    // Unchanged buildings keep their object.
    expect(a.buildingsById[1]).toBe(s.buildingsById[1]);
  });
});

// ---------------------------------------------------------------------------
// PR-W3-0.5 PWR-16 battery physics (director 2026-12-07, OQ-108 revised). Red until phase 2.
// ---------------------------------------------------------------------------

describe('PWR-16 battery physics (PR-W3-0.5): efficiency η, self-discharge k before the balance, ceiling η·S/k', () => {
  /** Hatch net with one battery (id 1) and three heaters: a steady surplus S = shelter output − 3 heaters. */
  const steadyNet = (stored: number): MapState =>
    withBuildings(hatchNetBase(), [
      { kind: 'battery', x: 2, y: 2, state: { stored } }, // 1
      { kind: 'heater', x: 5, y: 2 },
      { kind: 'heater', x: 6, y: 2 },
      { kind: 'heater', x: 7, y: 2 },
    ]);
  const S = POWER_CONFIG.shelterBattery.output + 3 * delta('heater');
  const E_EQ = (ETA * S) / K;

  /** Stored of battery 1 after each of `hours` balances (tick 0 every hour: the shelter pack keeps S constant). */
  const runHours = (start: MapState, hours: number, config: PowerHourConfig = cfg): number[] => {
    let m = start;
    const trace: number[] = [];
    for (let h = 0; h < hours; h++) {
      const r = runPowerHour(input(m), config);
      m = { ...m, buildingsById: r.buildingsById };
      trace.push(slots(m, m.buildingsById, 1).stored);
    }
    return trace;
  };

  it('premise: a small steady surplus whose ceiling fits one battery', () => {
    expect(S).toBeGreaterThan(0);
    expect(E_EQ).toBeLessThan(bat.capacity);
  });

  it('η: an empty battery charged for one hour stores exactly η × S (an empty battery leaks nothing)', () => {
    expect(runHours(steadyNet(0), 1)[0]).toBeCloseTo(ETA * S, 12);
  });

  it('k is applied before the charge: from empty, stored after n hours = η·S·(1 − (1 − k)^n) / k', () => {
    const trace = runHours(steadyNet(0), 48);
    for (const n of [1, 2, 12, 24, 48]) {
      expect(trace[n - 1], `hour ${n}`).toBeCloseTo((ETA * S * (1 - (1 - K) ** n)) / K, 9);
    }
  });

  it('converges to the natural ceiling E_eq = η × S / k from empty (never past it) and from full (only downwards)', () => {
    const hours = Math.ceil(Math.log(1e-6 / bat.capacity) / Math.log(1 - K));
    const up = runHours(steadyNet(0), hours);
    expect(up[up.length - 1]).toBeCloseTo(E_EQ, 4);
    expect(Math.max(...up)).toBeLessThanOrEqual(E_EQ + 1e-9);
    const down = runHours(steadyNet(bat.capacity), hours);
    expect(down[down.length - 1]).toBeCloseTo(E_EQ, 4);
    for (let i = 1; i < down.length; i++) expect(down[i]!).toBeLessThanOrEqual(down[i - 1]! + 1e-12);
  });

  it('uses only config values: η 1 and k 0 give the old lossless battery (n hours of S store n × S)', () => {
    const lossless: PowerHourConfig = {
      ...cfg,
      power: { ...POWER_CONFIG, batteries: { ...POWER_CONFIG.batteries, battery: { ...bat, efficiency: 1, selfDischargePerHour: 0 } } },
    };
    const trace = runHours(steadyNet(0), 10, lossless);
    for (let n = 1; n <= 10; n++) expect(trace[n - 1]).toBeCloseTo(n * S, 9);
  });

  it('every battery leaks — on, off or broken; an empty battery keeps its object; nets without supply only leak', () => {
    const m = withBuildings(blankMap(), [
      { kind: 'battery', x: 4, y: 5, state: { stored: bat.capacity } }, // 1 working, full, own net
      { kind: 'battery', x: 6, y: 5, enabled: false, state: { stored: bat.capacity } }, // 2 switched off
      { kind: 'battery', x: 8, y: 5, state: { stored: 50, broken: true } }, // 3 broken (state set by hand)
      { kind: 'battery', x: 10, y: 5 }, // 4 empty, default slots
    ]);
    const r = runPowerHour(input(m), cfg);
    expect(slots(m, r.buildingsById, 1).stored).toBeCloseTo(leak(bat.capacity), 12);
    expect(slots(m, r.buildingsById, 2).stored).toBeCloseTo(leak(bat.capacity), 12);
    expect(slots(m, r.buildingsById, 3).stored).toBeCloseTo(leak(50), 12);
    expect(r.buildingsById[4]).toBe(m.buildingsById[4]);
    expect(r.events).toEqual([]);

    const empty = withBuildings(blankMap(), [{ kind: 'battery', x: 4, y: 5 }]);
    expect(runPowerHour(input(empty), cfg).buildingsById).toBe(empty.buildingsById);
  });

  it('batteryLow compares the stored energy before the leak with the one after the balance (a leak alone can cross)', () => {
    const before = (bat.capacity * bat.lowWarnRatio) / (1 - K / 2);
    expect(before / bat.capacity).toBeGreaterThan(bat.lowWarnRatio); // premise
    expect(leak(before) / bat.capacity).toBeLessThanOrEqual(bat.lowWarnRatio); // premise
    const m = withBuildings(blankMap(), [{ kind: 'battery', x: 4, y: 5, state: { stored: before } }]);
    const r = runPowerHour(input(m), cfg);
    expect(r.events).toHaveLength(1);
    expect(r.events[0]).toMatchObject({ kind: 'batteryLow', payload: { buildingId: 1, x: 4, y: 5, capacity: bat.capacity } });
    expect((r.events[0]!.payload as { stored: number }).stored).toBeCloseTo(leak(before), 12);
    // Next hour: already under the threshold before the leak — no second warning.
    const again: MapState = { ...m, buildingsById: r.buildingsById };
    expect(kinds(runPowerHour(input(again, { tick: TPH }), cfg).events)).toEqual([]);
  });

  it('load shedding sees the stored energy after the leak (PWR-20 c before d)', () => {
    const need = -delta(LAMP);
    const before = need / (1 - K / 2); // >= need before the leak, < need after it
    expect(before).toBeGreaterThanOrEqual(need); // premise
    expect(leak(before)).toBeLessThan(need); // premise
    const m = withBuildings(hatchNetBase(), [
      { kind: 'battery', x: 2, y: 2, state: { stored: before } }, // 1
      { kind: LAMP, x: 6, y: 2 }, // 2
    ]);
    const r = runPowerHour(input(m, { tick: SHELTER_GONE + TPH }), cfg);
    expect(kinds(r.events)).toEqual(['powerShed']);
    expect(slots(m, r.buildingsById, 2).shed).toBe(true);
    expect(slots(m, r.buildingsById, 1).stored).toBeCloseTo(leak(before), 12);
  });
});

// ---------------------------------------------------------------------------
// PR-W3-0.5 PWR-35 base support discharge (OQ-320 revised 2026-12-07). Red until phase 2.
// ---------------------------------------------------------------------------

describe('PWR-35 base support discharge (PR-W3-0.5): fixed 🔋 from working batteries, 20% reserve, all or nothing', () => {
  const R = bat.capacity * bat.supportReserveRatio;
  const avail = (m: MapState, power: PowerConfig = POWER_CONFIG): number => getSupportAvailableEnergy(m, power, BUILD_CONFIG);
  const discharge = (m: MapState, amount: number, power: PowerConfig = POWER_CONFIG) =>
    dischargeBatteriesForSupport(m, amount, power, BUILD_CONFIG);
  const storedIn = (buildingsById: Readonly<Record<number, BuildingInstance>>, id: number): number =>
    readPowerSlots(buildingsById[id]!, POWER_CONFIG).stored;
  const bank = (specs: readonly Spec[]): MapState => withBuildings(hatchNetBase(), specs);

  it('available = max(0, Σ stored − Σ capacity × reserve) over the working batteries of every net', () => {
    expect(avail(hatchNetBase())).toBe(0);
    const one = bank([{ kind: 'battery', x: 2, y: 2, state: { stored: bat.capacity } }]);
    expect(avail(one)).toBeCloseTo(bat.capacity - R, 9);
    const two = bank([
      { kind: 'battery', x: 2, y: 2, state: { stored: 70 } },
      { kind: 'battery', x: 8, y: 6, state: { stored: 40 } }, // another net: support is map-wide
    ]);
    expect(avail(two)).toBeCloseTo(70 + 40 - 2 * R, 9);
    expect(avail(bank([{ kind: 'battery', x: 2, y: 2, state: { stored: R / 2 } }]))).toBe(0);
    // Off / broken batteries count neither their energy nor their capacity.
    const mixed = bank([
      { kind: 'battery', x: 2, y: 2, state: { stored: bat.capacity } },
      { kind: 'battery', x: 4, y: 2, enabled: false, state: { stored: bat.capacity } },
      { kind: 'battery', x: 6, y: 2, state: { stored: bat.capacity, broken: true } },
    ]);
    expect(avail(mixed)).toBeCloseTo(bat.capacity - R, 9);
    // The reserve ratio is read from the config.
    const half: PowerConfig = {
      ...POWER_CONFIG,
      batteries: { ...POWER_CONFIG.batteries, battery: { ...bat, supportReserveRatio: 0.5 } },
    };
    expect(avail(one, half)).toBeCloseTo(bat.capacity * 0.5, 9);
  });

  it('spends exactly the amount by water-filling each battery’s givable energy (stored − reserve); pure', () => {
    const m = bank([
      { kind: 'battery', x: 2, y: 2, state: { stored: bat.capacity } }, // 1
      { kind: 'battery', x: 4, y: 2, state: { stored: bat.capacity / 2 } }, // 2
      { kind: LAMP, x: 6, y: 2 }, // 3
    ]);
    const g2 = bat.capacity / 2 - R;
    const before = avail(m);
    const snapshot = JSON.stringify(m.buildingsById);

    // Even split while both batteries can give half.
    const r1 = discharge(m, g2);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.spent).toBe(g2);
    expect(storedIn(r1.buildingsById, 1)).toBeCloseTo(bat.capacity - g2 / 2, 9);
    expect(storedIn(r1.buildingsById, 2)).toBeCloseTo(bat.capacity / 2 - g2 / 2, 9);
    expect(r1.remainingAvailable).toBeCloseTo(before - g2, 9);
    expect(r1.buildingsById[3]).toBe(m.buildingsById[3]);
    expect(JSON.stringify(m.buildingsById)).toBe(snapshot);

    // A larger amount: battery 2 stops at its own reserve, battery 1 gives the rest.
    const a3 = (before + 2 * g2) / 2;
    const r3 = discharge(m, a3);
    expect(r3.ok).toBe(true);
    if (!r3.ok) return;
    expect(storedIn(r3.buildingsById, 2)).toBeCloseTo(R, 9);
    expect(storedIn(r3.buildingsById, 1)).toBeCloseTo(bat.capacity - (a3 - g2), 9);

    // Everything available: both end on their reserve.
    const all = discharge(m, before);
    expect(all.ok).toBe(true);
    if (!all.ok) return;
    expect(storedIn(all.buildingsById, 1)).toBeCloseTo(R, 9);
    expect(storedIn(all.buildingsById, 2)).toBeCloseTo(R, 9);
    expect(all.remainingAvailable).toBeCloseTo(0, 9);
    expect(discharge(m, before)).toEqual(all); // deterministic
    expect(JSON.stringify(m.buildingsById)).toBe(snapshot);
  });

  it('never takes a battery below its own reserve: one already under it is left untouched', () => {
    const m = bank([
      { kind: 'battery', x: 2, y: 2, state: { stored: R / 2 } }, // 1 under the reserve
      { kind: 'battery', x: 4, y: 2, state: { stored: bat.capacity } }, // 2
    ]);
    const a = avail(m);
    expect(a).toBeCloseTo(R / 2 + bat.capacity - 2 * R, 9);
    const r = discharge(m, a);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.buildingsById[1]).toBe(m.buildingsById[1]);
    expect(storedIn(r.buildingsById, 2)).toBeCloseTo(bat.capacity - a, 9);
    expect(storedIn(r.buildingsById, 2)).toBeGreaterThanOrEqual(R - 1e-9);
    expect(r.remainingAvailable).toBeCloseTo(0, 9);
  });

  it('rejects with nothing discharged: more than available (no partial discharge) or an invalid amount', () => {
    const m = bank([
      { kind: 'battery', x: 2, y: 2, state: { stored: bat.capacity } }, // 1
      { kind: 'battery', x: 4, y: 2, state: { stored: bat.capacity / 2 } }, // 2
      { kind: 'battery', x: 6, y: 2, enabled: false, state: { stored: bat.capacity } }, // 3 off: never used
    ]);
    const a = avail(m);
    const over = discharge(m, a + 1);
    expect(over).toEqual({ ok: false, reason: 'insufficientEnergy', buildingsById: m.buildingsById, available: a });
    expect(over.buildingsById).toBe(m.buildingsById);
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const r = discharge(m, bad);
      expect(r, String(bad)).toEqual({ ok: false, reason: 'invalidAmount', buildingsById: m.buildingsById, available: a });
      expect(r.buildingsById).toBe(m.buildingsById);
    }
    const empty = discharge(hatchNetBase(), 1);
    expect(empty).toMatchObject({ ok: false, reason: 'insufficientEnergy', available: 0 });
    // The switched-off battery keeps its object even when everything available is spent.
    const all = discharge(m, a);
    expect(all.ok).toBe(true);
    expect(all.buildingsById[3]).toBe(m.buildingsById[3]);
  });

  it('snaps stored to its 0 / capacity boundaries (boundarySnapEpsilon)', () => {
    const noReserve: PowerConfig = {
      ...POWER_CONFIG,
      batteries: { ...POWER_CONFIG.batteries, battery: { ...bat, supportReserveRatio: 0 } },
    };
    const m = bank([{ kind: 'battery', x: 2, y: 2, state: { stored: 0.1 + 0.2 } }]);
    expect(0.1 + 0.2 - 0.3).toBeGreaterThan(0); // premise: the raw difference leaves a residue
    const r = discharge(m, 0.3, noReserve);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(readPowerSlots(r.buildingsById[1]!, noReserve).stored).toBe(0);
  });
});

describe('PWR-40 HUD summary', () => {
  it('sums the last balance: supply, demand, storage, shed / broken counts, shelter hours', () => {
    const m = shedMap();
    const r = runPowerHour(input(m), cfg);
    const after: MapState = withBuildings({ ...m, buildingsById: r.buildingsById }, [
      { kind: 'battery', x: 2, y: 2, state: { stored: 30 } },
      { kind: 'battery', x: 8, y: 2, state: { stored: 50, broken: true } },
      { kind: 'woodGenerator', x: 2, y: 6, state: { output: 10 } },
    ]);
    const sum = getPowerSummary(after, 0, TPH, POWER_CONFIG, BUILD_CONFIG);
    expect(sum).toEqual({
      supply: POWER_CONFIG.shelterBattery.output + 10,
      demand: 10,
      stored: 30,
      capacity: bat.capacity,
      shedCount: 1,
      brokenCount: 1,
      shelterHoursLeft: 360,
    });
    const late = getPowerSummary(after, SHELTER_GONE, TPH, POWER_CONFIG, BUILD_CONFIG);
    expect(late.supply).toBe(10);
    expect(late.shelterHoursLeft).toBe(0);
  });

  it('uses only config values (a custom config changes the result)', () => {
    const custom: PowerConfig = { ...POWER_CONFIG, shelterBattery: { ...POWER_CONFIG.shelterBattery, output: 4, durationHours: 2 } };
    expect(shelterBatteryHoursLeft(TPH, TPH, custom)).toBe(1);
    expect(getPowerSummary(hatchNetBase(), 0, TPH, custom, BUILD_CONFIG).supply).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// W2-4.5 ⑥ IEEE 754 boundary snap (PowerConfig.boundarySnapEpsilon): fuel / battery stored reaching 0 after repeated
// 0.1 steps (the raw sum leaves 1.3877787807814457e-16). Red until phase 2.
// ---------------------------------------------------------------------------

describe('W2-4.5 ⑥ PWR boundary snap (fuel 0, battery stored 0)', () => {
  const rawDown = (start: number, step: number, n: number): number => {
    let v = start;
    for (let i = 0; i < n; i++) v = Math.max(0, v - Math.min(v, step));
    return v;
  };

  it('PWR-12 a generator burning 0.1 per hour from fuel 1 is exactly empty after hour 10 and reports it on hour 10', () => {
    const tenth: PowerHourConfig = {
      ...cfg,
      power: { ...POWER_CONFIG, fuelGenerators: { ...POWER_CONFIG.fuelGenerators, woodGenerator: { ...gen, fuelPerHour: 0.1 } } },
    };
    expect(rawDown(1, 0.1, 10)).toBeGreaterThan(0); // premise
    let m = withBuildings(blankMap(), [{ kind: 'woodGenerator', x: 2, y: 6, state: { fuel: 1 } }]);
    const outOfFuel: number[] = [];
    for (let h = 1; h <= 11; h++) {
      const r = runPowerHour(input(m, { tick: h * TPH }), tenth);
      if (kinds(r.events).includes('generatorOutOfFuel')) outOfFuel.push(h);
      if (h === 10) expect(slots(m, r.buildingsById, 1).fuel).toBe(0);
      m = { ...m, buildingsById: r.buildingsById };
    }
    expect(outOfFuel).toEqual([10]);
  });

  it('PWR-20 a battery feeding a 0.1 ⚡ load from stored 1 is exactly empty after hour 10', () => {
    const lamp = BUILD_CONFIG.buildings[LAMP];
    // PR-W3-0.5: self-discharge off here — this test isolates the discharge snap (PWR-16 leak is tested below).
    const tenth: PowerHourConfig = {
      ...cfg,
      power: { ...POWER_CONFIG, batteries: { ...POWER_CONFIG.batteries, battery: { ...bat, selfDischargePerHour: 0 } } },
      build: { ...BUILD_CONFIG, buildings: { ...BUILD_CONFIG.buildings, [LAMP]: { ...lamp, powerDelta: -0.1 } } },
    };
    expect(rawDown(1, 0.1, 10)).toBeGreaterThan(0); // premise
    let m = withBuildings(hatchNetBase(), [
      { kind: 'battery', x: 2, y: 2, state: { stored: 1 } }, // 1
      { kind: LAMP, x: 6, y: 2 }, // 2
    ]);
    for (let h = 1; h <= 10; h++) {
      const r = runPowerHour(input(m, { tick: SHELTER_GONE + h * TPH }), tenth);
      m = { ...m, buildingsById: r.buildingsById };
      expect(slots(m, r.buildingsById, 2).powered).toBe(true);
    }
    expect(slots(m, m.buildingsById, 1).stored).toBe(0);
  });

  it('stored / fuel farther than epsilon from 0 are left untouched', () => {
    const eps = POWER_CONFIG.boundarySnapEpsilon;
    const m = withBuildings(blankMap(), [{ kind: 'woodGenerator', x: 2, y: 6, state: { fuel: gen.fuelPerHour + 10 * eps } }]);
    const r = runPowerHour(input(m), cfg);
    expect(slots(m, r.buildingsById, 1).fuel).toBeGreaterThan(0);
    expect(kinds(r.events)).not.toContain('generatorOutOfFuel');
  });
});
