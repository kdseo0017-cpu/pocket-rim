/**
 * W2-3 colony hub (P1a-05, docs/spec/ai.md AI-40~44 · UX-02 · UX-13): navigation memory, 정착민 › 개인 · 작업 · 일과,
 * 물자 › 재고 and the `Day N · HH:MM` calendar. View models only (rendering is checked by viewport-audit in phase 2).
 */
import { describe, expect, it } from 'vitest';
import { AI_CONFIG } from '../data/aiConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { SKILL_IDS } from '../sim/ai/types';
import type { ColonistProfile, SkillId, SkillTalent } from '../sim/ai/types';
import { ITEM_CATEGORIES, ITEM_KIND_IDS } from '../sim/items/types';
import type { ItemKindId } from '../sim/items/types';
import { createWorld, getGameTime } from '../sim/world';
import type { ColonistId, SimConfig, WorkTypeId, WorldState } from '../sim/world/types';
import * as hubModule from './colonyHub';
import * as hudModule from './hudModel';
import { foodIndicator } from './needsFood';
import {
  COLONISTS_PAGE_IDS,
  HUB_PAGES_BY_TAB,
  HUB_TAB_IDS,
  PRODUCTION_PAGE_IDS,
  RESEARCH_PAGE_IDS,
  STOCK_PAGE_IDS,
  SYSTEM_PAGE_IDS,
} from './types';
import type { ColonyHubUiApi, DayClockUiApi, HubNav, HubPageId } from './types';

/** W2-3 phase-1 contracts: src/ui/colonyHub.ts is a placeholder and hudModel gains formatDayClock in phase 2. */
const ui = hubModule as unknown as ColonyHubUiApi;
const clock = hudModule as unknown as DayClockUiApi;
const cfg = SIM_CONFIG;
const view = VIEW_CONFIG;
const xpToNext = AI_CONFIG.skill.xpToNext;
const W0 = createWorld(20261205, cfg);

const NONE_TALENTS = Object.fromEntries(SKILL_IDS.map((s) => [s, 'none'])) as Record<SkillId, SkillTalent>;
const ZERO = Object.fromEntries(SKILL_IDS.map((s) => [s, 0])) as Record<SkillId, number>;
const perColonist = <T>(value: T): Record<ColonistId, T> => Object.fromEntries(W0.colonistIds.map((id) => [id, value]));

/** World with explicit W2-3 tables (independent of createWorld's phase-2 generation). */
const BASE: WorldState = {
  ...W0,
  skillsById: perColonist(ZERO),
  skillTalentsById: perColonist(NONE_TALENTS),
  skillXpById: perColonist(ZERO),
  profileById: perColonist<ColonistProfile | null>(null),
  workedSkillsById: perColonist<readonly SkillId[]>([]),
  schedulePresetById: {},
};

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('unexpected empty value');
  return value;
}

function withSkill(w: WorldState, id: ColonistId, skill: SkillId, level: number, xp: number, talent: SkillTalent): WorldState {
  return {
    ...w,
    skillsById: { ...w.skillsById, [id]: { ...must(w.skillsById[id]), [skill]: level } },
    skillXpById: { ...w.skillXpById, [id]: { ...must(w.skillXpById[id]), [skill]: xp } },
    skillTalentsById: { ...w.skillTalentsById, [id]: { ...must(w.skillTalentsById[id]), [skill]: talent } },
  };
}

/** 개편 R1: colonists never die — a downed colonist stays in every list. */
const down = (w: WorldState, id: ColonistId): WorldState => ({ ...w, lifeById: { ...w.lifeById, [id]: 'incapacitated' } });

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

// ---------------------------------------------------------------------------
// AI-40 navigation · UX-02
// ---------------------------------------------------------------------------

