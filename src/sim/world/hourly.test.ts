import { describe, expect, it } from 'vitest';
import { WORLD_CONFIG } from '../../data/worldConfig';
import {
  completeBlueprint,
  computeRooms,
  getTileSpeed,
  isTilePassable,
  placeBuildingBlueprint,
} from '../map';
import type { BuildingInstance, BuildingKindId, DirtyFlags, StructureKind, TilePos } from '../map';
import { computeRegions } from '../pathfinding';
import { computePowerGrid, readPowerSlots, runPowerHour, writePowerSlots } from '../power';
import {
  hourOfDay as tempHourOfDay,
  advanceTemperatureIllness,
  advanceWeatherHour,
  getWeatherKind,
  illnessStage,
  inheritRoomTemperatures,
  isRaining,
  normalizeTargetTemperature,
  outdoorTemperature,
  runTemperatureHour,
} from '../temp';
import {
  appendEventLog,
  buildNav,
  getGameTime,
  hourOfDay,
  isHourlyDue,
  isRealtimeDue,
  stepWorld,
} from './index';
import { EVENT_LOG_EXCLUDED_KINDS, HOURLY_BUCKET_IDS, REALTIME_BUCKET_IDS } from './types';
import type { SimCommand, SimConfig, SimEvent, WorldState } from './types';
import {
  ALL_DIRTY,
  CLEAN,
  W0,
  at,
  cfg,
  eventsOf,
  idxOf,
  must,
  nearestTree,
  noIds,
  run,
  runUntil,
  step,
  withBuilt,
  withPriorities,
} from './testHelpers';

describe('overhaul R0 WLD-165 25-tick realtime buckets (interface only)', () => {
  const rt = WORLD_CONFIG.realtime;

  it('WLD-165 config: 25 ticks a step, 15 steps an hour, offsets power 0 / thermal 5 / morale 10', () => {
    expect(rt.ticksPerStep).toBe(25);
    expect(WORLD_CONFIG.ticksPerGameHour % rt.ticksPerStep).toBe(0);
    expect(WORLD_CONFIG.ticksPerGameHour / rt.ticksPerStep).toBe(15);
    expect(rt.offsets).toEqual({ power: 0, thermal: 5, morale: 10 });
    expect([...REALTIME_BUCKET_IDS]).toEqual(['power', 'thermal', 'morale']);
    const offsets = REALTIME_BUCKET_IDS.map((b) => rt.offsets[b]);
    expect(new Set(offsets).size).toBe(offsets.length);
    for (const o of offsets) expect(Number.isInteger(o) && o >= 0 && o < rt.ticksPerStep).toBe(true);
  });

  it('WLD-165 every bucket is due exactly once per step at tick = offset (mod 25); no two buckets share a tick', () => {
    const steps = 4;
    const seen = new Map<number, string>();
    for (const bucket of REALTIME_BUCKET_IDS) {
      const due: number[] = [];
      for (let tick = 0; tick < steps * rt.ticksPerStep; tick++) if (isRealtimeDue(tick, bucket, WORLD_CONFIG)) due.push(tick);
      const o = rt.offsets[bucket];
      expect(due, bucket).toEqual(Array.from({ length: steps }, (_, k) => o + k * rt.ticksPerStep));
      for (const t of due) {
        expect(seen.has(t), `${bucket}@${t}`).toBe(false);
        seen.set(t, bucket);
      }
    }
    expect(isRealtimeDue(375 * 1000 + 5, 'thermal', WORLD_CONFIG)).toBe(true);
    expect(isRealtimeDue(6, 'thermal', { realtime: { ticksPerStep: 25, offsets: { power: 0, thermal: 6, morale: 7 } } })).toBe(true);
  });
});

describe('overhaul R0 WLD-164 calendar hourOfDay', () => {
  it('WLD-164 tick 0 = startHour; one game hour per ticksPerGameHour; wraps at 24 (continuous, in [0, 24))', () => {
    const tph = WORLD_CONFIG.ticksPerGameHour;
    expect(hourOfDay(0, WORLD_CONFIG)).toBe(WORLD_CONFIG.startHour);
    expect(hourOfDay(tph / 2, WORLD_CONFIG)).toBe(WORLD_CONFIG.startHour + 0.5);
    expect(hourOfDay((24 - WORLD_CONFIG.startHour) * tph, WORLD_CONFIG)).toBe(0);
    for (const tick of [0, 1, 374, 375, 9000, 12345, 1_000_003]) {
      const h = hourOfDay(tick, WORLD_CONFIG);
      expect(h >= 0 && h < 24, String(tick)).toBe(true);
      expect(Math.floor(h), String(tick)).toBe(getGameTime(tick, WORLD_CONFIG).hour);
      expect(h, String(tick)).toBe(tempHourOfDay(tick, WORLD_CONFIG)); // same formula as the former TMP-10 copy
    }
    expect(hourOfDay(-375, WORLD_CONFIG)).toBe(WORLD_CONFIG.startHour - 1);
  });
});

