import { researchWork } from './actionWorkLabor';
import { centerOf } from './testHelpers';
import { describe, expect, it } from 'vitest';
import * as mapApi from '../map';
import type { FunctionalRoomApi, RoomFixture, TilePos } from '../map/types';
import * as powerApi from '../power';
import type { PowerConsumer, RealtimePowerApi } from '../power/types';
import * as tempApi from '../temp';
import type { TempApi } from '../temp/types';
import { getColonistMoodFactors } from './moodWorld';
import { deserializeSave, serializeWorld } from './index';
import { ALL_DIRTY, W0, at, cfg, idxOf, must, step, withBuildings, withBuilt, withSlots } from './testHelpers';
import type { WorldState } from './types';

const temp: TempApi = tempApi;
const power: RealtimePowerApi = powerApi;
const rooms: FunctionalRoomApi = mapApi;
const { lighting, loadShed } = cfg.power;
const { ticksPerGameHour: tph, realtime: rt } = cfg.world;
const dt = rt.ticksPerStep / tph;
const cap = cfg.temp.hvac.tilesPerUnit;
const dirty = (w: WorldState) => ({ ...w, map: { ...w.map, dirtyFlags: ALL_DIRTY } });
const slots = (w: WorldState, id: number) => powerApi.readPowerSlots(must(w.map.buildingsById[id]), cfg.power);

// Two 4×9 rooms, an internal door, a solid partition and no connection to the hatch.
// Shift the hatch to the outside for this synthetic map.
const left = at(-4, -4);
const right = at(4, 4);
const door = at(0, 0);
function base() {
  const walls: TilePos[] = [];
  const floor: TilePos[] = [];
  for (let y = -5; y <= 5; y++)
    for (let x = -5; x <= 5; x++) {
      if (!x && !y) continue;
      (Math.abs(x) === 5 || Math.abs(y) === 5 || !x ? walls : floor).push(at(x, y));
    }
  const objects = [...W0.map.objects];
  objects[W0.map.hatchIndex] = null;
  const hatchIndex = idxOf(at(6, 6));
  objects[hatchIndex] = 'shelterHatch';
  let w: WorldState = { ...W0, map: { ...W0.map, objects, hatchIndex } };
  w = withBuilt(w, 'wall', walls, false);
  w = withBuilt(w, 'door', [door], false);
  w = withBuilt(w, 'floor', floor, false);
  w = withBuilt(w, 'roof', floor, false);
  const placed = withBuildings(w, [
    { kind: 'hvac', pos: left },
    { kind: 'hvac', pos: right },
  ]);
  return { ...placed, floor };
}

describe('DAG R2 ① 전역 단위와 우선순위', () => {
  it('공급과 부하, 펄스, 예산의 단위가 함께 바뀐다', () => {
    const b = cfg.build.buildings;
    expect(cfg.power.shelterBattery.output).toBe(100);
    expect([
      b.woodGenerator.powerDelta,
      b.solarPanel.powerDelta,
      b.electricStove.powerDelta,
      b.alarmRadar.powerDelta,
    ]).toEqual([100, 160, -30, -20]);
    expect(b.woodGenerator.powerDelta * must(cfg.power.fuelGenerators.woodGenerator).overdrive.outputMultiplier).toBe(
      140,
    );
    expect(cfg.power.batteries.battery).toMatchObject({ capacity: 1200, efficiency: 1, selfDischargePerHour: 0.02 });
    expect(cfg.combat.support.pulses).toMatchObject({ weakPulse: { cost: 250 }, strongPulse: { cost: 700 } });
    expect(cfg.storyteller.budget.perAvgSupply).toBe(0.3);
    expect(cfg.research.nodes.climateControl.cost).toBe(40);
    expect(b.hvac).toMatchObject({
      size: { w: 1, h: 1 },
      requiredResearch: 'climateControl',
      requiresIndoorFloor: true,
    });
    expect(lighting).toEqual({
      startHour: 19,
      endHour: 6,
      tilesPerLamp: 25,
      powerPerLamp: 4,
      darkWorkMultiplier: 0.85,
    });
    expect(loadShed.priority).toEqual({
      combatLockerCombat: 0,
      oldWorldRelay: 1,
      autoTurret: 1,
      alarmRadar: 1,
      hvac: 2,
      freezerRack: 2,
      mushroomRack: 3,
      electricStove: 4,
      researchBench: 4,
      combatLockerCraft: 4,
      roomLight: 5,
    });
  });
});

