import type { ResearchSimConfig } from '../sim/world/types';

/**
 * Research values (RES, W2-4). SSOT: `docs/spec/research.md` §6.
 *
 * [F] fixed by the director (W2-4 kickoff, OQ-112 / OQ-125):
 * - 12 nodes, costs in RP: electricCooking 60 · woodFiredPower 70 · basicCrafting 70 · climateControl 80 ·
 *   componentCrafting 100 · solarPower 150 · windPower 150 (week-4 milestone lock) · baseDefense 140 ·
 *   warningRadar 180 · t2LightArms 180 (GDD 200 -> director 180, armor split) · t2BasicArmor 160 · medicineRefining 180
 * - prerequisites (GDD §3-6-2): componentCrafting <- basicCrafting; solar / wind <- woodFiredPower;
 *   baseDefense <- basicCrafting; warningRadar / t2LightArms / medicineRefining <- componentCrafting;
 *   t2BasicArmor <- componentCrafting (해석 W2-4 1A: same as the arms node it was split from)
 * - speed: 12.5 RP per game hour at work speed 1.00 (GDD §3-6-1: 100 RP per 8-hour day); dirty ×0.85,
 *   dark ×0.85, temperature outside comfort ×0.90 (multiplicative)
 * - research bench kinds ['researchBench'] (GDD §3-6-1), light source kinds ['lamp'] (GDD Block 1, 1×1 floor lamp)
 * - unlocked buildings are NOT listed here: `buildConfig.buildings.<kind>.requiredResearch` is the single source
 *   (RES-04, ARCH-18)
 *
 * [T] tunable initial values:
 * - light radius 5 tiles (3~8), Euclidean dx² + dy² <= r², same space only (director W2-4 1B, RES-22)
 * - research job session 2 game hours (1~4) — Claude proposal (WLD-114)
 */
export const RESEARCH_CONFIG: ResearchSimConfig = {
  nodes: {
    electricCooking: {
      group: 'intro',
      cost: 60,
      prerequisites: [],
      milestoneLocked: false,
      upcomingUnlockKeys: [],
      upcomingUnlockWeek: null,
    },
    woodFiredPower: {
      group: 'intro',
      cost: 70,
      prerequisites: [],
      milestoneLocked: false,
      upcomingUnlockKeys: [],
      upcomingUnlockWeek: null,
    },
    basicCrafting: {
      group: 'intro',
      cost: 70,
      prerequisites: [],
      milestoneLocked: false,
      upcomingUnlockKeys: [
        'basicWorkbench',
        'combatLocker',
        'workClothesT1',
        'sidearmPistolT1',
        'standardAmmo',
        'tools',
        'equipmentRepair',
      ],
      upcomingUnlockWeek: 3,
    },
    climateControl: {
      group: 'intro',
      cost: 80,
      prerequisites: [],
      milestoneLocked: false,
      upcomingUnlockKeys: [],
      upcomingUnlockWeek: null,
    },
    componentCrafting: {
      group: 'intro',
      cost: 100,
      prerequisites: ['basicCrafting'],
      milestoneLocked: false,
      upcomingUnlockKeys: ['partsMachining'],
      upcomingUnlockWeek: 3,
    },
    solarPower: {
      group: 'power',
      cost: 150,
      prerequisites: ['woodFiredPower'],
      milestoneLocked: false,
      upcomingUnlockKeys: [],
      upcomingUnlockWeek: null,
    },
    windPower: {
      group: 'power',
      cost: 150,
      prerequisites: ['woodFiredPower'],
      milestoneLocked: true,
      upcomingUnlockKeys: ['windTurbine', 'sharedBatteryUnlock'],
      upcomingUnlockWeek: 4,
    },
    baseDefense: {
      group: 'week3Prep',
      cost: 140,
      prerequisites: ['basicCrafting'],
      milestoneLocked: false,
      upcomingUnlockKeys: ['barbedWire', 'reinforcedBarricade', 'firingPlatform'],
      upcomingUnlockWeek: 3,
    },
    warningRadar: {
      group: 'week3Prep',
      cost: 180,
      prerequisites: ['componentCrafting'],
      milestoneLocked: false,
      upcomingUnlockKeys: ['warningRadar'],
      upcomingUnlockWeek: 3,
    },
    t2LightArms: {
      group: 'week3Prep',
      cost: 180,
      prerequisites: ['componentCrafting'],
      milestoneLocked: false,
      upcomingUnlockKeys: ['standardCarbine', 'huntingRifle', 'thermalPack'],
      upcomingUnlockWeek: 3,
    },
    t2BasicArmor: {
      group: 'week3Prep',
      cost: 160,
      prerequisites: ['componentCrafting'],
      milestoneLocked: false,
      upcomingUnlockKeys: ['lightBodyArmor', 'helmet'],
      upcomingUnlockWeek: 3,
    },
    medicineRefining: {
      group: 'week3Prep',
      cost: 180,
      prerequisites: ['componentCrafting'],
      milestoneLocked: false,
      upcomingUnlockKeys: ['medicineRefinery', 'medicine', 'hemostaticPack', 'sterileTile'],
      upcomingUnlockWeek: 3,
    },
  },
  speed: {
    baseRpPerHour: 12.5,
    dirtyMultiplier: 0.85,
    darkMultiplier: 0.85,
    temperatureMultiplier: 0.9,
  },
  benchKinds: ['researchBench'],
  light: {
    sourceKinds: ['lamp'],
    radius: 5,
  },
  job: {
    sessionHours: 2,
  },
};
