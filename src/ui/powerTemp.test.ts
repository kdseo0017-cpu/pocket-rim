import { describe, expect, it } from 'vitest';
import { FACILITY_CATEGORY_IDS, VIEW_CONFIG } from '../data/viewConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { createHealthState } from '../sim/health';
import {
  BUILDING_KIND_IDS,
  completeBlueprint,
  computeRooms,
  getBuildingFootprint,
  placeBuildingBlueprint,
  toIndex,
} from '../sim/map';
import type { BuildingInstance, BuildingKindId, DirtyFlags, MapState, StructureKind, TileIndex, TilePos } from '../sim/map';
import { computePowerGrid, getPowerRole, getPowerSummary, readPowerSlots, writePowerSlots } from '../sim/power';
import type { PowerSlots } from '../sim/power';
import {
  getWeatherKind,
  outdoorTemperature,
} from '../sim/temp';
import { buildNav, createWorld } from '../sim/world';
import type { WorldState } from '../sim/world/types';
import {
  buildingSheetCommands,
  buildingSheetModel,
  facilityLens,
  facilityPreview,
  nextRotation,
  powerIndicator,
  powerLensOverlay,
  roomSheetModel,
  tempBadge,
  tempIndicator,
  tempLensOverlay,
} from './powerTemp';
import type { BuildingSheetModel } from './types';

const cfg = SIM_CONFIG;
const tph = cfg.world.ticksPerGameHour;
const W0 = createWorld(20261203, cfg);
const WIDTH = W0.map.width;
const HATCH: TilePos = { x: W0.map.hatchIndex % WIDTH, y: Math.floor(W0.map.hatchIndex / WIDTH) };
const CLEAN: DirtyFlags = { nav: false, room: false, power: false, hvac: false, safeZone: false };

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('unexpected empty value');
  return value;
}
/** Tile relative to the shelter hatch (inside the object-free start clearing when |dx|, |dy| <= 6). */
const at = (dx: number, dy: number): TilePos => ({ x: HATCH.x + dx, y: HATCH.y + dy });
const idxOf = (p: TilePos): TileIndex => toIndex(WIDTH, p.x, p.y);

/** Completed structures / buildings written directly (test setup): caches rebuilt, flags clean. */
function withStructures(w: WorldState, kind: StructureKind, tiles: readonly TilePos[]): WorldState {
  const layer = cfg.build.structures[kind].layer;
  const arr = [...w.map.structures[layer]];
  for (const t of tiles) arr[idxOf(t)] = kind;
  return rebuild(w, { ...w.map, structures: { ...w.map.structures, [layer]: arr } });
}
function withBuildings(
  w: WorldState,
  specs: readonly { readonly kind: BuildingKindId; readonly pos: TilePos; readonly rotation?: number }[],
): WorldState {
  let map = w.map;
  for (const spec of specs) {
    const r = placeBuildingBlueprint(map, spec.kind, spec.pos, spec.rotation ?? 0, cfg.map, cfg.build);
    map = completeBlueprint(r.map, must(r.placed), cfg.build);
  }
  return rebuild(w, map);
}
function rebuild(w: WorldState, map0: MapState): WorldState {
  const map = { ...map0, ...computeRooms(map0, cfg.map, cfg.build), dirtyFlags: CLEAN };
  return { ...w, map, nav: buildNav(map, cfg), powerGrid: computePowerGrid(map, cfg.build, cfg.power) };
}
const buildingOf = (w: WorldState, kind: BuildingKindId): BuildingInstance =>
  must(Object.values(w.map.buildingsById).find((b) => b.kind === kind));
function withSlots(w: WorldState, id: number, patch: Partial<PowerSlots>): WorldState {
  const b = must(w.map.buildingsById[id]);
  return { ...w, map: { ...w.map, buildingsById: { ...w.map.buildingsById, [id]: writePowerSlots(b, patch) } } };
}
function withEnabled(w: WorldState, id: number, enabled: boolean): WorldState {
  const b = must(w.map.buildingsById[id]);
  return { ...w, map: { ...w.map, buildingsById: { ...w.map.buildingsById, [id]: { ...b, enabled } } } };
}

