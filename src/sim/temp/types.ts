/**
 * TMP — temperature & weather domain contract (W2-1). SSOT: `docs/spec/temp.md`.
 *
 * Headless and pure (ARCH-01/03/05): no DOM, timers, Math.random or global state; inputs are never mutated; every
 * random draw comes from the injected `storyteller` stream (OQ-110). Every number comes from `TempConfig`
 * (src/data/tempConfig.ts) or `WeatherConfig` (src/data/weatherConfig.ts).
 *
 * Indoor = a MAP-40 room whose `indoor` flag is set (roofed >= 75%). Every other tile (outdoors, boundary tiles,
 * enclosed rooms without enough roof) has the outdoor temperature.
 */

import type { HealthState } from '../health/types';
import type { RngState } from '../rng/types';
import type {
  BuildConfig,
  BuildingId,
  BuildingInstance,
  BuildingKindId,
  MapObjectId,
  MapState,
  RoomInfo,
  StructureKind,
  TileIndex,
} from '../map/types';

/** TMP-01 weather shown to the player. Rain and the anomalies are mutually exclusive (OQ-110). */
export type WeatherKind = 'clear' | 'rain' | 'heatwave' | 'coldSnap';
export const WEATHER_KINDS: readonly WeatherKind[] = ['clear', 'rain', 'heatwave', 'coldSnap'];

/** TMP-01 abnormal climate (GDD 이상기후). */
export type AnomalyKind = 'heatwave' | 'coldSnap';
export const ANOMALY_KINDS: readonly AnomalyKind[] = ['heatwave', 'coldSnap'];

/** TMP-01 rain spell: it rains at ticks t with t < untilTick. */
export interface RainState {
  readonly untilTick: number;
}

/** TMP-01 anomaly spell over [startTick, endTick) with 6-hour linear ramps at both ends (TMP-11). */
export interface AnomalyState {
  readonly kind: AnomalyKind;
  readonly startTick: number;
  readonly endTick: number;
}

/** TMP-01 saved weather (plain JSON). */
export interface WeatherState {
  readonly rain: RainState | null;
  readonly anomaly: AnomalyState | null;
}

/** TMP-01 saved climate state (`WorldState.climate`). */
export interface ClimateState {
  readonly weather: WeatherState;
  /**
   * TMP-20 indoor room temperature (°C) by MAP-40 room id (`String(id)`), indoor rooms only. Room ids are
   * deterministic from the map, so the saved keys match the rooms recomputed on load. A missing entry reads as the
   * outdoor temperature (TMP-25).
   */
  readonly roomTemps: Readonly<Record<string, number>>;
}

/** TMP-12 6-hour outdoor trend (UX-02 arrow). */
export type TemperatureTrend = 'rising' | 'steady' | 'falling';

/** HLT-16 temperature illnesses. */
export type IllnessKind = 'hypothermia' | 'heatstroke';
export const ILLNESS_KINDS: readonly IllnessKind[] = ['hypothermia', 'heatstroke'];

/** TMP-40 room status for the indoor summary dot (UX-02 / UX-11). */
export type RoomTempStatus = 'ok' | 'warn' | 'danger';

/** TMP-21 edge kinds between a room tile and its boundary tile. */
export interface RoomThermal {
  readonly roomId: number;
  readonly tileCount: number;
  /** Single exterior walls (boundary tile backed by outdoors). */
  readonly exposedEdges: number;
  /** Double walls: boundary backed by a wall / natural rock, or the boundary itself is natural rock (OQ-122 ②). */
  readonly insulatedEdges: number;
  /** Doors to the outdoors (a door between two indoor rooms is an airlock and counts as interior). */
  readonly doorEdges: number;
  /** min(1, (exposed * wallSingle + insulated * wallDouble + door * door) / tileCount), per game hour. */
  readonly conductance: number;
}

// ---------------------------------------------------------------------------
// Events (ARCH-12/17: identifier keys only; the world adds tick, id and causeKey 'temp')
// ---------------------------------------------------------------------------

export type TempEventDraft =
  | { readonly kind: 'weatherChanged'; readonly payload: { readonly weather: WeatherKind } }
  | {
      readonly kind: 'temperatureIllness';
      readonly payload: {
        readonly colonistId: string;
        readonly illness: IllnessKind;
        /** Stage entered (1..stageThresholds.length). */
        readonly stage: number;
        readonly severity: number;
      };
    };

export type TempEventKind = TempEventDraft['kind'];

// ---------------------------------------------------------------------------
// Config (values live in src/data/tempConfig.ts and src/data/weatherConfig.ts)
// ---------------------------------------------------------------------------

/** WLD-16 calendar fields the outdoor curve needs. */
export interface TempCalendar {
  readonly ticksPerGameHour: number;
  readonly hoursPerGameDay: number;
  readonly startHour: number;
}

