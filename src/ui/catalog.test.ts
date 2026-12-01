import { describe, expect, it } from 'vitest';
import { VIEW_CONFIG, ZOOM_PRESET_IDS } from '../data/viewConfig';
import { BODY_PART_IDS } from '../sim/health/types';
import { RESOURCE_IDS } from '../sim/map/types';
import { SAVE_ERROR_KEYS } from '../save/types';
import { ICONS } from './icons';
import { KO } from './i18n/ko';
import { APP_TEXT_KEYS, DEBUG_TEXT_KEYS, SAVE_TEXT_KEYS } from './i18n/types';
import type { LabelTip } from './i18n/types';
import { HUD_BUTTON_IDS, MODE_IDS, SHEET_IDS, TOOL_IDS } from './types';
import type { IconId } from './types';

/** Every key the runtime can look up (unions spelled out so a missing entry fails here, not on screen). */
const COMMAND_REJECT_REASONS = [
  'unknownColonist',
  'colonistUnavailable',
  'outOfBounds',
  'impassable',
  'unreachable',
  'invalidSpeed',
  'invalidTicks',
] as const;
const PLACEMENT_REJECT_REASONS = ['outOfBounds', 'naturalObject', 'layerOccupied', 'blueprintExists'] as const;
const DESIGNATION_REJECT_REASONS = ['outOfBounds', 'invalidTarget', 'alreadyDesignated'] as const;
const EVENT_KINDS = [
  'commandRejected',
  'blueprintPlaced',
  'blueprintRejected',
  'blueprintCancelled',
  'designationRejected',
  'harvestCompleted',
  'structureCompleted',
  'itemsStored',
  'colonistIncapacitated',
  'colonistDied',
] as const;
const ICON_IDS: readonly IconId[] = [
  ...TOOL_IDS,
  ...RESOURCE_IDS,
  'modeSelect',
  'modeBuild',
  'modeDesignate',
  'speed',
  'pause',
  'play',
  'undo',
  'confirm',
  'clear',
  'zoomTactical',
  'zoomDefault',
  'zoomStrategic',
  'debug',
  'save',
  'day',
  'clock',
  'room',
  'close',
  'rotate',
];

const MAX = VIEW_CONFIG.hud.menuLabelMaxChars;
const nonEmpty = (s: unknown): boolean => typeof s === 'string' && s.trim().length > 0;
/** Grapheme-ish length (Hangul syllables are single code points). */
const chars = (s: string): number => [...s].length;

function expectLabelTips(group: Readonly<Record<string, LabelTip>>, keys: readonly string[]): void {
  expect(Object.keys(group).sort()).toEqual([...keys].sort());
  for (const key of keys) {
    const entry = group[key] as LabelTip;
    expect(nonEmpty(entry.label), `${key}.label`).toBe(true);
    expect(nonEmpty(entry.tip), `${key}.tip`).toBe(true);
    expect(chars(entry.label), `${key}.label "${entry.label}" <= ${MAX} chars`).toBeLessThanOrEqual(MAX);
  }
}

function expectStrings(group: Readonly<Record<string, string>>, keys: readonly string[]): void {
  expect(Object.keys(group).sort()).toEqual([...keys].sort());
  for (const key of keys) expect(nonEmpty(group[key]), key).toBe(true);
}

describe('ARCH-17 ko.ts catalog: complete, labels <= 4 characters', () => {
  it('label + tip groups', () => {
    expectLabelTips(KO.tools, TOOL_IDS);
    expectLabelTips(KO.modes, MODE_IDS);
    expectLabelTips(KO.hudButtons, HUD_BUTTON_IDS);
    expectLabelTips(KO.zoomPresets, ZOOM_PRESET_IDS);
    expectLabelTips(KO.resources, RESOURCE_IDS);
    expectLabelTips(KO.status, ['day', 'clock', 'rooms']);
    expectLabelTips(KO.sheets, SHEET_IDS);
  });

  it('string groups cover every key the simulation / save layer can return', () => {
    expectStrings(KO.bodyParts, BODY_PART_IDS);
    expectStrings(KO.debug, DEBUG_TEXT_KEYS);
    expectStrings(KO.save, SAVE_TEXT_KEYS);
    expectStrings(KO.saveErrors, SAVE_ERROR_KEYS);
    expectStrings(KO.commandRejected, COMMAND_REJECT_REASONS);
    expectStrings(KO.placementRejected, PLACEMENT_REJECT_REASONS);
    expectStrings(KO.designationRejected, DESIGNATION_REJECT_REASONS);
    expectStrings(KO.events, EVENT_KINDS);
    expectStrings(KO.app, APP_TEXT_KEYS);
  });

  it('tips and messages are one short line (no line breaks)', () => {
    const walk = (value: unknown, path: string): void => {
      if (typeof value === 'string') {
        expect(value.includes('\n'), path).toBe(false);
        expect(chars(value), `${path} too long`).toBeLessThanOrEqual(60);
      } else if (value !== null && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) walk(v, `${path}.${k}`);
      }
    };
    walk(KO, 'KO');
  });

  it('OQ-111: no firefighting text in the MVP UI catalog', () => {
    expect(JSON.stringify(KO).toLowerCase()).not.toContain('firefighting');
  });
});

describe('ARCH-17 icons.ts catalog: complete, pure SVG path data, no text', () => {
  it('has exactly the IconId set', () => {
    expect(Object.keys(ICONS).sort()).toEqual([...new Set(ICON_IDS)].sort());
  });

  it('every icon is 1+ valid path commands for a 24x24 viewBox (no letters except path commands)', () => {
    const pathData = /^[Mm][MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]*$/;
    for (const [id, def] of Object.entries(ICONS)) {
      expect(def.paths.length, id).toBeGreaterThan(0);
      expect(typeof def.filled, id).toBe('boolean');
      for (const d of def.paths) {
        expect(pathData.test(d), `${id}: "${d}"`).toBe(true);
        const numbers = (d.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
        for (const n of numbers) {
          expect(n, `${id} coordinate`).toBeGreaterThanOrEqual(-24);
          expect(n, `${id} coordinate`).toBeLessThanOrEqual(24);
        }
      }
    }
  });
});
