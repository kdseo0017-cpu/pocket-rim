import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../../data/buildConfig';
import { HEALTH_CONFIG } from '../../data/healthConfig';
import { MAP_CONFIG } from '../../data/mapConfig';
import { TEMP_CONFIG } from '../../data/tempConfig';
import { WEATHER_CONFIG } from '../../data/weatherConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { createHealthState } from '../health';
import type { HealthState } from '../health/types';
import { computeBuildingIdByTile, computeRooms } from '../map';
import type {
  BuildingId,
  BuildingInstance,
  BuildingKindId,
  BuildingStateValue,
  MapObjectId,
  MapState,
  RoomInfo,
  Rotation,
  StructureKind,
  StructureLayer,
} from '../map/types';
import { createRng, nextChance, nextInt } from '../rng';
import {
  anomalyOffset,
  computeRoomThermals,
  createClimateState,
  findFormedRooms,
  getDeviceTarget,
  getIndoorSummary,
  getRoomStatus,
  getWeatherKind,
  hourOfDay,
  illnessStage,
  inheritRoomTemperatures,
  isRaining,
  normalizeTargetTemperature,
  outdoorTemperature,
  outdoorTrend,
  runColonistTemperatureHour,
  runTemperatureHour,
  setWeather,
  advanceTemperatureIllness,
  advanceWeatherHour,
  temperatureAt,
} from './index';
import type { RoomSnapshot, TempCalendar, TempConfig, TempHourConfig, WeatherConfig, WeatherState } from './types';

const W = 14;
const H = 10;
const TPH = WORLD_CONFIG.ticksPerGameHour;
const CAL: TempCalendar = WORLD_CONFIG;
const idx = (x: number, y: number): number => y * W + x;
const hourCfg: TempHourConfig = { temp: TEMP_CONFIG, build: BUILD_CONFIG };
const ins = TEMP_CONFIG.insulation;
const heaterSpec = TEMP_CONFIG.heaters.heater!;
const coolerSpec = TEMP_CONFIG.coolers.cooler!;
const ventSpec = TEMP_CONFIG.vents.vent!;
const noExchange: TempHourConfig = {
  temp: { ...TEMP_CONFIG, insulation: { ...ins, wallSingle: 0, wallDouble: 0, door: 0 } },
  build: BUILD_CONFIG,
};

// ---------------------------------------------------------------------------
// Fixture: two roofed rooms inside a wall rectangle x 1..10, y 2..6, divider x = 5 with a door at (5, 4),
// an outdoor door at (1, 4). Room 0 = B (x 2..4, 9 tiles), room 1 = A (x 6..9, 12 tiles).
// ---------------------------------------------------------------------------

function blankMap(): MapState {
  const n = W * H;
  const nulls = (): null[] => new Array<null>(n).fill(null);
  return {
    width: W,
    height: H,
    layout: 'legacy',
    canyon: null,
    terrain: new Array(n).fill('soil'),
    objects: nulls(),
    structures: { building: nulls(), floor: nulls(), roof: nulls(), wire: nulls() },
    buildingsById: {},
    nextBuildingSeq: 1,
    buildingIdByTile: new Int32Array(n).fill(-1),
    zonesById: {},
    nextZoneSeq: 1,
    blueprints: {},
    designations: {},
    ruinParts: {},
    ruinClusterByTile: {},
    hatchIndex: idx(12, 1),
    orbitalBeamNodeAnchors: [],
    lastPlacement: [],
    dirtyFlags: { nav: false, room: false, power: false },
    structureHp: {},
    facingByTile: {},
    roomIdByTile: new Int32Array(n).fill(-1),
    rooms: [],
  };
}

function setCells(map: MapState, layer: StructureLayer, kind: StructureKind | null, tiles: readonly [number, number][]): MapState {
  const cells = [...map.structures[layer]];
  for (const [x, y] of tiles) cells[idx(x, y)] = kind;
  return { ...map, structures: { ...map.structures, [layer]: cells } };
}

function setObjects(map: MapState, kind: MapObjectId | null, tiles: readonly [number, number][]): MapState {
  const objects = [...map.objects];
  for (const [x, y] of tiles) objects[idx(x, y)] = kind;
  return { ...map, objects };
}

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
    // A wall-embedded device replaces the wall it sits in.
    buildingsById = {
      ...buildingsById,
      [seq]: { id: seq, kind: s.kind, anchorTile: idx(s.x, s.y), rotation: s.rotation ?? 0, enabled: s.enabled ?? true, state: s.state ?? {} },
    };
    seq++;
  }
  let next: MapState = { ...map, buildingsById, nextBuildingSeq: seq };
  for (const s of specs) next = setCells(next, 'building', null, [[s.x, s.y]]);
  return { ...next, buildingIdByTile: computeBuildingIdByTile(next, BUILD_CONFIG) };
}

