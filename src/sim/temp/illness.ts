/**
 * TMP-30 / TMP-32 temperature illness (headless, pure).
 *
 * Severities are driven by the ambient temperature; every starting value already lives on the health state. All
 * rates come from `TempConfig`. Inputs are never mutated and an unchanged health state keeps its reference.
 */

import type { HealthState } from '../health/types';
import type { MapState } from '../map/types';
import { temperatureAt } from './rooms';
import type { ColonistTempEntry, ColonistTempResult, TempConfig, TempEventDraft } from './types';

/** Severity clamp bounds (TMP-30: 0..1 = 0..100%). */
const SEVERITY_MIN = 0;
const SEVERITY_MAX = 1;

function clampSeverity(value: number): number {
  return Math.min(SEVERITY_MAX, Math.max(SEVERITY_MIN, value));
}

/** TMP-30 one temperature illness step at ambient `ambientC` over `hours` game hours. */
export function advanceTemperatureIllness(
  health: HealthState,
  ambientC: number,
  hours: number,
  temp: TempConfig,
): HealthState {
  const { min, max } = temp.comfort;
  const illness = temp.illness;

  let hypothermia = health.hypothermia;
  let heatstroke = health.heatstroke;

  if (ambientC < min) {
    hypothermia += (min - ambientC) * illness.hypothermiaPerDegreeHour * hours;
    heatstroke -= illness.recoveryPerHour * hours;
  } else if (ambientC > max) {
    heatstroke += (ambientC - max) * illness.heatstrokePerDegreeHour * hours;
    hypothermia -= illness.recoveryPerHour * hours;
  } else {
    hypothermia -= illness.recoveryPerHour * hours;
    heatstroke -= illness.recoveryPerHour * hours;
  }

  const nextHypothermia = clampSeverity(hypothermia);
  const nextHeatstroke = clampSeverity(heatstroke);
  if (nextHypothermia === health.hypothermia && nextHeatstroke === health.heatstroke) return health;
  return { ...health, hypothermia: nextHypothermia, heatstroke: nextHeatstroke };
}

/** TMP-30 the stage reached by a severity = number of stage thresholds <= severity. */
export function illnessStage(severity: number, temp: TempConfig): number {
  let stage = 0;
  for (const threshold of temp.illness.stageThresholds) {
    if (threshold <= severity) stage++;
  }
  return stage;
}

/** TMP-30/32 one hourly illness step for each colonist, in input order. */
export function runColonistTemperatureHour(
  entries: readonly ColonistTempEntry[],
  map: MapState,
  roomTemps: Readonly<Record<string, number>>,
  outdoorTemp: number,
  temp: TempConfig,
): ColonistTempResult {
  const updates: { colonistId: string; health: HealthState }[] = [];
  const events: TempEventDraft[] = [];

  for (const entry of entries) {
    const ambient = temperatureAt(map, entry.tile, roomTemps, outdoorTemp);
    const next = advanceTemperatureIllness(entry.health, ambient, 1, temp);
    if (next !== entry.health) updates.push({ colonistId: entry.colonistId, health: next });

    const hypothermiaBefore = illnessStage(entry.health.hypothermia, temp);
    const hypothermiaAfter = illnessStage(next.hypothermia, temp);
    if (hypothermiaAfter > hypothermiaBefore) {
      events.push({
        kind: 'temperatureIllness',
        payload: {
          colonistId: entry.colonistId,
          illness: 'hypothermia',
          stage: hypothermiaAfter,
          severity: next.hypothermia,
        },
      });
    }

    const heatstrokeBefore = illnessStage(entry.health.heatstroke, temp);
    const heatstrokeAfter = illnessStage(next.heatstroke, temp);
    if (heatstrokeAfter > heatstrokeBefore) {
      events.push({
        kind: 'temperatureIllness',
        payload: {
          colonistId: entry.colonistId,
          illness: 'heatstroke',
          stage: heatstrokeAfter,
          severity: next.heatstroke,
        },
      });
    }
  }

  return { updates, events };
}
