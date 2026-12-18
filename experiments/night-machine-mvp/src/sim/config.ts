// All balance numbers live here. Logic receives this object; tests/bots read from it.

import type { EnemyKind, ModuleKind, WorkType } from './types';

export const WORK_ORDER: WorkType[] = ['treat', 'repair', 'cook', 'farm', 'build', 'craft', 'salvage', 'research'];
export const COMBAT_WORK: WorkType[] = ['treat', 'repair'];

export const CONFIG = {
  dt: 1 / 30,
  dayLength: 600, // seconds of non-combat time per "day"

  journey: {
    length: 900,
    zoneLength: 300,
    zoneNames: ['The Ashen Flats', 'The Drowned Rails', 'The Hollow Reach'],
    destination: 'The Last Lighthouse',
  },

  machine: {
    cruiseSpeed: 0.5, // tiles / s
    flankSpeed: 0.95,
    accel: 0.06,
    decel: 0.15,
    cruisePowerPerWeight: 0.4,
    flankPowerPerWeight: 0.8,
    tileWeight: 0.06,
  },

  generator: {
    output: [24, 34, 46],
    overdriveMult: 1.4,
    heatRate: 1.25, // % per s while overdriving
    coolRate: 2.0,
    stallHeat: 100,
    heatAfterStall: 40,
    repairWork: 6, // seconds of work to restart after a stall
    maxHp: 300,
  },

  power: {
    tower: 3,
    searchlight: 1.5,
    light: 0.5,
    hvacBase: 2,
    hvacPerTiles: 60, // +1 per this many deck tiles
    farm: 2,
    workbench: 1.5,
    research: 2,
    stove: 1,
  },

  lever: {
    pullWork: 1.5,
    cascadeStep: 0.3,
    spinUp: 5,
  },

  chill: { delay: 12, full: 50, minMult: 0.6 }, // cold creeps in after HVAC dies: hands and feet slow to 60% at worst

  otter: {
    speed: 2.2,
    hp: 100,
    downedDeathHp: -60,
    hungerDrain: 100 / 600,
    restDrain: 100 / 480,
    eatAt: 35,
    sleepAt: 25,
    wakeAt: 95,
    restGainBed: 1.4,
    restGainFloor: 0.8,
    mealHunger: 60,
    rawHunger: 40,
    eatWork: 4,
    starveHpLoss: 0.3,
    healRate: 0.12,
    downedHealRate: 0.5,
    getUpHp: 20,
    moodUp: 0.5,
    moodDown: 0.3,
    moodBase: 55,
    allDownedLoseAfter: 25,
  },

  work: {
    treat: 4,
    cook: 6,
    harvest: 5,
    tend: 4,
    build: 20,
    sectionBuild: 30,
    craft: 6,
    craftScrap: 3,
    salvage: 6,
    salvageLoad: 4,
    researchChunk: 8,
    repairRate: 20, // hp / s
    repairHpPerScrap: 25,
  },

  food: {
    farmGrowTime: 200,
    untendedMult: 0.35,
    tendAt: 15,
    tendFor: 75,
    farmYield: 4,
    mealBuffer: 2, // cook while meals < crew * this + 2
  },

  start: {
    scrap: 20,
    parts: 15,
    produce: 8,
    meals: 12,
    rp: 0,
  },

  modules: {
    generator: { weight: 3, hp: 300 },
    panel: { weight: 0.5, hp: 100 },
    hvac: { weight: 1, hp: 100 },
    farm: { weight: 0.8, hp: 60, cost: 10 },
    workbench: { weight: 0.8, hp: 80 },
    research: { weight: 0.8, hp: 80 },
    stove: { weight: 0.6, hp: 80 },
    bunk: { weight: 0.6, hp: 60, cost: 8 },
    crane: { weight: 1.2, hp: 100 },
    tower: { weight: 1.5, hp: 150, cost: 18 },
    searchlight: { weight: 0.6, hp: 80, cost: 8 },
    storage: { weight: 0.4, hp: 60 },
    table: { weight: 0.3, hp: 40 },
  } as Record<ModuleKind, { weight: number; hp: number; cost?: number }>,

  walls: { hp: 120, reinforcedHp: 200 },

  section: { cost: 30, rows: 3, max: 2 },

  tower: {
    range: 8,
    darkRange: 5,
    interval: 0.6,
    damage: 9,
    hitBase: 0.92,
    hitFalloff: 0.035,
    rallyMult: 1.4,
    furyMult: 1.25,
  },

  light: {
    searchlightRadius: 5.5,
    generatorRadius: 2.3,
    flareRadius: 4,
    flareTime: 12,
    ghostDps: 4,
    ghostSlow: 0.6,
  },

  skills: {
    cooldown: 60,
    rallyTime: 10,
    patchFrac: 0.6,
    patchRange: 6,
    triageRange: 4,
    triageHeal: 20,
    ventHeat: 40,
  },

  enemies: {
    skitter: { hp: 18, speed: 1.3, dmg: 4, interval: 0.8, wallDmg: 3, cost: 1, ghost: false, bleed: 0.15, radius: 0.25 },
    gnawer: { hp: 45, speed: 0.9, dmg: 7, interval: 1.0, wallDmg: 8, cost: 2, ghost: false, bleed: 0.2, radius: 0.32 },
    brute: { hp: 160, speed: 0.6, dmg: 16, interval: 1.6, wallDmg: 30, cost: 5, ghost: false, bleed: 0.3, radius: 0.48 },
    shade: { hp: 40, speed: 0.8, dmg: 3, interval: 0, wallDmg: 0, cost: 3, ghost: true, bleed: 0, radius: 0.32 },
    wraith: { hp: 90, speed: 0.9, dmg: 6, interval: 0, wallDmg: 0, cost: 6, ghost: true, bleed: 0, radius: 0.42 },
  } as Record<EnemyKind, { hp: number; speed: number; dmg: number; interval: number; wallDmg: number; cost: number; ghost: boolean; bleed: number; radius: number }>,

  story: {
    firstCalm: [150, 210],
    calm: [100, 170],
    aftermathPerBudget: 4, // extra calm seconds per budget point of the last raid
    buildForceAfter: 150,
    raidChancePerSec: 0.012,
    tensionRate: 0.15,
    stoppedMult: 1.8,
    warn: [30, 60],
    radarBonus: 25,
    budgetBase: 6,
    budgetPerCrew: 0.6,
    budgetPerDepth: 0.025,
    budgetPerExtraTile: 0.03,
    zoneMult: [1, 1.4, 1.8],
    firstRaidMult: 0.6,
    surgeEvery: 4,
    surgeMult: 1.5,
    mercyPerLoss: 2,
    mercyMax: 4,
    combatRange: 14,
    despawnRange: 75,
    clearDelay: 3,
    alarmTimeout: 100,
    dirWeights: { front: 35, left: 25, right: 25, back: 15 },
    zoneTables: [
      { skitter: 4, gnawer: 4, brute: 1 },
      { skitter: 3, gnawer: 4, brute: 2, shade: 3 },
      { skitter: 2, gnawer: 3, brute: 3, shade: 3, wraith: 2 },
    ] as Partial<Record<EnemyKind, number>>[],
  },

  wrecks: {
    firstAt: 40,
    gap: [70, 110],
    scrap: [45, 95],
    zoneScrapMult: [1, 1.2, 1.4],
    survivorChance: 0.35,
    relicChance: 0.25,
    relicRp: 35,
    salvageRange: 9,
    maxCrew: 8,
  },

  research: [
    { id: 'radar', name: 'Radar Array', rp: 120, parts: 0, desc: 'Alarm sounds 25 s earlier.' },
    { id: 'gen2', name: 'Generator Mk II', rp: 200, parts: 15, desc: 'Generator output 24 → 34.' },
    { id: 'plating', name: 'Deck Plating', rp: 150, parts: 0, desc: 'Unlocks extra deck sections (more slots, more weight).' },
    { id: 'hull', name: 'Reinforced Hull', rp: 130, parts: 0, desc: 'Walls 120 → 200 HP.' },
    { id: 'optics', name: 'Tower Optics', rp: 170, parts: 0, desc: 'Towers +1 range, +20% damage.' },
    { id: 'hydro', name: 'Hydroponics II', rp: 100, parts: 0, desc: 'Crops grow 50% faster.' },
    { id: 'cooling', name: 'Overdrive Cooling', rp: 110, parts: 0, desc: 'Overdrive heats 40% slower.' },
    { id: 'medicine', name: 'Field Medicine', rp: 90, parts: 0, desc: 'First aid twice as fast; bleeding 30% slower.' },
    { id: 'gen3', name: 'Generator Mk III', rp: 300, parts: 30, desc: 'Generator output 34 → 46.', requires: 'gen2' },
    { id: 'lumen', name: 'Lumen Shells', rp: 190, parts: 0, desc: 'Towers can hit ghosts in darkness within 3 tiles; ×1.5 damage to ghosts.', requires: 'optics' },
  ] as { id: string; name: string; rp: number; parts: number; desc: string; requires?: string }[],
} as const;

export type Config = typeof CONFIG;
