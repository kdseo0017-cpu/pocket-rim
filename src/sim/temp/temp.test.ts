import { describe, expect, it } from 'vitest';
import { SIM_CONFIG as cfg } from '../../data/worldConfig';
import { createRng } from '../rng';
import * as temp from './index';
import type { HvacCoverageCache, TempApi, TileBufferState } from './types';
import { W0, must } from '../world/testHelpers';

const api: TempApi = temp;
const { hvac, exposure } = cfg.temp;
const calendar = cfg.world;
const tph = calendar.ticksPerGameHour;
const dt = calendar.realtime.ticksPerStep / tph;

describe('TMP-50~52 설정 계약', () => {
  it('공조·노출과 날씨의 단위가 맞는다', () => {
    expect(hvac).toMatchObject({ tilesPerUnit: 60, chargeHours: 3 });
    expect(hvac.demand).toEqual({
      clear: { base: 4, perTile: 0.25 },
      rain: { base: 4, perTile: 0.25 },
      heatwave: { base: 10, perTile: 0.75 },
      coldSnap: { base: 10, perTile: 1 },
    });
    for (const h of [hvac.cooldownHours, hvac.disasterDrainHours]) {
      expect(h).toBeGreaterThanOrEqual(2);
      expect(h).toBeLessThanOrEqual(3);
    }
    expect(hvac.drainHours).toBeGreaterThanOrEqual(6);
    expect(hvac.drainHours).toBeLessThanOrEqual(9);
    expect(exposure).toMatchObject({ perHour: 0.015, disasterPerHour: 0.15, recoveryPerHour: 0.15, burnMultiplier: 2 });
    expect(cfg.weather).toMatchObject({ forecastHours: 12, anomalyDurationHours: { min: 24, max: 48 } });
    expect([5, 6]).toContain(cfg.weather.firstAnomalyDay);
    expect(cfg.weather.anomalies.heatwave).toMatchObject({ solarMultiplier: 1.2, overdriveHeatMultiplier: 1.5 });
    expect(cfg.weather.anomalies.coldSnap.solarMultiplier).toBeGreaterThanOrEqual(0.65);
    expect(cfg.weather.anomalies.coldSnap.solarMultiplier).toBeLessThanOrEqual(0.7);
    expect(cfg.weather.rain).not.toHaveProperty('batteryShortDamage');
    expect(cfg.weather.rain).not.toHaveProperty('outdoorMoveMultiplier');
  });
});

describe('TMP-50 잔열은 방 번호와 독립적이다', () => {
  it.each(['clear', 'rain', 'coldSnap', 'heatwave'] as const)('%s 충전·소진과 비트 경계', (weather) => {
    const tiles = [0, 31, 32, 63, 64];
    const empty: TileBufferState = { values: new Float32Array(65), activeBits: new Uint32Array(3) };
    const coverage = (on: boolean): HvacCoverageCache => ({
      coveredMask: Uint8Array.from(empty.values, (_, i) => Number(on && tiles.includes(i))),
      coveredBits: new Uint32Array(on ? [0x80000001, 0x80000001, 1] : [0, 0, 0]),
      demandByHvacId: {},
      coveredCountByHvacId: {},
    });
    const advance = (b: TileBufferState, on: boolean) =>
      api.advanceThermalBuffer(b, coverage(on), weather, dt, cfg.temp);
    let buffer = empty;
    for (let i = 0; i < Math.round(hvac.chargeHours / dt); i++) buffer = advance(buffer, true);
    expect(buffer.activeBits).toEqual(coverage(true).coveredBits);
    for (const t of tiles) expect(buffer.values[t]).toBeCloseTo(1, 5);
    expect(empty.values.every((v) => v === 0)).toBe(true);
    const hours = weather === 'clear' || weather === 'rain' ? hvac.drainHours : hvac.disasterDrainHours;
    buffer = advance(buffer, false);
    expect(buffer.values[31]).toBeCloseTo(1 - dt / hours, 5);
    for (let i = 1; i < Math.round(hours / dt); i++) buffer = advance(buffer, false);
    expect(buffer).toEqual(empty);
  });
});