describe('TMP-50 멀티소스 BFS', () => {
  it.each(['clear', 'rain', 'heatwave', 'coldSnap'] as const)('%s 내부 문 통과·용량·정수 부하', (weather) => {
    const { world, ids, floor } = base();
    const first = must(ids[0]);
    const one = temp.computeHvacCoverage(world.map, [first], weather, cfg.temp);
    expect(one.coveredMask[idxOf(door)]).toBe(0);
    expect(one.coveredMask.reduce((a, b) => a + b)).toBe(cap);
    expect(one.coveredCountByHvacId[first]).toBe(cap);
    const both = temp.computeHvacCoverage(world.map, [...ids].reverse(), weather, cfg.temp);
    expect(both).toEqual(temp.computeHvacCoverage(world.map, ids, weather, cfg.temp));
    const formula = cfg.temp.hvac.demand[weather];
    for (const id of ids) {
      expect(both.coveredCountByHvacId[id]).toBe(floor.length / ids.length);
      expect(both.demandByHvacId[id]).toBe(formula.base + Math.ceil((floor.length / ids.length) * formula.perTile));
    }
    for (const p of floor) expect(both.coveredMask[idxOf(p)]).toBe(1);
  });

  it('내부 문이 막히면 다른 방으로 넘지 않고, 홀수 분담은 낮은 ID부터 배정한다', () => {
    const { world, ids, floor } = base();
    const closed = withBuilt(world, 'wall', [door], false);
    const one = temp.computeHvacCoverage(closed.map, ids.slice(0, 1), 'clear', cfg.temp);
    expect(one.coveredCountByHvacId[must(ids[0])]).toBe(floor.length / 2);
    expect(one.coveredMask[idxOf(right)]).toBe(0);
    const smaller = withBuilt(world, 'wall', [at(-4, 4)], false);
    const both = temp.computeHvacCoverage(smaller.map, [...ids].reverse(), 'clear', cfg.temp);
    expect(both.coveredCountByHvacId).toEqual({
      [must(ids[0])]: Math.ceil((floor.length - 1) / 2),
      [must(ids[1])]: Math.floor((floor.length - 1) / 2),
    });
  });

  it('② 차단 직후 캐시를 동결하고 다음 틱에만 재계산한다', () => {
    const { world, ids } = base();
    const running = ids.reduce((w, id) => withSlots(w, id, { powered: true }), world);
    const hvacCoverage = temp.computeHvacCoverage(world.map, ids, 'clear', cfg.temp);
    const shed = step({ ...running, hvacCoverage }).world;
    for (const id of ids) expect(slots(shed, id).shed).toBe(true);
    expect(shed.hvacCoverage).toBe(hvacCoverage);
    expect(shed.map.dirtyFlags.hvac).toBe(true);
    const next = step(shed).world;
    expect(next.hvacCoverage.coveredMask.some(Boolean)).toBe(false);
    expect(next.map.dirtyFlags.hvac).toBe(false);
  });

  it('③ 수동 OFF는 다른 기기가 계속 덮는 칸과 기존 잔열을 보존하고 재가동을 잠근다', () => {
    const { world, ids } = base();
    const buildingId = must(ids[0]);
    const battery = withBuildings(world, [{ kind: 'battery', pos: at(1, 1) }]);
    const charged = withSlots(battery.world, must(battery.ids[0]), {
      stored: must(cfg.power.batteries.battery).capacity,
    });
    const running = ids.reduce((w, id) => withSlots(w, id, { powered: true }), charged);
    const before = temp.computeHvacCoverage(running.map, ids, 'clear', cfg.temp);
    const after = temp.computeHvacCoverage(running.map, ids.slice(1), 'clear', cfg.temp);
    const values = Float32Array.from(before.coveredMask);
    values[idxOf(door)] = 0.5;
    const activeBits = new Uint32Array(before.coveredBits);
    const tile = idxOf(door);
    activeBits[tile >>> 5] = (activeBits[tile >>> 5] ?? 0) | (1 << (tile & 31));
    const w = { ...running, tick: 1, paused: true, hvacCoverage: before, thermalBuffer: { values, activeBits } };
    const off = step(w, [{ type: 'setBuildingEnabled', buildingId, enabled: false }]).world;
    expect(slots(off, buildingId).hvacCooldownUntilTick).toBe(w.tick + cfg.temp.hvac.cooldownHours * tph);
    expect(off.thermalBuffer.values).toEqual(
      values.map((v, t) => (before.coveredMask[t] && !after.coveredMask[t] ? 0 : v)),
    );
    expect(off.thermalBuffer.values).not.toEqual(values);
    const enable = { type: 'setBuildingEnabled', buildingId, enabled: true } as const;
    expect(step(off, [enable]).world.map.buildingsById[buildingId]?.enabled).toBe(false);
    const ready = { ...off, tick: slots(off, buildingId).hvacCooldownUntilTick };
    expect(step(ready, [enable]).world.map.buildingsById[buildingId]?.enabled).toBe(true);
  });
});