describe('AI-40 hub navigation (tabs 정착민 · 연구 · 생산 · 물자 · 시스템, session memory)', () => {
  it('AI-40 / RES-30 / RES-40 tab and page ids (W2-4: 연구 · 생산 between 정착민 and 물자); one tab per page', () => {
    expect(HUB_TAB_IDS).toEqual(['colonists', 'research', 'production', 'stock', 'system']);
    expect(COLONISTS_PAGE_IDS).toEqual(['personal', 'work', 'schedule']);
    expect(RESEARCH_PAGE_IDS).toEqual(['researchTree']);
    expect(PRODUCTION_PAGE_IDS).toEqual(['productionBills']);
    expect(STOCK_PAGE_IDS).toEqual(['inventory']);
    // PR-W3-3B: 설정 between 저장 and 개발자 (UX_V1 §A 시스템 = 저장 · 설정 · 지원 · 개발자).
    expect(SYSTEM_PAGE_IDS).toEqual(['save', 'settings', 'developer']);
    expect(HUB_PAGES_BY_TAB).toEqual({
      colonists: COLONISTS_PAGE_IDS,
      research: RESEARCH_PAGE_IDS,
      production: PRODUCTION_PAGE_IDS,
      stock: STOCK_PAGE_IDS,
      system: SYSTEM_PAGE_IDS,
    });
    const all = HUB_TAB_IDS.flatMap((t) => HUB_PAGES_BY_TAB[t]);
    expect(new Set(all).size).toBe(all.length);
  });

  it('AI-40 the first open is 정착민 › 개인 (every tab starts on its first page)', () => {
    const nav = ui.initialHubNav();
    expect(nav).toEqual({
      tab: 'colonists',
      pageByTab: {
        colonists: 'personal',
        research: 'researchTree',
        production: 'productionBills',
        stock: 'inventory',
        system: 'save',
      },
    });
    for (const tab of HUB_TAB_IDS) expect(nav.pageByTab[tab], tab).toBe(HUB_PAGES_BY_TAB[tab][0]);
    expect(ui.currentHubPage(nav)).toBe('personal');
  });

  it('AI-40 switching tabs keeps every tab\'s last page for the session', () => {
    const n1 = ui.selectHubPage(ui.initialHubNav(), 'schedule');
    expect(n1.tab).toBe('colonists');
    expect(ui.currentHubPage(n1)).toBe('schedule');
    const n2 = ui.selectHubTab(n1, 'system');
    expect(ui.currentHubPage(n2)).toBe('save');
    const n3 = ui.selectHubPage(n2, 'developer');
    const n4 = ui.selectHubTab(n3, 'colonists');
    expect(ui.currentHubPage(n4)).toBe('schedule');
    expect(ui.currentHubPage(ui.selectHubTab(n4, 'system'))).toBe('developer');
    expect(ui.currentHubPage(ui.selectHubTab(n4, 'stock'))).toBe('inventory');
    const n5 = ui.selectHubTab(n4, 'research');
    expect(ui.currentHubPage(n5)).toBe('researchTree');
    expect(ui.currentHubPage(ui.selectHubTab(n5, 'production'))).toBe('productionBills');
    expect(ui.currentHubPage(ui.selectHubTab(n5, 'colonists'))).toBe('schedule');
  });

  it('RES-30 / RES-40 selecting researchTree / productionBills opens their tab, keeping the others\' memory', () => {
    const base = ui.selectHubPage(ui.selectHubPage(ui.initialHubNav(), 'work'), 'developer');
    const research = ui.selectHubPage(base, 'researchTree');
    expect(research.tab).toBe('research');
    expect(research.pageByTab).toEqual(base.pageByTab);
    const production = ui.selectHubPage(research, 'productionBills');
    expect(production.tab).toBe('production');
    expect(production.pageByTab).toEqual(base.pageByTab);
  });

  it('AI-40 re-selecting the open tab / page returns the same object; inputs are never mutated', () => {
    const nav = deepFreeze(ui.selectHubPage(ui.initialHubNav(), 'work'));
    expect(ui.selectHubTab(nav, 'colonists')).toBe(nav);
    expect(ui.selectHubPage(nav, 'work')).toBe(nav);
    const before = JSON.stringify(nav);
    ui.selectHubTab(nav, 'stock');
    ui.selectHubPage(nav, 'save');
    expect(JSON.stringify(nav)).toBe(before);
  });

  it('UX-02 the [식량 n일] tap opens 물자 › 재고 from any page, keeping the other tabs\' memory', () => {
    const pages: readonly HubPageId[] = HUB_TAB_IDS.flatMap((t) => HUB_PAGES_BY_TAB[t]);
    for (const page of pages) {
      const nav: HubNav = ui.selectHubPage(ui.initialHubNav(), page);
      const food = ui.selectHubPage(nav, 'inventory');
      expect(food.tab, page).toBe('stock');
      expect(ui.currentHubPage(food), page).toBe('inventory');
      expect(food.pageByTab.colonists, page).toBe(nav.pageByTab.colonists);
      expect(food.pageByTab.system, page).toBe(nav.pageByTab.system);
      expect(food.pageByTab.research, page).toBe(nav.pageByTab.research);
      expect(food.pageByTab.production, page).toBe(nav.pageByTab.production);
    }
  });
});