export interface HeaterSpec {
  /** [T] heat per game hour, in tile·°C (a room of n tiles warms by output / n). */
  readonly output: number;
  /** [T 21] target of a new heater (°C). */
  readonly defaultTarget: number;
}

export interface CoolerSpec {
  /** [T] heat removed per game hour from the front room, tile·°C. */
  readonly output: number;
  /** [T 1] share of the removed heat released into an indoor back room (outdoors: lost). */
  readonly exhaustRatio: number;
  /** [T 21] target of a new cooler (°C). */
  readonly defaultTarget: number;
}

export interface VentSpec {
  /** [T] heat moved per game hour per °C of difference, in tile·°C / °C (capped at equalisation). */
  readonly conductance: number;
}

export interface TempConfig {
  /** TMP-10 outdoor daily curve: mean + amplitude * cos(2*pi*(h - peakHour) / hoursPerGameDay). */
  readonly outdoor: {
    /** [T 18.5] °C. */
    readonly meanC: number;
    /** [T 6.5] °C (day 22~25, night 12~15 — OQ-101). */
    readonly amplitudeC: number;
    /** [T 14] hour of the daily maximum. */
    readonly peakHour: number;
  };
  /** TMP-12 trend arrow. */
  readonly trend: {
    /** [F 6] game hours ahead (UX-02 6시간 추세). */
    readonly lookaheadHours: number;
    /** [T 1] °C dead band: |diff| <= threshold => steady. */
    readonly thresholdC: number;
  };
  /** TMP-21 wall heat exchange (per boundary edge, per game hour, divided by the room's tile count). */
  readonly insulation: {
    /** [T 0.25] single exterior wall edge. */
    readonly wallSingle: number;
    /** [T 0.05] double wall edge (OQ-122 ②). */
    readonly wallDouble: number;
    /** [T 0.5] door to the outdoors (average opening loss, OQ-101). */
    readonly door: number;
    /** Building-layer structures that make a double wall when they back an exterior wall (OQ-122 ②: wall). */
    readonly outerWallStructures: readonly StructureKind[];
    /** Natural objects that insulate (OQ-122 ②: rockHill, steelVein). */
    readonly insulatingObjects: readonly MapObjectId[];
  };
  readonly heaters: Readonly<Partial<Record<BuildingKindId, HeaterSpec>>>;
  readonly coolers: Readonly<Partial<Record<BuildingKindId, CoolerSpec>>>;
  readonly vents: Readonly<Partial<Record<BuildingKindId, VentSpec>>>;
  /** TMP-31 target temperature command range (°C). */
  readonly targetRange: { readonly min: number; readonly max: number; readonly step: number };
  /** TMP-30 work-clothes comfort range [F 10, 30] °C (GDD 작업복). */
  readonly comfort: { readonly min: number; readonly max: number };
  /** TMP-30 temperature illness (HLT-16 severities 0..1). */
  readonly illness: {
    /** [T] hypothermia gained per game hour per °C below comfort.min. */
    readonly hypothermiaPerDegreeHour: number;
    /** [T] heatstroke gained per game hour per °C above comfort.max. */
    readonly heatstrokePerDegreeHour: number;
    /** [T] severity lost per game hour by an illness that is not progressing (gradual, never a reset). */
    readonly recoveryPerHour: number;
    /** [T 0.25, 0.5, 0.75] ascending stage thresholds: stage = count of thresholds <= severity. */
    readonly stageThresholds: readonly number[];
  };
  /** TMP-40 indoor summary dot. */
  readonly roomStatus: {
    /** [T 2] °C a heated / cooled room may miss its target by before it warns. */
    readonly targetTolerance: number;
    /** [T 5] °C outside the comfort range that turns a warning into danger. */
    readonly dangerMargin: number;
  };
}

export interface WeatherConfig {
  /** OQ-110 rain (storyteller stream). */
  readonly rain: {
    /** [T 0.03] chance per hourly roll while the sky is clear and no anomaly is active. */
    readonly chancePerHour: number;
    /** [T 2~6] spell length in game hours, integer uniform (storyteller). */
    readonly durationHours: { readonly min: number; readonly max: number };
    /** [T 0.8] OQ-110 ③ solar output multiplier. */
    readonly solarMultiplier: number;
    /** [T 0.3] OQ-110 ① durability lost by a battery rain short. */
    readonly batteryShortDamage: number;
    /** [T 0.9] OQ-110 ④ movement speed multiplier on an unroofed tile while raining. */
    readonly outdoorMoveMultiplier: number;
  };
  /** TMP-11 anomaly temperature offsets at full strength (°C). */
  readonly anomalies: Readonly<Record<AnomalyKind, { readonly offsetC: number }>>;
  /** [F 6] game hours of the linear ramp at the start and at the end of an anomaly (GDD 6시간 선형 전이). */
  readonly anomalyRampHours: number;
}