const withRooms = (map: MapState): MapState => ({ ...map, ...computeRooms(map, MAP_CONFIG, BUILD_CONFIG) });

function rect(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const out: [number, number][] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push([x, y]);
  return out;
}

function ring(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  return rect(x0, y0, x1, y1).filter(([x, y]) => x === x0 || x === x1 || y === y0 || y === y1);
}

/** Walls + doors + roofs, rooms NOT computed (add buildings first, then withRooms). */
function baseWalls(): MapState {
  let m = setCells(blankMap(), 'building', 'wall', [...ring(1, 2, 10, 6), [5, 3], [5, 5]]);
  m = setCells(m, 'building', 'door', [[5, 4], [1, 4]]);
  m = setCells(m, 'roof', 'roof', [...rect(2, 3, 4, 5), ...rect(6, 3, 9, 5)]);
  return m;
}

const base = (): MapState => withRooms(baseWalls());
const B = 0;
const A = 1;

// ---------------------------------------------------------------------------

describe('TMP config spec (fixed values live only here)', () => {
  it('TMP [F] values: comfort range, trend lookahead, double-wall materials, anomaly ramp, rain effects', () => {
    expect(TEMP_CONFIG.comfort).toEqual({ min: 10, max: 30 });
    expect(TEMP_CONFIG.trend.lookaheadHours).toBe(6);
    expect(ins.outerWallStructures).toEqual(['wall']);
    expect(ins.insulatingObjects).toEqual(['rockHill', 'steelVein']);
    expect(WEATHER_CONFIG.anomalyRampHours).toBe(6);
    expect(WEATHER_CONFIG.rain.solarMultiplier).toBe(0.8);
    expect(WEATHER_CONFIG.rain.outdoorMoveMultiplier).toBe(0.9);
    expect(WEATHER_CONFIG.rain.batteryShortDamage).toBe(0.3);
    // OQ-101 peacetime curve: day (10~18 h) 22~25 °C, night (22~06 h) 12~15 °C (rounded).
    const { meanC, amplitudeC } = TEMP_CONFIG.outdoor;
    expect(meanC + amplitudeC).toBe(25);
    expect(meanC - amplitudeC).toBe(12);
  });

  it('fixture: B = room 0 (9 tiles), A = room 1 (12 tiles), both indoor', () => {
    const m = base();
    expect(m.rooms.map((r) => [r.id, r.tileCount, r.indoor])).toEqual([
      [B, 9, true],
      [A, 12, true],
    ]);
    expect(m.roomIdByTile[idx(3, 4)]).toBe(B);
    expect(m.roomIdByTile[idx(7, 4)]).toBe(A);
  });
});

