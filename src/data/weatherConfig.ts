import type { WeatherConfig } from '../sim/temp/types';

/**
 * Weather values (TMP weather, W2-1). SSOT: `docs/spec/temp.md` §6.
 *
 * [F] fixed by the GDD / director decisions:
 * - rain (storyteller stream) is mutually exclusive with the heatwave / cold-snap anomalies (OQ-110)
 * - anomaly 6-hour linear transition at both ends (GDD 이상기후 6시간 선형 전이)
 * - rain effects: solar x0.8, battery rain short (stored 0, durability -30%, protective cut-off, no fire),
 *   outdoor movement -10% (OQ-110 ①③④; wind ② / mood ⑤ / combat ⑥ stay in week 4)
 *
 * [T] tunable initial values (Claude proposal):
 * - rain: 3% chance per clear hour (about one spell every ~33 h), 2~6 h long
 * - anomaly offsets at full strength: heatwave +12 °C (day ~37 °C), cold snap -18 °C (night ~-6 °C)
 */
export const WEATHER_CONFIG: WeatherConfig = {
  rain: {
    chancePerHour: 0.03,
    durationHours: { min: 2, max: 6 },
    solarMultiplier: 0.8,
    batteryShortDamage: 0.3,
    outdoorMoveMultiplier: 0.9,
  },
  anomalies: {
    heatwave: { offsetC: 12 },
    coldSnap: { offsetC: -18 },
  },
  anomalyRampHours: 6,
};