// ---------------------------------------------------------------------------
// AI-41 정착민 › 개인
// ---------------------------------------------------------------------------

describe('AI-41 정착민 › 개인', () => {
  it('AI-41 default colonist: the selected known one, else the first one, else null (개편 R1: downed ones included)', () => {
    expect(ui.defaultHubColonist(BASE, 'c2')).toBe('c2');
    expect(ui.defaultHubColonist(BASE, null)).toBe('c1');
    expect(ui.defaultHubColonist(BASE, 'c9')).toBe('c1');
    expect(ui.defaultHubColonist(down(BASE, 'c3'), 'c3')).toBe('c3');
    expect(ui.defaultHubColonist(down(down(down(BASE, 'c1'), 'c2'), 'c3'), 'c1')).toBe('c1');
    expect(ui.defaultHubColonist({ ...BASE, colonistIds: [] }, null)).toBeNull();
  });

  it('AI-41 identity: occupation key / age / flaw badge; an old save without a profile shows —', () => {
    expect(ui.colonistProfileModel(BASE, 'c9', cfg)).toBeNull();
    const none = must(ui.colonistProfileModel(BASE, 'c1', cfg));
    expect(none).toMatchObject({ colonistId: 'c1', occupationKey: null, age: null, hasFlaw: false });
    const profile: ColonistProfile = {
      bucketId: 'craftRes',
      occupationKey: 'precisionTechnician',
      age: 33,
      flawTraitId: AI_CONFIG.generation.geniusFlawTraitId,
    };
    const w: WorldState = { ...BASE, profileById: { ...BASE.profileById, c1: profile } };
    expect(ui.colonistProfileModel(w, 'c1', cfg)).toMatchObject({ occupationKey: 'precisionTechnician', age: 33, hasFlaw: true });
    const noFlaw: WorldState = { ...BASE, profileById: { ...BASE.profileById, c1: { ...profile, flawTraitId: null } } };
    expect(ui.colonistProfileModel(noFlaw, 'c1', cfg)?.hasFlaw).toBe(false);
  });

  it('AI-41 skill rows in SKILL_IDS order: level, talent, XP bar below the cap, MAX + buffer fill at the cap', () => {
    let w = withSkill(BASE, 'c1', 'plants', 3, (xpToNext[3] ?? NaN) / 4, 'none');
    w = withSkill(w, 'c1', 'cooking', 6, 8000, 'none'); // none cap 6, buffer 16,000
    w = withSkill(w, 'c1', 'research', 12, xpToNext[11] ?? NaN, 'genius'); // full genius buffer
    w = withSkill(w, 'c1', 'construction', 8, 4000, 'none'); // above the cap (defensive) -> MAX
    w = withSkill(w, 'c1', 'shooting', 6, 0, 'passion'); // passion cap 9
    const m = must(ui.colonistProfileModel(w, 'c1', cfg));
    expect(m.skills.map((r) => r.skill)).toEqual(SKILL_IDS);
    const row = (s: SkillId) => must(m.skills.find((r) => r.skill === s));
    expect(row('plants')).toEqual({ skill: 'plants', level: 3, talent: 'none', atCap: false, progress: 0.25 });
    expect(row('cooking')).toEqual({ skill: 'cooking', level: 6, talent: 'none', atCap: true, progress: 8000 / (xpToNext[5] ?? NaN) });
    expect(row('research')).toEqual({ skill: 'research', level: 12, talent: 'genius', atCap: true, progress: 1 });
    expect(row('construction')).toMatchObject({ level: 8, atCap: true, progress: 4000 / (xpToNext[5] ?? NaN) });
    expect(row('shooting')).toEqual({ skill: 'shooting', level: 6, talent: 'passion', atCap: false, progress: 0 });
    expect(row('medicine')).toEqual({ skill: 'medicine', level: 0, talent: 'none', atCap: false, progress: 0 });
  });

  it('AI-41 the XP bar is clamped to [0, 1]; missing talent / XP entries read as none / 0', () => {
    const over = withSkill(BASE, 'c1', 'plants', 2, (xpToNext[2] ?? NaN) * 3, 'none');
    expect(must(ui.colonistProfileModel(over, 'c1', cfg)).skills.find((r) => r.skill === 'plants')?.progress).toBe(1);
    const bare: WorldState = { ...withSkill(BASE, 'c1', 'plants', 4, 0, 'none'), skillTalentsById: {}, skillXpById: {} };
    expect(must(ui.colonistProfileModel(bare, 'c1', cfg)).skills.find((r) => r.skill === 'plants')).toEqual({
      skill: 'plants',
      level: 4,
      talent: 'none',
      atCap: false,
      progress: 0,
    });
  });
});