describe('TMP-01/02/03/04/06 weather', () => {
  const clear: WeatherState = createClimateState().weather;

  it('a new climate is clear with no room temperatures', () => {
    expect(createClimateState()).toEqual({ weather: { rain: null, anomaly: null }, roomTemps: {} });
    expect(getWeatherKind(clear, 0)).toBe('clear');
  });

  it('kind and raining follow the spell windows', () => {
    const rain: WeatherState = { rain: { untilTick: 100 }, anomaly: null };
    expect(getWeatherKind(rain, 99)).toBe('rain');
    expect(isRaining(rain, 99)).toBe(true);
    expect(getWeatherKind(rain, 100)).toBe('clear');
    expect(isRaining(rain, 100)).toBe(false);
    const hot: WeatherState = { rain: null, anomaly: { kind: 'heatwave', startTick: 10, endTick: 20 } };
    expect(getWeatherKind(hot, 9)).toBe('clear');
    expect(getWeatherKind(hot, 10)).toBe('heatwave');
    expect(getWeatherKind(hot, 19)).toBe('heatwave');
    expect(getWeatherKind(hot, 20)).toBe('clear');
    expect(isRaining(hot, 15)).toBe(false);
  });

  it('a clear hour rolls rain with the storyteller stream (chance, then duration)', () => {
    const always: WeatherConfig = { ...WEATHER_CONFIG, rain: { ...WEATHER_CONFIG.rain, chancePerHour: 1 } };
    const rng = createRng(42);
    const tick = 7 * TPH;
    const r = advanceWeatherHour(clear, tick, rng, TPH, always);
    const c = nextChance(rng, 1);
    const d = nextInt(c.rng, WEATHER_CONFIG.rain.durationHours.min, WEATHER_CONFIG.rain.durationHours.max);
    expect(r.weather).toEqual({ rain: { untilTick: tick + d.value * TPH }, anomaly: null });
    expect(r.rng).toEqual(d.rng);
    expect(r.events).toEqual([{ kind: 'weatherChanged', payload: { weather: 'rain' } }]);
    expect(rng).toEqual(createRng(42)); // input untouched
  });

  it('a failed roll consumes exactly one draw and keeps the weather object', () => {
    const never: WeatherConfig = { ...WEATHER_CONFIG, rain: { ...WEATHER_CONFIG.rain, chancePerHour: 0 } };
    const rng = createRng(7);
    const r = advanceWeatherHour(clear, TPH, rng, TPH, never);
    expect(r.weather).toBe(clear);
    expect(r.rng).toEqual(nextChance(rng, 0).rng);
    expect(r.events).toEqual([]);
  });

  it('no draw while it rains or during an anomaly; expiry reports the change and may roll again', () => {
    const never: WeatherConfig = { ...WEATHER_CONFIG, rain: { ...WEATHER_CONFIG.rain, chancePerHour: 0 } };
    const rng = createRng(9);
    const raining: WeatherState = { rain: { untilTick: 10 * TPH }, anomaly: null };
    const r1 = advanceWeatherHour(raining, 5 * TPH, rng, TPH, never);
    expect(r1.weather).toBe(raining);
    expect(r1.rng).toBe(rng);
    expect(r1.events).toEqual([]);

    const r2 = advanceWeatherHour(raining, 10 * TPH, rng, TPH, never);
    expect(r2.weather).toEqual({ rain: null, anomaly: null });
    expect(r2.rng).toEqual(nextChance(rng, 0).rng);
    expect(r2.events).toEqual([{ kind: 'weatherChanged', payload: { weather: 'clear' } }]);

    const cold: WeatherState = { rain: null, anomaly: { kind: 'coldSnap', startTick: 0, endTick: 30 * TPH } };
    const r3 = advanceWeatherHour(cold, 12 * TPH, rng, TPH, never);
    expect(r3.weather).toBe(cold);
    expect(r3.rng).toBe(rng);
    const r4 = advanceWeatherHour(cold, 30 * TPH, rng, TPH, never);
    expect(r4.weather).toEqual({ rain: null, anomaly: null });
    expect(r4.events).toEqual([{ kind: 'weatherChanged', payload: { weather: 'clear' } }]);
  });

  it('the debug trigger sets one spell and clears the other (mutually exclusive)', () => {
    const rainy: WeatherState = { rain: { untilTick: 999 }, anomaly: null };
    expect(setWeather(rainy, 'heatwave', 12, 100, TPH)).toEqual({ rain: null, anomaly: { kind: 'heatwave', startTick: 100, endTick: 100 + 12 * TPH } });
    const hot: WeatherState = { rain: null, anomaly: { kind: 'heatwave', startTick: 0, endTick: 9 } };
    expect(setWeather(hot, 'rain', 3, 100, TPH)).toEqual({ rain: { untilTick: 100 + 3 * TPH }, anomaly: null });
    expect(setWeather(hot, 'coldSnap', 1, 0, TPH)).toEqual({ rain: null, anomaly: { kind: 'coldSnap', startTick: 0, endTick: TPH } });
    expect(setWeather(hot, 'clear', 1, 0, TPH)).toEqual({ rain: null, anomaly: null });
  });
});