/** 3x3 room (interior dx / dy 3..5) walled by a ring at 2..6, roofed, wired to the hatch through its walls. */
const RING: readonly TilePos[] = Array.from({ length: 5 }, (_, i) => [at(2 + i, 2), at(2 + i, 6), at(2, 2 + i), at(6, 2 + i)]).flat();
const INTERIOR: readonly TilePos[] = Array.from({ length: 9 }, (_, k) => at(3 + (k % 3), 3 + Math.floor(k / 3)));
function baseWorld(): WorldState {
  let w = withStructures(W0, 'wall', RING);
  w = withStructures(w, 'roof', INTERIOR);
  w = withStructures(w, 'floor', INTERIOR);
  w = withStructures(w, 'wire', [at(1, 0), at(1, 1), at(1, 2)]);
  return withBuildings(w, [
    { kind: 'hvac', pos: at(3, 3) },
    // Overhaul R0 deleted the lamp / table: alarm radar = the plain 1x1 consumer, bed = the role-none furniture.
    { kind: 'alarmRadar', pos: at(5, 3) },
    { kind: 'bed', pos: at(4, 4) },
    { kind: 'woodGenerator', pos: at(-5, -5) },
    { kind: 'battery', pos: at(-2, 3) },
    { kind: 'powerPanel', pos: at(0, 1) },
  ]);
}
const BASE = baseWorld();
const ROOM_ID = must(BASE.map.roomIdByTile[idxOf(at(4, 4))]);
const id = (kind: BuildingKindId): number => buildingOf(BASE, kind).id;

describe('UX-02 power indicator ⚡ used / total (PWR-40)', () => {
  it('fresh world: used / total = rounded demand / supply of getPowerSummary; green', () => {
    const s = getPowerSummary(W0.map, W0.tick, tph, cfg.power, cfg.build);
    const m = powerIndicator(W0, cfg);
    expect(m.used).toBe(Math.round(s.demand));
    expect(m.total).toBe(Math.round(s.supply));
    expect(m.total).toBe(Math.round(cfg.power.shelterBattery.output));
    expect(m.level).toBe('green');
    expect(m.shedCount).toBe(0);
    expect(m.brokenCount).toBe(0);
    expect(m.shelterHoursLeft).toBe(cfg.power.shelterBattery.durationHours);
  });

  it('red when a consumer is shed; yellow when something is broken', () => {
    const shed = withSlots(BASE, id('alarmRadar'), { shed: true, powered: false });
    expect(powerIndicator(shed, cfg).level).toBe('red');
    expect(powerIndicator(shed, cfg).shedCount).toBe(1);
    const broken = withSlots(BASE, id('battery'), { broken: true });
    expect(powerIndicator(broken, cfg).level).toBe('yellow');
    expect(powerIndicator(broken, cfg).brokenCount).toBe(1);
    const both = withSlots(shed, id('battery'), { broken: true });
    expect(powerIndicator(both, cfg).level).toBe('red');
  });

  it('yellow while the shelter battery is in its warning window or when demand exceeds supply', () => {
    const warnMax = Math.max(...cfg.power.shelterBattery.warnHoursLeft);
    const warnTick = (cfg.power.shelterBattery.durationHours - warnMax) * tph;
    expect(powerIndicator({ ...BASE, tick: warnTick }, cfg).level).toBe('yellow');
    expect(powerIndicator({ ...BASE, tick: warnTick - tph }, cfg).level).toBe('green');
    const depletedTick = cfg.power.shelterBattery.durationHours * tph;
    expect(powerIndicator({ ...BASE, tick: depletedTick }, cfg).level).toBe('green'); // nothing drawn
    const drawing = withSlots({ ...BASE, tick: depletedTick }, id('alarmRadar'), { powered: true });
    const m = powerIndicator(drawing, cfg);
    expect(m.used).toBe(Math.round(-cfg.build.buildings.alarmRadar.powerDelta));
    expect(m.total).toBe(0);
    expect(m.level).toBe('yellow');
  });

  it('stored / capacity are the rounded working-battery totals', () => {
    const w = withSlots(BASE, id('battery'), { stored: 12.6 });
    const m = powerIndicator(w, cfg);
    expect(m.stored).toBe(13);
    expect(m.capacity).toBe(Math.round(must(cfg.power.batteries.battery).capacity));
  });
});