describe('④ 소비자 통합과 야간 작업', () => {
  it('거리보다 순위가 먼저이며 필요한 만큼만 끈다', () => {
    const p = loadShed.priority;
    const loads: PowerConsumer[] = [
      { priority: p.combatLockerCombat, target: { kind: 'building', buildingId: 1, tile: 6 }, demand: 1 },
      { priority: p.alarmRadar, target: { kind: 'building', buildingId: 2, tile: 5 }, demand: 1 },
      { priority: p.freezerRack, target: { kind: 'tileModule', structureKind: 'freezerRack', tile: 4 }, demand: 1 },
      { priority: p.mushroomRack, target: { kind: 'tileModule', structureKind: 'mushroomRack', tile: 3 }, demand: 1 },
      { priority: p.electricStove, target: { kind: 'building', buildingId: 3, tile: 2 }, demand: 1 },
      { priority: p.roomLight, target: { kind: 'roomLight', roomId: 1, tile: 1 }, demand: 1 },
    ];
    for (let n = 0; n <= loads.length; n++) {
      expect(power.loadShed(loads, n, 0, W0.map.width)).toEqual(
        loads
          .slice(n)
          .reverse()
          .map((x) => x.target),
      );
    }
  });
  it('19시 포함·6시 제외, 조명과 전투·응급 지혈·치료 예외', () => {
    const { startHour, endHour, darkWorkMultiplier } = lighting;
    for (const hour of [startHour, 0, endHour - dt]) {
      expect(power.darknessMultiplier(hour, false, 'domestic', lighting)).toBe(darkWorkMultiplier);
      expect(power.darknessMultiplier(hour, true, 'domestic', lighting)).toBe(1);
      for (const action of ['combat', 'firstAid', 'treatment'] as const) {
        expect(power.darknessMultiplier(hour, false, action, lighting)).toBe(1);
      }
    }
    for (const hour of [endHour, startHour - dt])
      expect(power.darknessMultiplier(hour, false, 'domestic', lighting)).toBe(1);
  });
  it('실내등은 야간 차단 후 재점등 시각까지 대기한다', () => {
    const { world, floor } = base();
    const tick = (lighting.startHour - cfg.world.startHour) * tph;
    const shed = step(dirty({ ...world, tick })).world;
    const room = must(shed.map.roomIdByTile[idxOf(left)]);
    const meta = must(shed.functionalRooms[room]);
    const lamps = Math.ceil(floor.length / 2 / lighting.tilesPerLamp);
    expect(meta).toMatchObject({
      indoor: true,
      hasFullFloor: true,
      lampCount: lamps,
      lightPowerDraw: lamps * lighting.powerPerLamp,
    });
    expect(meta.powerNetId).toBeGreaterThanOrEqual(0);
    const restartTick = tick + loadShed.restartCooldownHours * tph;
    expect(shed.roomLights[room]).toMatchObject({ powered: false, restartTick });
    const battery = withBuildings(shed, [{ kind: 'battery', pos: at(1, 1) }]);
    const charged = withSlots(battery.world, must(battery.ids[0]), {
      stored: must(cfg.power.batteries.battery).capacity,
    });
    const lit = (t: number) => step(dirty({ ...charged, tick: t })).world.roomLights[room]?.powered;
    expect(lit(restartTick - rt.ticksPerStep)).toBe(false);
    expect(lit(restartTick)).toBe(true);
    expect(lit((cfg.world.hoursPerGameDay + lighting.endHour - cfg.world.startHour) * tph)).not.toBe(true);
  });
});