describe('WLD-17 staggered hourly buckets', () => {
  const tph = WORLD_CONFIG.ticksPerGameHour;

  it('WLD-17 every bucket is due exactly once per game hour, at tick = offset (mod ticksPerGameHour)', () => {
    const hours = 3;
    for (const bucket of HOURLY_BUCKET_IDS) {
      const due: number[] = [];
      for (let tick = 0; tick < hours * tph; tick++) if (isHourlyDue(tick, bucket, WORLD_CONFIG)) due.push(tick);
      const offset = WORLD_CONFIG.hourlyOffsets[bucket];
      expect(due, bucket).toEqual([offset, offset + tph, offset + 2 * tph]);
    }
  });

  it('WLD-17 no two buckets are due on the same tick; the answer is deterministic', () => {
    for (let tick = 0; tick < 2 * tph; tick++) {
      const due = HOURLY_BUCKET_IDS.filter((b) => isHourlyDue(tick, b, WORLD_CONFIG));
      expect(due.length, `tick ${tick}`).toBeLessThanOrEqual(1);
      expect(HOURLY_BUCKET_IDS.filter((b) => isHourlyDue(tick, b, WORLD_CONFIG))).toEqual(due);
    }
  });

  it('WLD-17 reads the offsets from config (ARCH-18)', () => {
    const shifted = { ...WORLD_CONFIG, hourlyOffsets: { ...WORLD_CONFIG.hourlyOffsets, power: 10 } };
    expect(isHourlyDue(10, 'power', shifted)).toBe(true);
    expect(isHourlyDue(0, 'power', shifted)).toBe(false);
    expect(isHourlyDue(10 + tph * 40, 'power', shifted)).toBe(true);
  });
});

describe('WLD-18/19 event ids and the event log', () => {
  it('WLD-18 stage 6 numbers events from nextEventSeq in emission order (command events first) and advances it', () => {
    const r = step(W0, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), { x: -1, y: 0 }] }]);
    expect(r.events.map((e) => e.id)).toEqual([1, 2]);
    expect(r.world.nextEventSeq).toBe(3);
    const r2 = step(r.world, [{ type: 'setSpeed', speed: 2 }]);
    expect(r2.events.map((e) => e.id)).toEqual([3]);
    expect(r2.world.nextEventSeq).toBe(4);
    for (const e of [...r.events, ...r2.events]) expect('causeId' in e).toBe(false);
  });

  it('WLD-18 ids stay unique and strictly increasing over a long run, while paused and across skipped ticks', () => {
    const tree = nearestTree(W0.map);
    const paused = step(W0, [{ type: 'togglePause' }]);
    const p2 = step(paused.world, [{ type: 'setSpeed', speed: 2 }, { type: 'debugSkipTicks', ticks: 3 }]);
    expect(p2.world.tick).toBe(3);
    const r = run(step(p2.world, [{ type: 'togglePause' }]).world, 1500, [
      { type: 'designateHarvest', designation: 'chop', tiles: [tree] },
      { type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0), at(3, 0), at(4, 0)] },
    ]);
    const ids = [...p2.events, ...r.events].map((e) => e.id);
    expect(ids.length).toBeGreaterThan(5);
    ids.forEach((id, k) => {
      if (k > 0) expect(id).toBeGreaterThan(ids[k - 1] ?? 0);
    });
    expect(r.world.nextEventSeq).toBe((ids.at(-1) ?? 0) + 1);
  });

  it('WLD-19 stepWorld appends the numbered milestone events to eventLog; excluded kinds are returned but never logged; an idle tick keeps the same log', () => {
    const placed = step(W0, [{ type: 'placeBlueprints', structure: 'wall', tiles: [at(2, 0)] }, { type: 'setSpeed', speed: 2 }]);
    expect(placed.events.map((e) => e.kind)).toEqual(['blueprintPlaced', 'commandRejected']);
    expect(placed.world.eventLog).toBe(W0.eventLog);
    expect(placed.world.nextEventSeq).toBe(3);
    const r = step(W0, [{ type: 'debugSetWeather', weather: 'rain', hours: 2 }]);
    expect(r.events.map((e) => e.kind)).toEqual(['weatherChanged']);
    expect(r.world.eventLog).toEqual(r.events);
    const idle = step(withPriorities(r.world, { construction: 0 }));
    expect(idle.events).toEqual([]);
    expect(idle.world.eventLog).toBe(withPriorities(r.world, { construction: 0 }).eventLog);
  });

  it('WLD-19 appendEventLog keeps events younger than maxAgeHours x ticksPerGameHour, then the last maxEntries', () => {
    const conf = { ...WORLD_CONFIG, eventLog: { maxEntries: 4, maxAgeHours: 1 } };
    const tph = conf.ticksPerGameHour;
    const ev = (id: number, tick: number): SimEvent => ({
      id,
      tick,
      kind: 'weatherChanged',
      causeKey: 'temp',
      payload: { weather: 'rain' },
    });
    const noise = (id: number, tick: number): SimEvent => ({
      id,
      tick,
      kind: 'commandRejected',
      causeKey: 'system',
      payload: { command: 'setSpeed', reason: 'invalidSpeed' },
    });
    const log = Object.freeze([ev(1, 0), ev(2, 10), ev(3, tph)]);
    // Age: at tick tph + 10 the event at tick 10 is exactly one hour old -> dropped; tick tph - ... kept.
    expect(appendEventLog(log, [ev(4, tph + 10)], tph + 10, conf).map((e) => e.id)).toEqual([3, 4]);
    expect(appendEventLog(log, [ev(4, tph + 9)], tph + 9, conf).map((e) => e.id)).toEqual([2, 3, 4]);
    // Count: only the last maxEntries survive.
    expect(appendEventLog(log, [ev(4, 20), ev(5, 21), ev(6, 22)], 22, conf).map((e) => e.id)).toEqual([3, 4, 5, 6]);
    // Nothing to add and nothing to prune: the same array; the input is never mutated.
    expect(appendEventLog(log, [], 20, conf)).toBe(log);
    expect(appendEventLog(log, [], tph + 10, conf).map((e) => e.id)).toEqual([3]);
    expect(log.map((e) => e.id)).toEqual([1, 2, 3]);
    // EVENT_LOG_EXCLUDED_KINDS are dropped before pruning; only excluded events and nothing to prune -> the same array.
    expect(appendEventLog(log, [noise(4, 20), ev(5, 21), noise(6, 22)], 22, conf).map((e) => e.id)).toEqual([1, 2, 3, 5]);
    expect(appendEventLog(log, [noise(4, 20)], 20, conf)).toBe(log);
    expect(EVENT_LOG_EXCLUDED_KINDS).toEqual([
      'commandRejected',
      'blueprintPlaced',
      'blueprintRejected',
      'buildingRejected',
      'blueprintCancelled',
      'designationRejected',
      'harvestCompleted',
      'structureCompleted',
      'itemsStored',
      // W2-2 per-meal / per-tile noise (cropDied, cookingFailed and foodSpoiled stay in the log).
      'mealEaten',
      'mealCooked',
      // PR-W3-2A WLD-138: one shotResolved per shot is returned by stepWorld but never logged.
      'shotResolved',
      // PR-R WLD-138: one structureAttacked per attack cycle — same (structureDestroyed / roofCollapsed stay logged).
      'structureAttacked',
    ]);
    expect(EVENT_LOG_EXCLUDED_KINDS).not.toContain('structureDestroyed');
    expect(EVENT_LOG_EXCLUDED_KINDS).not.toContain('roofCollapsed');
  });

  it('WLD-19 a long run keeps the log within maxEntries and the age window (pruning at stage 6)', () => {
    const conf: SimConfig = { ...cfg, world: { ...cfg.world, eventLog: { maxEntries: 5, maxAgeHours: 24 } } };
    // Alternating forced weather: one logged weatherChanged per step.
    const flip = (k: number): SimCommand => ({ type: 'debugSetWeather', weather: k % 2 === 0 ? 'rain' : 'clear', hours: 1 });
    let w = W0;
    for (let k = 0; k < 12; k++) w = stepWorld(w, [flip(k)], conf).world;
    expect(w.eventLog.map((e) => e.id)).toEqual([8, 9, 10, 11, 12]);
    const aged: SimConfig = { ...cfg, world: { ...cfg.world, eventLog: { maxEntries: 200, maxAgeHours: 1 } } };
    let v = stepWorld(W0, [flip(0)], aged).world;
    for (let k = 0; k < cfg.world.ticksPerGameHour; k++) v = stepWorld(v, [], aged).world;
    expect(v.eventLog).toEqual([]);
    expect(v.nextEventSeq).toBe(2);
  });
});


