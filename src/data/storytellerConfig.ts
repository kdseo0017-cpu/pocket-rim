/**
 * Storyteller balance (PR-W3-2A, docs/spec/storyteller.md §6). [F] = director-fixed, [T] = Claude 1B candidates
 * confirmed by the 2nd-layer / 1st-layer measurements (OQ-334), [R] = random ranges (storyteller stream, §7).
 */
import type { StorytellerConfig } from '../sim/storyteller/types';

export const STORYTELLER_CONFIG: StorytellerConfig = {
  raids: { enabled: true },
  firstRaid: {
    fromDay: 2,
    toDay: 3,
    count: { min: 1, max: 2 },
    kind: 'vagrantRaider',
  },
  // 개편 R5 STY-60~63 [F] SSOT Q10-2: first raid after the T1 locker + 12h, forced on day 4~5 without one, warning from day 2.
  lockerGate: {
    graceHours: 12,
    forcedFromDay: 4,
    forcedToDay: 5,
    warnFromDay: 2,
  },
  // 개편 R7 STY-70 [F] SSOT Q10-2: mtb 4.5 / minRest 3 (3~6 days, mean 4.5) — was 6 / 3 (director 2026-12-09).
  trackB: {
    mtbDays: 4.5,
    minRestDays: 3,
  },
  // 개편 R7 STY-71 [F] SSOT Q10-2 compose.leadHours 8 → 24.
  compose: {
    leadHours: 24,
  },
  warnings: {
    detectorLeadRealSeconds: { min: 30, max: 60 },
    // 개편 R7 STY-72 [F 24] fixed 24h sign / scan warning (the radar 6~8h draw is gone).
    signLeadHours: 24,
  },
  // 개편 R7 STY-76~79 SSOT Q10-1: waves at 12 / 36 / 60 h, then every 24 h until 100 % + no enemy; 4-day rest after.
  relay: {
    progressHours: 60,
    waveHours: [12, 36, 60],
    extraIntervalHours: 24,
    restDays: 4,
    // [T] wave 1 regular · wave 2 siege engines · wave 3 many-sided all-out; extra waves 4+.
    waves: [
      { budgetMultiplier: 1.0, siegeShare: 0, directionCount: 1 },
      { budgetMultiplier: 1.2, siegeShare: 0.2, directionCount: 1 },
      { budgetMultiplier: 1.5, siegeShare: 0.1, directionCount: 2 },
    ],
    extraWave: { budgetMultiplier: 1.3, siegeShare: 0.1, directionCount: 2 },
  },
  budget: {
    base: 150,
    perColonist: 40,
    perDay: 8,
    perAssetValue: 0.08,
    perAvgSupply: 0.3,
    variance: 0.12,
    powerWindowHours: 72,
    // [T] 1 · 1 · 2 · 10 (OQ-334); textile [T 1] = a common material like wood / stone (PR-W3-2A 1B).
    assetValuePerResource: { wood: 1, stone: 1, steel: 2, parts: 10, textile: 1 },
  },
  composition: {
    unitCostPerEhp: 1,
    // 개편 R7 STY-79: the siege line has share 0 in regular raids (relay waves set siegeShare).
    lineShares: { shooter: 0.6, assault: 0.25, support: 0.15, siege: 0 },
    lineKinds: { shooter: 'raiderShooter', assault: 'raiderAssault', support: 'raiderSupport', siege: 'siegeRam' },
    minUnits: 1,
    // 개편 R7 STY-75 [F] SSOT Q10-2: 12 → 24.
    maxUnits: 24,
    commander: {
      minWaveSize: 3,
      // Director 2026-12-09: commander more frequent (was 0.35).
      waveChance: 0.5,
      kind: 'raiderCommander',
    },
  },
};