describe('UX-02 temperature group (TMP-10/12/40)', () => {
  it('weather and display temperature only', () => {
    for (const tick of [0, 5 * tph, 13 * tph + 7]) {
      const w = { ...W0, tick };
      const raw = outdoorTemperature(tick, w.climate.weather, cfg.world, cfg.temp, cfg.weather);
      const m = tempIndicator(w, cfg);
      expect(m.outdoorC).toBe(Math.round(raw));
      expect(m.weather).toBe(getWeatherKind(w.climate.weather, tick));
    }
    const rainy = { ...W0, climate: { ...W0.climate, weather: { rain: { untilTick: 100 }, anomaly: null } } };
    expect(tempIndicator(rainy, cfg).weather).toBe('rain');
    expect(tempIndicator({ ...rainy, tick: 100 }, cfg).weather).toBe('clear');
    expect(tempIndicator(W0, cfg)).not.toHaveProperty('trend');
    expect(tempIndicator(W0, cfg)).not.toHaveProperty('indoorCount');
  });
});

describe('W2-1 building sheet (UX-10 generator / device / battery / vent)', () => {
  const sheet = (w: WorldState, kind: BuildingKindId): BuildingSheetModel => must(buildingSheetModel(w, id(kind), cfg));

  it('unknown building => null', () => {
    expect(buildingSheetModel(BASE, 9999, cfg)).toBeNull();
  });

  it('fuel generator: fuel / capacity, heat warning at heatWarnRatio, overdrive + auto refuel toggles', () => {
    const spec = must(cfg.power.fuelGenerators.woodGenerator);
    const m = sheet(BASE, 'woodGenerator');
    const slots = readPowerSlots(buildingOf(BASE, 'woodGenerator'), cfg.power);
    expect(m).toMatchObject({ kind: 'woodGenerator', role: 'fuelGenerator', canToggle: true, battery: null });
    expect(m.anchor).toBe(idxOf(at(-5, -5)));
    expect(m.generator).toEqual({
      fuel: slots.fuel,
      fuelCapacity: spec.fuelCapacity,
      heat: slots.heat,
      heatWarn: false,
      overdrive: slots.overdrive,
      autoRefuel: slots.autoRefuel,
    });
    expect(m.output).toBe(0);
    expect(m.consumption).toBe(0);
    const hot = withSlots(BASE, id('woodGenerator'), { heat: spec.heatWarnRatio, output: 7.5, fuel: 3 });
    expect(sheet(hot, 'woodGenerator').generator?.heatWarn).toBe(true);
    expect(sheet(hot, 'woodGenerator').output).toBe(7.5);
    expect(sheet(hot, 'woodGenerator').generator?.fuel).toBe(3);
  });

  it('battery: stored / capacity; consumer: draw and power state; furniture: no toggle', () => {
    const bat = sheet(withSlots(BASE, id('battery'), { stored: 40 }), 'battery');
    expect(bat).toMatchObject({ role: 'battery', canToggle: true, generator: null });
    expect(bat.battery).toEqual({ stored: 40, capacity: must(cfg.power.batteries.battery).capacity });

    const lamp = sheet(withSlots(BASE, id('alarmRadar'), { powered: false, shed: true }), 'alarmRadar');
    expect(lamp).toMatchObject({ role: 'consumer', canToggle: true, powered: false, shed: true, generator: null, battery: null });
    expect(lamp.consumption).toBe(-cfg.build.buildings.alarmRadar.powerDelta);
    expect(lamp.output).toBe(0);

    for (const kind of ['bed', 'powerPanel'] as const) {
      expect(sheet(BASE, kind)).toMatchObject({ role: 'none', canToggle: false });
    }
  });

  it('commands: one SimCommand per applicable verb, [] otherwise', () => {
    const gen = sheet(BASE, 'woodGenerator');
    const genId = id('woodGenerator');
    expect(buildingSheetCommands(gen, 'toggleEnabled', cfg)).toEqual([{ type: 'setBuildingEnabled', buildingId: genId, enabled: false }]);
    expect(buildingSheetCommands(gen, 'toggleOverdrive', cfg)).toEqual([
      { type: 'setGeneratorOverdrive', buildingId: genId, overdrive: !must(gen.generator).overdrive },
    ]);
    expect(buildingSheetCommands(gen, 'toggleAutoRefuel', cfg)).toEqual([
      { type: 'setGeneratorAutoRefuel', buildingId: genId, autoRefuel: !must(gen.generator).autoRefuel },
    ]);
    expect(buildingSheetCommands(gen, 'repair', cfg)).toEqual([]);

    const hvacId = id('hvac');
    const hvac = sheet(BASE, 'hvac');
    expect(buildingSheetCommands(hvac, 'toggleOverdrive', cfg)).toEqual([]);

    const broken = sheet(withSlots(BASE, hvacId, { broken: true }), 'hvac');
    expect(buildingSheetCommands(broken, 'repair', cfg)).toEqual([{ type: 'designateRepair', buildingId: hvacId }]);
    const requested = sheet(withSlots(BASE, hvacId, { broken: true, repairRequested: true }), 'hvac');
    expect(buildingSheetCommands(requested, 'repair', cfg)).toEqual([]);

    expect(buildingSheetCommands(sheet(BASE, 'bed'), 'toggleEnabled', cfg)).toEqual([]);
  });

  it('never mutates the world', () => {
    const before = JSON.stringify(BASE.map.buildingsById);
    for (const kind of BUILDING_KIND_IDS) {
      const b = Object.values(BASE.map.buildingsById).find((x) => x.kind === kind);
      if (b !== undefined) buildingSheetModel(BASE, b.id, cfg);
    }
    expect(JSON.stringify(BASE.map.buildingsById)).toBe(before);
  });
});

