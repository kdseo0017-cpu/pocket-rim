import type { PowerConfig } from '../sim/power/types';
import { BOUNDARY_SNAP_EPSILON } from './numericConfig';

export const POWER_CONFIG: PowerConfig = {
  boundarySnapEpsilon: BOUNDARY_SNAP_EPSILON,
  shelterBattery: {
    output: 100,
    durationHours: 360,
    warnHoursLeft: [72, 24],
  },
  fuelGenerators: {
    woodGenerator: {
      fuelItem: 'wood',
      fuelCapacity: 30,
      fuelPerHour: 1,
      refuelBelowRatio: 0.5,
      overdrive: {
        outputMultiplier: 1.4,
        fuelMultiplier: 2,
        heatPerHour: 0.1,
      },
      heatRecoveryPerHour: 0.05,
      heatWarnRatio: 0.8,
    },
  },
  solarPanels: {
    solarPanel: {
      sunriseHour: 6,
      sunsetHour: 18,
    },
  },
  batteries: {
    battery: {
      capacity: 1200,
      efficiency: 1,
      selfDischargePerHour: 0.02,
      lowWarnRatio: 0.2,
      supportReserveRatio: 0.2,
    },
  },
  lighting: { startHour: 19, endHour: 6, tilesPerLamp: 25, powerPerLamp: 4, darkWorkMultiplier: 0.85 },
  loadShed: {
    restartCooldownHours: 1,
    priority: {
      combatLockerCombat: 0,
      oldWorldRelay: 1, autoTurret: 1, alarmRadar: 1,
      hvac: 2, freezerRack: 2,
      mushroomRack: 3,
      electricStove: 4, researchBench: 4, combatLockerCraft: 4,
      roomLight: 5,
    },
    referenceKinds: ['powerPanel'],
  },
  repair: {
    cost: { parts: 1 },
    workTicks: 150,
  },
  autoRefuelDefault: true,
};