describe('TMP-51 기후 노출', () => {
  it.each(['clear', 'rain', 'heatwave', 'coldSnap'] as const)('%s 심부 화상은 상승만 두 배', (weather) => {
    const health = must(W0.healthById.c1);
    const rate = weather === 'rain' || weather === 'clear' ? exposure.perHour : exposure.disasterPerHour;
    const burn = { ...health, severeInjury: 'deepBurn' as const };
    const advance = (h: typeof health, safe: boolean) => api.advanceClimateExposure(h, safe, weather, dt, cfg.temp);
    expect(advance(health, false)).toEqual({ ...health, climateExposure: rate * dt });
    expect(advance(burn, false)).toEqual({ ...burn, climateExposure: rate * dt * exposure.burnMultiplier });
    const full = { ...burn, climateExposure: 1 };
    expect(advance(full, false)).toEqual(full);
    expect(advance(full, true).climateExposure).toBeCloseTo(1 - exposure.recoveryPerHour * dt);
    expect(advance(health, true)).toEqual(health);
  });
});

describe('TMP-52 재난 예고', () => {
  it('유예·예고·시작·종료 경계와 재현성, 예고 중 중복 추첨 금지', () => {
    const config = { ...cfg.weather, anomalyChancePerHour: 1, rain: { ...cfg.weather.rain, chancePerHour: 0 } };
    const start = ((config.firstAnomalyDay - 1) * calendar.hoursPerGameDay - calendar.startHour) * tph;
    const tick = start - config.forecastHours * tph;
    const clear = api.createClimateState().weather;
    const rng = createRng(42);
    const roll = (t: number) => api.advanceWeatherHour(clear, t, rng, calendar, config);
    expect(roll(tick - tph).weather).toEqual(clear);
    const r = roll(tick);
    expect(r).toEqual(roll(tick));
    const a = must(r.weather.anomaly);
    expect(r.events).toEqual([{ kind: 'weatherForecast', payload: a }]);
    expect(a.startTick).toBe(start);
    expect((a.endTick - start) / tph).toBeGreaterThanOrEqual(config.anomalyDurationHours.min);
    expect((a.endTick - start) / tph).toBeLessThanOrEqual(config.anomalyDurationHours.max);
    expect(api.advanceWeatherHour(r.weather, tick + tph, r.rng, calendar, config)).toEqual({ ...r, events: [] });
    expect(api.getWeatherKind(r.weather, start - 1)).toBe('clear');
    expect(api.getWeatherKind(r.weather, start)).toBe(a.kind);
    expect(api.getWeatherKind(r.weather, a.endTick)).toBe('clear');
  });

  it.each(['heatwave', 'coldSnap'] as const)('%s 시작 즉시 전체 기온 오프셋 적용', (kind) => {
    const clear = api.createClimateState().weather;
    const weather = api.setWeather(clear, kind, cfg.weather.anomalyDurationHours.min, 0, tph);
    const celsius = (w: typeof weather) => api.outdoorTemperature(0, w, calendar, cfg.temp, cfg.weather);
    expect(celsius(weather) - celsius(clear)).toBeCloseTo(cfg.weather.anomalies[kind].offsetC);
    expect(api.getWeatherKind(weather, 0)).toBe(kind);
  });
});

it('TMP-50 충전·소진 시간을 서로 나누어떨어지지 않는 값으로 바꿔도 잔량과 시간 비율을 유지한다', () => {
  const custom = {
    ...cfg.temp,
    hvac: {
      ...hvac,
      chargeHours: hvac.chargeHours * 1.13,
      drainHours: hvac.drainHours * 1.07,
      disasterDrainHours: hvac.disasterDrainHours * 1.31,
    },
  };
  const mask = (v: number): HvacCoverageCache => ({
    coveredMask: Uint8Array.of(v),
    coveredBits: Uint32Array.of(v),
    demandByHvacId: {},
    coveredCountByHvacId: {},
  });
  const empty = temp.emptyBuffer(1);
  const charged = api.advanceThermalBuffer(empty, mask(1), 'clear', custom.hvac.chargeHours / 2, custom);
  expect(charged.values[0]).toBeCloseTo(0.5);
  const draining = api.advanceThermalBuffer(charged, mask(0), 'rain', custom.hvac.drainHours / 4, custom);
  expect(draining.values[0]).toBeCloseTo(0.25);
  const depleted = api.advanceThermalBuffer(draining, mask(0), 'heatwave', custom.hvac.disasterDrainHours / 4, custom);
  expect(depleted).toEqual(empty);
});