// ---------------------------------------------------------------------------
// AI-41 정착민 › 작업
// ---------------------------------------------------------------------------

describe('AI-41 정착민 › 작업 grid', () => {
  const columns = cfg.work.workTypeOrder.filter((t) => t !== 'firefighting');

  it('AI-41 / OQ-111 / RES-31 ten columns = workTypeOrder without firefighting; active 조리 · 건설 · 원예 · 운반 · 연구', () => {
    const m = ui.workGridModel(BASE, cfg);
    expect(m.columns.map((c) => c.workType)).toEqual(columns);
    expect(m.columns).toHaveLength(10);
    expect(m.columns.filter((c) => c.active).map((c) => c.workType)).toEqual([
      'cooking',
      'construction',
      'growing',
      'hauling',
      'research',
    ]);
  });

  it('AI-41 active columns are derived from workConfig (a column wired to a new work type unlocks it)', () => {
    const tuned: SimConfig = { ...cfg, work: { ...cfg.work, cooking: { ...cfg.work.cooking, workType: 'crafting' } } };
    const active = ui.workGridModel(BASE, tuned).columns.filter((c) => c.active).map((c) => c.workType);
    expect(active).toEqual(['construction', 'growing', 'crafting', 'hauling', 'research']);
    const noResearch: SimConfig = { ...cfg, work: { ...cfg.work, research: { ...cfg.work.research, workType: 'cleaning' } } };
    const active2 = ui.workGridModel(BASE, noResearch).columns.filter((c) => c.active).map((c) => c.workType);
    expect(active2).toEqual(['cooking', 'construction', 'growing', 'hauling', 'cleaning']);
  });

  it('AI-41 rows = every colonist (downed included) in colonistIds order, priorities in column order', () => {
    const w: WorldState = {
      ...down(BASE, 'c2'),
      workPrioritiesById: { ...BASE.workPrioritiesById, c3: { ...must(BASE.workPrioritiesById.c3), cooking: 1, research: 0 } },
    };
    const m = ui.workGridModel(w, cfg);
    expect(m.rows.map((r) => r.colonistId)).toEqual(['c1', 'c2', 'c3']);
    const c3 = must(m.rows[2]);
    expect(c3.priorities).toEqual(columns.map((t) => must(w.workPrioritiesById.c3)[t]));
    expect(c3.priorities[columns.indexOf('cooking')]).toBe(1);
    expect(c3.priorities[columns.indexOf('research')]).toBe(0);
  });

  it('AI-41 a cell tap cycles 1 -> 2 -> 3 -> 4 -> 0 -> 1 (priorityRange) on an active column', () => {
    const { min, max } = cfg.work.priorityRange;
    const next = (p: number): number => (p >= max ? min : p + 1);
    expect([1, 2, 3, 4, 0].map(next)).toEqual([2, 3, 4, 0, 1]);
    for (let p = min; p <= max; p++) {
      const w: WorldState = {
        ...BASE,
        workPrioritiesById: { ...BASE.workPrioritiesById, c1: { ...must(BASE.workPrioritiesById.c1), cooking: p } },
      };
      expect(ui.workPriorityTapCommands(w, 'c1', 'cooking', cfg), String(p)).toEqual([
        { type: 'setWorkPriority', colonistId: 'c1', workType: 'cooking', priority: next(p) },
      ]);
    }
  });

  it('RES-31 the 연구 column is tappable (W2-4)', () => {
    const w: WorldState = {
      ...BASE,
      workPrioritiesById: { ...BASE.workPrioritiesById, c2: { ...must(BASE.workPrioritiesById.c2), research: 0 } },
    };
    expect(ui.workPriorityTapCommands(w, 'c2', 'research', cfg)).toEqual([
      { type: 'setWorkPriority', colonistId: 'c2', workType: 'research', priority: cfg.work.priorityRange.min + 1 },
    ]);
  });

  it('AI-41 locked columns, firefighting and unknown colonists ignore taps; a downed colonist still takes one', () => {
    const locked: readonly WorkTypeId[] = ['patient', 'doctor', 'hunting', 'crafting', 'cleaning', 'firefighting'];
    for (const t of locked) expect(ui.workPriorityTapCommands(BASE, 'c1', t, cfg), t).toEqual([]);
    expect(ui.workPriorityTapCommands(BASE, 'c9', 'cooking', cfg)).toEqual([]);
    expect(ui.workPriorityTapCommands(down(BASE, 'c1'), 'c1', 'cooking', cfg)).toEqual(ui.workPriorityTapCommands(BASE, 'c1', 'cooking', cfg));
  });
});