// ---------------------------------------------------------------------------
// Inputs / results
// ---------------------------------------------------------------------------

/** Room cache + temperatures before a MAP-40 recomputation (TMP-25). */
export interface RoomSnapshot {
  readonly roomIdByTile: Readonly<Int32Array>;
  readonly rooms: readonly RoomInfo[];
}

export interface WeatherHourResult {
  readonly weather: WeatherState;
  readonly rng: RngState;
  readonly events: readonly TempEventDraft[];
}

export interface TempHourInput {
  /** Current map with an up-to-date room cache (roomIdByTile, rooms), structures, objects, buildingsById. */
  readonly map: MapState;
  readonly roomTemps: Readonly<Record<string, number>>;
  /** TMP-10 outdoor temperature at this tick. */
  readonly outdoorTemp: number;
  /** Heaters / coolers that run this hour (enabled and powered — decided by the caller from PWR slots). */
  readonly runningDeviceIds: readonly BuildingId[];
}

export interface TempHourConfig {
  readonly temp: TempConfig;
  readonly build: BuildConfig;
}

/** One colonist for TMP-30 (alive colonists only, in colonistIds order). */
export interface ColonistTempEntry {
  readonly colonistId: string;
  readonly tile: TileIndex;
  readonly health: HealthState;
}

export interface ColonistTempResult {
  /** Changed health only, in input order. */
  readonly updates: readonly { readonly colonistId: string; readonly health: HealthState }[];
  readonly events: readonly TempEventDraft[];
}

export interface IndoorSummary {
  /** Indoor rooms with status 'warn'. */
  readonly warn: number;
  /** Indoor rooms with status 'danger'. */
  readonly danger: number;
}