describe('W2-1 room sheet + temperature lens (UX-10 방 바닥, UX-04)', () => {
  it('room sheet retains size without simulated degrees', () => {
    const room = must(roomSheetModel(BASE, ROOM_ID, cfg));
    expect(room.tileCount).toBe(INTERIOR.length);
    expect(room).not.toHaveProperty('tempC');
  });

  it('no room sheet for outdoor rooms and unknown ids', () => {
    // Outdoor ground belongs to no MAP-40 room (-1); a room that is not indoor (no roof) has no sheet either.
    expect(BASE.map.roomIdByTile[idxOf(at(-3, -3))]).toBe(-1);
    const unroofed = { ...BASE, map: { ...BASE.map, rooms: BASE.map.rooms.map((r) => (r.id === ROOM_ID ? { ...r, indoor: false } : r)) } };
    expect(roomSheetModel(unroofed, ROOM_ID, cfg)).toBeNull();
    expect(roomSheetModel(BASE, -1, cfg)).toBeNull();
    expect(roomSheetModel(BASE, 99999, cfg)).toBeNull();
  });

  it('temperature lens reads tile buffers directly', () => {
    const lens = tempLensOverlay(BASE, cfg);
    expect(lens.kind).toBe('temp');
    expect(lens.thermalValues).toBe(BASE.thermalBuffer.values);
    expect(lens).not.toHaveProperty('rooms');
  });
});

