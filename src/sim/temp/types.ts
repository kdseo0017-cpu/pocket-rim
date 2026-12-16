/** TMP-50~52. Pure domain contracts, docs/spec/realtime.md. */
import type { HealthState } from '../health/types';
import type { BuildingId, MapState, RoomInfo } from '../map/types';
import type { RngState } from '../rng/types';

export type WeatherKind = 'clear' | 'rain' | 'heatwave' | 'coldSnap';
export const WEATHER_KINDS: readonly WeatherKind[] = ['clear', 'rain', 'heatwave', 'coldSnap'];
export type AnomalyKind = 'heatwave' | 'coldSnap';
export const ANOMALY_KINDS: readonly AnomalyKind[] = ['heatwave', 'coldSnap'];

export interface RainState { readonly untilTick: number }
export interface AnomalyState {
  readonly kind: AnomalyKind;
  /** Future start = announced, no effects yet. */
  readonly startTick: number;
  readonly endTick: number;
}
export interface WeatherState {
  readonly rain: RainState | null;
  readonly anomaly: AnomalyState | null;
}
export interface ClimateState { readonly weather: WeatherState }
export type TempEventDraft =
  | { readonly kind: 'weatherChanged'; readonly payload: { readonly weather: WeatherKind } }
  | { readonly kind: 'weatherForecast'; readonly payload: AnomalyState };
export type TempEventKind = TempEventDraft['kind'];
export interface TempCalendar {
  readonly ticksPerGameHour: number;
  readonly hoursPerGameDay: number;
  readonly startHour: number;
}
interface HourRange { readonly min: number; readonly max: number }
export interface WeatherConfig {
  readonly rain: {
    readonly chancePerHour: number;
    readonly durationHours: HourRange;
    readonly solarMultiplier: number;
  };
  readonly firstAnomalyDay: number;
  readonly forecastHours: number;
  readonly anomalyChancePerHour: number;
  readonly anomalyDurationHours: HourRange;
  readonly anomalies: Readonly<Record<AnomalyKind, {
    readonly offsetC: number;
    readonly solarMultiplier: number;
    readonly overdriveHeatMultiplier: number;
  }>>;
}
export interface WeatherHourResult {
  readonly weather: WeatherState;
  readonly rng: RngState;
  readonly events: readonly TempEventDraft[];
}
export interface RoomSnapshot {
  readonly roomIdByTile: Readonly<Int32Array>;
  readonly rooms: readonly RoomInfo[];
}
export interface TempConfig {
  readonly foodRoomC: number;
  readonly bufferEpsilon: number;
  readonly outdoor: { readonly meanC: number; readonly amplitudeC: number; readonly peakHour: number };
  readonly hvac: {
    readonly tilesPerUnit: number;
    readonly cooldownHours: number;
    readonly chargeHours: number;
    readonly drainHours: number;
    readonly disasterDrainHours: number;
    readonly demand: Readonly<Record<WeatherKind, { readonly base: number; readonly perTile: number }>>;
  };
  readonly exposure: {
    readonly perHour: number;
    readonly disasterPerHour: number;
    readonly recoveryPerHour: number;
    readonly burnMultiplier: number;
    readonly threshold: number;
    readonly workMultiplier: number;
    readonly healingMultiplier: number;
  };
}
export interface HvacCoverageCache {
  readonly coveredMask: Readonly<Uint8Array>;
  readonly coveredBits: Readonly<Uint32Array>;
  readonly coveredCountByHvacId: Readonly<Record<BuildingId, number>>;
  readonly demandByHvacId: Readonly<Record<BuildingId, number>>;
}
export interface TileBufferState {
  readonly values: Readonly<Float32Array>;
  readonly activeBits: Readonly<Uint32Array>;
}
export interface TempApi {
  createClimateState(): ClimateState;
  getWeatherKind(weather: WeatherState, tick: number): WeatherKind;
  isRaining(weather: WeatherState, tick: number): boolean;
  advanceWeatherHour(weather: WeatherState, tick: number, rng: RngState, calendar: TempCalendar,
    config: WeatherConfig): WeatherHourResult;
  setWeather(weather: WeatherState, kind: WeatherKind, hours: number, tick: number, ticksPerGameHour: number): WeatherState;
  outdoorTemperature(tick: number, weather: WeatherState, calendar: TempCalendar,
    temp: TempConfig, weatherConfig: WeatherConfig): number;
  findFormedRooms(prev: RoomSnapshot, next: RoomSnapshot): readonly RoomInfo[];
  computeHvacCoverage(map: MapState, runningIds: readonly BuildingId[], weather: WeatherKind,
    config: TempConfig): HvacCoverageCache;
  advanceThermalBuffer(buffer: TileBufferState, coverage: HvacCoverageCache, weather: WeatherKind,
    hours: number, config: TempConfig): TileBufferState;
  advanceClimateExposure(health: HealthState, protectedTile: boolean, weather: WeatherKind,
    hours: number, config: TempConfig): HealthState;
}
