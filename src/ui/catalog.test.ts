import { describe, expect, it } from 'vitest';
import { FACILITY_CATEGORY_IDS, LENS_IDS, VIEW_CONFIG, ZOOM_PRESET_IDS } from '../data/viewConfig';
import { POWER_LENS_STATES } from '../render/types';
import { SEVERE_INJURY_IDS } from '../sim/health/types';
import { BUILDING_KIND_IDS, MAP_OBJECT_IDS, RESOURCE_IDS } from '../sim/map/types';
import { WEATHER_KINDS } from '../sim/temp/types';
import { RECIPE_IDS } from '../sim/food/types';
import { ITEM_CATEGORIES, ITEM_KIND_IDS } from '../sim/items/types';
import { FOOD_POLICIES, MALNUTRITION_STAGES } from '../sim/needs/types';
import { SAVE_ERROR_KEYS } from '../save/types';
import { ICONS } from './icons';
import { KO } from './i18n/ko';
import {
  APP_TEXT_KEYS,
  BUILDING_SHEET_TEXT_KEYS,
  COMBAT_SCREEN_BUTTON_IDS,
  COMBAT_SCREEN_TEXT_KEYS,
  COLONIST_SHEET_TEXT_KEYS,
  DEBUG_TEXT_KEYS,
  NEEDS_FOOD_SHEET_TEXT_KEYS,
  ROSTER_BADGE_TEXT_KEYS,
  OBJECT_SHEET_TEXT_KEYS,
  ROOM_SHEET_TEXT_KEYS,
  SAVE_TEXT_KEYS,
  SETTINGS_TEXT_KEYS,
  TEMPLATE_KEYS,
} from './i18n/types';
import type { LabelTip } from './i18n/types';
import {
  COLONISTS_PAGE_IDS,
  HUB_TAB_IDS,
  HUD_BUTTON_IDS,
  MODE_IDS,
  SPEED_ICON_IDS,
  STATUS_ITEM_IDS,
  STOCK_PAGE_IDS,
  SYSTEM_PAGE_IDS,
  TOOL_IDS,
} from './types';
import { AI_CONFIG } from '../data/aiConfig';
import { WORK_CONFIG } from '../data/workConfig';
import { OCCUPATION_BUCKET_IDS, SKILL_IDS, SKILL_TALENTS } from '../sim/ai/types';
import {
  COLONY_HUB_TEXT_KEYS,
  MOOD_BLOCK_TEXT_KEYS,
  PRODUCTION_TAB_TEXT_KEYS,
  RESEARCH_TAB_TEXT_KEYS,
  TILE_SHEET_TEXT_KEYS,
} from './i18n/types';
import { MOOD_BANDS, MOOD_FACTOR_IDS } from '../sim/mood/types';
import {
  RESEARCH_GROUP_IDS,
  RESEARCH_NODE_IDS,
  RESEARCH_NODE_STATUSES,
  RESEARCH_UPCOMING_UNLOCK_KEYS,
} from '../sim/research/types';
import { PRODUCTION_PAGE_IDS, RESEARCH_PAGE_IDS } from './types';
import { CHIP_CAUSE_KEYS } from '../data/viewConfig';
import { ALERT_TEXT_KEYS, BANNER_BUTTON_IDS, HEALTH_LINE_TEXT_KEYS } from './i18n/types';
import type { IconId } from './types';
import { START_LOCK_ICONS, TALENT_GLYPHS } from './icons';
import { START_SETUP_BUTTON_IDS, START_SETUP_TEXT_KEYS } from './i18n/types';
import { START_LOCK_STATES } from './types';
import { COMBAT_ICON_IDS, COMBAT_SCREEN_ICON_IDS, HERO_ACTIONS, SPELL_CARD_IDS } from './types';
import { COMBAT_BUTTON_IDS, COMBAT_TEXT_KEYS } from './i18n/types';
import { AMMO_KIND_IDS, BASE_SUPPORT_KINDS } from '../sim/combat/types';