it.each(cfg.world.speedOptions)('⑤ %d× 명령·배속 묶음에도 발전·축전은 25틱마다 한 번만 적분한다', (speed) => {
  const { world, ids } = withBuildings(W0, [
    { kind: 'woodGenerator', pos: at(2, 2) },
    { kind: 'battery', pos: at(4, 2) },
  ]);
  const generator = must(ids[0]);
  const battery = must(ids[1]);
  const spec = must(cfg.power.fuelGenerators.woodGenerator);
  const bat = must(cfg.power.batteries.battery);
  const start = withSlots(world, generator, { fuel: spec.fuelCapacity, autoRefuel: false });
  const paused = step({ ...start, paused: true }, [
    { type: 'setSpeed', speed },
    { type: 'setGeneratorOverdrive', buildingId: generator, overdrive: true },
  ]).world;
  expect(slots(paused, generator)).toMatchObject({ fuel: spec.fuelCapacity, heat: 0, overdrive: true });
  expect(slots(paused, battery).stored).toBe(0);
  expect(paused.speed).toBe(speed);
  expect(slots(paused, generator).output).toBeCloseTo(
    cfg.build.buildings.woodGenerator.powerDelta * spec.overdrive.outputMultiplier,
  );
  const total = rt.ticksPerStep * Math.max(...cfg.world.speedOptions);
  let w = paused;
  for (let i = 0; i < total; i += speed) w = step(w, [{ type: 'debugSkipTicks', ticks: speed }]).world;
  expect(w.tick).toBe(total);
  const hours = total / tph;
  expect(slots(w, generator).fuel).toBeCloseTo(
    spec.fuelCapacity - spec.fuelPerHour * spec.overdrive.fuelMultiplier * hours,
  );
  expect(slots(w, generator).heat).toBeCloseTo(spec.overdrive.heatPerHour * hours);
  let stored = 0;
  for (let t = 0; t < total; t += rt.ticksPerStep) {
    stored *= 1 - bat.selfDischargePerHour * dt;
    stored += cfg.build.buildings.woodGenerator.powerDelta * spec.overdrive.outputMultiplier * bat.efficiency * dt;
  }
  expect(slots(w, battery).stored).toBeCloseTo(stored, 8);
});

it('MAP-100 기능실 4종은 실내·전체 바닥·핵심 설비 보호와 전용 조건이 필요하다', () => {
  const fixture = (kind: RoomFixture) => ({ kind, protected: true });
  const classify = (...kinds: RoomFixture[]) => rooms.classifyFunctionalRoom(true, true, kinds.map(fixture));
  expect(classify('hvac', 'electricStove', 'freezerRack')).toBe('kitchen');
  expect(classify('bed')).toBe('bedroom');
  expect(classify('medicalBed', 'medicalBed')).toBe('infirmary');
  expect(classify('researchBench', 'hvac')).toBe('lab');
  expect(classify('bed', 'bed')).toBe('none');
  expect(classify('bed', 'medicalBed')).toBe('none');
  expect(classify('researchBench', 'other')).toBe('none');
  expect(classify('electricStove', 'researchBench')).toBe('none');
  expect(rooms.classifyFunctionalRoom(true, true, [{ kind: 'bed', protected: false }])).toBe('none');
  expect(rooms.classifyFunctionalRoom(false, true, [fixture('bed')])).toBe('none');
  expect(rooms.classifyFunctionalRoom(true, false, [fixture('bed')])).toBe('none');
});

