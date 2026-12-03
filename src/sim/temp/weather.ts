/**
 * TMP-01 ~ TMP-12 weather and outdoor temperature (headless, pure).
 *
 * Every balance number comes from the `WeatherConfig` / `TempConfig` arguments. Random draws use the injected
 * storyteller stream only (OQ-110); inputs are never mutated.
 */

import { nextChance, nextInt } from '../rng';
import type { RngState } from '../rng/types';
import type {
  AnomalyState,
  ClimateState,
  TempCalendar,
  TempConfig,
  TempEventDraft,
  TemperatureTrend,
  WeatherConfig,
  WeatherHourResult,
  WeatherKind,
  WeatherState,
} from './types';

/** TMP-01 an empty climate: clear sky, no indoor temperatures. */
export function createClimateState(): ClimateState {
  return { weather: { rain: null, anomaly: null }, roomTemps: {} };
}

/** TMP-02 the weather kind at `tick`. */
export function getWeatherKind(weather: WeatherState, tick: number): WeatherKind {
  const rain = weather.rain;
  if (rain !== null && tick < rain.untilTick) return 'rain';
  const anomaly = weather.anomaly;
  if (anomaly !== null && anomaly.startTick <= tick && tick < anomaly.endTick) return anomaly.kind;
  return 'clear';
}

/** TMP-02 true while it rains at `tick`. */
export function isRaining(weather: WeatherState, tick: number): boolean {
  return getWeatherKind(weather, tick) === 'rain';
}

/**
 * TMP-03/04 the hourly weather step (`temp` bucket, storyteller stream):
 * expiry -> optional rain roll -> one `weatherChanged` event when the kind at `tick` differs from `tick - 1`.
 */
export function advanceWeatherHour(
  weather: WeatherState,
  tick: number,
  rng: RngState,
  ticksPerGameHour: number,
  config: WeatherConfig,
): WeatherHourResult {
  const rain = weather.rain !== null && tick >= weather.rain.untilTick ? null : weather.rain;
  const anomaly = weather.anomaly !== null && tick >= weather.anomaly.endTick ? null : weather.anomaly;

  let current: WeatherState = weather;
  if (rain !== weather.rain || anomaly !== weather.anomaly) {
    current = { rain, anomaly };
  }

  let nextRng = rng;
  let nextWeather = current;
  if (current.rain === null && current.anomaly === null) {
    const chance = nextChance(rng, config.rain.chancePerHour);
    nextRng = chance.rng;
    if (chance.value) {
      const duration = nextInt(nextRng, config.rain.durationHours.min, config.rain.durationHours.max);
      nextRng = duration.rng;
      nextWeather = { rain: { untilTick: tick + duration.value * ticksPerGameHour }, anomaly: null };
    }
  }

  const events: TempEventDraft[] = [];
  const before = getWeatherKind(weather, tick - 1);
  const after = getWeatherKind(nextWeather, tick);
  if (before !== after) {
    events.push({ kind: 'weatherChanged', payload: { weather: after } });
  }

  return { weather: nextWeather, rng: nextRng, events };
}

/** TMP-06 debug trigger: installs one spell and clears the other (rain and anomalies are exclusive). */
export function setWeather(
  _weather: WeatherState,
  kind: WeatherKind,
  hours: number,
  tick: number,
  ticksPerGameHour: number,
): WeatherState {
  if (kind === 'clear') return { rain: null, anomaly: null };
  if (kind === 'rain') {
    return { rain: { untilTick: tick + hours * ticksPerGameHour }, anomaly: null };
  }
  return {
    rain: null,
    anomaly: { kind, startTick: tick, endTick: tick + hours * ticksPerGameHour },
  };
}

/** TMP-11 anomaly offset at `tick` (6-hour linear ramps at both ends). */
export function anomalyOffset(
  anomaly: AnomalyState | null,
  tick: number,
  ticksPerGameHour: number,
  config: WeatherConfig,
): number {
  if (anomaly === null || tick < anomaly.startTick || tick >= anomaly.endTick) return 0;
  const ramp = config.anomalyRampHours * ticksPerGameHour;
  const rise = (tick - anomaly.startTick) / ramp;
  const fall = (anomaly.endTick - tick) / ramp;
  return config.anomalies[anomaly.kind].offsetC * Math.min(1, rise, fall);
}

/** TMP-10 continuous hour of day in [0, 24). */
export function hourOfDay(tick: number, calendar: TempCalendar): number {
  const ticksPerGameHour = calendar.ticksPerGameHour;
  const dayTicks = calendar.hoursPerGameDay * ticksPerGameHour;
  const raw = (tick + calendar.startHour * ticksPerGameHour) % dayTicks;
  const positive = ((raw % dayTicks) + dayTicks) % dayTicks;
  return positive / ticksPerGameHour;
}

/** TMP-10/11 outdoor temperature (daily cosine plus the anomaly offset). */
export function outdoorTemperature(
  tick: number,
  weather: WeatherState,
  calendar: TempCalendar,
  temp: TempConfig,
  weatherConfig: WeatherConfig,
): number {
  const curve = temp.outdoor;
  const hour = hourOfDay(tick, calendar);
  const base =
    curve.meanC +
    curve.amplitudeC * Math.cos((2 * Math.PI * (hour - curve.peakHour)) / calendar.hoursPerGameDay);
  return base + anomalyOffset(weather.anomaly, tick, calendar.ticksPerGameHour, weatherConfig);
}

/** TMP-12 the outdoor trend over the configured lookahead window. */
export function outdoorTrend(
  tick: number,
  weather: WeatherState,
  calendar: TempCalendar,
  temp: TempConfig,
  weatherConfig: WeatherConfig,
): TemperatureTrend {
  const aheadTick = tick + temp.trend.lookaheadHours * calendar.ticksPerGameHour;
  const now = outdoorTemperature(tick, weather, calendar, temp, weatherConfig);
  const ahead = outdoorTemperature(aheadTick, weather, calendar, temp, weatherConfig);
  const diff = ahead - now;
  if (diff > temp.trend.thresholdC) return 'rising';
  if (diff < -temp.trend.thresholdC) return 'falling';
  return 'steady';
}