describe('TMP-10/11/12 outdoor temperature', () => {
  const clear = createClimateState().weather;
  const { meanC, amplitudeC, peakHour } = TEMP_CONFIG.outdoor;
  const tickAtHour = (h: number): number => (((h - CAL.startHour) % 24) + 24) % 24 * TPH;

  it('hour of day is continuous from startHour and wraps every day', () => {
    expect(hourOfDay(0, CAL)).toBe(CAL.startHour);
    expect(hourOfDay(TPH / 2, CAL)).toBeCloseTo(CAL.startHour + 0.5, 12);
    expect(hourOfDay(24 * TPH, CAL)).toBe(CAL.startHour);
    expect(hourOfDay(tickAtHour(2), CAL)).toBeCloseTo(2, 12);
  });

  it('follows the daily cosine (maximum at peakHour) plus the anomaly offset', () => {
    const t = (h: number) => outdoorTemperature(tickAtHour(h), clear, CAL, TEMP_CONFIG, WEATHER_CONFIG);
    expect(t(peakHour)).toBeCloseTo(meanC + amplitudeC, 9);
    expect(t(peakHour - 12)).toBeCloseTo(meanC - amplitudeC, 9);
    expect(t(peakHour - 6)).toBeCloseTo(meanC, 9);
    const at = tickAtHour(peakHour);
    const hot: WeatherState = { rain: null, anomaly: { kind: 'heatwave', startTick: at - 10 * TPH, endTick: at + 10 * TPH } };
    expect(outdoorTemperature(at, hot, CAL, TEMP_CONFIG, WEATHER_CONFIG)).toBeCloseTo(meanC + amplitudeC + WEATHER_CONFIG.anomalies.heatwave.offsetC, 9);
  });

  it('anomaly offsets ramp linearly over 6 hours at both ends', () => {
    const R = WEATHER_CONFIG.anomalyRampHours * TPH;
    const a = { kind: 'coldSnap' as const, startTick: 1000, endTick: 1000 + 3 * R };
    const full = WEATHER_CONFIG.anomalies.coldSnap.offsetC;
    const off = (t: number) => anomalyOffset(a, t, TPH, WEATHER_CONFIG);
    expect(off(999)).toBe(0);
    expect(off(1000)).toBeCloseTo(0, 12);
    expect(off(1000 + R / 2)).toBeCloseTo(full / 2, 9);
    expect(off(1000 + R)).toBeCloseTo(full, 9);
    expect(off(1000 + 2 * R)).toBeCloseTo(full, 9);
    expect(off(a.endTick - R / 2)).toBeCloseTo(full / 2, 9);
    expect(off(a.endTick)).toBe(0);
    expect(anomalyOffset(null, 5, TPH, WEATHER_CONFIG)).toBe(0);
  });

  it('6-hour trend: rising before the peak, falling after it, steady when symmetric', () => {
    const trend = (h: number) => outdoorTrend(tickAtHour(h), clear, CAL, TEMP_CONFIG, WEATHER_CONFIG);
    expect(trend(peakHour - 6)).toBe('rising');
    expect(trend(peakHour + 3)).toBe('falling');
    expect(trend(peakHour - 3)).toBe('steady');
  });
});

describe('TMP-21 room thermal profile', () => {
  it('counts exposed, insulated (double wall / rock) and door edges; doors and walls between indoor rooms are interior', () => {
    const t = computeRoomThermals(base(), TEMP_CONFIG, BUILD_CONFIG);
    expect(t).toEqual([
      { roomId: B, tileCount: 9, exposedEdges: 8, insulatedEdges: 0, doorEdges: 1, conductance: (8 * ins.wallSingle + ins.door) / 9 },
      { roomId: A, tileCount: 12, exposedEdges: 11, insulatedEdges: 0, doorEdges: 0, conductance: (11 * ins.wallSingle) / 12 },
    ]);
  });

  it('a wall or natural rock behind an exterior wall makes a double wall; a rock boundary itself insulates', () => {
    let m = setObjects(baseWalls(), 'rockHill', [[3, 1]]);
    m = setCells(m, 'building', 'wall', [[11, 4]]);
    m = setCells(m, 'building', null, [[1, 5]]);
    m = setObjects(m, 'steelVein', [[1, 5]]);
    const t = computeRoomThermals(withRooms(m), TEMP_CONFIG, BUILD_CONFIG);
    expect(t[0]).toEqual({
      roomId: B,
      tileCount: 9,
      exposedEdges: 6,
      insulatedEdges: 2,
      doorEdges: 1,
      conductance: (6 * ins.wallSingle + 2 * ins.wallDouble + ins.door) / 9,
    });
    expect(t[1]).toEqual({
      roomId: A,
      tileCount: 12,
      exposedEdges: 10,
      insulatedEdges: 1,
      doorEdges: 0,
      conductance: (10 * ins.wallSingle + ins.wallDouble) / 12,
    });
  });

  it('skips rooms that are not indoor and clamps the conductance at 1', () => {
    const unroofed = withRooms(setCells(baseWalls(), 'roof', null, rect(2, 3, 4, 5)));
    expect(computeRoomThermals(unroofed, TEMP_CONFIG, BUILD_CONFIG).map((r) => r.roomId)).toEqual([A]);
    let tiny = setCells(blankMap(), 'building', 'wall', [[12, 7], [13, 8], [12, 9]]);
    tiny = setCells(tiny, 'building', 'door', [[11, 8]]);
    tiny = setCells(tiny, 'roof', 'roof', [[12, 8]]);
    const t = computeRoomThermals(withRooms(tiny), TEMP_CONFIG, BUILD_CONFIG);
    expect(t).toHaveLength(1);
    expect(t[0]!.exposedEdges).toBe(3);
    expect(t[0]!.doorEdges).toBe(1);
    expect(t[0]!.conductance).toBe(1);
  });
});