it('TMP-51 5번 오프셋에서 해치 위 심부 화상도 노출되며 경고는 다운 없이 사기와 회복에 반영된다', () => {
  const health = must(W0.healthById.c1);
  const { exposure } = cfg.temp;
  const atTick = (tick: number) =>
    step({
      ...W0,
      tick,
      healthById: {
        ...W0.healthById,
        c1: { ...health, severeInjury: 'deepBurn' },
      },
    }).world.healthById.c1?.climateExposure;
  expect(atTick(rt.offsets.thermal - 1)).toBe(0);
  expect(atTick(rt.offsets.thermal)).toBeCloseTo(dt * exposure.perHour * exposure.burnMultiplier, 9);
  const hurt = { ...health, hp: cfg.health.maxHp / 2, climateExposure: exposure.threshold };
  const exposed = { ...W0, tick: 1, healthById: { ...W0.healthById, c1: hurt } };
  const next = step(exposed).world;
  expect(next.lifeById.c1).toBe('active');
  expect(next.healthById.c1?.hp).toBeCloseTo(
    hurt.hp + (cfg.health.recovery.awakePerHour * exposure.healingMultiplier) / tph,
    9,
  );
  expect(getColonistMoodFactors(exposed, 'c1', cfg)).toContainEqual({
    id: 'climateDiscomfort',
    value: cfg.mood.factors.climateDiscomfort,
  });
  const anomaly = { kind: 'heatwave' as const, startTick: 0, endTick: tph };
  const hot = { ...exposed, climate: { weather: { rain: null, anomaly } } };
  expect(getColonistMoodFactors(hot, 'c1', cfg)).toContainEqual({
    id: 'climateDisaster',
    value: cfg.mood.factors.climateDisaster,
  });
});

it('WLD-180 schema 1 희소 잔열과 비트 재구축, 이전 판·잘못된 타일 거절', () => {
  const values = new Float32Array(W0.map.width * W0.map.height);
  values[31] = 1 / 7;
  const activeBits = new Uint32Array(Math.ceil(values.length / 32));
  activeBits[0] = 1 << 31;
  const save = serializeWorld({ ...W0, thermalBuffer: { values, activeBits } });
  expect(save.schemaVersion).toBe(1);
  expect(save.world.thermalBuffer).toEqual({ 31: values[31] });
  expect(save.world).not.toHaveProperty('hvacCoverage');
  expect(save.world).not.toHaveProperty('functionalRooms');
  expect(deserializeSave(JSON.parse(JSON.stringify(save)), cfg).thermalBuffer).toEqual({ values, activeBits });
  for (const thermalBuffer of [undefined, [], { 31: -1 }, { 31: 1001 }, { 31: 1.01 }, { [values.length]: 1 }]) {
    expect(() => deserializeSave({ ...save, world: { ...save.world, thermalBuffer } }, cfg)).toThrow('invalidSave');
  }
});

it.each(['rain', 'heatwave', 'coldSnap'] as const)(
  'TMP-52 %s 실제 전력 스텝에 태양광·과출력 배율이 즉시 반영된다',
  (kind) => {
    const { world, ids } = withBuildings(W0, [
      { kind: 'solarPanel', pos: at(2, 2) },
      { kind: 'woodGenerator', pos: at(-4, -4) },
    ]);
    const solar = must(ids[0]);
    const generator = must(ids[1]);
    const spec = must(cfg.power.fuelGenerators.woodGenerator);
    const sun = must(cfg.power.solarPanels.solarPanel);
    const noon = (sun.sunriseHour + sun.sunsetHour) / 2;
    const tick = (noon - cfg.world.startHour) * tph + rt.ticksPerStep;
    const hour = noon + dt;
    const weather = temp.setWeather(world.climate.weather, kind, 1, tick, tph);
    const before = withSlots(world, generator, { fuel: spec.fuelCapacity, overdrive: true });
    const next = step({ ...before, tick, climate: { weather } }).world;
    const solarFactor =
      kind === 'rain' ? cfg.weather.rain.solarMultiplier : cfg.weather.anomalies[kind].solarMultiplier;
    const heatFactor = kind === 'rain' ? 1 : cfg.weather.anomalies[kind].overdriveHeatMultiplier;
    expect(slots(next, solar).output).toBeCloseTo(
      cfg.build.buildings.solarPanel.powerDelta * powerApi.solarFactor(hour, sun) * solarFactor,
      8,
    );
    expect(slots(next, generator).heat).toBeCloseTo(spec.overdrive.heatPerHour * dt * heatFactor, 9);
  },
);