describe('WLD-70/72 selective cache rebuild (dirty flags)', () => {
  const withFlags = (w: WorldState, flags: DirtyFlags): WorldState => ({ ...w, map: { ...w.map, dirtyFlags: flags } });

  it('WLD-72 only the caches whose flag is on are rebuilt; every flag is cleared', () => {
    // PR-R MAP-72 / WLD-152 (2단계 fixture fix): the roof stands on a completed support wall within rangeTiles, so the
    // nav recompute below has no roof to collapse (a collapse would turn the room rebuild on as well).
    const lone = withBuilt(W0, 'roof', [at(2, 2)], false);
    const fell = step(withFlags(lone, { nav: true, room: false, power: false })).world;
    expect(fell.map.structures.roof[idxOf(at(2, 2))]).toBeNull();
    expect(fell.map.roomIdByTile).not.toBe(lone.map.roomIdByTile);
    const roofed = withBuilt(withBuilt(W0, 'wall', [at(2, 5)], false), 'roof', [at(2, 2)], false);
    const onlyRoom = step(withFlags(roofed, { nav: false, room: true, power: false })).world;
    expect(onlyRoom.nav).toBe(roofed.nav);
    expect(onlyRoom.powerGrid).toBe(roofed.powerGrid);
    expect(onlyRoom.map.roomIdByTile).not.toBe(roofed.map.roomIdByTile);
    expect(onlyRoom.map.dirtyFlags).toEqual(CLEAN);

    const onlyNav = step(withFlags(roofed, { nav: true, room: false, power: false })).world;
    expect(onlyNav.nav).not.toBe(roofed.nav);
    expect(onlyNav.nav).toEqual(buildNav(roofed.map, cfg));
    expect(onlyNav.map.roomIdByTile).toBe(roofed.map.roomIdByTile);
    expect(onlyNav.map.rooms).toBe(roofed.map.rooms);
    expect(onlyNav.powerGrid).toBe(roofed.powerGrid);

    const onlyPower = step(withFlags(roofed, { nav: false, room: false, power: true })).world;
    expect(onlyPower.nav).toBe(roofed.nav);
    expect(onlyPower.map.roomIdByTile).toBe(roofed.map.roomIdByTile);
    expect(onlyPower.powerGrid).not.toBe(roofed.powerGrid);
    expect(onlyPower.powerGrid).toEqual(computePowerGrid(roofed.map, cfg.build, cfg.power));
    expect(onlyPower.map.dirtyFlags).toEqual(CLEAN);
  });

  it('WLD-72 a completed roof rebuilds only rooms; a completed wire only the power grid; a floor nav + the power grid', () => {
    const build = (kind: StructureKind, base: WorldState = W0): { before: WorldState; after: WorldState } => {
      const t = at(2, 2);
      const r = runUntil(base, (_w, ev) => eventsOf(ev, 'structureCompleted').length > 0, 3000, [
        { type: 'placeBlueprints', structure: kind, tiles: [t] },
      ]);
      // The tick before completion vs the completing tick.
      const before = run(base, r.ticks - 1, [{ type: 'placeBlueprints', structure: kind, tiles: [t] }]).world;
      return { before, after: r.world };
    };
    // PR-R MAP-73: a roof needs a completed support within rangeTiles — a lone wall 3 tiles away holds it.
    expect(step(W0, [{ type: 'placeBlueprints', structure: 'roof', tiles: [at(2, 2)] }]).world.map.blueprints).toEqual(W0.map.blueprints);
    const roof = build('roof', withBuilt(W0, 'wall', [at(2, 5)], false));
    expect(roof.after.nav).toBe(roof.before.nav);
    expect(roof.after.map.roomIdByTile).not.toBe(roof.before.map.roomIdByTile);
    expect(roof.after.powerGrid).toBe(roof.before.powerGrid);
    const wire = build('wire');
    expect(wire.after.map.structures.wire[idxOf(at(2, 2))]).toBe('wire');
    expect(wire.after.nav).toBe(wire.before.nav);
    expect(wire.after.map.roomIdByTile).toBe(wire.before.map.roomIdByTile);
    expect(wire.after.powerGrid).not.toBe(wire.before.powerGrid);
    expect(wire.after.powerGrid).toEqual(computePowerGrid(wire.after.map, cfg.build, cfg.power));
    expect(wire.after.powerGrid.netByTile[idxOf(at(2, 2))]).toBeGreaterThanOrEqual(0);
    const floor = build('floor');
    expect(floor.after.nav).not.toBe(floor.before.nav);
    expect(floor.after.map.roomIdByTile).toBe(floor.before.map.roomIdByTile);
    expect(floor.after.powerGrid).not.toBe(floor.before.powerGrid);
    for (const r of [roof, wire, floor]) expect(r.after.map.dirtyFlags).toEqual(CLEAN);
  });
});