// ---------------------------------------------------------------------------
// Public API (implemented under ./, re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface TempApi {
  /** TMP-01 `{ rain: null, anomaly: null }`. */
  createClimateState(): ClimateState;

  /**
   * TMP-02: 'rain' when `weather.rain` and tick < rain.untilTick; else the anomaly kind when `weather.anomaly` and
   * startTick <= tick < endTick; else 'clear'.
   */
  getWeatherKind(weather: WeatherState, tick: number): WeatherKind;

  /** TMP-02: getWeatherKind(...) === 'rain'. */
  isRaining(weather: WeatherState, tick: number): boolean;

  /**
   * TMP-03/04 the hourly weather step at a `temp` bucket tick (storyteller stream):
   * 1. expiry — a rain with tick >= untilTick becomes null; an anomaly with tick >= endTick becomes null;
   * 2. roll — when after expiry rain and anomaly are both null: one draw `nextChance(rng, rain.chancePerHour)`;
   *    on success a second draw `nextInt(rng, durationHours.min, durationHours.max)` = h and rain =
   *    `{ untilTick: tick + h * ticksPerGameHour }`. No draw while it rains or an anomaly is active.
   * 3. one `weatherChanged` event with payload getWeatherKind(result, tick) when it differs from
   *    getWeatherKind(weather, tick - 1) (the weather of the previous tick, so an expiry exactly at `tick` reports).
   * The same weather / rng objects are returned when nothing changed (no draw consumed => same rng object).
   */
  advanceWeatherHour(
    weather: WeatherState,
    tick: number,
    rng: RngState,
    ticksPerGameHour: number,
    config: WeatherConfig,
  ): WeatherHourResult;

  /**
   * TMP-06 debug trigger: 'clear' => both null; 'rain' => anomaly null, rain until tick + hours * tph;
   * 'heatwave' / 'coldSnap' => rain null, anomaly { kind, startTick: tick, endTick: tick + hours * tph }.
   * `hours` is an integer >= 1 (callers validate).
   */
  setWeather(weather: WeatherState, kind: WeatherKind, hours: number, tick: number, ticksPerGameHour: number): WeatherState;

  /**
   * TMP-11: 0 without an anomaly or outside [startTick, endTick); else offsetC * min(1, (tick - startTick) / R,
   * (endTick - tick) / R) with R = anomalyRampHours * ticksPerGameHour.
   */
  anomalyOffset(anomaly: AnomalyState | null, tick: number, ticksPerGameHour: number, config: WeatherConfig): number;

  /** TMP-10: continuous hour of day ((tick + startHour * tph) mod (hoursPerGameDay * tph)) / tph, in [0, 24). */
  hourOfDay(tick: number, calendar: TempCalendar): number;

  /**
   * TMP-10/11: meanC + amplitudeC * cos(2*pi*(hourOfDay(tick) - peakHour) / hoursPerGameDay)
   *          + anomalyOffset(weather.anomaly, tick).
   */
  outdoorTemperature(
    tick: number,
    weather: WeatherState,
    calendar: TempCalendar,
    temp: TempConfig,
    weatherConfig: WeatherConfig,
  ): number;

  /**
   * TMP-12: d = outdoorTemperature(tick + lookaheadHours * tph) - outdoorTemperature(tick) with the same weather
   * state (known anomaly schedule); d > thresholdC => 'rising', d < -thresholdC => 'falling', else 'steady'.
   */
  outdoorTrend(
    tick: number,
    weather: WeatherState,
    calendar: TempCalendar,
    temp: TempConfig,
    weatherConfig: WeatherConfig,
  ): TemperatureTrend;

  /**
   * TMP-25: the temperature at a tile — the room temperature when the tile is in an indoor room
   * (`roomTemps[id] ?? outdoorTemp`), else `outdoorTemp`.
   */
  temperatureAt(map: MapState, tile: TileIndex, roomTemps: Readonly<Record<string, number>>, outdoorTemp: number): number;

  /** TMP-21 thermal profile of every indoor room of `map` (ascending room id). */
  computeRoomThermals(map: MapState, temp: TempConfig, build: BuildConfig): readonly RoomThermal[];

  /** TMP-31: `targetTemp` slot of a heater / cooler when it is a finite number, else the kind's defaultTarget. */
  getDeviceTarget(building: BuildingInstance, temp: TempConfig): number;

  /** TMP-31: round(value / step) * step clamped to [min, max]; NaN / ±Infinity => null (rejected). */
  normalizeTargetTemperature(value: number, temp: TempConfig): number | null;

  /** TMP-20~24 one hourly indoor update (see docs/spec/temp.md §4). Returns the new roomTemps (indoor rooms only). */
  runTemperatureHour(input: TempHourInput, config: TempHourConfig): Readonly<Record<string, number>>;

  /**
   * TMP-26 (OQ-122 ③) temperatures after a MAP-40 recomputation: for every indoor room of `next`, the mean over its
   * tiles of (the previous temperature of the tile's previous indoor room — `prevTemps[id] ?? outdoorTemp` — or
   * `outdoorTemp` when the tile was not in an indoor room). Keys = next indoor room ids only.
   */
  inheritRoomTemperatures(
    prev: RoomSnapshot,
    prevTemps: Readonly<Record<string, number>>,
    next: RoomSnapshot,
    outdoorTemp: number,
  ): Readonly<Record<string, number>>;

  /**
   * TMP-27 rooms formed by a MAP-40 recomputation: indoor rooms of `next` none of whose tiles was in an indoor room
   * of `prev`, ascending id.
   */
  findFormedRooms(prev: RoomSnapshot, next: RoomSnapshot): readonly RoomInfo[];

  /**
   * TMP-30 one hour of temperature illness at ambient `ambientC` (`hours` game hours, > 0):
   * below comfort.min: hypothermia += (min - T) * hypothermiaPerDegreeHour * hours, heatstroke -= recovery;
   * above comfort.max: heatstroke += (T - max) * heatstrokePerDegreeHour * hours, hypothermia -= recovery;
   * inside the range (bounds included): both -= recoveryPerHour * hours. Results clamped to [0, 1]. Returns `health`
   * itself when neither severity changes. Never touches other fields.
   */
  advanceTemperatureIllness(health: HealthState, ambientC: number, hours: number, temp: TempConfig): HealthState;

  /** TMP-30: count of `stageThresholds` that are <= severity. */
  illnessStage(severity: number, temp: TempConfig): number;

  /**
   * TMP-30/32 colonists' hourly illness step: ambient = temperatureAt(tile); advanceTemperatureIllness(hours 1); a
   * `temperatureIllness` event per illness whose stage rose (hypothermia before heatstroke, colonists in input
   * order).
   */
  runColonistTemperatureHour(
    entries: readonly ColonistTempEntry[],
    map: MapState,
    roomTemps: Readonly<Record<string, number>>,
    outdoorTemp: number,
    temp: TempConfig,
  ): ColonistTempResult;

  /**
   * TMP-40 status of every indoor room: 'danger' when T < comfort.min - dangerMargin or T > comfort.max +
   * dangerMargin; else 'warn' when T is outside the comfort range, or an enabled heater in the room has
   * T < target - targetTolerance, or an enabled cooler whose front tile is in the room has T > target +
   * targetTolerance; else 'ok'. Counts per status.
   */
  getIndoorSummary(map: MapState, roomTemps: Readonly<Record<string, number>>, outdoorTemp: number, temp: TempConfig): IndoorSummary;

  /** TMP-40 one room's status (same rule as getIndoorSummary). Non-indoor room ids => 'ok'. */
  getRoomStatus(
    map: MapState,
    roomId: number,
    roomTemps: Readonly<Record<string, number>>,
    outdoorTemp: number,
    temp: TempConfig,
  ): RoomTempStatus;
}