it('TMP-52 예고가 발효되는 첫 전력 평가에서 새 수요를 사용하고 차단 캐시는 한 틱 동결한다', () => {
  const { world, ids } = base();
  const tick = cfg.world.hourlyOffsets.temp;
  const running = ids.reduce((w, id) => withSlots(w, id, { powered: true }), world);
  const hvacCoverage = temp.computeHvacCoverage(running.map, ids, 'clear', cfg.temp);
  const anomaly = { kind: 'coldSnap' as const, startTick: tick, endTick: tick + tph };
  const next = step({ ...running, tick, hvacCoverage, climate: { weather: { rain: null, anomaly } } }).world;
  expect(next.hvacCoverage.demandByHvacId).toEqual(
    temp.computeHvacCoverage(world.map, ids, 'coldSnap', cfg.temp).demandByHvacId,
  );
  expect(next.map.dirtyFlags.hvac).toBe(true);
  expect(step(next).world.hvacCoverage.coveredMask.some(Boolean)).toBe(false);
});

it('WLD-180 조명 재점등 잠금과 공조기 수동 정지를 저장하고 잘못된 쿨다운을 거부한다', () => {
  const { world, ids } = base();
  const buildingId = must(ids[0]);
  const tick = (lighting.startHour - cfg.world.startHour) * tph;
  const paused = step({ ...world, paused: true, tick }, [
    { type: 'setBuildingEnabled', buildingId, enabled: false },
  ]).world;
  const save = serializeWorld(paused);
  const restored = deserializeSave(JSON.parse(JSON.stringify(save)), cfg);
  expect(Object.keys(restored.roomLights).length).toBeGreaterThan(0);
  expect(restored.roomLights).toEqual(paused.roomLights);
  expect(slots(restored, buildingId).hvacCooldownUntilTick).toBe(tick + cfg.temp.hvac.cooldownHours * tph);
  const b = must(save.world.map.buildingsById[buildingId]);
  const buildingsById = {
    ...save.world.map.buildingsById,
    [buildingId]: { ...b, state: { ...b.state, hvacCooldownUntilTick: -1 } },
  };
  expect(() =>
    deserializeSave({ ...save, world: { ...save.world, map: { ...save.world.map, buildingsById } } }, cfg),
  ).toThrow('invalidSave');
});

it('④ 연구 진행량은 작업자 위치에서 조명과 노출을 한 번씩 적용한다', () => {
  const { world } = base();
  const placed = withBuildings(world, [{ kind: 'researchBench', pos: at(-3, -2) }]);
  const benchId = must(placed.ids[0]);
  const id = 'c1',
    pos = at(-3, -1);
  const room = must(placed.world.map.roomIdByTile[idxOf(pos)]);
  const night = (lighting.startHour - cfg.world.startHour) * tph;
  const health = must(world.healthById[id]);
  const job = { kind: 'research', stage: 'work', sessionTicks: 0, benchId, reservedKey: `bench:${benchId}` } as const;
  const rp = (tick: number, lit: boolean, exposed = false) => {
    const input: WorldState = {
      ...withSlots(placed.world, benchId, { powered: true }),
      tick,
      positionById: { ...world.positionById, [id]: centerOf(pos) },
      research: { ...world.research, activeId: 'climateControl' },
      healthById: {
        ...world.healthById,
        [id]: { ...health, climateExposure: exposed ? cfg.temp.exposure.threshold : 0 },
      },
      roomLights: lit ? { [room]: { powered: true, restartTick: 0 } } : {},
    };
    return must(researchWork(input, id, job, cfg, tick, []).research.progressById.climateControl);
  };
  const normal = rp(0, false);
  expect(normal).toBeGreaterThan(0);
  expect(rp(night, true)).toBeCloseTo(normal, 10);
  expect(rp(night, false)).toBeCloseTo(normal * lighting.darkWorkMultiplier, 10);
  expect(rp(night, false, true)).toBeCloseTo(
    normal * lighting.darkWorkMultiplier * cfg.temp.exposure.workMultiplier,
    10,
  );
});

it('MAP-100 충전으로 연구실이 성립하고 수동 정지 때 바로 해제된다', () => {
  const { world, ids } = base();
  const placed = withBuildings(world, [
    { kind: 'researchBench', pos: at(-3, -2) },
    { kind: 'battery', pos: at(1, 1) },
  ]);
  const charged = withSlots(placed.world, must(placed.ids[1]), { stored: must(cfg.power.batteries.battery).capacity });
  const room = must(world.map.roomIdByTile[idxOf(left)]);
  const powered = step(charged).world;
  expect(powered.functionalRooms[room]?.role).toBe('none');
  const warmed = step({ ...powered, tick: rt.offsets.thermal }).world;
  expect(warmed.functionalRooms[room]?.role).toBe('lab');
  const off = step(
    { ...warmed, paused: true },
    ids.map((buildingId) => ({ type: 'setBuildingEnabled' as const, buildingId, enabled: false })),
  ).world;
  expect(off.functionalRooms[room]?.role).toBe('none');
});