describe('W2-1 power lens (UX-04: net + generation / consumption / shed / short)', () => {
  it('nets share the derived grid; a net with a shed consumer is in deficit', () => {
    const lens = powerLensOverlay(BASE, cfg);
    expect(lens.kind).toBe('power');
    expect(lens.netByTile).toBe(BASE.powerGrid.netByTile);
    expect(lens.netStatus).toEqual(BASE.powerGrid.nets.map(() => 'ok'));
    const shed = withSlots(BASE, id('alarmRadar'), { shed: true, powered: false });
    const lampNet = must(BASE.powerGrid.netByTile[idxOf(at(5, 3))]);
    expect(lampNet).toBeGreaterThanOrEqual(0);
    expect(powerLensOverlay(shed, cfg).netStatus).toEqual(BASE.powerGrid.nets.map((n) => (n.id === lampNet ? 'deficit' : 'ok')));
  });

  it('one mark per building with a power role (ascending id) with its footprint and state', () => {
    const lens = powerLensOverlay(BASE, cfg);
    const withRole = Object.values(BASE.map.buildingsById)
      .filter((b) => getPowerRole(b.kind, cfg.power, cfg.build) !== 'none')
      .map((b) => b.id)
      .sort((a, b) => a - b);
    expect(lens.buildings.map((b) => b.id)).toEqual(withRole);
    expect(withRole).not.toContain(id('bed'));
    const gen = buildingOf(BASE, 'woodGenerator');
    const genMark = must(lens.buildings.find((b) => b.id === gen.id));
    expect(genMark.anchor).toBe(gen.anchorTile);
    expect(genMark.tiles).toEqual(getBuildingFootprint(BASE.map, 'woodGenerator', at(-5, -5), 0, cfg.build));

    const stateOf = (w: WorldState, kind: BuildingKindId): string =>
      must(powerLensOverlay(w, cfg).buildings.find((b) => b.id === id(kind))).state;
    expect(stateOf(BASE, 'woodGenerator')).toBe('idle');
    expect(stateOf(withSlots(BASE, id('woodGenerator'), { output: 3 }), 'woodGenerator')).toBe('producing');
    expect(stateOf(BASE, 'battery')).toBe('battery');
    expect(stateOf(withSlots(BASE, id('alarmRadar'), { powered: false, shed: false }), 'alarmRadar')).toBe('idle');
    expect(stateOf(withSlots(BASE, id('alarmRadar'), { powered: true }), 'alarmRadar')).toBe('consuming');
    expect(stateOf(withSlots(BASE, id('alarmRadar'), { powered: false, shed: true }), 'alarmRadar')).toBe('shed');
    expect(stateOf(withEnabled(withSlots(BASE, id('alarmRadar'), { powered: true }), id('alarmRadar'), false), 'alarmRadar')).toBe('off');
    expect(stateOf(withSlots(BASE, id('battery'), { broken: true }), 'battery')).toBe('broken');
    expect(stateOf(withEnabled(withSlots(BASE, id('hvac'), { broken: true }), id('hvac'), false), 'hvac')).toBe('broken');
  });
});

describe('UX-03 / UX-11 climate badge', () => {
  const healthy = createHealthState(cfg.health);
  it('one weather-specific badge from the exposure threshold', () => {
    const full = { ...healthy, climateExposure: cfg.temp.exposure.threshold };
    expect(tempBadge(healthy, cfg.temp, 'coldSnap')).toBeNull();
    expect(tempBadge(full, cfg.temp, 'coldSnap')).toBe('cold');
    expect(tempBadge(full, cfg.temp, 'heatwave')).toBe('hot');
    expect(tempBadge(full, cfg.temp, 'clear')).toBe('discomfort');
  });
});