describe('TMP-20~24 hourly indoor update', () => {
  const run = (map: MapState, roomTemps: Record<string, number>, outdoorTemp: number, running: number[] = [], c = hourCfg) =>
    runTemperatureHour({ map, roomTemps, outdoorTemp, runningDeviceIds: running }, c);

  it('each indoor room moves toward the outdoors by its conductance; missing entries start at the outdoor value', () => {
    const m = base();
    const [tb, ta] = computeRoomThermals(m, TEMP_CONFIG, BUILD_CONFIG);
    const r = run(m, { [B]: 20, [A]: 20 }, 10);
    expect(Object.keys(r).sort()).toEqual(['0', '1']);
    expect(r[B]).toBeCloseTo(20 + tb!.conductance * (10 - 20), 9);
    expect(r[A]).toBeCloseTo(20 + ta!.conductance * (10 - 20), 9);
    expect(run(m, {}, 10)).toEqual({ [B]: 10, [A]: 10 });
    const before = { [B]: 20, [A]: 20 };
    run(m, before, 10);
    expect(before).toEqual({ [B]: 20, [A]: 20 });
  });

  it('only indoor rooms get an entry', () => {
    const unroofed = withRooms(setCells(baseWalls(), 'roof', null, rect(2, 3, 4, 5)));
    expect(Object.keys(run(unroofed, { [B]: 5, [A]: 20 }, 20))).toEqual(['1']);
  });

  it('a running heater warms its room toward its target without overshooting', () => {
    const m = withRooms(withBuildings(baseWalls(), [{ kind: 'heater', x: 7, y: 4 }]));
    const step = heaterSpec.output / 12;
    expect(run(m, { [A]: 18, [B]: 18 }, 18, [1], noExchange)[A]).toBeCloseTo(heaterSpec.defaultTarget, 9);
    expect(run(m, { [A]: 10, [B]: 10 }, 10, [1], noExchange)[A]).toBeCloseTo(10 + step, 9);
    expect(run(m, { [A]: 10, [B]: 10 }, 10, [], noExchange)[A]).toBe(10);
    expect(run(m, { [A]: 25, [B]: 10 }, 10, [1], noExchange)[A]).toBe(25);
    const custom = withRooms(withBuildings(baseWalls(), [{ kind: 'heater', x: 7, y: 4, state: { targetTemp: 30 } }]));
    expect(run(custom, { [A]: 28, [B]: 10 }, 10, [1], noExchange)[A]).toBeCloseTo(30, 9);
  });

  it('a running cooler cools its front room and dumps the heat into an indoor back room (outdoors: lost)', () => {
    const step = coolerSpec.output / 12;
    const out = withRooms(withBuildings(baseWalls(), [{ kind: 'cooler', x: 10, y: 4, rotation: 3 }]));
    expect(run(out, { [A]: 30, [B]: 20 }, 30, [1], noExchange)).toEqual({ [A]: 30 - step, [B]: 20 });
    expect(run(out, { [A]: 23, [B]: 20 }, 30, [1], noExchange)[A]).toBeCloseTo(coolerSpec.defaultTarget, 9);

    const inner = withRooms(withBuildings(baseWalls(), [{ kind: 'cooler', x: 5, y: 3, rotation: 1 }]));
    const r = run(inner, { [A]: 30, [B]: 20 }, 20, [1], noExchange);
    expect(r[A]).toBeCloseTo(30 - step, 9);
    expect(r[B]).toBeCloseTo(20 + (step * 12 * coolerSpec.exhaustRatio) / 9, 9);

    // Backwards: facing the outdoors, the exhaust heats the room behind it.
    const backwards = withRooms(withBuildings(baseWalls(), [{ kind: 'cooler', x: 10, y: 4, rotation: 1 }]));
    expect(run(backwards, { [A]: 20, [B]: 20 }, 30, [1], noExchange)[A]).toBeCloseTo(20 + (coolerSpec.output * coolerSpec.exhaustRatio) / 12, 9);
    expect(run(backwards, { [A]: 20, [B]: 20 }, 15, [1], noExchange)[A]).toBe(20);
  });

  it('an open vent equalises its two sides (capped at equalisation); closed it does nothing', () => {
    const m = withRooms(withBuildings(baseWalls(), [{ kind: 'vent', x: 5, y: 3, rotation: 1 }]));
    const eq = (12 * 10 + 9 * 30) / 21;
    const r = run(m, { [A]: 10, [B]: 30 }, 20, [], noExchange);
    expect(r[A]).toBeCloseTo(eq, 9);
    expect(r[B]).toBeCloseTo(eq, 9);

    const weak: TempHourConfig = { ...noExchange, temp: { ...noExchange.temp, vents: { vent: { conductance: 1 } } } };
    const w = run(m, { [A]: 10, [B]: 30 }, 20, [], weak);
    expect(w[A]).toBeCloseTo(10 + 20 / 12, 9);
    expect(w[B]).toBeCloseTo(30 - 20 / 9, 9);

    const closed = withRooms(withBuildings(baseWalls(), [{ kind: 'vent', x: 5, y: 3, rotation: 1, enabled: false }]));
    expect(run(closed, { [A]: 10, [B]: 30 }, 20, [], noExchange)).toEqual({ [A]: 10, [B]: 30 });

    const outdoor = withRooms(withBuildings(baseWalls(), [{ kind: 'vent', x: 10, y: 3, rotation: 1 }]));
    expect(run(outdoor, { [A]: 10, [B]: 10 }, 30, [], noExchange)[A]).toBeCloseTo(10 + (ventSpec.conductance * 20) / 12, 9);
  });
});