it.each([true, false])('TMP-50 무전원 재가동 실패 후 OFF가 기존 잔열을 지우지 않는다 (paused=%s)', paused => {
  const { world, ids } = base();
  const toggle = (buildingId: number, enabled: boolean) => ({ type: 'setBuildingEnabled' as const, buildingId, enabled });
  const stopped = step({ ...world, paused: true }, ids.map(id => toggle(id, false))).world;
  const buildingId = must(ids[0]);
  const tick = slots(stopped, buildingId).hvacCooldownUntilTick;
  const coverage = temp.computeHvacCoverage(world.map, [buildingId], 'clear', cfg.temp);
  const thermalBuffer = temp.advanceThermalBuffer(stopped.thermalBuffer, coverage, 'clear', dt, cfg.temp);
  expect(thermalBuffer.values[idxOf(left)]).toBeGreaterThan(0);
  const failed = step({ ...stopped, tick, paused, thermalBuffer }, [toggle(buildingId, true)]).world;
  expect(slots(failed, buildingId)).toMatchObject({ powered: false, shed: true });
  expect(failed.map.dirtyFlags.hvac).toBe(true);
  expect(failed.hvacCoverage).toBe(stopped.hvacCoverage);
  expect(failed.hvacCoverage.demandByHvacId[buildingId]).toBeUndefined();
  const off = step(failed, [toggle(buildingId, false)]).world;
  expect(off.thermalBuffer).toEqual(thermalBuffer);
});

it('WLD-180 손상된 저장의 고장 공조기와 야외 조명은 복원하지 않는다', () => {
  const { world, ids } = base();
  const broken = withSlots(world, must(ids[0]), { broken: true, powered: true });
  const save = serializeWorld(broken);
  const load = (raw: unknown) => deserializeSave(JSON.parse(JSON.stringify(raw)), cfg);
  expect(load(save).hvacCoverage.coveredMask.some(Boolean)).toBe(false);
  const map = save.world.map;
  const noRoof = { ...map, structures: { ...map.structures, roof: {} } };
  const lightRestartByTile = { [idxOf(left)]: 0 };
  expect(load({ ...save, world: { ...save.world, map: noRoof, lightRestartByTile } }).roomLights).toEqual({});
});

it('TMP-50 기존 가동기가 차단된 직후 수동 OFF해도 정전 잔열은 유지한다', () => {
  const { world, ids } = base();
  const running = ids.reduce((w, id) => withSlots(w, id, { powered: true }), world);
  const hvacCoverage = temp.computeHvacCoverage(world.map, ids, 'clear', cfg.temp);
  const thermalBuffer = temp.advanceThermalBuffer(world.thermalBuffer, hvacCoverage, 'clear', dt, cfg.temp);
  const shed = step({ ...running, hvacCoverage, thermalBuffer }).world;
  expect(shed.hvacCoverage).toBe(hvacCoverage);
  const off = step(shed, [{ type: 'setBuildingEnabled', buildingId: must(ids[0]), enabled: false }]).world;
  expect(off.thermalBuffer).toEqual(thermalBuffer);
});

it('ARCH-18 공조 부하와 기능실 판정은 건물 설정의 역할을 따른다', () => {
  const { world } = base();
  const { buildings } = cfg.build;
  const build = { ...cfg.build, buildings: {
    ...buildings,
    hvac: { ...buildings.hvac, roomFixture: 'researchBench' as const },
    powerPanel: { ...buildings.powerPanel, dynamicLoad: 'hvac' as const },
  } };
  expect(powerApi.getPowerRole('powerPanel', cfg.power, build)).toBe('consumer');
  const meta = rooms.computeFunctionalRooms(
    world.map, world.thermalBuffer.values.slice().fill(1), world.powerGrid.netByTile, lighting, build,
  );
  expect(meta[must(world.map.roomIdByTile[idxOf(left)])]?.role).toBe('lab');
});