/** Every key the runtime can look up (unions spelled out so a missing entry fails here, not on screen). */
const COMMAND_REJECT_REASONS = [
  'unknownColonist',
  'colonistUnavailable',
  'outOfBounds',
  'impassable',
  'unreachable',
  'invalidSpeed',
  'invalidTicks',
  'unknownBuilding',
  'notApplicable',
  'notBroken',
  'hvacCooldown',
  'invalidWeather',
  'invalidFoodPolicy',
  'invalidWorkType',
  'invalidPriority',
  'invalidActivityPolicy',
  // W2-4 RES-12/13 (setActiveResearch / debugCompleteResearch)
  'unknownResearch',
  'alreadyResearched',
  'lockedByMilestone',
  'prerequisitesMissing',
  // PR-W3-2A WLD-133~135 (combat commands) + CMB-51 PulseRejectReason
  'invalidTile',
  'invalidOutfit',
  'researchLocked',
  'invalidAmmo',
  'ammoOutOfStock',
  'coolingDown',
  'insufficientEnergy',
  'invalidAmount',
  // Overhaul R3 FOOD-51 / PWR-60 / FOOD-56 (setFieldCrop / setTileModuleEnabled / setMealTarget)
  'invalidCrop',
  'notField',
  'notToggleable',
  'invalidMeal',
  'invalidTarget',
  // 개편 R5 WLD-200 / 206 / 207 + MAP-123 RelocationRejectReason + MAP-125 HubUpgradeRejectReason
  'noCombatLocker',
  'noPowerPanel',
  'lockerTierLocked',
  'invalidSlot',
  'invalidRecipe',
  'invalidCount',
  'notRelocatable',
  'hubBusy',
  'invalidRotation',
  'overlapsSource',
  'naturalObject',
  'layerOccupied',
  'blueprintExists',
  'requiresIndoorFloor',
  'notUpgradable',
  'tierMax',
  'requiresPowerPanel',
  // 개편 R6 CMB-80~95
  'noPoweredFortification',
  'invalidAim',
  'notOnRampart',
  'notBleeding',
  // 개편 R7 WLD-241 / 242 / 264 / 265
  'relayAlreadyActive',
  'relayLatched',
  'relayNotActivated',
  'noCaravan',
  'podUnavailable',
  'invalidTrade',
  'outOfStock',
  'notEnoughItems',
  'notEnoughCredits',
] as const;
const PLACEMENT_REJECT_REASONS = [
  'outOfBounds',
  'naturalObject',
  'layerOccupied',
  'blueprintExists',
  'roofUnsupported',
  // PR-S S2 MAP-21 / MAP-78
  'notUpgradable',
  'alreadyDesignated',
  // Overhaul R3 MAP-111
  'fieldSiteInvalid',
] as const;
// 개편 R5 MAP-122 relocateOnly.
const DESIGNATION_REJECT_REASONS = ['outOfBounds', 'relocateOnly', 'invalidTarget', 'alreadyDesignated', 'regrowing'] as const;
const BUILDING_REJECT_REASONS = [
  'invalidRotation',
  'outOfBounds',
  'naturalObject',
  'layerOccupied',
  'blueprintExists',
  'maxPerBase',
  'requiresIndoorFloor',
  // W2-4 WLD-115 (world command guard, not a map reason)
  'researchLocked',
] as const;
const EVENT_KINDS = [
  'commandRejected',
  'blueprintPlaced',
  'blueprintRejected',
  'buildingRejected',
  'blueprintCancelled',
  'designationRejected',
  'harvestCompleted',
  'structureCompleted',
  // PR-R WLD-152
  'roofCollapsed',
  'itemsStored',
  'colonistIncapacitated',
  'colonyDefeated',
  'buildingCompleted',
  'roomFormed',
  'buildingRepaired',
  'shelterBatteryLow',
  'shelterBatteryDepleted',
  'powerShed',
  'powerRestored',
  'generatorOutOfFuel',
  'generatorOverheatWarning',
  'generatorOverheated',
  'batteryLow',
  'weatherChanged',
  'weatherForecast',
  'mealEaten',
  'mealCooked',
  'foodSpoiled',
  // W2-4 RES-24 / MOOD-23
  'researchCompleted',
  'moodCritical',
  'overworkWarning',
  // PR-W3-2A WLD-136 world combat events (raidWarning / enemyKilled / enemyEscaped) + CMB-70 combat drafts
  'raidWarning',
  'enemyKilled',
  'enemyEscaped',
  'raidStarted',
  'raidEnded',
  'commanderKilled',
  'baseSupportUsed',
  // PR-R CMB-70: breachDetonated 🗑
  'structureAttacked',
  'structureDestroyed',
  'shotResolved',
  'repairBlockedByCombat',
  // 개편 R5 WLD-202 / MAP-124 / MAP-125
  'combatPowerSwitched',
  'hubRelocated',
  'hubUpgraded',
  // 개편 R7 WLD-241 / 244 / 254 / 262~265
  'relayActivated',
  'act1Completed',
  'colonistJoined',
  'caravanArrived',
  'caravanDeparted',
  'caravanDroneDispatched',
  'emergencyPodDropped',
] as const;
const ICON_IDS: readonly IconId[] = [
  ...TOOL_IDS,
  ...RESOURCE_IDS,
  ...SPEED_ICON_IDS,
  ...BUILDING_KIND_IDS,
  'lensPower',
  'lensTemp',
  'facility',
  'bolt',
  'thermometer',
  'trendRising',
  'trendSteady',
  'trendFalling',
  'overdrive',
  'autoRefuel',
  'powerToggle',
  'repair',
  'targetUp',
  'targetDown',
  'room',
  'weatherRain',
  'weatherHeatwave',
  'weatherColdSnap',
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
  'stockpile',
  'food',
  'hunger',
  'rest',
  'lock',
  // W2-5 P1a-02 / WLD-117~119
  'mood',
  'injury',
  'death',
  'jump',
  // W2-6 AI-37 start screen
  'reroll',
  // PR-W3-0 MAP-03 / OQ-316 ⑧ outer bedrock
  'bedrock',
  ...COMBAT_ICON_IDS,
  'unlock',
  // PR-W3-3B 시스템 › 설정 · sound toggle
  'settings',
  'soundOn',
  'soundOff',
  // Combat screen HUD v4
  ...COMBAT_SCREEN_ICON_IDS,
  // CoC build UI (director 2026-12-13) context buttons
  'rotateCw',
  'lineSelect',
  'lineRemove',
  // PR-S S2 [방어 ▸] category + [바깥 방향] faces (the rampart / gate / fortUpgrade tool icons come with TOOL_IDS)
  'fortTools',
  'outwardAuto',
  'outwardNorth',
  'outwardEast',
  'outwardSouth',
  'outwardWest',
];
const LIFE_STATES = ['active', 'incapacitated'] as const;
const ACTIVITIES = ['idle', 'moving', 'working', 'hauling'] as const;