describe('UX-07 facility catalog + placement preview', () => {
  it('the catalog lists every building kind exactly once; lens per section (power -> power, living/temp -> temp)', () => {
    const listed = FACILITY_CATEGORY_IDS.flatMap((c) => VIEW_CONFIG.facilityCatalog[c].kinds);
    expect([...listed].sort()).toEqual([...BUILDING_KIND_IDS].sort());
    expect(VIEW_CONFIG.facilityCatalog.power.lens).toBe('power');
    expect(VIEW_CONFIG.facilityCatalog.livingTemp.lens).toBe('temp');
    for (const c of FACILITY_CATEGORY_IDS) {
      for (const kind of VIEW_CONFIG.facilityCatalog[c].kinds) expect(facilityLens(kind, VIEW_CONFIG)).toBe(kind === 'researchBench' ? 'power' : VIEW_CONFIG.facilityCatalog[c].lens);
    }
  });

  it('nextRotation: rotatable kinds cycle 0..3, others stay 0', () => {
    for (const kind of BUILDING_KIND_IDS) {
      const rotatable = cfg.build.buildings[kind].rotatable;
      expect([0, 1, 2, 3].map((r) => nextRotation(kind, r as 0 | 1 | 2 | 3, cfg))).toEqual(rotatable ? [1, 2, 3, 0] : [0, 0, 0, 0]);
    }
  });

  it('valid placement: the footprint tiles green, no reason; odd rotations swap the footprint', () => {
    const p = facilityPreview(W0, 'battery', at(-3, -3), 0, cfg);
    const { w, h } = cfg.build.buildings.battery.size;
    expect(p.valid).toBe(true);
    expect(p.reason).toBeNull();
    const rect = (x0: number, y0: number, ww: number, hh: number, valid: boolean) =>
      Array.from({ length: ww * hh }, (_, k) => ({ x: x0 + (k % ww), y: y0 + Math.floor(k / ww), valid }));
    expect(p.tiles).toEqual(rect(at(-3, -3).x, at(-3, -3).y, w, h, true));
    const r1 = facilityPreview(W0, 'battery', at(-3, -3), 1, cfg);
    expect(r1.tiles).toEqual(rect(at(-3, -3).x, at(-3, -3).y, h, w, true));
  });

  it('invalid placement: every tile red with the MAP-53 reason; only in-grid tiles are listed', () => {
    const blocked = facilityPreview(BASE, 'alarmRadar', at(2, 2), 0, cfg);
    expect(blocked.valid).toBe(false);
    expect(blocked.reason).toBe('layerOccupied');
    expect(blocked.tiles).toEqual([{ ...at(2, 2), valid: false }]);
    const { w, h } = cfg.build.buildings.combatLocker.size;
    const edge = facilityPreview(W0, 'combatLocker', { x: WIDTH - 1, y: 0 }, 0, cfg);
    expect(edge.reason).toBe('outOfBounds');
    expect(edge.tiles).toEqual(Array.from({ length: h }, (_, y) => ({ x: WIDTH - 1, y, valid: false })));
    expect(w).toBeGreaterThan(1);
    expect(facilityPreview(W0, 'hvac', at(-3, -3), 1, cfg).reason).toBe('invalidRotation');
  });

  it('hvac requires an indoor floor', () => {
    const pos = at(4, 4);
    expect(facilityPreview(W0, 'hvac', pos, 0, cfg).reason).toBe('requiresIndoorFloor');
    const roofed = withStructures(withStructures(W0, 'wall', RING), 'roof', INTERIOR);
    expect(facilityPreview(roofed, 'hvac', pos, 0, cfg).valid).toBe(false);
    const p = facilityPreview(withStructures(roofed, 'floor', INTERIOR), 'hvac', pos, 0, cfg);
    expect(p.valid).toBe(true);
    expect(Object.keys(p).sort()).toEqual(['reason', 'tiles', 'valid']);
  });

  it('never mutates the world', () => {
    const before = JSON.stringify(W0.map.blueprints);
    facilityPreview(W0, 'combatLocker', at(-4, -4), 0, cfg);
    expect(JSON.stringify(W0.map.blueprints)).toBe(before);
  });
});