describe('WLD-73 typed-array nav cache', () => {
  it('WLD-73 nav = Uint8Array passable (MAP-30), Float32Array 1 / tileSpeed, Int32Array regions (PTH-06)', () => {
    const nav = W0.nav;
    expect(nav.passable).toBeInstanceOf(Uint8Array);
    expect(nav.moveCost).toBeInstanceOf(Float32Array);
    expect(nav.regionByTile).toBeInstanceOf(Int32Array);
    const n = W0.map.width * W0.map.height;
    expect([nav.passable.length, nav.moveCost.length, nav.regionByTile.length]).toEqual([n, n, n]);
    for (let i = 0; i < n; i += 37) {
      expect(nav.passable[i]).toBe(isTilePassable(W0.map, i, cfg.map, cfg.build) ? 1 : 0);
      expect(nav.moveCost[i]).toBe(Math.fround(1 / getTileSpeed(W0.map, i, cfg.movement)));
    }
    expect(nav.regionByTile).toEqual(computeRegions(nav));
    expect(W0.map.roomIdByTile).toBeInstanceOf(Int32Array);
    expect(W0.map.buildingIdByTile).toBeInstanceOf(Int32Array);
  });
});


describe('W2-1 power / temperature / weather integration (PWR, TMP, WLD-12/13/17/19/30/53/55/56)', () => {
  const tph = cfg.world.ticksPerGameHour;
  const tempOffset = cfg.world.hourlyOffsets.temp;
  const powerOffset = cfg.world.hourlyOffsets.power;
  const noRain: SimConfig = { ...cfg, weather: { ...cfg.weather, rain: { ...cfg.weather.rain, chancePerHour: 0 } } };
  /** WLD-12 debugSetWeather end tick: the first temp-bucket tick at or after `t`. */
  const alignedEnd = (t: number): number => t + ((((tempOffset - t) % tph) + tph) % tph);

  /** Completed buildings written directly (test setup): caches rebuilt, flags clean. */
  const withCompleted = (
    w: WorldState,
    specs: readonly { readonly kind: BuildingKindId; readonly pos: TilePos; readonly rotation?: number }[],
  ): WorldState => {
    let map = w.map;
    for (const spec of specs) {
      const r = placeBuildingBlueprint(map, spec.kind, spec.pos, spec.rotation ?? 0, cfg.map, cfg.build);
      map = completeBlueprint(r.map, must(r.placed), cfg.build);
    }
    map = { ...map, ...computeRooms(map, cfg.map, cfg.build), dirtyFlags: CLEAN };
    return { ...w, map, nav: buildNav(map, cfg), powerGrid: computePowerGrid(map, cfg.build, cfg.power) };
  };
  const buildingOf = (w: WorldState, kind: BuildingKindId): BuildingInstance =>
    must(Object.values(w.map.buildingsById).find((b) => b.kind === kind));
  const slotsOf = (w: WorldState, id: number) => readPowerSlots(must(w.map.buildingsById[id]), cfg.power);
  const withSlots = (w: WorldState, id: number, patch: Parameters<typeof writePowerSlots>[1]): WorldState => ({
    ...w,
    map: { ...w.map, buildingsById: { ...w.map.buildingsById, [id]: writePowerSlots(must(w.map.buildingsById[id]), patch) } },
  });
  /** A 3x3 room (interior dx 3..5, dy 3..5) walled by a ring at dx / dy 2..6. */
  const RING: readonly TilePos[] = Array.from({ length: 5 }, (_, i) => [at(2 + i, 2), at(2 + i, 6), at(2, 2 + i), at(6, 2 + i)]).flat();
  const INTERIOR: readonly TilePos[] = Array.from({ length: 9 }, (_, k) => at(3 + (k % 3), 3 + Math.floor(k / 3)));
  /** The room, roofed, wired to the hatch through its walls, with a heater inside. */
  const heatedRoom = (): WorldState => {
    let w = withBuilt(W0, 'wall', RING, false);
    w = withBuilt(w, 'roof', INTERIOR, false);
    w = withBuilt(w, 'wire', [at(1, 0), at(1, 1), at(1, 2)], false);
    return withCompleted(w, [{ kind: 'heater', pos: at(3, 3) }]);
  };

  it('WLD-20 createWorld: powerGrid derived from the map, empty weather, indoor rooms at the tick-0 outdoor temperature', () => {
    expect(W0.powerGrid).toEqual(computePowerGrid(W0.map, cfg.build, cfg.power));
    const hatchNet = must(W0.powerGrid.nets[must(W0.powerGrid.netByTile[W0.map.hatchIndex])]);
    expect(hatchNet.hasHatch).toBe(true);
    expect(W0.climate.weather).toEqual({ rain: null, anomaly: null });
    const out0 = outdoorTemperature(0, W0.climate.weather, cfg.world, cfg.temp, cfg.weather);
    expect(W0.climate.roomTemps).toEqual(inheritRoomTemperatures(W0.map, {}, W0.map, out0));
  });

  it('PWR-20 the power bucket runs runPowerHour at its offset: the shelter battery powers a wired consumer, a lone one is shed', () => {
    // Overhaul R0 deleted the lamp: the electric stove (2x1 unprotected consumer) stands in (fixture choice).
    let w = withCompleted(W0, [
      { kind: 'electricStove', pos: at(3, 0) },
      { kind: 'electricStove', pos: at(3, 4) },
    ]);
    w = withBuilt(w, 'wire', [at(1, 0), at(2, 0)], false);
    expect(w.tick % tph).toBe(powerOffset);
    const expected = runPowerHour(
      { map: w.map, grid: w.powerGrid, tick: 0, hourOfDay: getGameTime(0, cfg.world).hour, raining: false, ticksPerGameHour: tph },
      { power: cfg.power, build: cfg.build, rain: cfg.weather.rain },
    );
    const r = step(w);
    expect(r.world.map.buildingsById).toEqual(expected.buildingsById);
    expect(slotsOf(r.world, 1)).toMatchObject({ powered: true, shed: false });
    expect(slotsOf(r.world, 2)).toMatchObject({ powered: false, shed: true, restartTick: cfg.power.loadShed.restartCooldownHours * tph });
    expect(noIds(r.events)).toEqual([
      { tick: 0, kind: 'powerShed', causeKey: 'power', payload: { buildingId: 2, building: 'electricStove', ...at(3, 4) } },
    ]);
    expect(r.world.eventLog).toEqual(r.events);
    // Between buckets nothing is recomputed.
    expect(step(r.world).world.map.buildingsById).toBe(r.world.map.buildingsById);
  });

  it('WLD-12 W2-1 building commands: rejections in order, then toggles, repair designation and normalized targets', () => {
    let w = withCompleted(W0, [
      { kind: 'woodGenerator', pos: at(2, 2) },
      { kind: 'heater', pos: at(5, 2) },
      // Overhaul R0: bed = the unpowered building (was the table), alarm radar = the plain consumer (was the lamp).
      { kind: 'bed', pos: at(2, -3) },
      { kind: 'alarmRadar', pos: at(5, -2) },
    ]);
    expect(Object.values(w.map.buildingsById).map((b) => [b.id, b.kind])).toEqual([
      [1, 'woodGenerator'],
      [2, 'heater'],
      [3, 'bed'],
      [4, 'alarmRadar'],
    ]);
    // Tick 1: no hourly bucket runs, so only the commands change the buildings.
    w = { ...withSlots(w, 4, { powered: true, output: 0 }), tick: 1 };
    const r = step(w, [
      { type: 'setBuildingEnabled', buildingId: 99, enabled: false },
      { type: 'setBuildingEnabled', buildingId: 3, enabled: false },
      { type: 'setBuildingEnabled', buildingId: 4, enabled: false },
      { type: 'setGeneratorOverdrive', buildingId: 4, overdrive: true },
      { type: 'setGeneratorOverdrive', buildingId: 1, overdrive: true },
      { type: 'setGeneratorAutoRefuel', buildingId: 2, autoRefuel: false },
      { type: 'setGeneratorAutoRefuel', buildingId: 1, autoRefuel: false },
      { type: 'designateRepair', buildingId: 1 },
      { type: 'setTargetTemperature', buildingId: 4, target: 20 },
      { type: 'setTargetTemperature', buildingId: 2, target: Number.NaN },
      { type: 'setTargetTemperature', buildingId: 2, target: 99 },
      { type: 'debugSetWeather', weather: 'snow' as never, hours: 2 },
      { type: 'debugSetWeather', weather: 'rain', hours: 0 },
      { type: 'debugSetWeather', weather: 'rain', hours: 1.5 },
    ]);
    expect(eventsOf(r.events, 'commandRejected').map((e) => [e.payload.command, e.payload.reason])).toEqual([
      ['setBuildingEnabled', 'unknownBuilding'],
      ['setBuildingEnabled', 'notApplicable'],
      ['setGeneratorOverdrive', 'notApplicable'],
      ['setGeneratorAutoRefuel', 'notApplicable'],
      ['designateRepair', 'notBroken'],
      ['setTargetTemperature', 'notApplicable'],
      ['setTargetTemperature', 'invalidTemperature'],
      ['debugSetWeather', 'invalidWeather'],
      ['debugSetWeather', 'invalidTicks'],
      ['debugSetWeather', 'invalidTicks'],
    ]);
    const after = r.world.map.buildingsById;
    expect(after[3]).toBe(w.map.buildingsById[3]);
    expect(must(after[4]).enabled).toBe(false);
    expect(slotsOf(r.world, 4)).toMatchObject({ powered: false, shed: false, output: 0 });
    expect(slotsOf(r.world, 1)).toMatchObject({ overdrive: true, autoRefuel: false, repairRequested: false });
    expect(must(after[2]).state.targetTemp).toBe(normalizeTargetTemperature(99, cfg.temp));
    expect(r.world.climate).toBe(w.climate);

    // A broken building accepts designateRepair; vents are switchable without power (open / closed).
    const broken = withSlots(r.world, 1, { broken: true });
    const rep = step(broken, [{ type: 'designateRepair', buildingId: 1 }]);
    expect(slotsOf(rep.world, 1)).toMatchObject({ broken: true, repairRequested: true });
    expect(eventsOf(rep.events, 'commandRejected')).toEqual([]);
  });

  it('TMP-06 debugSetWeather: the end is aligned to a temp bucket; rain starts at once, an anomaly at its first bucket; expiry reports clear', () => {
    const w1: WorldState = { ...W0, tick: 1 };
    const rainEnd = alignedEnd(1 + 2 * tph);
    const rain = stepWorld(w1, [{ type: 'debugSetWeather', weather: 'rain', hours: 2 }], noRain);
    expect(rain.world.climate.weather).toEqual({ rain: { untilTick: rainEnd }, anomaly: null });
    expect(noIds(rain.events)).toEqual([{ tick: 1, kind: 'weatherChanged', causeKey: 'temp', payload: { weather: 'rain' } }]);
    let w = rain.world;
    const events: SimEvent[] = [];
    while (w.tick <= rainEnd) {
      const r = stepWorld(w, [], noRain);
      events.push(...r.events);
      w = r.world;
    }
    expect(noIds(eventsOf(events, 'weatherChanged'))).toEqual([
      { tick: rainEnd, kind: 'weatherChanged', causeKey: 'temp', payload: { weather: 'clear' } },
    ]);
    expect(w.climate.weather.rain).toBeNull();

    const heatEnd = alignedEnd(1 + 3 * tph);
    const heat = stepWorld(w1, [{ type: 'debugSetWeather', weather: 'heatwave', hours: 3 }], noRain);
    expect(heat.world.climate.weather).toEqual({ rain: null, anomaly: { kind: 'heatwave', startTick: heatEnd - 3 * tph, endTick: heatEnd } });
    expect(eventsOf(heat.events, 'weatherChanged')).toEqual([]);
    const started = run(heat.world, tempOffset - heat.world.tick + 1);
    expect(started.world.tick).toBe(tempOffset + 1);
    expect(noIds(eventsOf(started.events, 'weatherChanged'))).toEqual([
      { tick: tempOffset, kind: 'weatherChanged', causeKey: 'temp', payload: { weather: 'heatwave' } },
    ]);
    const cleared = step(started.world, [{ type: 'debugSetWeather', weather: 'clear', hours: 1 }]);
    expect(cleared.world.climate.weather).toEqual({ rain: null, anomaly: null });
    expect(noIds(eventsOf(cleared.events, 'weatherChanged'))).toEqual([
      { tick: tempOffset + 1, kind: 'weatherChanged', causeKey: 'temp', payload: { weather: 'clear' } },
    ]);
  });

  it('TMP-03/04 the temp bucket rolls rain on the storyteller stream only (advanceWeatherHour oracle)', () => {
    const always: SimConfig = { ...cfg, weather: { ...cfg.weather, rain: { ...cfg.weather.rain, chancePerHour: 1 } } };
    let w = W0;
    for (let t = 0; t < tempOffset; t++) w = stepWorld(w, [], always).world;
    expect(w.tick).toBe(tempOffset);
    expect(w.climate.weather).toEqual({ rain: null, anomaly: null });
    const oracle = advanceWeatherHour(w.climate.weather, tempOffset, w.rng.storyteller, tph, always.weather);
    const r = stepWorld(w, [], always);
    expect(r.world.climate.weather).toEqual(oracle.weather);
    expect(r.world.rng.storyteller).toEqual(oracle.rng);
    expect(isRaining(r.world.climate.weather, tempOffset)).toBe(true);
    expect(getWeatherKind(r.world.climate.weather, tempOffset)).toBe('rain');
    expect(noIds(eventsOf(r.events, 'weatherChanged'))).toEqual([
      { tick: tempOffset, kind: 'weatherChanged', causeKey: 'temp', payload: { weather: 'rain' } },
    ]);
    for (const id of ['mapGen', 'combat', 'colonist'] as const) expect(r.world.rng[id]).toEqual(w.rng[id]);
  });

  it('TMP-22/23 the temp bucket exchanges indoor rooms with the outdoors and runs powered heaters (runTemperatureHour oracle)', () => {
    const w = heatedRoom();
    const roomId = must(w.map.roomIdByTile[idxOf(at(4, 4))]);
    expect(w.map.rooms.find((room) => room.id === roomId)?.indoor).toBe(true);
    const heater = buildingOf(w, 'heater');
    expect(w.powerGrid.netByTile[idxOf(at(3, 3))]).toBe(w.powerGrid.netByTile[w.map.hatchIndex]);
    const before = run(w, tempOffset).world;
    expect(slotsOf(before, heater.id)).toMatchObject({ powered: true, shed: false });
    const r = step(before);
    const outdoor = outdoorTemperature(tempOffset, r.world.climate.weather, cfg.world, cfg.temp, cfg.weather);
    const expected = runTemperatureHour(
      { map: before.map, roomTemps: before.climate.roomTemps, outdoorTemp: outdoor, runningDeviceIds: [heater.id] },
      { temp: cfg.temp, build: cfg.build },
    );
    expect(r.world.climate.roomTemps).toEqual(expected);
    expect(must(expected[String(roomId)])).toBeGreaterThan(outdoor);

    // Switched off, the heater is unpowered at once and the next temp bucket only exchanges with the outdoors.
    const off = step(r.world, [{ type: 'setBuildingEnabled', buildingId: heater.id, enabled: false }]).world;
    expect(slotsOf(off, heater.id)).toMatchObject({ powered: false });
    const prev = run(off, tempOffset + tph - off.tick).world;
    expect(prev.tick).toBe(tempOffset + tph);
    const next = step(prev);
    const outdoor2 = outdoorTemperature(tempOffset + tph, next.world.climate.weather, cfg.world, cfg.temp, cfg.weather);
    expect(next.world.climate.roomTemps).toEqual(
      runTemperatureHour(
        { map: prev.map, roomTemps: prev.climate.roomTemps, outdoorTemp: outdoor2, runningDeviceIds: [] },
        { temp: cfg.temp, build: cfg.build },
      ),
    );
  });

  it('TMP-26/27 roomFormed: the rebuild that closes an indoor room reports it once; it starts at the outdoor temperature', () => {
    const walled = withBuilt(W0, 'wall', RING, false);
    const r = step(withBuilt(walled, 'roof', INTERIOR, true));
    const roomId = must(r.world.map.roomIdByTile[idxOf(at(4, 4))]);
    const formed = eventsOf(r.events, 'roomFormed');
    expect(noIds(formed)).toEqual([
      { tick: 0, kind: 'roomFormed', causeKey: 'labor', payload: { roomId, tileCount: INTERIOR.length, ...at(3, 3) } },
    ]);
    const outdoor = outdoorTemperature(0, W0.climate.weather, cfg.world, cfg.temp, cfg.weather);
    // TMP-26 is a per-tile mean: equal to the outdoor temperature up to floating-point rounding (no exact override).
    expect(r.world.climate.roomTemps).toEqual(inheritRoomTemperatures(walled.map, walled.climate.roomTemps, r.world.map, outdoor));
    expect(Object.keys(r.world.climate.roomTemps)).toEqual([String(roomId)]);
    expect(must(r.world.climate.roomTemps[String(roomId)])).toBeCloseTo(outdoor, 9);
    expect(r.world.eventLog).toContainEqual(must(formed[0]));
    // Rebuilding the same rooms forms nothing and keeps the temperature (TMP-26 mean of the previous value).
    const again = step({ ...r.world, map: { ...r.world.map, dirtyFlags: ALL_DIRTY } });
    expect(eventsOf(again.events, 'roomFormed')).toEqual([]);
    const outdoor1 = outdoorTemperature(1, W0.climate.weather, cfg.world, cfg.temp, cfg.weather);
    expect(again.world.climate.roomTemps).toEqual(
      inheritRoomTemperatures(r.world.map, r.world.climate.roomTemps, again.world.map, outdoor1),
    );
    expect(must(again.world.climate.roomTemps[String(roomId)])).toBeCloseTo(must(r.world.climate.roomTemps[String(roomId)]), 9);
  });

  it('TMP-30/32 + HLT-16 outdoors in a cold snap colonists gain hypothermia each temp bucket, report stages and are incapacitated — never dead (overhaul R1 WLD-170, causeKey temp)', () => {
    const cold: SimConfig = {
      ...cfg,
      weather: { ...cfg.weather, anomalyRampHours: 1, anomalies: { ...cfg.weather.anomalies, coldSnap: { offsetC: -40 } } },
    };
    const start = stepWorld(W0, [{ type: 'debugSetWeather', weather: 'coldSnap', hours: 48 }], cold);
    const weather = start.world.climate.weather;
    let w = start.world;
    const events: SimEvent[] = [...start.events];
    // Oracle: nobody is indoors (no rooms on the start map), so each colonist feels the outdoor temperature.
    let oracle = must(W0.healthById.c1);
    for (let k = 0; k < 2; k++) {
      const bucket = tempOffset + k * tph;
      while (w.tick <= bucket) {
        const r = stepWorld(w, [], cold);
        events.push(...r.events);
        w = r.world;
      }
      oracle = advanceTemperatureIllness(oracle, outdoorTemperature(bucket, weather, cfg.world, cfg.temp, cold.weather), 1, cfg.temp);
      for (const id of w.colonistIds) expect(must(w.healthById[id]).hypothermia).toBeCloseTo(oracle.hypothermia, 12);
    }
    expect(oracle.hypothermia).toBeGreaterThan(0);
    for (let guard = 0; guard < 24 * tph && w.colonistIds.some((id) => w.lifeById[id] !== 'incapacitated'); guard++) {
      const r = stepWorld(w, [], cold);
      events.push(...r.events);
      w = r.world;
    }
    expect(w.colonistIds.every((id) => w.lifeById[id] === 'incapacitated')).toBe(true);
    const downed = eventsOf(events, 'colonistIncapacitated');
    expect(downed).toHaveLength(w.colonistIds.length);
    for (const e of downed) {
      expect(e.causeKey).toBe('temp');
      expect(e.payload.causes).toContain('hypothermia');
    }
    const c1 = eventsOf(events, 'temperatureIllness').filter((e) => e.payload.colonistId === 'c1');
    expect(c1.map((e) => [e.payload.illness, e.payload.stage])).toEqual([
      ['hypothermia', 1],
      ['hypothermia', 2],
      ['hypothermia', 3],
    ]);
    for (const e of c1) {
      expect(e.causeKey).toBe('temp');
      expect(illnessStage(e.payload.severity, cfg.temp)).toBe(e.payload.stage);
    }
    expect(w.eventLog.filter((e) => e.kind === 'colonistIncapacitated')).toHaveLength(w.colonistIds.length);
    expect(w.eventLog.filter((e) => e.kind === 'colonyDefeated')).toHaveLength(1);
  });

  it('PWR-15/WLD-55 refuel: an idle hauler carries shelter wood to an auto-refuel generator below its threshold', () => {
    const spec = must(cfg.power.fuelGenerators.woodGenerator);
    const w = withCompleted(W0, [{ kind: 'woodGenerator', pos: at(3, 2) }]);
    const gen = buildingOf(w, 'woodGenerator');
    const amount = Math.min(Math.floor(spec.fuelCapacity), cfg.work.carryCapacity, W0.storage.wood);
    const first = step(w);
    expect(Object.values(first.world.jobById).filter((j) => j !== null)).toEqual([
      expect.objectContaining({ kind: 'refuel', reservedKey: `refuel:${gen.id}`, buildingId: gen.id, amount }),
    ]);
    const r = runUntil(first.world, (cur) => slotsOf(cur, gen.id).fuel > 0, 2000);
    expect(r.world.tick).toBeLessThan(tph); // before the next power bucket burns any of it
    expect(slotsOf(r.world, gen.id).fuel).toBe(amount);
    expect(r.world.storage.wood).toBe(W0.storage.wood - amount);
    expect(r.world.reservations).toEqual({});
    expect(r.world.colonistIds.every((id) => r.world.jobById[id] === null && r.world.carryById[id] === null)).toBe(true);
    // At or above refuelBelowRatio x capacity nobody refuels again.
    expect(amount).toBeGreaterThanOrEqual(spec.fuelCapacity * spec.refuelBelowRatio);
    expect(step(r.world).world.reservations).toEqual({});

    // autoRefuel off: nobody refuels.
    const off = run(w, 200, [{ type: 'setGeneratorAutoRefuel', buildingId: gen.id, autoRefuel: false }]).world;
    expect(slotsOf(off, gen.id).fuel).toBe(0);
    expect(off.storage.wood).toBe(W0.storage.wood);
  });

  it('PWR-31/WLD-56 repair: designateRepair on a broken generator; a builder consumes the parts and restores it (buildingRepaired)', () => {
    let w = withCompleted(W0, [{ kind: 'woodGenerator', pos: at(3, 2) }]);
    const gen = buildingOf(w, 'woodGenerator');
    w = withSlots(w, gen.id, { broken: true, heat: 1, durability: 0.4, autoRefuel: false });
    // Without the parts in the shelter nobody takes the repair.
    const noParts: WorldState = { ...w, storage: { ...w.storage, parts: 0 } };
    const idle = run(noParts, 300, [{ type: 'designateRepair', buildingId: gen.id }]).world;
    expect(slotsOf(idle, gen.id)).toMatchObject({ broken: true, repairRequested: true });
    expect(idle.colonistIds.every((id) => idle.jobById[id] === null)).toBe(true);

    const r = runUntil(w, (_c, ev) => eventsOf(ev, 'buildingRepaired').length > 0, 3000, [
      { type: 'designateRepair', buildingId: gen.id },
    ]);
    const done = must(eventsOf(r.events, 'buildingRepaired')[0]);
    expect(done.causeKey).toBe('power');
    expect(done.payload).toMatchObject({ building: 'woodGenerator', buildingId: gen.id, ...at(3, 2) });
    expect(slotsOf(r.world, gen.id)).toMatchObject({ broken: false, repairRequested: false, durability: 1, heat: 0 });
    expect(r.world.storage.parts).toBe(W0.storage.parts - (cfg.power.repair.cost.parts ?? 0));
    expect(r.world.eventLog).toContainEqual(done);
    expect(r.world.reservations).toEqual({});
    // It took at least repair.workTicks / (the fastest work speed) ticks of work.
    expect(r.ticks).toBeGreaterThanOrEqual(cfg.power.repair.workTicks / Math.max(...cfg.work.skillSpeedByLevel));
  });

  it('WLD-30 rain: a colonist stepping onto an unroofed tile moves at outdoorMoveMultiplier x speed; under a roof at full speed', () => {
    const goal = at(5, 0);
    const raining = (w: WorldState): WorldState => ({
      ...w,
      climate: { ...w.climate, weather: { rain: { untilTick: 100_000 }, anomaly: null } },
    });
    const moved = (w: WorldState): number => {
      const r = step(w, [{ type: 'moveColonist', colonistId: 'c1', ...goal }]);
      const a = must(w.positionById.c1);
      const b = must(r.world.positionById.c1);
      return Math.hypot(b.x - a.x, b.y - a.y);
    };
    const clear = moved(W0);
    expect(clear).toBeGreaterThan(0);
    expect(clear).toBeLessThan(0.5);
    expect(moved(raining(W0))).toBeCloseTo(clear * cfg.weather.rain.outdoorMoveMultiplier, 9);
    const roofTiles = Array.from({ length: 21 }, (_, k) => at(-1 + (k % 7), -1 + Math.floor(k / 7)));
    expect(moved(raining(withBuilt(W0, 'roof', roofTiles, false)))).toBeCloseTo(clear, 9);
  });
});