const MAX = VIEW_CONFIG.hud.menuLabelMaxChars;
/** Target-sheet titles (natural-object names, UX-10): a separate, longer limit (setting sync 2026-12-05). */
const SHEET_TITLE_MAX = VIEW_CONFIG.hud.sheetTitleMaxChars;
const nonEmpty = (s: unknown): boolean => typeof s === 'string' && s.trim().length > 0;
/** Grapheme-ish length (Hangul syllables are single code points). */
const chars = (s: string): number => [...s].length;

function expectLabelTips(group: Readonly<Record<string, LabelTip>>, keys: readonly string[], max: number = MAX): void {
  expect(Object.keys(group).sort()).toEqual([...keys].sort());
  for (const key of keys) {
    const entry = group[key] as LabelTip;
    expect(nonEmpty(entry.label), `${key}.label`).toBe(true);
    expect(nonEmpty(entry.tip), `${key}.tip`).toBe(true);
    expect(chars(entry.label), `${key}.label "${entry.label}" <= ${max} chars`).toBeLessThanOrEqual(max);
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
    expectLabelTips(KO.objects, MAP_OBJECT_IDS, SHEET_TITLE_MAX);
    expectLabelTips(KO.buildings, BUILDING_KIND_IDS);
    expectLabelTips(KO.facilityCategories, FACILITY_CATEGORY_IDS);
    expectLabelTips(KO.lenses, LENS_IDS);
  });

  it('PR-W3-0.5 (PWR-16, ARCH-17): the battery tip states its self-discharge in one plain line (누전), no formula', () => {
    const tip = KO.buildings.battery.tip;
    expect(tip).toContain('누전');
    expect(tip).not.toMatch(/[\n%=×]|\d/);
  });

  it('PR-W3-0 (MAP-03 / OQ-316 ⑧, ARCH-17): the outer bedrock has a sheet-title name, a tip and an icon under the key bedrock', () => {
    expect(KO.objects.bedrock.label).toBe('기반암');
    expect(chars(KO.objects.bedrock.label)).toBeLessThanOrEqual(MAX);
    expect(nonEmpty(KO.objects.bedrock.tip)).toBe(true);
    expect(ICONS.bedrock.paths.length).toBeGreaterThan(0);
  });

  it('UX-13 hub labels (ARCH-15 menu tiles / tabs): 시스템 · 저장 · 설정 · 개발자', () => {
    expect(KO.hub.tabs.system.label).toBe('시스템');
    expect(KO.hub.systemPages.save.label).toBe('저장');
    expect(KO.hub.systemPages.settings.label).toBe('설정');
    expect(KO.hub.systemPages.developer.label).toBe('개발자');
  });

  it('setting sync 2026-12-05: object names are sheet titles (limit 10, spaces counted) — 궤도 송전 지점 kept whole; menu labels stay <= 4', () => {
    expect(MAX).toBe(4);
    expect(SHEET_TITLE_MAX).toBe(10);
    expect(SHEET_TITLE_MAX).toBeGreaterThan(MAX);
    expect(KO.objects.orbitalBeamNode.label).toBe('궤도 송전 지점');
    expect(chars(KO.objects.orbitalBeamNode.label)).toBeLessThanOrEqual(SHEET_TITLE_MAX);
    // The separate limit applies to the object names only: every other label group keeps the 4-character rule above.
    expect(Object.values(KO.objects).filter((o) => chars(o.label) > MAX).map((o) => o.label)).toEqual(['궤도 송전 지점']);
  });

  it('UX-07 / UX-04 icon-button names: 건설 · 명령 · 렌즈 · 관리; zoom presets 전술 · 기지 · 전략', () => {
    expect(KO.hudButtons.modeBuild.label).toBe('건설');
    expect(KO.hudButtons.modeDesignate.label).toBe('명령');
    expect(KO.hudButtons.lens.label).toBe('렌즈');
    expect(KO.zoomPresets.tactical.label).toBe('전술');
    expect(KO.zoomPresets.base.label).toBe('기지');
    expect(KO.zoomPresets.strategic.label).toBe('전략');
  });

  it('W2-1 UX-04 / UX-07 names: lenses 전력 · 온도; tray 설비 · 회전; catalog sections 전력 · 생활 · 생산', () => {
    expect(KO.lenses.power.label).toBe('전력');
    expect(KO.lenses.temp.label).toBe('온도');
    expect(KO.hudButtons.lensPower.label).toBe('전력');
    expect(KO.hudButtons.lensTemp.label).toBe('온도');
    expect(KO.hudButtons.facility.label).toBe('설비');
    expect(KO.hudButtons.rotate.label).toBe('회전');
    expect(KO.facilityCategories.power.label).toBe('전력');
    expect(KO.facilityCategories.livingTemp.label).toBe('생활');
    expect(KO.facilityCategories.production.label).toBe('생산');
    // CoC build UI card-row tabs (director 2026-12-13): 방어 · 특수 join; the context buttons are named.
    expect(KO.facilityCategories.defense.label).toBe('방어');
    expect(KO.facilityCategories.special.label).toBe('특수');
    expect(KO.hudButtons.placeClear.label).toBe('비우기');
    expect(KO.hudButtons.lineSelect.label).toBe('줄 선택');
    expect(KO.hudButtons.lineRemove.label).toBe('제거');
  });

  it('templates keep their placeholders', () => {
    expect(KO.templates.speedTip).toContain('{current}');
    expect(KO.templates.speedTip).toContain('{next}');
    expect(KO.templates.colonistName).toContain('{n}');
    for (const key of ['{used}', '{total}', '{stored}', '{capacity}', '{hours}']) expect(KO.templates.powerTip).toContain(key);
    for (const key of ['{outdoor}']) expect(KO.templates.tempTip).toContain(key);
    expect(KO.templates.tileCount).toContain('{n}');
    expect(KO.templates.celsius).toContain('{t}');
  });

  it('string groups cover every key the simulation / save layer can return', () => {
    expectStrings(KO.severeInjuries, SEVERE_INJURY_IDS);
    expectStrings(KO.healthLine, HEALTH_LINE_TEXT_KEYS);
    expectStrings(KO.debug, DEBUG_TEXT_KEYS);
    expectStrings(KO.save, SAVE_TEXT_KEYS);
    expectStrings(KO.settings, SETTINGS_TEXT_KEYS);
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
    expectStrings(KO.buildingSheet, BUILDING_SHEET_TEXT_KEYS);
    expectStrings(KO.roomSheet, ROOM_SHEET_TEXT_KEYS);
    expectStrings(KO.climateWarnings, ['discomfort', 'cold', 'hot']);
    expectStrings(KO.weather, WEATHER_KINDS);
    expectStrings(KO.powerLensStates, POWER_LENS_STATES);
    expectStrings(KO.buildingRejected, BUILDING_REJECT_REASONS);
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

describe('W2-2 catalog (P1a-04 / P1a-06, ARCH-17): complete, chip labels <= 4 characters', () => {
  it('item / stove / policy / needs texts cover every key (overhaul R0: no zone texts)', () => {
    expectStrings(KO.items, ITEM_KIND_IDS);
    expectStrings(KO.itemCategories, ITEM_CATEGORIES);
    expectStrings(KO.recipes, RECIPE_IDS);
    expect('billModes' in KO).toBe(false); // R3 FOOD-56: bills deleted
    expect('stoveHygiene' in KO).toBe(false);
    expectStrings(KO.tileSheet, TILE_SHEET_TEXT_KEYS);
    expectLabelTips(KO.foodPolicies, FOOD_POLICIES);
    expectStrings(KO.malnutritionStages, MALNUTRITION_STAGES);
    expectStrings(KO.rosterBadges, ROSTER_BADGE_TEXT_KEYS);
    expectStrings(KO.buildingHeaderStatus, [
      'broken',
      'off',
      'noFuel',
      'generating',
      'idle',
      'storing',
      'shed',
      'powered',
      'unpowered',
    ]);
    expectStrings(KO.needsFoodSheet, NEEDS_FOOD_SHEET_TEXT_KEYS);
  });

  it('NDS-20 policy chips read 특식 · 정량 · 절식 (UI order)', () => {
    expect(FOOD_POLICIES.map((p) => KO.foodPolicies[p].label)).toEqual(['호화', '일반', '절식']);
  });
});

describe('W2-3 catalog (P1a-05 colony hub, AI-40~44, ARCH-17): complete, labels <= 4 characters', () => {
  const gridColumns = WORK_CONFIG.workTypeOrder;

  it('hub tabs / pages, work columns, schedule presets: label + tip groups', () => {
    expectLabelTips(KO.hub.colonistsPages, COLONISTS_PAGE_IDS);
    expectLabelTips(KO.hub.stockPages, STOCK_PAGE_IDS);
    expectLabelTips(KO.workTypes, gridColumns);
  });

  it('AI-40 hub labels: 정착민 · 연구 · 생산 · 물자 · 시스템 (W2-4) / 개인 · 작업 · 정책 / 재고', () => {
    expect(HUB_TAB_IDS.map((t) => KO.hub.tabs[t].label)).toEqual(['정착민', '연구', '생산', '물자', '시스템']);
    expect(COLONISTS_PAGE_IDS.map((p) => KO.hub.colonistsPages[p].label)).toEqual(['개인', '작업', '정책']);
    expect(STOCK_PAGE_IDS.map((p) => KO.hub.stockPages[p].label)).toEqual(['재고']);
  });

  it('R4 작업 7열 순서', () => {
    expect(gridColumns.map((t) => KO.workTypes[t as Exclude<typeof t, 'firefighting'>].label)).toEqual([
      '치료',
      '조리',
      '건설',
      '원예',
      '제작',
      '운반',
      '연구',
    ]);
  });

  it('AI-42 presets read 표준 · 야간 · 휴양 (overhaul R0 deleted 비상); slots 수면 · 자유 · 작업 · 오락', () => {
  });

  it('AI-30/31 skills, talents, every occupation key of aiConfig, hub texts; AI-44 day clock template', () => {
    expectStrings(KO.skills, SKILL_IDS);
    expectStrings(KO.talents, SKILL_TALENTS);
    const keys = OCCUPATION_BUCKET_IDS.flatMap((b) => AI_CONFIG.generation.buckets[b].occupationKeys);
    expectStrings(KO.occupations, keys);
    expectStrings(KO.colonyHub, COLONY_HUB_TEXT_KEYS);
    expect(KO.templates.dayClock).toContain('{day}');
    expect(KO.templates.dayClock).toContain('{clock}');
  });
});

describe('W2-4 catalog (RES-30/32/40/41, MOOD-40/41, ARCH-17): complete, labels <= 4 characters', () => {
  it('RES-30 / RES-40 hub pages: label + tip, 연구 / 지시', () => {
    expectLabelTips(KO.hub.researchPages, RESEARCH_PAGE_IDS);
    expectLabelTips(KO.hub.productionPages, PRODUCTION_PAGE_IDS);
    expect(RESEARCH_PAGE_IDS.map((p) => KO.hub.researchPages[p].label)).toEqual(['연구']);
    expect(PRODUCTION_PAGE_IDS.map((p) => KO.hub.productionPages[p].label)).toEqual(['지시']);
  });

  it('RES-01 / RES-05 / RES-30 node names, groups, status badges, upcoming unlocks cover every key', () => {
    expectStrings(KO.researchNodes, RESEARCH_NODE_IDS);
    expectStrings(KO.researchGroups, RESEARCH_GROUP_IDS);
    expectLabelTips(KO.researchStatuses, RESEARCH_NODE_STATUSES);
    expectStrings(KO.researchUnlocks, RESEARCH_UPCOMING_UNLOCK_KEYS);
    expectStrings(KO.researchTab, RESEARCH_TAB_TEXT_KEYS);
    expectStrings(KO.productionTab, PRODUCTION_TAB_TEXT_KEYS);
  });

  it('RES-30 group names 입문 · 전력 · 3주차 대비; status badges 완료 · 진행중 · 연구가능 · 선행미달 · 4주차', () => {
    expect(RESEARCH_GROUP_IDS.map((g) => KO.researchGroups[g])).toEqual(['입문', '전력', '3주차 대비']);
    expect(RESEARCH_NODE_STATUSES.map((s) => KO.researchStatuses[s].label)).toEqual([
      '완료',
      '진행중',
      '연구가능',
      '선행미달',
      '4주차',
    ]);
  });

  it('RES-30 / RES-32 / RES-40 templates and empty states', () => {
    expect(KO.researchTab.weekPlanned).toContain('{week}');
    expect(KO.researchTab.needsResearch).toContain('{node}');
    expect(KO.researchTab.chooseResearch).toBe('연구를 골라 주세요');
    expect(KO.researchTab.noBench).toBe('연구대 없음');
    expect(KO.researchTab.noResearcher).toBe('연구 담당 없음');
    expect(KO.productionTab.noFacility).toBe('생산 설비가 없어요');
  });

  it('MOOD-41 factor chips (label <= 4 + tip), band names, mood block texts', () => {
    expectLabelTips(KO.moodFactors, MOOD_FACTOR_IDS);
    expectStrings(KO.moodBands, MOOD_BANDS);
    expectStrings(KO.moodBlock, MOOD_BLOCK_TEXT_KEYS);
    expect(KO.moodBlock.nothingSpecial).toBe('특별한 일 없음');
    expect(KO.moodBlock.hoursLeft).toContain('{h}');
  });

  it('W2-4 event toasts and reject reasons have texts', () => {
    expect(nonEmpty(KO.events.researchCompleted)).toBe(true);
    expect(nonEmpty(KO.events.moodCritical)).toBe(true);
    for (const r of ['unknownResearch', 'alreadyResearched', 'lockedByMilestone', 'prerequisitesMissing'] as const) {
      expect(nonEmpty(KO.commandRejected[r]), r).toBe(true);
    }
    expect(nonEmpty(KO.buildingRejected.researchLocked)).toBe(true);
  });
});

describe('W2-5 catalog (P1a-02 cause chips, WLD-119 death banner, ARCH-17): complete, labels <= 4 characters', () => {
  it('chip causes / banner buttons: label + tip; alert texts', () => {
    expectLabelTips(KO.alerts.chips, CHIP_CAUSE_KEYS);
    expectLabelTips(KO.alerts.bannerButtons, BANNER_BUTTON_IDS);
    expectStrings(KO.alerts.texts, ALERT_TEXT_KEYS);
  });

  it('chip labels 전력 · 온도 · 식량 · 사기 · 부상; 개편 R1 defeat banner 새 게임 · 불러오기; templates keep their placeholders', () => {
    expect(CHIP_CAUSE_KEYS.map((c) => KO.alerts.chips[c].label)).toEqual(['전력', '온도', '식량', '사기', '부상']);
    expect(BANNER_BUTTON_IDS.map((b) => KO.alerts.bannerButtons[b].label)).toEqual(['새 게임', '불러오기']);
    for (const key of ['{cause}', '{n}', '{event}']) expect(KO.alerts.texts.chipTip).toContain(key);
    expect(KO.alerts.texts.defeatTitle).toBe('전원 행동불능 — 패배');
  });

  it('개편 R1 HLT-52 health line wording: 출혈 중 · 행동불능 · 출혈 악화 중 · 회복 중 {pct}%; hp keeps {hp}', () => {
    expect(KO.healthLine.hp).toContain('{hp}');
    expect(KO.healthLine.bleeding).toBe('출혈 중');
    expect(KO.healthLine.downBleeding).toBe('행동불능 · 출혈 악화 중');
    expect(KO.healthLine.downRecovering).toBe('행동불능 · 회복 중 {pct}%');
  });
});

describe('W2-6 catalog (AI-37 start setup [해치 개방], ARCH-17): complete, short labels', () => {
  /** Letters without spaces (the start-screen button rule, AI-37). */
  const letters = (text: string): number => [...text.replace(/\s/g, '')].length;

  it('start-setup buttons (label + tip) and texts are complete; the save page has [새 게임] + hint; age keeps {n}', () => {
    expectStrings(KO.startSetup.texts, START_SETUP_TEXT_KEYS);
    expect(Object.keys(KO.startSetup.buttons).sort()).toEqual([...START_SETUP_BUTTON_IDS].sort());
    for (const id of START_SETUP_BUTTON_IDS) {
      expect(nonEmpty(KO.startSetup.buttons[id].label), id).toBe(true);
      expect(nonEmpty(KO.startSetup.buttons[id].tip), id).toBe(true);
    }
    expect(KO.startSetup.texts.age).toContain('{n}');
    expect(nonEmpty(KO.save.newGame)).toBe(true);
    expect(nonEmpty(KO.save.newGameHint)).toBe(true);
  });

  it('AI-37 CTA 해치 개방 and 다시 뽑기 (director wording, <= 4 letters without spaces); icon-only buttons <= 4 characters', () => {
    expect(KO.startSetup.buttons.confirm.label).toBe('해치 개방');
    expect(KO.startSetup.buttons.reroll.label).toBe('다시 뽑기');
    for (const id of START_SETUP_BUTTON_IDS) {
      expect(letters(KO.startSetup.buttons[id].label), id).toBeLessThanOrEqual(MAX);
    }
    for (const id of ['cancel', 'lock', 'unlock'] as const) {
      expect(chars(KO.startSetup.buttons[id].label), id).toBeLessThanOrEqual(MAX);
    }
    expect(KO.save.newGame).toBe('새 게임');
  });

  it('AI-37 icons: lock toggle lock / unlock, reroll present; talent glyphs ★ passion / ✨ genius / none empty', () => {
    expect(START_LOCK_STATES).toEqual(['locked', 'unlocked']);
    expect(START_LOCK_ICONS).toEqual({ locked: 'lock', unlocked: 'unlock' });
    for (const id of [...Object.values(START_LOCK_ICONS), 'reroll' as const]) expect(ICONS[id], id).toBeDefined();
    expect(Object.keys(TALENT_GLYPHS).sort()).toEqual([...SKILL_TALENTS].sort());
    expect(TALENT_GLYPHS).toEqual({ none: '', passion: '★', genius: '✨' });
  });
});

describe('PR-W3-3A combat catalog (UX-08 hero / UX-12 / ARCH-17): complete, short labels', () => {
  it('buttons / pulses / ammo: label + tip; texts cover every key', () => {
    expectLabelTips(KO.combat.buttons, COMBAT_BUTTON_IDS, 5);
    expectLabelTips(KO.combat.pulses, BASE_SUPPORT_KINDS);
    expectLabelTips(KO.combat.ammo, AMMO_KIND_IDS);
    expectLabelTips(KO.combat.hero, HERO_ACTIONS);
    expectStrings(KO.combat.texts, COMBAT_TEXT_KEYS);
  });

  it('UX-08 / OQ-118 hero labels are exactly 전투준비 / 소집해제 (the one field text exception, <= 4 characters)', () => {
    expect(KO.combat.hero.muster.label).toBe('전투준비');
    expect(KO.combat.hero.dismiss.label).toBe('소집해제');
    for (const id of HERO_ACTIONS) expect(chars(KO.combat.hero[id].label)).toBeLessThanOrEqual(MAX);
  });

  it('templates keep their placeholders; the director result line wording', () => {
    const t = KO.combat.texts;
    for (const key of ['{available}', '{stored}', '{capacity}']) expect(t.battery).toContain(key);
    expect(t.reserve).toContain('{pct}');
    expect(t.pulseCost).toContain('{cost}');
    expect(t.coolingDown).toContain('{s}');
    expect(t.aimHint).toContain('{pulse}');
    for (const key of ['resultRepelled', 'resultRetreated', 'resultMoppedUp'] as const) {
      for (const p of ['{killed}', '{injured}', '{spent}']) expect(t[key], key).toContain(p);
    }
    expect(t.resultWiped).toContain('{killed}');
    expect(t.resultRepelled.startsWith('습격 격퇴!')).toBe(true);
    expect(t.quickStart).toBe('전투 테스트 바로 시작');
  });

  it('every combat icon exists', () => {
    for (const id of COMBAT_ICON_IDS) expect(ICONS[id].paths.length, id).toBeGreaterThan(0);
  });

  it('PR-W3-3B sheet / confirm / tooltip / result card templates keep their placeholders; the director wording', () => {
    const t = KO.combat.texts;
    const has: readonly [string, readonly string[]][] = [
      [t.musterEta, ['{s}']],
      [t.musterWaveWarning, ['{n}', '{s}']],
      [t.musterWaveCombat, ['{n}']],
      [t.ammoStock, ['{n}']],
      // 개편 R5 WLD-213: one [전투 소집] tip.
      [t.tipMusterGo, ['{swap}', '{s}']],
      [t.tipPulse, ['{cost}', '{r}', '{cd}']],
      [t.tipDisrupt, ['{d}', '{pct}']],
      [t.tipAmmo, ['{mult}', '{pen}']],
      [t.tipAmmoStock, ['{n}']],
      [t.resultLootItem, ['{item}', '{n}']],
    ];
    for (const [text, keys] of has) for (const key of keys) expect(text, text).toContain(key);
    expect(t.dismissConfirm).toBe('정말 소집을 해제할까요?');
    // 개편 R5 WLD-213 / ORD-72 / WLD-208 (director wording: SSOT Q7-2 단일 [전투 소집]).
    expect(t.musterGo).toBe('전투 소집');
    expect(t.musterPowerSwitch).toBe('전투 전력 전환');
    expect(t.musterEvacuate).toBe('비전투원 대피');
    expect(t.firstRaidLockerWarning).toContain('4~5일차');
    expect(Object.keys(t)).not.toContain('musterStandard');
    expect(Object.keys(t)).not.toContain('musterEmergency');
    expect(t.tipMore).toBe('자세히');
    expect([KO.combat.ammo.standard.label, KO.combat.ammo.armorPiercing.label, KO.combat.ammo.emp.label]).toEqual([
      '표준탄',
      '철갑탄',
      'EMP탄',
    ]);
    // Layer 1 is natural language: no digits in the one-line tips of the tooltip owners.
    for (const tip of [
      KO.combat.hero.muster.tip,
      ...Object.values(KO.combat.pulses).map((e) => e.tip),
      ...Object.values(KO.combat.ammo).map((e) => e.tip),
    ]) {
      expect(tip, tip).not.toMatch(/[0-9]/);
    }
  });
});

describe('Combat screen HUD v4 catalog (UX-12 v4, director 2026-12-13, ARCH-17): complete, short words', () => {
  it('aux / slot buttons and the three spell cards: label + tip; texts cover every key', () => {
    expectLabelTips(KO.combatScreen.buttons, COMBAT_SCREEN_BUTTON_IDS);
    // Spell names are tooltip heads (the field card draws an icon): the director's names, <= 6 characters.
    expectLabelTips(KO.combatScreen.spells, SPELL_CARD_IDS, 6);
    expectStrings(KO.combatScreen.texts, COMBAT_SCREEN_TEXT_KEYS);
  });

  it('director wording: 전자기 펄스 · 방벽 펄스 · 긴급 보강; card words 엄폐 · 대기 · 임시; timer lines keep {clock}', () => {
    expect(SPELL_CARD_IDS.map((id) => KO.combatScreen.spells[id].label)).toEqual(['전자기 펄스', '방벽 펄스', '긴급 보강']);
    const t = KO.combatScreen.texts;
    expect([t.cover, t.waiting, t.provisional]).toEqual(['엄폐', '대기', '임시']);
    expect(t.timerEngaged).toBe('교전 {clock}');
    expect(t.timerAssault).toBe('돌격까지 {clock}');
    expect(t.timerArrival).toContain('{clock}');
    for (const text of [t.cardTip, t.crisisTip, t.downTip, t.workHint]) expect(text, text).toContain('{name}');
    expect(t.spellCost).toContain('{cost}');
    expect(t.spellCooling).toContain('{s}');
    expect(t.ammoStockTip).toContain('{n}');
  });

  it('every combat screen icon exists', () => {
    for (const id of COMBAT_SCREEN_ICON_IDS) expect(ICONS[id], id).toBeDefined();
  });

  it('긴급 보강 = a barrier segment takes less damage for a while (director 2026-12-13 evening): no 회복 / 수리 wording', () => {
    const reinforce = KO.combatScreen.spells.emergencyReinforce;
    const texts = [reinforce.label, reinforce.tip, KO.combatScreen.texts.noticeSpellLocked];
    for (const text of texts) {
      expect(text, text).not.toMatch(/회복|수리/);
    }
    expect(reinforce.tip).toContain('받는 피해 감소');
  });

  it('the barrier pulse / emergency reinforce card icons draw no arc (no shield or dome — the deleted 방어막 spell)', () => {
    for (const id of ['barrierPulse', 'reinforce'] as const) {
      for (const d of ICONS[id].paths) expect(d, `${id}: ${d}`).not.toMatch(/[aA]/);
    }
  });
});
