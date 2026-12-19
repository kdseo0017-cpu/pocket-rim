import type { ResearchSimConfig } from '../sim/world/types';

/**
 * 개편 R4-06 연구 12노드. 전용 연구실 보너스와 전역 노출·야간 효과는 각각 한 번 적용한다.
 * - research bench kinds ['researchBench'] (GDD §3-6-1)
 * - unlocked buildings are NOT listed here: `buildConfig.buildings.<kind>.requiredResearch` is the single source
 *   (RES-04, ARCH-18)
 *
 * [T] tunable initial values:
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
    climateControl: {
      group: 'intro',
      cost: 40,
      prerequisites: [],
      milestoneLocked: false,
      upcomingUnlockKeys: [],
      upcomingUnlockWeek: null,
    },
    componentCrafting: {
      group: 'intro',
      cost: 100,
      prerequisites: [],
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
      upcomingUnlockKeys: ['windTurbine'],
      upcomingUnlockWeek: 4,
    },
    baseDefense: {
      group: 'week3Prep',
      cost: 140,
      prerequisites: [],
      milestoneLocked: false,
      upcomingUnlockKeys: ['barbedWire', 'reinforcedBarricade'],
      upcomingUnlockWeek: 3,
    },
    warningRadar: {
      group: 'week3Prep',
      cost: 120,
      prerequisites: ['woodFiredPower'],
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
      upcomingUnlockKeys: ['medicine', 'hemostaticPack', 'sterileTile'],
      upcomingUnlockWeek: 3,
    },
    oldWorldRelay: {
      group: 'week3Prep',
      cost: 225,
      prerequisites: ['warningRadar', 'componentCrafting'],
      milestoneLocked: false,
      // (개편 R7 MAP-127: the relay building unlocks through BuildingSpec.requiredResearch — not a display-only key.)
      upcomingUnlockKeys: [],
      upcomingUnlockWeek: null,
    },
  },
  speed: {
    baseRpPerHour: 12.5,
    labMultiplier: 1.25,
  },
  benchKinds: ['researchBench'],
  job: {
    sessionHours: 2,
  },
};