// W2-4.5 ④ (TMP-23 "그 외 효과 없음"): a vent whose front and back are the same indoor room must not fall into the
// one-sided outdoor exchange branch. Red until phase 2 (rooms.ts vent branch).
describe('W2-4.5 ④ TMP-23 vent with both sides in the same room', () => {
  const run = (map: MapState, roomTemps: Record<string, number>, outdoorTemp: number, c = noExchange) =>
    runTemperatureHour({ map, roomTemps, outdoorTemp, runningDeviceIds: [] }, c);
  /** A vent standing inside room A (7, 4): front (7, 3) and back (7, 5) are both room A (it wraps around the vent). */
  const inner = (rotation: Rotation) => withRooms(withBuildings(baseWalls(), [{ kind: 'vent', x: 7, y: 4, rotation }]));

  it('fixture: front and back of the inner vent resolve to the same indoor room A', () => {
    for (const rotation of [0, 2] as const) {
      const m = inner(rotation);
      expect(m.roomIdByTile[idx(7, 3)]).toBe(A);
      expect(m.roomIdByTile[idx(7, 5)]).toBe(A);
      expect(m.rooms.find((r) => r.id === A)?.indoor).toBe(true);
    }
  });

  it('same room on both sides: no exchange at all (no outdoor pull), whatever the outdoor temperature', () => {
    for (const rotation of [0, 2] as const) {
      for (const outdoor of [40, -20]) {
        expect(run(inner(rotation), { [A]: 10, [B]: 30 }, outdoor)).toEqual({ [A]: 10, [B]: 30 });
      }
    }
  });

  it('regression: indoor <-> outdoor and room <-> room vents keep their exchange', () => {
    const outdoor = withRooms(withBuildings(baseWalls(), [{ kind: 'vent', x: 10, y: 3, rotation: 1 }]));
    expect(run(outdoor, { [A]: 10, [B]: 10 }, 30)[A]).toBeCloseTo(10 + (ventSpec.conductance * 20) / 12, 9);
    const between = withRooms(withBuildings(baseWalls(), [{ kind: 'vent', x: 5, y: 3, rotation: 1 }]));
    const eq = (12 * 10 + 9 * 30) / 21;
    expect(run(between, { [A]: 10, [B]: 30 }, 20)[A]).toBeCloseTo(eq, 9);
  });
});

describe('TMP-25/26/27 tile temperature, inheritance and formed rooms', () => {
  const room = (id: number, tileCount: number, indoor: boolean): RoomInfo => ({ id, tileCount, roofedCount: indoor ? tileCount : 0, indoor });
  const snap = (ids: number[], rooms: RoomInfo[]): RoomSnapshot => ({ roomIdByTile: Int32Array.from(ids), rooms });
  const prev = snap([-1, 0, 0, 0, -1, 1, 1, -1, -1, -1], [room(0, 3, true), room(1, 2, false)]);

  it('a tile reads its indoor room temperature, everything else the outdoors', () => {
    const m = base();
    expect(temperatureAt(m, idx(3, 4), { [B]: 17 }, 5)).toBe(17);
    expect(temperatureAt(m, idx(7, 4), { [B]: 17 }, 5)).toBe(5);
    expect(temperatureAt(m, idx(1, 3), { [B]: 17 }, 5)).toBe(5);
    expect(temperatureAt(m, idx(0, 0), { [B]: 17 }, 5)).toBe(5);
  });

  it('merged / grown rooms take the tile-weighted mean (new tiles count at the outdoor value)', () => {
    const next = snap([-1, 0, 0, 0, 0, 0, 0, -1, 1, 2], [room(0, 6, true), room(1, 1, true), room(2, 1, false)]);
    expect(inheritRoomTemperatures(prev, { 0: 30 }, next, 0)).toEqual({ 0: 15, 1: 0 });
    expect(inheritRoomTemperatures(prev, {}, next, 4)).toEqual({ 0: 4, 1: 4 });
  });

  it('split rooms both inherit the old temperature', () => {
    const whole = snap([-1, 0, 0, 0, 0, 0, 0, -1, -1, -1], [room(0, 6, true)]);
    const split = snap([-1, 0, 0, -1, 1, 1, 1, -1, -1, -1], [room(0, 2, true), room(1, 3, true)]);
    expect(inheritRoomTemperatures(whole, { 0: 24 }, split, 0)).toEqual({ 0: 24, 1: 24 });
  });

  it('formed rooms = new indoor rooms without any previously indoor tile', () => {
    const next = snap([-1, 0, 0, 0, -1, 1, 1, -1, 2, 3], [room(0, 3, true), room(1, 2, true), room(2, 1, true), room(3, 1, false)]);
    expect(findFormedRooms(prev, next)).toEqual([next.rooms[1], next.rooms[2]]);
    const touching = snap([-1, -1, -1, 0, 0, -1, -1, -1, -1, -1], [room(0, 2, true)]);
    expect(findFormedRooms(prev, touching)).toEqual([]);
  });
});

