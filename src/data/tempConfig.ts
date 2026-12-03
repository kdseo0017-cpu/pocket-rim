import type { TempConfig } from '../sim/temp/types';

/**
 * Temperature values (TMP, W2-1). SSOT: `docs/spec/temp.md` §6.
 *
 * [F] fixed by the GDD / director decisions:
 * - outdoor peacetime day 22~25 °C, night 12~15 °C (OQ-101) -> mean 18.5 ± 6.5 with the maximum at 14:00
 *   (10:00~18:00 = 21.75~25, 22:00~06:00 = 12~15.25)
 * - 6-hour outdoor trend arrow (UX-02), work-clothes comfort range 10~30 °C (GDD 작업복)
 * - double wall = an exterior wall backed by a wall or natural rock (rockHill / steelVein) (OQ-122 ②)
 *
 * [T] tunable initial values (Claude proposal, ARCH-14 simulator tuning in week 2):
 * - 1-coefficient heat balance per edge per hour / tile count: single wall 0.25, double wall 0.05, door 0.5
 *   (a 5x5 single-walled room loses ~21% of its difference to the outdoors per hour, double-walled ~6%)
 * - heater / cooler 60 tile·°C per hour (a 25-tile room: 2.4 °C/h), cooler exhaust 100%, vent 10 tile·°C/°C
 * - default target 21 °C, command range 0~40 °C in 1 °C steps
 * - illness: 0.01 per °C per hour outside the comfort range, recovery 0.05 per hour, stages at 25 / 50 / 75%
 * - room status: target tolerance 2 °C, danger 5 °C beyond the comfort range
 */
export const TEMP_CONFIG: TempConfig = {
  outdoor: {
    meanC: 18.5,
    amplitudeC: 6.5,
    peakHour: 14,
  },
  trend: {
    lookaheadHours: 6,
    thresholdC: 1,
  },
  insulation: {
    wallSingle: 0.25,
    wallDouble: 0.05,
    door: 0.5,
    outerWallStructures: ['wall'],
    insulatingObjects: ['rockHill', 'steelVein'],
  },
  heaters: {
    heater: { output: 60, defaultTarget: 21 },
  },
  coolers: {
    cooler: { output: 60, exhaustRatio: 1, defaultTarget: 21 },
  },
  vents: {
    vent: { conductance: 10 },
  },
  targetRange: { min: 0, max: 40, step: 1 },
  comfort: { min: 10, max: 30 },
  illness: {
    hypothermiaPerDegreeHour: 0.01,
    heatstrokePerDegreeHour: 0.01,
    recoveryPerHour: 0.05,
    stageThresholds: [0.25, 0.5, 0.75],
  },
  roomStatus: {
    targetTolerance: 2,
    dangerMargin: 5,
  },
};
