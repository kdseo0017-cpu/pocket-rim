import type { TempConfig } from '../sim/temp/types';

/** TMP-50~51. Units are game hours, tiles and ⚡. */
export const TEMP_CONFIG: TempConfig = {
  foodRoomC: 20,
  bufferEpsilon: 0.000001,
  outdoor: { meanC: 18.5, amplitudeC: 6.5, peakHour: 14 },
  hvac: {
    tilesPerUnit: 60,
    cooldownHours: 2,
    chargeHours: 3,
    drainHours: 6,
    disasterDrainHours: 2,
    demand: {
      clear: { base: 4, perTile: 0.25 },
      rain: { base: 4, perTile: 0.25 },
      heatwave: { base: 10, perTile: 0.75 },
      coldSnap: { base: 10, perTile: 1 },
    },
  },
  exposure: {
    perHour: 0.015,
    disasterPerHour: 0.15,
    recoveryPerHour: 0.15,
    burnMultiplier: 2,
    threshold: 1,
    workMultiplier: 0.85,
    healingMultiplier: 0.85,
  },
};