// ---------------------------------------------------------------------------
// AI-42 정착민 › 일과
// ---------------------------------------------------------------------------

describe('AI-42 정착민 › 일과', () => {
  it('AI-42 rows: effective preset + its 24 slots (every colonist, downed included); current hour marker', () => {
    const tick = 7 * cfg.world.ticksPerGameHour + 12;
    const w: WorldState = { ...down(BASE, 'c3'), tick, schedulePresetById: { c2: 'nightShift' } };
    const m = ui.scheduleModel(w, cfg);
    expect(m.currentHour).toBe(getGameTime(tick, cfg.world).hour);
    expect(m.rows).toEqual([
      { colonistId: 'c1', preset: AI_CONFIG.defaultPreset, slots: AI_CONFIG.presets[AI_CONFIG.defaultPreset] },
      { colonistId: 'c2', preset: 'nightShift', slots: AI_CONFIG.presets.nightShift },
      { colonistId: 'c3', preset: AI_CONFIG.defaultPreset, slots: AI_CONFIG.presets[AI_CONFIG.defaultPreset] },
    ]);
    for (const r of m.rows) expect(r.slots).toHaveLength(cfg.world.hoursPerGameDay);
  });
});

// ---------------------------------------------------------------------------
// AI-43 물자 › 재고
// ---------------------------------------------------------------------------

