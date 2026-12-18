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
  // Director 2026-12-09: raid tempo compressed (was mtb 10 / rest 6).
  trackB: {
    mtbDays: 6,
    minRestDays: 3,
  },
  compose: {
    leadHours: 8,
  },
  warnings: {
    detectorLeadRealSeconds: { min: 30, max: 60 },
    radarLeadHours: { min: 6, max: 8 },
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
    lineShares: { shooter: 0.6, assault: 0.25, support: 0.15 },
    lineKinds: { shooter: 'raiderShooter', assault: 'raiderAssault', support: 'raiderSupport' },
    minUnits: 1,
    maxUnits: 12,
    commander: {
      minWaveSize: 3,
      // Director 2026-12-09: commander more frequent (was 0.35).
      waveChance: 0.5,
      kind: 'raiderCommander',
    },
  },
};