describe('TMP-30/31/32 illness and targets', () => {
  const healthy = (): HealthState => createHealthState(HEALTH_CONFIG);
  const ill = TEMP_CONFIG.illness;
  const { min, max } = TEMP_CONFIG.comfort;

  it('outside the comfort range one illness grows by the distance, the other recovers gradually', () => {
    const h = { ...healthy(), heatstroke: 0.2 };
    const cold = advanceTemperatureIllness(h, min - 5, 1, TEMP_CONFIG);
    expect(cold.hypothermia).toBeCloseTo(5 * ill.hypothermiaPerDegreeHour, 12);
    expect(cold.heatstroke).toBeCloseTo(0.2 - ill.recoveryPerHour, 12);
    const hot = advanceTemperatureIllness({ ...healthy(), hypothermia: 0.01 }, max + 5, 1, TEMP_CONFIG);
    expect(hot.heatstroke).toBeCloseTo(5 * ill.heatstrokePerDegreeHour, 12);
    expect(hot.hypothermia).toBe(0);
    expect(cold.partHp).toEqual(h.partHp);
  });

  it('inside the range (bounds included) both recover; results clamp to [0, 1]; unchanged keeps the object', () => {
    const h = { ...healthy(), hypothermia: 0.5, heatstroke: 0.5 };
    const r = advanceTemperatureIllness(h, min, 1, TEMP_CONFIG);
    expect(r.hypothermia).toBeCloseTo(0.5 - ill.recoveryPerHour, 12);
    expect(r.heatstroke).toBeCloseTo(0.5 - ill.recoveryPerHour, 12);
    expect(advanceTemperatureIllness({ ...healthy(), hypothermia: 0.99 }, -100, 1, TEMP_CONFIG).hypothermia).toBe(1);
    const fine = healthy();
    expect(advanceTemperatureIllness(fine, max, 1, TEMP_CONFIG)).toBe(fine);
  });

  it('stages count the thresholds reached', () => {
    const [s1, s2, s3] = ill.stageThresholds as [number, number, number];
    expect(illnessStage(0, TEMP_CONFIG)).toBe(0);
    expect(illnessStage(s1 - 0.001, TEMP_CONFIG)).toBe(0);
    expect(illnessStage(s1, TEMP_CONFIG)).toBe(1);
    expect(illnessStage(s2, TEMP_CONFIG)).toBe(2);
    expect(illnessStage(s3 + 0.1, TEMP_CONFIG)).toBe(3);
  });

  it('the colonist hour uses the tile temperature and reports stage rises only', () => {
    const m = base();
    const r = runColonistTemperatureHour(
      [
        { colonistId: 'c1', tile: idx(0, 0), health: healthy() },
        { colonistId: 'c2', tile: idx(7, 4), health: healthy() },
        { colonistId: 'c3', tile: idx(3, 4), health: { ...healthy(), heatstroke: 0.45 } },
        { colonistId: 'c4', tile: idx(0, 1), health: { ...healthy(), hypothermia: 0.3 } },
      ],
      m,
      { [B]: max + 10, [A]: 21 },
      min - 30,
      TEMP_CONFIG,
    );
    expect(r.updates.map((u) => u.colonistId)).toEqual(['c1', 'c3', 'c4']);
    expect(r.events).toEqual([
      { kind: 'temperatureIllness', payload: { colonistId: 'c1', illness: 'hypothermia', stage: 1, severity: expect.closeTo(30 * ill.hypothermiaPerDegreeHour, 12) } },
      { kind: 'temperatureIllness', payload: { colonistId: 'c3', illness: 'heatstroke', stage: 2, severity: expect.closeTo(0.45 + 10 * ill.heatstrokePerDegreeHour, 12) } },
      { kind: 'temperatureIllness', payload: { colonistId: 'c4', illness: 'hypothermia', stage: 2, severity: expect.closeTo(0.3 + 30 * ill.hypothermiaPerDegreeHour, 12) } },
    ]);
  });

  it('device targets read the slot or the default; commands round to the step and clamp to the range', () => {
    const b = (state: Record<string, BuildingStateValue>): BuildingInstance => ({ id: 1, kind: 'heater', anchorTile: 0, rotation: 0, enabled: true, state });
    expect(getDeviceTarget(b({}), TEMP_CONFIG)).toBe(heaterSpec.defaultTarget);
    expect(getDeviceTarget(b({ targetTemp: 18 }), TEMP_CONFIG)).toBe(18);
    expect(getDeviceTarget(b({ targetTemp: 'x' }), TEMP_CONFIG)).toBe(heaterSpec.defaultTarget);
    expect(getDeviceTarget({ ...b({}), kind: 'cooler' }, TEMP_CONFIG)).toBe(coolerSpec.defaultTarget);
    const { min: lo, max: hi } = TEMP_CONFIG.targetRange;
    expect(normalizeTargetTemperature(21.4, TEMP_CONFIG)).toBe(21);
    expect(normalizeTargetTemperature(hi + 10, TEMP_CONFIG)).toBe(hi);
    expect(normalizeTargetTemperature(lo - 10, TEMP_CONFIG)).toBe(lo);
    expect(normalizeTargetTemperature(Number.NaN, TEMP_CONFIG)).toBeNull();
    expect(normalizeTargetTemperature(Number.POSITIVE_INFINITY, TEMP_CONFIG)).toBeNull();
  });
});