describe('AI-43 물자 › 재고', () => {
  const EMPTY = Object.fromEntries(ITEM_KIND_IDS.map((k) => [k, 0])) as Record<ItemKindId, number>;
  function stocked(storage: Partial<Record<ItemKindId, number>>, freshness: Partial<Record<ItemKindId, number>> = {}): WorldState {
    return { ...BASE, storage: { ...BASE.storage, ...EMPTY, ...storage }, storageFreshness: freshness, items: {}, nextItemSeq: 1 };
  }
  function withGround(w: WorldState, itemKind: ItemKindId, amount: number, freshness: number | null): WorldState {
    const id = `i${w.nextItemSeq}`;
    const tile = w.map.hatchIndex + 1 + w.nextItemSeq;
    return { ...w, items: { ...w.items, [id]: { id, seq: w.nextItemSeq, itemKind, amount, tile, freshness } }, nextItemSeq: w.nextItemSeq + 1 };
  }

  it('AI-43 categories in ITEM_CATEGORIES order; every material always shown; empty food kinds and categories hidden', () => {
    const m = ui.inventoryModel(stocked({ wood: 20, preservedMeal: 15 }), cfg, view);
    // The empty PR-W3-2A equipment category (emergency smoke 0) is hidden like an empty food category.
    expect(m.categories.map((c) => c.category)).toEqual(['material', 'preservedFood']);
    expect(must(m.categories[0]).rows.map((r) => [r.itemKind, r.total])).toEqual([
      ['wood', 20],
      ['stone', 0],
      ['steel', 0],
      ['parts', 0],
      // PR-W3-2A (OQ-325): textile is the fifth material.
      ['textile', 0],
    ]);
    expect(must(m.categories[1]).rows).toEqual([{ itemKind: 'preservedMeal', total: 15, storage: 15, ground: 0, freshnessPct: null }]);
    // Row order inside a category follows ITEM_KIND_IDS.
    for (const c of m.categories) {
      const order = c.rows.map((r) => ITEM_KIND_IDS.indexOf(r.itemKind));
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    }
    expect(ITEM_CATEGORIES.filter((c) => m.categories.some((x) => x.category === c))).toEqual(m.categories.map((c) => c.category));
  });

  it('AI-43 total = storage + ground stacks (carried units excluded)', () => {
    let w = withGround(stocked({ wood: 20 }), 'wood', 7, null);
    w = withGround(w, 'rice', 12, 0.8);
    w = { ...w, carryById: { ...w.carryById, c1: { itemKind: 'wood', amount: 5, freshness: null } } };
    const m = ui.inventoryModel(w, cfg, view);
    const rowOf = (k: ItemKindId) => m.categories.flatMap((c) => c.rows).find((r) => r.itemKind === k);
    expect(rowOf('wood')).toEqual({ itemKind: 'wood', total: 27, storage: 20, ground: 7, freshnessPct: null });
    expect(rowOf('rice')).toEqual({ itemKind: 'rice', total: 12, storage: 0, ground: 12, freshnessPct: 80 });
  });

  it('AI-43 perishable freshness = count-weighted average of storage and ground stacks (rounded %)', () => {
    let w = stocked({ simpleMeal: 4 }, { simpleMeal: 1 });
    w = withGround(w, 'simpleMeal', 4, 0.5);
    w = withGround(w, 'simpleMeal', 2, 0.2);
    const row = ui.inventoryModel(w, cfg, view).categories.flatMap((c) => c.rows).find((r) => r.itemKind === 'simpleMeal');
    expect(row).toEqual({ itemKind: 'simpleMeal', total: 10, storage: 4, ground: 6, freshnessPct: Math.round((100 * (4 * 1 + 4 * 0.5 + 2 * 0.2)) / 10) });
  });

  it('AI-43 the [식량 n일] header is the foodIndicator model', () => {
    const w = withGround(stocked({ preservedMeal: 9, rice: 30 }, { rice: 0.9 }), 'wildBerry', 6, 0.7);
    expect(ui.inventoryModel(w, cfg, view).food).toEqual(foodIndicator(w, cfg, view));
  });
});

// ---------------------------------------------------------------------------
// AI-44 calendar
// ---------------------------------------------------------------------------

describe('AI-44 / WLD-16 HUD calendar', () => {
  it('AI-44 Day N · HH:MM (tick 0 = Day 1 · 06:00)', () => {
    expect(clock.formatDayClock(getGameTime(0, cfg.world))).toBe('Day 1 · 06:00');
    expect(clock.formatDayClock({ day: 12, hour: 23, minute: 5 })).toBe('Day 12 · 23:05');
    const tph = cfg.world.ticksPerGameHour;
    expect(clock.formatDayClock(getGameTime(18 * tph, cfg.world))).toBe('Day 2 · 00:00');
  });
});
