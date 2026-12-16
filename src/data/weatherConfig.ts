import type { WeatherConfig } from '../sim/temp/types';

/** TMP-52. Rain and announced or active anomalies are mutually exclusive. */
export const WEATHER_CONFIG: WeatherConfig = {
  rain: { chancePerHour: 0.03, durationHours: { min: 2, max: 6 }, solarMultiplier: 0.8 },
  firstAnomalyDay: 5,
  forecastHours: 12,
  anomalyChancePerHour: 0.01,
  anomalyDurationHours: { min: 24, max: 48 },
  anomalies: {
    heatwave: { offsetC: 12, solarMultiplier: 1.2, overdriveHeatMultiplier: 1.5 },
    coldSnap: { offsetC: -18, solarMultiplier: 0.7, overdriveHeatMultiplier: 1 },
  },
};
