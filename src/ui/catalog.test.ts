import { describe, expect, it } from 'vitest';
import { VIEW_CONFIG, ZOOM_PRESET_IDS } from '../data/viewConfig';
import { BODY_PART_IDS } from '../sim/health/types';
import { MAP_OBJECT_IDS, RESOURCE_IDS } from '../sim/map/types';
import { SAVE_ERROR_KEYS } from '../save/types';
import { ICONS } from './icons';
import { KO } from './i18n/ko';
import {
  APP_TEXT_KEYS,
  COLONIST_SHEET_TEXT_KEYS,
  DEBUG_TEXT_KEYS,
  OBJECT_SHEET_TEXT_KEYS,
  SAVE_TEXT_KEYS,
  TEMPLATE_KEYS,
} from './i18n/types';
import type { LabelTip } from './i18n/types';
import {
  HUB_TAB_IDS,
  HUD_BUTTON_IDS,
  MODE_IDS,
  SPEED_ICON_IDS,
  STATUS_ITEM_IDS,
  SYSTEM_PAGE_IDS,
  TOOL_IDS,
} from './types';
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
  'invalidZoneSettings',
  'unknownZone',
  'unknownBuilding',
  'notApplicable',
  'notBroken',
  'invalidTemperature',
  'invalidWeather',
] as const;
const PLACEMENT_REJECT_REASONS = ['outOfBounds', 'naturalObject', 'layerOccupied', 'blueprintExists'] as const;
const DESIGNATION_REJECT_REASONS = ['outOfBounds', 'invalidTarget', 'alreadyDesignated'] as const;
const EVENT_KINDS = [
  'commandRejected',
  'blueprintPlaced',
  'blueprintRejected',
  'buildingRejected',
  'blueprintCancelled',
  'zoneTileRejected',
  'designationRejected',
  'harvestCompleted',
  'structureCompleted',
  'itemsStored',
  'colonistIncapacitated',
  'colonistDied',
  'buildingCompleted',
  'roomFormed',
  'zoneCreated',
  'buildingRepaired',
  'shelterBatteryLow',
  'shelterBatteryDepleted',
  'powerShed',
  'powerRestored',
  'generatorOutOfFuel',
  'generatorOverheatWarning',
  'generatorOverheated',
  'batteryLow',
  'batteryShorted',
  'weatherChanged',
  'temperatureIllness',
] as const;
const ICON_IDS: readonly IconId[] = [
  ...TOOL_IDS,
  ...RESOURCE_IDS,
  ...SPEED_ICON_IDS,
  'modeBuild',
  'modeDesignate',
  'baseReturn',
  'pause',
  'play',
  'undo',
  'confirm',
  'clear',
  'lens',
  'hub',
  'zoomTactical',
  'zoomBase',
  'zoomStrategic',
  'colonist',
  'system',
  'save',
  'debug',
  'day',
  'close',
  'expand',
  'collapse',
  'rotate',
];
const LIFE_STATES = ['active', 'incapacitated', 'dead'] as const;
const ACTIVITIES = ['idle', 'moving', 'working', 'hauling'] as const;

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
    expectLabelTips(KO.status, STATUS_ITEM_IDS);
    expectLabelTips({ roster: KO.roster }, ['roster']);
    expectLabelTips(KO.hub.tabs, HUB_TAB_IDS);
    expectLabelTips(KO.hub.systemPages, SYSTEM_PAGE_IDS);
    expectLabelTips(KO.objects, MAP_OBJECT_IDS);
  });

  it('UX-13 hub labels (ARCH-15 menu tiles / tabs): 시스템 · 저장 · 개발자', () => {
    expect(KO.hub.tabs.system.label).toBe('시스템');
    expect(KO.hub.systemPages.save.label).toBe('저장');
    expect(KO.hub.systemPages.developer.label).toBe('개발자');
  });

  it('UX-07 / UX-04 icon-button names: 건설 · 명령 · 렌즈 · 관리; zoom presets 전술 · 기지 · 전략', () => {
    expect(KO.hudButtons.modeBuild.label).toBe('건설');
    expect(KO.hudButtons.modeDesignate.label).toBe('명령');
    expect(KO.hudButtons.lens.label).toBe('렌즈');
    expect(KO.zoomPresets.tactical.label).toBe('전술');
    expect(KO.zoomPresets.base.label).toBe('기지');
    expect(KO.zoomPresets.strategic.label).toBe('전략');
  });

  it('templates keep their placeholders', () => {
    expect(KO.templates.speedTip).toContain('{current}');
    expect(KO.templates.speedTip).toContain('{next}');
    expect(KO.templates.colonistName).toContain('{n}');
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
    expectStrings(KO.objectSheet, OBJECT_SHEET_TEXT_KEYS);
    expectStrings(KO.colonistSheet, COLONIST_SHEET_TEXT_KEYS);
    expectStrings(KO.lifeStates, LIFE_STATES);
    expectStrings(KO.activities, ACTIVITIES);
    expectStrings(KO.templates, TEMPLATE_KEYS);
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