describe('TMP-40 indoor summary', () => {
  const { min, max } = TEMP_CONFIG.comfort;
  const { targetTolerance: tol, dangerMargin: dm } = TEMP_CONFIG.roomStatus;

  it('comfort deviations warn, far deviations are dangerous', () => {
    const m = base();
    const s = (tb: number) => getRoomStatus(m, B, { [B]: tb, [A]: 21 }, 20, TEMP_CONFIG);
    expect(s(min)).toBe('ok');
    expect(s(min - 1)).toBe('warn');
    expect(s(min - dm)).toBe('warn');
    expect(s(min - dm - 1)).toBe('danger');
    expect(s(max + 1)).toBe('warn');
    expect(s(max + dm + 1)).toBe('danger');
    expect(getIndoorSummary(m, { [B]: min - 1, [A]: 21 }, 20, TEMP_CONFIG)).toEqual({ warn: 1, danger: 0 });
    expect(getIndoorSummary(m, { [B]: min - dm - 1, [A]: max + 1 }, 20, TEMP_CONFIG)).toEqual({ warn: 1, danger: 1 });
    expect(getIndoorSummary(m, { [B]: 20, [A]: 21 }, 20, TEMP_CONFIG)).toEqual({ warn: 0, danger: 0 });
    expect(getRoomStatus(m, 99, {}, 20, TEMP_CONFIG)).toBe('ok');
  });

  it('enabled heaters / coolers warn when their room misses the target by more than the tolerance', () => {
    const heated = withRooms(withBuildings(baseWalls(), [{ kind: 'heater', x: 7, y: 4 }]));
    const target = heaterSpec.defaultTarget;
    expect(getRoomStatus(heated, A, { [A]: target - tol - 1 }, 20, TEMP_CONFIG)).toBe('warn');
    expect(getRoomStatus(heated, A, { [A]: target - tol }, 20, TEMP_CONFIG)).toBe('ok');
    const off = withRooms(withBuildings(baseWalls(), [{ kind: 'heater', x: 7, y: 4, enabled: false }]));
    expect(getRoomStatus(off, A, { [A]: target - tol - 1 }, 20, TEMP_CONFIG)).toBe('ok');
    const cooled = withRooms(withBuildings(baseWalls(), [{ kind: 'cooler', x: 10, y: 4, rotation: 3 }]));
    expect(getRoomStatus(cooled, A, { [A]: coolerSpec.defaultTarget + tol + 1 }, 20, TEMP_CONFIG)).toBe('warn');
    expect(getRoomStatus(cooled, A, { [A]: coolerSpec.defaultTarget + tol }, 20, TEMP_CONFIG)).toBe('ok');
  });

  it('uses only config values (a custom comfort range changes the result)', () => {
    const custom: TempConfig = { ...TEMP_CONFIG, comfort: { min: 0, max: 50 } };
    expect(getRoomStatus(base(), B, { [B]: min - 1 }, 20, custom)).toBe('ok');
  });
});
