import type { ChipCauseKey } from '../data/viewConfig';
import type { SkillTalent } from '../sim/ai/types';
import type { IconDef, IconId, StartLockState } from './types';

/**
 * SVG icon catalog (ARCH-17). Each icon is path data for a 24x24 viewBox.
 * Stroke icons (filled: false) render with stroke="currentColor" (width 2, round caps);
 * filled icons render with fill="currentColor".
 */
export const ICONS: Readonly<Record<IconId, IconDef>> = {
  wall: {
    paths: ['M4 5H20V19H4Z M4 9.5H20 M4 14.5H20 M10 5V9.5 M14 9.5V14.5 M10 14.5V19'],
    filled: false,
  },
  door: {
    paths: [
      'M6 21V3H18V21',
      'M10 21V12H14V21',
      'M16.8 12a0.8 0.8 0 1 0-1.6 0a0.8 0.8 0 1 0 1.6 0Z',
    ],
    filled: false,
  },
  floor: {
    paths: ['M5 5H19V19H5Z M5 12H19 M12 5V19'],
    filled: false,
  },
  roof: {
    paths: ['M2 13L12 4L22 13Z M17 10V6H20V12'],
    filled: false,
  },
  mine: {
    paths: ['M6 18L16 8', 'M8 6C11 4 16 5 19 9'],
    filled: false,
  },
  chop: {
    paths: ['M7 21L14 10', 'M14 10C16 6 19 4 22 5C21 8 19 11 15 12Z'],
    filled: false,
  },
  deconstruct: {
    paths: ['M18 3A6 6 0 0 0 9 12L3 18L6 21L12 15A6 6 0 0 0 18 3Z', 'M15 3L12 6 M18 6L15 9'],
    filled: false,
  },
  demolish: {
    paths: ['M6 3H14V7H6Z M11 7L19 20', 'M19 4L17 7L19 9L17 12'],
    filled: false,
  },
  cancel: {
    paths: ['M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16Z', 'M6.5 6.5L17.5 17.5'],
    filled: false,
  },
  wood: {
    paths: ['M3 9H17V15H3Z M17 9C20 9 21 10.5 21 12C21 13.5 20 15 17 15', 'M8 12a2.5 3 0 1 0-5 0a2.5 3 0 1 0 5 0Z'],
    filled: false,
  },
  stone: {
    paths: ['M7 5L17 6L20 14L14 20L6 18L4 10Z'],
    filled: false,
  },
  steel: {
    paths: ['M6 14L8 9H16L18 14Z M8 18L10 14H14L16 18Z'],
    filled: false,
  },
  parts: {
    paths: [
      'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8Z',
      'M10 2H14V6H10Z M10 18H14V22H10Z M2 10H6V14H2Z M18 10H22V14H18Z',
      'M13.5 12a1.5 1.5 0 1 0-3 0a1.5 1.5 0 1 0 3 0Z',
    ],
    filled: false,
  },
  speed1: {
    paths: ['M8 7L10.5 5L10.5 17 M8 17H13', 'M15.5 14.5L20.5 19.5 M20.5 14.5L15.5 19.5'],
    filled: false,
  },
  speed3: {
    paths: [
      'M5.5 6H11L12 7.5V9L10.5 10.5H7.5 M7.5 10.5H10.5L12 12V15.5L11 17H5.5',
      'M15.5 14.5L20.5 19.5 M20.5 14.5L15.5 19.5',
    ],
    filled: false,
  },
  speed6: {
    paths: [
      'M10.5 5.5C8 5.5 5.5 8.5 5.5 12.5C5.5 16.5 8 18 10.5 17C12.5 16.2 12.5 13 10 13L6.5 13',
      'M15.5 14.5L20.5 19.5 M20.5 14.5L15.5 19.5',
    ],
    filled: false,
  },
  speed12: {
    paths: [
      'M4 7L5.5 5.5L5.5 17 M3.5 17H7.5 M8.5 6H12L12.8 6.8V9L9.3 14V17H13.3',
      'M15.5 14.5L20.5 19.5 M20.5 14.5L15.5 19.5',
    ],
    filled: false,
  },
  modeBuild: {
    paths: ['M4 4L10 5L11 11L5 10Z M5 15L13 7 M13 7L20 14'],
    filled: false,
  },
  modeDesignate: {
    paths: ['M6 21V4 M6 4H18L15 8L18 12H6'],
    filled: false,
  },
  baseReturn: {
    paths: [
      'M3 12L12 4L21 12 M6 10V20H18V10',
      'M15 14.5H10.5A2 2 0 0 0 10.5 18.5H13 M11.8 17L10.3 18.5L11.8 20',
    ],
    filled: false,
  },
  pause: {
    paths: ['M8 5V19 M16 5V19'],
    filled: false,
  },
  play: {
    paths: ['M8 5L19 12L8 19Z'],
    filled: true,
  },
  undo: {
    paths: ['M9 5L4 10L9 15 M4 10H14A6 6 0 0 1 14 22H11'],
    filled: false,
  },
  confirm: {
    paths: ['M4 12L10 18L20 6'],
    filled: false,
  },
  clear: {
    paths: ['M6 6L18 18 M18 6L6 18'],
    filled: false,
  },
  lens: {
    paths: ['M12 3L21 8.5L12 14L3 8.5Z', 'M6 12L12 15.5L18 12 M6 15.5L12 19L18 15.5'],
    filled: false,
  },
  hub: {
    paths: ['M4 6H20 M4 12H20 M4 18H20'],
    filled: false,
  },
  zoomTactical: {
    paths: ['M10 4a6 6 0 1 0 0 12a6 6 0 1 0 0-12Z', 'M14.5 14.5L20 20', 'M10 7.5V12.5 M7.5 10H12.5'],
    filled: false,
  },
  zoomBase: {
    paths: [
      'M10 4a6 6 0 1 0 0 12a6 6 0 1 0 0-12Z',
      'M14.5 14.5L20 20',
      'M6.5 11L10 8L13.5 11 M7.5 10.3V13.5H12.5V10.3',
    ],
    filled: false,
  },
  zoomStrategic: {
    paths: ['M10 4a6 6 0 1 0 0 12a6 6 0 1 0 0-12Z', 'M14.5 14.5L20 20', 'M7.5 10H12.5'],
    filled: false,
  },
  colonist: {
    paths: ['M12 4a3 3 0 1 0 0 6a3 3 0 1 0 0-6Z', 'M5 20C5 15.5 8 14 12 14C16 14 19 15.5 19 20'],
    filled: false,
  },
  system: {
    paths: [
      'M12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12Z',
      'M12 1V4 M12 20V23 M1 12H4 M20 12H23 M4.2 4.2L6.3 6.3 M17.7 17.7L19.8 19.8 M19.8 4.2L17.7 6.3 M6.3 17.7L4.2 19.8',
      'M12 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4Z',
    ],
    filled: false,
  },
  save: {
    paths: ['M5 5H15L19 9V19H5Z M8 5V10H14V5 M8 19V14H16V19'],
    filled: false,
  },
  debug: {
    paths: [
      'M12 8a4 6 0 1 0 0 12a4 6 0 1 0 0-12Z',
      'M12 8V20 M12 8V4 M9 4H15',
      'M4 12H8 M16 12H20 M6 6L9 9 M18 6L15 9',
    ],
    filled: false,
  },
  day: {
    paths: [
      'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8Z',
      'M12 2V5 M12 19V22 M2 12H5 M19 12H22',
      'M4.5 4.5L6.5 6.5 M17.5 17.5L19.5 19.5 M19.5 4.5L17.5 6.5 M6.5 17.5L4.5 19.5',
    ],
    filled: false,
  },
  close: {
    paths: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z', 'M9 9L15 15 M15 9L9 15'],
    filled: false,
  },
  expand: {
    paths: ['M5 15L12 8L19 15'],
    filled: false,
  },
  collapse: {
    paths: ['M5 9L12 16L19 9'],
    filled: false,
  },
  rotate: {
    paths: ['M9 3H15V21H9Z', 'M3 12A9 9 0 0 1 7 4 M7 4H4V7', 'M21 12A9 9 0 0 1 17 20 M17 20H20V17'],
    filled: false,
  },
  // CoC build UI (director 2026-12-13): curved-arrow rotate (CoC [Rotate]), straight-line pick, remove (trash).
  rotateCw: {
    paths: ['M21.35 5.2V10.3H16.25', 'M19.22 14.55A7.65 7.65 0 1 1 17.41 6.59L21.35 10.3'],
    filled: false,
  },
  lineSelect: {
    paths: ['M3 9.5H8V14.5H3Z M9.5 9.5H14.5V14.5H9.5Z M16 9.5H21V14.5H16Z', 'M3 18.5H21 M3 17V20 M21 17V20'],
    filled: false,
  },
  lineRemove: {
    paths: ['M4 7H20', 'M9 7V4H15V7', 'M6 7L7 20H17L18 7', 'M10 11V16 M14 11V16'],
    filled: false,
  },
  // PR-S S2 [방어 ▸]: rampart (crenellated, 2 rows), gate (arched leaf), upgrade (wall + up arrow), category (tower);
  // [바깥 방향] faces: auto = arrows out of a ring, N / E / S / W = a wall bar with the outward arrow.
  rampart: {
    paths: ['M3 21V8H6V5H9V8H12V5H15V8H18V5H21V8V21Z', 'M3 14H21'],
    filled: false,
  },
  gate: {
    paths: ['M3 21V4H21V21', 'M7 21V12A5 5 0 0 1 17 12V21', 'M12 7V21'],
    filled: false,
  },
  fortUpgrade: {
    paths: ['M3 21V14H21V21Z', 'M12 3V11', 'M8 7L12 3L16 7'],
    filled: false,
  },
  fortTools: {
    paths: ['M5 21V8H8V5H11V8H13V5H16V8H19V21Z', 'M10 21V16A2 2 0 0 1 14 16V21'],
    filled: false,
  },
  outwardAuto: {
    paths: [
      'M8 8H16V16H8Z',
      'M12 6V2 M10 4L12 2L14 4',
      'M12 18V22 M10 20L12 22L14 20',
      'M6 12H2 M4 10L2 12L4 14',
      'M18 12H22 M20 10L22 12L20 14',
    ],
    filled: false,
  },
  outwardNorth: {
    paths: ['M4 17H20V21H4Z', 'M12 14V3', 'M7 8L12 3L17 8'],
    filled: false,
  },
  outwardEast: {
    paths: ['M3 4H7V20H3Z', 'M10 12H21', 'M16 7L21 12L16 17'],
    filled: false,
  },
  outwardSouth: {
    paths: ['M4 3H20V7H4Z', 'M12 10V21', 'M7 16L12 21L17 16'],
    filled: false,
  },
  outwardWest: {
    paths: ['M17 4H21V20H17Z', 'M14 12H3', 'M8 7L3 12L8 17'],
    filled: false,
  },
  wire: {
    paths: ['M3 8H8V16H3Z', 'M16 8H21V16H16Z', 'M8 12H16', 'M11 9L9.5 12.5H11L10 15L12.5 11.5H11Z'],
    filled: false,
  },
  powerPanel: {
    paths: ['M4 4H20V20H4Z', 'M13 6L8 13H12L11 18L16 11H12Z'],
    filled: false,
  },
  woodGenerator: {
    paths: ['M4 5H17V20H4Z', 'M9 15C7 13 8 10 10 8C10 11 12 11 12 14C12 16 10 17 9 15Z', 'M17 9H21V16H17'],
    filled: false,
  },
  solarPanel: {
    paths: ['M2 7H20L17 15H5Z', 'M6 11H18 M9 7V15 M14 7V15', 'M12 2V4 M19 3L18 5 M5 3L6 5'],
    filled: false,
  },
  battery: {
    paths: ['M4 8H18V18H4Z', 'M18 11H21V15H18', 'M7 11V15 M10 11V15 M13 11V15'],
    filled: false,
  },
  hvac: {
    paths: [
      'M4 18H20',
      'M6 14C8 11 10 11 12 14C14 17 16 17 18 14',
      'M6 9C8 6 10 6 12 9C14 12 16 12 18 9',
    ],
    filled: false,
  },
  electricStove: {
    paths: [
      'M3 18H21',
      'M5 18V11C5 9 6.5 8 8 8C9.5 8 11 9 11 11V18',
      'M13 18V11C13 9 14.5 8 16 8C17.5 8 19 9 19 11V18',
      'M8 4C9 5 9 6 8 7 M16 4C17 5 17 6 16 7',
    ],
    filled: false,
  },
  researchBench: {
    paths: ['M3 16H21', 'M6 16V20 M18 16V20', 'M10 4H14 M12 4V9L8 16H16L12 9', 'M9 13H15'],
    filled: false,
  },
  medicalBed: {
    paths: ['M3 20V8', 'M3 12H21V20', 'M6 12V9H11V12', 'M3 20H21'],
    filled: false,
  },
  bed: {
    paths: ['M3 20V8', 'M3 12H21V20', 'M6 12V9H11V12', 'M3 20H21'],
    filled: false,
  },
  // PR-W3-1 compile-stub icon (two-door locker); final icon with the D-02 art pass (PR-W3-3).
  combatLocker: {
    paths: ['M5 3H19V21H5Z', 'M12 3V21', 'M9.5 11V13 M14.5 11V13'],
    filled: false,
  },
  // PR-W3-2A compile-stub icons (radar dish / folded cloth); final icons with the visual pass.
  alarmRadar: {
    paths: ['M5 19L12 12', 'M4 12a8 8 0 0 0 8 8', 'M12 4a8 8 0 0 1 8 8', 'M9 21H15'],
    filled: false,
  },
  // 개편 R7 MAP-127 compile-stub icon: a mast with two signal arcs.
  oldWorldRelay: {
    paths: ['M12 21V9', 'M8 21H16', 'M8 7a5 5 0 0 1 8 0', 'M5 4a9 9 0 0 1 14 0'],
    filled: false,
  },
  textile: {
    paths: ['M4 7H20V17H4Z', 'M4 12H20'],
    filled: false,
  },
  lensPower: {
    paths: ['M12 3L20 7V17L12 21L4 17V7Z', 'M13 7L9 13H12L11 17L15 11H12Z'],
    filled: false,
  },
  lensTemp: {
    paths: [
      'M12 3L20 7V17L12 21L4 17V7Z',
      'M12 7a2 3 0 0 0-2 3V13a2 2 0 1 0 4 0V10a2 3 0 0 0-2-3Z',
      'M12 10V14',
    ],
    filled: false,
  },
  facility: {
    paths: ['M4 4H11V11H4Z', 'M13 4H20V11H13Z', 'M4 13H11V20H4Z', 'M13 13H20V20H13Z'],
    filled: false,
  },
  bolt: {
    paths: ['M13 2L4 14H11L10 22L20 9H13Z'],
    filled: false,
  },
  thermometer: {
    paths: ['M12 3a2 2 0 0 0-2 2V14a4 4 0 1 0 4 0V5a2 2 0 0 0-2-2Z', 'M12 9V16'],
    filled: false,
  },
  trendRising: {
    paths: ['M3 17L9 11L13 15L21 7', 'M16 7H21V12'],
    filled: false,
  },
  trendSteady: {
    paths: ['M3 12H21', 'M15 8L19 12L15 16'],
    filled: false,
  },
  trendFalling: {
    paths: ['M3 7L9 13L13 9L21 17', 'M16 17H21V12'],
    filled: false,
  },
  overdrive: {
    paths: ['M12 2L5 13H10L9 20L16 9H11Z', 'M2 8H4 M2 12H3', 'M20 8H22 M21 12H22'],
    filled: false,
  },
  autoRefuel: {
    paths: ['M5 7H15V20H5Z', 'M15 10H19V17H15', 'M17 3V6 M14.5 4.5L17 3L19.5 4.5'],
    filled: false,
  },
  powerToggle: {
    paths: ['M12 3V11', 'M6 6A8 8 0 1 0 18 6'],
    filled: false,
  },
  repair: {
    paths: ['M14 4a5 5 0 0 0-6 7L4 15L6 20L10 18L18 10a5 5 0 0 0-4-6Z', 'M14 6L18 10'],
    filled: false,
  },
  targetUp: {
    paths: ['M4 9V4H9 M15 4H20V9 M20 15V20H15 M9 20H4V15', 'M12 16V8 M9 11L12 8L15 11'],
    filled: false,
  },
  targetDown: {
    paths: ['M4 9V4H9 M15 4H20V9 M20 15V20H15 M9 20H4V15', 'M12 8V16 M9 13L12 16L15 13'],
    filled: false,
  },
  room: {
    paths: ['M3 21V3H21V21', 'M3 21H21', 'M8 21V13H16V21'],
    filled: false,
  },
  weatherRain: {
    paths: ['M6 14A4 4 0 0 1 7 6A5 5 0 0 1 17 7A4 4 0 0 1 18 14', 'M8 17L7 20 M12 17L11 20 M16 17L15 20'],
    filled: false,
  },
  weatherHeatwave: {
    paths: [
      'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6Z',
      'M4 5C7 2 10 2 12 5C14 8 17 8 20 5',
      'M4 19C7 16 10 16 12 19C14 22 17 22 20 19',
    ],
    filled: false,
  },
  weatherColdSnap: {
    paths: ['M12 2V22', 'M4 7L20 17', 'M20 7L4 17', 'M9 4L12 7L15 4', 'M9 20L12 17L15 20'],
    filled: false,
  },
  // W2-2 (P1a-01 / 03 / 06) phase-1 icon drafts; phase 2 may refine the artwork.
  forage: {
    paths: [
      'M12 3V7',
      'M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0Z',
      'M5 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0Z',
      'M13 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0Z',
    ],
    filled: false,
  },
  // R3 MAP-110: reuses the forage icon (no new art — message AF decision 4)
  riceField: {
    paths: [
      'M12 3V7',
      'M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0Z',
      'M5 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0Z',
      'M13 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0Z',
    ],
    filled: false,
  },
  // R3: reuses the food icon
  sweetPotatoField: {
    paths: ['M3 11H21', 'M4 11a8 8 0 0 0 16 0', 'M9 4C9 6 11 6 11 8', 'M14 4C14 6 16 6 16 8'],
    filled: false,
  },
  // R3: reuses the stockpile icon
  storageRack: {
    paths: ['M4 4H20V20H4Z', 'M4 12H20', 'M12 4V20'],
    filled: false,
  },
  // R3: reuses the thermometer icon
  freezerRack: {
    paths: ['M12 3a2 2 0 0 0-2 2V14a4 4 0 1 0 4 0V5a2 2 0 0 0-2-2Z', 'M12 9V16'],
    filled: false,
  },
  // R3: reuses the forage icon
  mushroomRack: {
    paths: [
      'M12 3V7',
      'M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0Z',
      'M5 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0Z',
      'M13 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0Z',
    ],
    filled: false,
  },
  stockpile: {
    paths: ['M4 4H20V20H4Z', 'M4 12H20', 'M12 4V20'],
    filled: false,
  },
  food: {
    paths: ['M3 11H21', 'M4 11a8 8 0 0 0 16 0', 'M9 4C9 6 11 6 11 8', 'M14 4C14 6 16 6 16 8'],
    filled: false,
  },
  hunger: {
    paths: ['M7 3V21', 'M4 3V8a3 3 0 0 0 6 0V3', 'M17 3C15 5 14 8 14 11H17V21'],
    filled: false,
  },
  rest: {
    paths: ['M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z'],
    filled: false,
  },
  lock: {
    paths: ['M7 11V8a5 5 0 0 1 10 0v3', 'M6 11H18V21H6Z', 'M12 15v3'],
    filled: false,
  },
  mood: {
    paths: ['M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0Z', 'M8 15C10 17 14 17 16 15', 'M9 9.5V10', 'M15 9.5V10'],
    filled: false,
  },
  injury: {
    paths: ['M9 3H15V9H21V15H15V21H9V15H3V9H9Z'],
    filled: false,
  },
  death: {
    paths: ['M6 21V10a6 6 0 0 1 12 0V21Z', 'M4 21H20', 'M12 8V15', 'M9.5 10.5H14.5'],
    filled: false,
  },
  jump: {
    paths: ['M19 12a7 7 0 1 1-14 0a7 7 0 1 1 14 0Z', 'M12 2V7', 'M12 17V22', 'M2 12H7', 'M17 12H22', 'M13 12a1 1 0 1 1-2 0a1 1 0 1 1 2 0Z'],
    filled: false,
  },
  reroll: {
    paths: ['M5 12A7 7 0 0 1 18.06 8.5', 'M18.06 4.5V8.5H14', 'M19 12A7 7 0 0 1 5.94 15.5', 'M5.94 19.5V15.5H10'],
    filled: false,
  },
  unlock: {
    paths: ['M7 11V8a5 5 0 0 1 9.9-1', 'M6 11H18V21H6Z', 'M12 15v3'],
    filled: false,
  },
  bedrock: {
    paths: ['M2 20L5 10L10 5L15 6L20 11L22 20Z', 'M5 15L10 13L15 14L20 13', 'M8 18L13 17L18 18'],
    filled: false,
  },
  // PR-W3-3A combat HUD.
  raid: {
    paths: ['M6 18V12a6 6 0 0 1 12 0V18Z', 'M4 21H20', 'M12 2V4', 'M4.2 5.2L5.6 6.6', 'M19.8 5.2L18.4 6.6'],
    filled: false,
  },
  enemy: {
    paths: ['M4 13a8 7 0 0 1 16 0V15H4Z', 'M7 15V19H17V15', 'M8.5 11.5H10.5', 'M13.5 11.5H15.5'],
    filled: false,
  },
  commander: {
    paths: ['M12 3L14.6 8.6L20.5 9.3L16.1 13.3L17.3 19.2L12 16.2L6.7 19.2L7.9 13.3L3.5 9.3L9.4 8.6Z'],
    filled: false,
  },
  commanderDown: {
    paths: ['M12 3L14.6 8.6L20.5 9.3L16.1 13.3L17.3 19.2L12 16.2L6.7 19.2L7.9 13.3L3.5 9.3L9.4 8.6Z', 'M4 20L20 4'],
    filled: false,
  },
  support: {
    paths: ['M13 3L7 13H12L11 21L17 11H12Z', 'M4.5 7.5a9 9 0 0 0 0 9', 'M19.5 7.5a9 9 0 0 1 0 9'],
    filled: false,
  },
  weakPulse: {
    paths: ['M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0Z', 'M11 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0Z'],
    filled: false,
  },
  strongPulse: {
    paths: ['M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0Z', 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0Z', 'M11 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0Z'],
    filled: false,
  },
  ammo: {
    paths: ['M9 21V10C9 6.5 10.3 4 12 2.5C13.7 4 15 6.5 15 10V21Z', 'M9 17H15'],
    filled: false,
  },
  draft: {
    paths: ['M6 9L12 5L18 9', 'M6 14L12 10L18 14', 'M6 19L12 15L18 19'],
    filled: false,
  },
  settings: {
    paths: [
      'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6Z',
      'M12 3V5.5 M12 18.5V21 M3 12H5.5 M18.5 12H21 M5.6 5.6L7.4 7.4 M16.6 16.6L18.4 18.4 M5.6 18.4L7.4 16.6 M16.6 7.4L18.4 5.6',
    ],
    filled: false,
  },
  soundOn: {
    paths: ['M4 9.5H8L13 5.5V18.5L8 14.5H4Z', 'M16 9a4 4 0 0 1 0 6 M18.5 6.5a7.5 7.5 0 0 1 0 11'],
    filled: false,
  },
  soundOff: {
    paths: ['M4 9.5H8L13 5.5V18.5L8 14.5H4Z', 'M16.5 9.5L21 14 M21 9.5L16.5 14'],
    filled: false,
  },
  // Combat screen HUD v4 (UX-12 v4, director 2026-12-13).
  cover: {
    paths: ['M12 2.5L19.5 5.5V11C19.5 15.8 16.4 19.4 12 21.5C7.6 19.4 4.5 15.8 4.5 11V5.5Z'],
    filled: true,
  },
  wrench: {
    paths: ['M16.5 3a4.5 4.5 0 0 0-4.2 6.1L4 17.4a1.8 1.8 0 0 0 2.6 2.6L14.9 11.7A4.5 4.5 0 0 0 21 7.5L18.2 10.3L15.4 9.6L14.7 6.8Z'],
    filled: false,
  },
  smoke: {
    paths: ['M7 18a4 4 0 0 1-0.6-8A5 5 0 0 1 16 8.6A4.2 4.2 0 0 1 17 18Z', 'M8 21.5H16'],
    filled: false,
  },
  bleed: {
    paths: ['M12 2.5C12 2.5 5.5 10 5.5 14.5a6.5 6.5 0 0 0 13 0C18.5 10 12 2.5 12 2.5Z'],
    filled: true,
  },
  morale: {
    paths: ['M6 21.5V2.5', 'M6 4H18L15.2 8.5L18 13H6'],
    filled: false,
  },
  emPulse: {
    paths: [
      'M6.6 6.6A7.6 7.6 0 0 0 6.6 17.4',
      'M17.4 6.6A7.6 7.6 0 0 1 17.4 17.4',
      'M3.6 3.6A11.8 11.8 0 0 0 3.6 20.4',
      'M20.4 3.6A11.8 11.8 0 0 1 20.4 20.4',
      'M13.2 6.5L9.8 12.4H14.2L10.8 17.5',
    ],
    filled: false,
  },
  barrierPulse: {
    paths: ['M3 21H21', 'M5 21V15H19V21', 'M9.5 15V21 M14.5 15V21', 'M12 3.5V11', 'M5.5 6L8.5 11.5 M18.5 6L15.5 11.5', 'M2.5 10.5L6 12.5 M21.5 10.5L18 12.5'],
    filled: false,
  },
  reinforce: {
    paths: ['M3 21H21', 'M5 21V15H19V21', 'M9.5 15V21 M14.5 15V21', 'M3 11.5L6 9.5L9 11.5L12 9.5L15 11.5L18 9.5L21 11.5', 'M3 6.5L6 4.5L9 6.5L12 4.5L15 6.5L18 4.5L21 6.5'],
    filled: false,
  },
  mopUp: {
    paths: ['M20.5 3.5L11.5 12.5', 'M11.5 12.5L6 14.5L3 21L9.5 18L11.5 12.5Z', 'M5.5 18.5L8 16'],
    filled: false,
  },
  bulletCase: {
    paths: ['M8.5 11H15.5V20.2H8.5Z', 'M7.8 20.2H16.2V22H7.8Z'],
    filled: true,
  },
  bulletTip: {
    paths: ['M8.5 11V9.5C8.5 6 10 3.4 12 2C14 3.4 15.5 6 15.5 9.5V11Z'],
    filled: true,
  },
  bulletBand: {
    paths: ['M8.5 9.2H15.5V11.4H8.5Z'],
    filled: true,
  },
};

/** W2-5 P1a-02 cause chip icons (UX-05: icon + count + 3 colours, no text). */
export const CAUSE_CHIP_ICONS: Readonly<Record<ChipCauseKey, IconId>> = {
  power: 'bolt',
  temp: 'thermometer',
  food: 'food',
  mood: 'mood',
  injury: 'injury',
};

/** W2-6 AI-37 start-screen card lock toggle: locked -> 'lock', unlocked -> 'unlock'. */
export const START_LOCK_ICONS: Readonly<Record<StartLockState, IconId>> = {
  locked: 'lock',
  unlocked: 'unlock',
};

/**
 * AI-30 talent glyphs shown after a skill level (hub 정착민 › 개인 and the W2-6 start screen): none = no glyph,
 * passion ★, genius ✨. A prodigy's double genius (✨✨, AI-32) is two skill rows with ✨.
 */
export const TALENT_GLYPHS: Readonly<Record<SkillTalent, string>> = {
  none: '',
  passion: '★',
  genius: '✨',
};
