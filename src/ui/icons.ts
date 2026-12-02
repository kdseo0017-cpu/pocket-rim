import type { IconDef, IconId } from './types';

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
};
