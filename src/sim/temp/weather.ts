/**
 * TMP-01 ~ TMP-12 weather and outdoor temperature (headless, pure).
 *
 * Every balance number comes from the `WeatherConfig` / `TempConfig` arguments. Random draws use the injected
 * storyteller stream only (OQ-110); inputs are never mutated.
 */

import { hourOfDay } from '../world/calendar';
import { nextChance, nextInt } from '../rng';
import type { RngState } from '../rng/types';
import type {
  AnomalyState,
  ClimateState,
  TempCalendar,
  TempConfig,
  TempEventDraft,
  WeatherConfig,
  WeatherHourResult,
  WeatherKind,
  WeatherState,
} from './types';

/** TMP-01 an empty climate: clear sky, no indoor temperatures. */
export function createClimateState(): ClimateState {
  return { weather: { rain: null, anomaly: null } };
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
  calendar: TempCalendar,
  config: WeatherConfig,
): WeatherHourResult {
  const { ticksPerGameHour } = calendar;
  const rain = weather.rain !== null && tick >= weather.rain.untilTick ? null : weather.rain;
  const anomaly = weather.anomaly !== null && tick >= weather.anomaly.endTick ? null : weather.anomaly;

  let current: WeatherState = weather;
  if (rain !== weather.rain || anomaly !== weather.anomaly) {
    current = { rain, anomaly };
  }

  let nextRng = rng;
  let nextWeather = current;
  let forecast: AnomalyState | undefined;
  if (current.rain === null && current.anomaly === null) {
    const startTick = tick + config.forecastHours * ticksPerGameHour;
    if (startTick / ticksPerGameHour + calendar.startHour >= (config.firstAnomalyDay - 1) * calendar.hoursPerGameDay) {
      const roll = nextChance(nextRng, config.anomalyChancePerHour);
      nextRng = roll.rng;
      if (roll.value) {
        const kind = nextInt(nextRng, 0, 1);
        const duration = nextInt(kind.rng, config.anomalyDurationHours.min, config.anomalyDurationHours.max);
        forecast = {
          kind: kind.value ? 'coldSnap' : 'heatwave',
          startTick,
          endTick: startTick + duration.value * ticksPerGameHour,
        };
        nextWeather = { rain: null, anomaly: forecast };
        nextRng = duration.rng;
      }
    }
    if (!forecast) {
      const chance = nextChance(nextRng, config.rain.chancePerHour);
      nextRng = chance.rng;
      if (chance.value) {
        const duration = nextInt(nextRng, config.rain.durationHours.min, config.rain.durationHours.max);
        nextRng = duration.rng;
        nextWeather = { rain: { untilTick: tick + duration.value * ticksPerGameHour }, anomaly: null };
      }
    }
  }
  const events: TempEventDraft[] = [];
  const before = getWeatherKind(weather, tick - 1);
  const after = getWeatherKind(nextWeather, tick);
  if (before !== after) {
    events.push({ kind: 'weatherChanged', payload: { weather: after } });
  }

  if (forecast) events.push({ kind: 'weatherForecast', payload: forecast });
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

/** TMP-11 anomaly offset at `tick`. */
export function anomalyOffset(
  anomaly: AnomalyState | null,
  tick: number,
  _ticksPerGameHour: number,
  config: WeatherConfig,
): number {
  if (anomaly === null || tick < anomaly.startTick || tick >= anomaly.endTick) return 0;
  return config.anomalies[anomaly.kind].offsetC;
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
    curve.meanC + curve.amplitudeC * Math.cos((2 * Math.PI * (hour - curve.peakHour)) / calendar.hoursPerGameDay);
  return base + anomalyOffset(weather.anomaly, tick, calendar.ticksPerGameHour, weatherConfig);
}
