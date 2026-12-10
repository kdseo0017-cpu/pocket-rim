/**
 * PR-W3-3A WLD-140 "습격 직전 완성 기지" playtest preset (docs/spec/world.md WLD-140).
 *
 * Scene values for `createRaidPresetWorld` (`?preset=raid` / [전투 테스트 바로 시작]). Nothing here is a simulation
 * balance value: the preset assembles a legal Save v11 WorldState on the seed-1 canyon map and the normal rules run it.
 * [F] director PR-W3-3A order (2026-12-09), [T] Claude scene choices (tunable without a rule change).
 *
 * Layout (seed 1: hatch (70, 56), canyon mouth (122, 57)):
 * - room = interior 12 x 8 around the hatch (dx -5..+6, dy -4..+3) + wall ring + one east door, floor + roof inside:
 *   4 beds · lamp · research bench · electric stove · table · heater · 2x4 combat locker · 2 batteries inside,
 *   2 solar panels + the alarm radar outside the south wall (walls conduct power, PWR-01).
 * - defence line 4~5 tiles west of the canyon mouth: firing platforms behind barricades at dy ±2, sandbag pairs at
 *   dy ±4..±5, a 3-tile gap at dy -1..+1 (no forced breach, CMB-40), one formation slot per colonist behind cover.
 */
import type { RaidPresetConfig } from '../sim/world/types';

export const RAID_PRESET_CONFIG: RaidPresetConfig = {
  seed: 1,
  colonistCount: 4,
  day: 5,
  hour: 9,
  arrivalRealSeconds: 40,
  detectorLeadRealSeconds: 30,
  enemyKinds: ['raiderShooter', 'raiderAssault', 'raiderCommander', 'raiderShooter', 'raiderAssault', 'raiderSupport'],
  research: [
    'electricCooking',
    'woodFiredPower',
    'basicCrafting',
    'climateControl',
    'componentCrafting',
    'solarPower',
    'baseDefense',
    'warningRadar',
    't2LightArms',
    't2BasicArmor',
  ],
  batteryStored: 105,
  storage: {
    wood: 120,
    stone: 80,
    steel: 60,
    parts: 12,
    textile: 20,
    preservedMeal: 20,
    simpleMeal: 16,
    rice: 30,
    emergencySmoke: 4,
  },
  outfit: { weapon: 'carbine', armor: ['lightArmor', 'lightHelmet'] },
  // [T] PR-W3-3B: EMP rounds for the ammo swap (CMB-27). 4 carbines fire 12 rounds a volley: ~2.5 volleys of EMP.
  ammoStock: { emp: 30 },
  base: {
    interior: { x0: -5, y0: -4, x1: 6, y1: 3 },
    doors: [{ dx: 7, dy: 0 }],
    buildings: [
      { kind: 'bed', dx: -5, dy: -4, rotation: 0 },
      { kind: 'bed', dx: -4, dy: -4, rotation: 0 },
      { kind: 'bed', dx: -3, dy: -4, rotation: 0 },
      { kind: 'bed', dx: -2, dy: -4, rotation: 0 },
      { kind: 'lamp', dx: 0, dy: -4, rotation: 0 },
      { kind: 'researchBench', dx: 2, dy: -4, rotation: 0 },
      { kind: 'electricStove', dx: 5, dy: -4, rotation: 0 },
      { kind: 'table', dx: -5, dy: -1, rotation: 0 },
      { kind: 'heater', dx: -4, dy: 2, rotation: 0 },
      { kind: 'combatLocker', dx: 2, dy: -1, rotation: 0 },
      { kind: 'battery', dx: 5, dy: 2, rotation: 0 },
      { kind: 'battery', dx: 6, dy: 2, rotation: 0 },
      { kind: 'solarPanel', dx: -4, dy: 5, rotation: 0 },
      { kind: 'solarPanel', dx: -1, dy: 5, rotation: 0 },
      { kind: 'alarmRadar', dx: 2, dy: 5, rotation: 0 },
    ],
    colonistTiles: [
      { dx: -2, dy: -1 },
      { dx: -1, dy: 1 },
      { dx: 1, dy: 1 },
      { dx: 0, dy: -2 },
    ],
  },
  defense: {
    sandbags: [
      { dx: -4, dy: -5 },
      { dx: -4, dy: -4 },
      { dx: -4, dy: -3 },
      { dx: -4, dy: 3 },
      { dx: -4, dy: 4 },
      { dx: -4, dy: 5 },
    ],
    barricades: [
      { dx: -4, dy: -2 },
      { dx: -4, dy: 2 },
    ],
    firingPlatforms: [
      { dx: -5, dy: -2 },
      { dx: -5, dy: 2 },
    ],
    formationSlots: [
      { dx: -5, dy: -2 },
      { dx: -5, dy: 2 },
      { dx: -5, dy: -4 },
      { dx: -5, dy: 4 },
    ],
  },
};
