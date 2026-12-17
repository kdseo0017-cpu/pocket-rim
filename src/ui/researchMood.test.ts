/**
 * W2-4 research / production / mood view models (docs/spec/research.md RES-30~32 · RES-40/41, docs/spec/mood.md
 * MOOD-40/41). View models only (rendering is checked by viewport-audit in phase 2). Every value is derived from config.
 */
import { describe, expect, it } from 'vitest';
import { FACILITY_CATEGORY_IDS, VIEW_CONFIG } from '../data/viewConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { RECIPE_IDS } from '../sim/food/types';
import { completeBlueprint, computeRooms, placeBuildingBlueprint } from '../sim/map';
import type { BuildingKindId, MapState, TilePos } from '../sim/map';
import { BUILDING_KIND_IDS } from '../sim/map/types';
import { MOOD_FACTOR_IDS, MOOD_MEMORY_IDS } from '../sim/mood/types';
import type { MoodBand, MoodMemoryId, MoodState } from '../sim/mood/types';
import { computePowerGrid } from '../sim/power';
import { RESEARCH_GROUP_IDS, RESEARCH_NODE_IDS } from '../sim/research/types';
import type { ResearchNodeId, ResearchNodeStatus, ResearchState } from '../sim/research/types';
import * as worldModule from '../sim/world';
import { buildNav, createWorld } from '../sim/world';
import type { ColonistId, ResearchMoodWorldApi, WorldState } from '../sim/world/types';
import * as needsFoodModule from './needsFood';
import * as uiModule from './researchMood';
import type { NeedsFoodUiApi, ResearchMoodUiApi, ResearchNodeRowModel } from './types';

/** W2-4 phase-1 contracts: src/ui/researchMood.ts is a placeholder and the world mood queries land in phase 2. */
const ui = uiModule as unknown as ResearchMoodUiApi;
const stoveUi = needsFoodModule as unknown as NeedsFoodUiApi;
const worldApi = worldModule as unknown as ResearchMoodWorldApi;
const cfg = SIM_CONFIG;
const view = VIEW_CONFIG;
const nodes = cfg.research.nodes;
const tph = cfg.world.ticksPerGameHour;
const W0 = createWorld(20261206, cfg);
const WIDTH = W0.map.width;
const HATCH: TilePos = { x: W0.map.hatchIndex % WIDTH, y: Math.floor(W0.map.hatchIndex / WIDTH) };
const at = (dx: number, dy: number): TilePos => ({ x: HATCH.x + dx, y: HATCH.y + dy });

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('unexpected empty value');
  return value;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

const NO_MEMORIES = Object.fromEntries(MOOD_MEMORY_IDS.map((m) => [m, null])) as Record<MoodMemoryId, number | null>;
const FRESH_MOOD: MoodState = { mood: cfg.mood.baseMood, criticalLatched: false, memoryUntilTick: NO_MEMORIES };
const FRESH_RESEARCH: ResearchState = { completed: [], progressById: {}, activeId: null };

/** World with explicit W2-4 tables (independent of createWorld's phase-2 generation). */
const BASE: WorldState = {
  ...W0,
  research: FRESH_RESEARCH,
  moodById: Object.fromEntries(W0.colonistIds.map((id) => [id, FRESH_MOOD])),
};

// Node picks derived from config (never ids hardcoded as balance facts).
const isRoot = (id: ResearchNodeId): boolean => nodes[id].prerequisites.length === 0 && !nodes[id].milestoneLocked;
const ROOT = must(RESEARCH_NODE_IDS.find(isRoot));
const ROOT2 = must(RESEARCH_NODE_IDS.find((id) => id !== ROOT && isRoot(id)));
const CHILD = must(
  RESEARCH_NODE_IDS.find(
    (id) => !nodes[id].milestoneLocked && nodes[id].prerequisites.length > 0 && nodes[id].prerequisites.every(isRoot),
  ),
);
const MILESTONE = must(RESEARCH_NODE_IDS.find((id) => nodes[id].milestoneLocked));

const withResearch = (w: WorldState, patch: Partial<ResearchState>): WorldState => ({ ...w, research: { ...w.research, ...patch } });
const withMood = (w: WorldState, id: ColonistId, patch: Partial<MoodState>): WorldState => ({
  ...w,
  moodById: { ...w.moodById, [id]: { ...must(w.moodById[id]), ...patch } },
});
/** 개편 R1: colonists never die — a downed colonist keeps its research priority and mood. */
const down = (w: WorldState, id: ColonistId): WorldState => ({ ...w, lifeById: { ...w.lifeById, [id]: 'incapacitated' } });

function withBuilding(w: WorldState, kind: BuildingKindId, pos: TilePos): { world: WorldState; id: number } {
  const r = placeBuildingBlueprint(w.map, kind, pos, 0, cfg.map, cfg.build);
  const id = w.map.nextBuildingSeq;
  const map0: MapState = completeBlueprint(r.map, must(r.placed), cfg.build);
  const map = { ...map0, ...computeRooms(map0, cfg.map, cfg.build) };
  return { world: { ...w, map, nav: buildNav(map, cfg), powerGrid: computePowerGrid(map, cfg.build, cfg.power) }, id };
}
function withBlueprintOnly(w: WorldState, kind: BuildingKindId, pos: TilePos): WorldState {
  const r = placeBuildingBlueprint(w.map, kind, pos, 0, cfg.map, cfg.build);
  expect(r.placed).not.toBeNull();
  return { ...w, map: r.map };
}

// ---------------------------------------------------------------------------
// Oracles (RES-11 status, RES-30 row) — spelled out from the spec, config-driven.
// ---------------------------------------------------------------------------

function statusOracle(state: ResearchState, id: ResearchNodeId): ResearchNodeStatus {
  if (state.completed.includes(id)) return 'completed';
  if (state.activeId === id) return 'active';
  if (nodes[id].milestoneLocked) return 'lockedByMilestone';
  if (nodes[id].prerequisites.some((p) => !state.completed.includes(p))) return 'prerequisitesMissing';
  return 'available';
}

function rowOracle(state: ResearchState, id: ResearchNodeId): ResearchNodeRowModel {
  const spec = nodes[id];
  const status = statusOracle(state, id);
  return {
    nodeId: id,
    status,
    progress: Math.floor(status === 'completed' ? spec.cost : (state.progressById[id] ?? 0)),
    cost: spec.cost,
    unlocks: BUILDING_KIND_IDS.filter((k) => cfg.build.buildings[k].requiredResearch === id),
    upcomingUnlockKeys: spec.upcomingUnlockKeys,
    upcomingUnlockWeek: spec.upcomingUnlockWeek,
    missingPrerequisites:
      status === 'prerequisitesMissing' ? spec.prerequisites.filter((p) => !state.completed.includes(p)) : [],
    selectable: status === 'available',
  };
}

const researchWorkType = cfg.work.research.workType;
const benchKind = must(cfg.research.benchKinds[0]);

// ---------------------------------------------------------------------------
// RES-30 연구 tab
// ---------------------------------------------------------------------------

describe('RES-30 연구 tab model', () => {
  it('exports the ResearchMoodUiApi functions', () => {
    for (const fn of [
      'researchTabModel',
      'researchNodeTapCommands',
      'researchStopCommands',
      'productionTabModel',
      'mealTargetCommands',
      'rosterMoodBand',
      'colonistMoodModel',
      'facilityCatalogEntries',
    ] as const) {
      expect(typeof ui[fn], fn).toBe('function');
    }
  });

  it('RES-30 groups in RESEARCH_GROUP_IDS order, rows in RESEARCH_NODE_IDS order; every node exactly once', () => {
    const m = ui.researchTabModel(BASE, cfg);
    expect(m.groups.map((g) => g.group)).toEqual(RESEARCH_GROUP_IDS);
    for (const g of m.groups) {
      expect(g.nodes.map((r) => r.nodeId), g.group).toEqual(RESEARCH_NODE_IDS.filter((id) => nodes[id].group === g.group));
    }
    expect(m.groups.flatMap((g) => g.nodes.map((r) => r.nodeId)).sort()).toEqual([...RESEARCH_NODE_IDS].sort());
  });

  it('RES-30 / RES-11 fresh rows: roots available, children prerequisitesMissing, the milestone node 4주차', () => {
    const rows = ui.researchTabModel(BASE, cfg).groups.flatMap((g) => g.nodes);
    for (const r of rows) expect(r, r.nodeId).toEqual(rowOracle(BASE.research, r.nodeId));
    const row = (id: ResearchNodeId) => must(rows.find((r) => r.nodeId === id));
    expect(row(ROOT)).toMatchObject({ status: 'available', selectable: true, progress: 0, missingPrerequisites: [] });
    expect(row(CHILD)).toMatchObject({
      status: 'prerequisitesMissing',
      selectable: false,
      missingPrerequisites: nodes[CHILD].prerequisites,
    });
    expect(row(MILESTONE)).toMatchObject({ status: 'lockedByMilestone', selectable: false, missingPrerequisites: [] });
  });

  it('RES-04 / RES-05 unlocks = buildConfig requiredResearch (BUILDING_KIND_IDS order); upcoming keys + week', () => {
    const rows = ui.researchTabModel(BASE, cfg).groups.flatMap((g) => g.nodes);
    for (const id of RESEARCH_NODE_IDS) {
      const r = must(rows.find((x) => x.nodeId === id));
      expect(r.unlocks, id).toEqual(BUILDING_KIND_IDS.filter((k) => cfg.build.buildings[k].requiredResearch === id));
      expect(r.upcomingUnlockKeys, id).toEqual(nodes[id].upcomingUnlockKeys);
      expect(r.upcomingUnlockWeek, id).toBe(nodes[id].upcomingUnlockWeek);
    }
    // At least one node unlocks a real building in W2-4 (RES-04) — guards the oracle against an empty match.
    expect(rows.some((r) => r.unlocks.length > 0)).toBe(true);
  });

  it('RES-30 progress shows floor(RP); completed shows cost / cost; partly completed prerequisites list only the missing', () => {
    const rp = nodes[ROOT2].cost / 3 + 0.7;
    const w = withResearch(BASE, { completed: [ROOT], progressById: { [ROOT2]: rp }, activeId: ROOT2 });
    const rows = ui.researchTabModel(w, cfg).groups.flatMap((g) => g.nodes);
    for (const r of rows) expect(r, r.nodeId).toEqual(rowOracle(w.research, r.nodeId));
    expect(must(rows.find((r) => r.nodeId === ROOT))).toMatchObject({ status: 'completed', progress: nodes[ROOT].cost });
    expect(must(rows.find((r) => r.nodeId === ROOT2))).toMatchObject({ status: 'active', progress: Math.floor(rp), selectable: false });
  });

  it('RES-30 header: none -> zeros; active -> floor(RP) / cost and the unfloored ratio', () => {
    expect(ui.researchTabModel(BASE, cfg).header).toMatchObject({ activeId: null, progress: 0, cost: 0, ratio: 0 });
    const rp = nodes[ROOT].cost / 4 + 0.6;
    const w = withResearch(BASE, { progressById: { [ROOT]: rp }, activeId: ROOT });
    expect(ui.researchTabModel(w, cfg).header).toMatchObject({
      activeId: ROOT,
      progress: Math.floor(rp),
      cost: nodes[ROOT].cost,
      ratio: rp / nodes[ROOT].cost,
    });
  });

  it('RES-30 warning badges: 연구대 없음 until a completed bench exists (a blueprint does not count)', () => {
    expect(ui.researchTabModel(BASE, cfg).header.noBench).toBe(true);
    expect(ui.researchTabModel(withBlueprintOnly(BASE, benchKind, at(3, 2)), cfg).header.noBench).toBe(true);
    expect(ui.researchTabModel(withBuilding(BASE, benchKind, at(3, 2)).world, cfg).header.noBench).toBe(false);
  });

  it('RES-30 warning badges: 연구 담당 없음 when no living colonist has a research priority > 0', () => {
    const prio = (w: WorldState, id: ColonistId, p: number): WorldState => ({
      ...w,
      workPrioritiesById: { ...w.workPrioritiesById, [id]: { ...must(w.workPrioritiesById[id]), [researchWorkType]: p } },
    });
    const anyone = BASE.colonistIds.some((id) => must(BASE.workPrioritiesById[id])[researchWorkType] > 0);
    expect(ui.researchTabModel(BASE, cfg).header.noResearcher).toBe(!anyone);
    let none = BASE;
    for (const id of BASE.colonistIds) none = prio(none, id, cfg.work.priorityRange.min);
    expect(ui.researchTabModel(none, cfg).header.noResearcher).toBe(true);
    const one = prio(none, 'c2', cfg.work.priorityRange.max);
    expect(ui.researchTabModel(one, cfg).header.noResearcher).toBe(false);
    expect(ui.researchTabModel(down(one, 'c2'), cfg).header.noResearcher).toBe(false);
  });

  it('RES-30 row tap: available -> setActiveResearch; every other status (and an unknown id) -> []', () => {
    const w = withResearch(BASE, { completed: [ROOT], activeId: ROOT2 });
    const available = RESEARCH_NODE_IDS.filter((id) => statusOracle(w.research, id) === 'available');
    expect(available.length).toBeGreaterThan(0);
    for (const id of RESEARCH_NODE_IDS) {
      const expected = statusOracle(w.research, id) === 'available' ? [{ type: 'setActiveResearch', nodeId: id }] : [];
      expect(ui.researchNodeTapCommands(w, id, cfg), id).toEqual(expected);
    }
    expect(ui.researchNodeTapCommands(w, ROOT, cfg)).toEqual([]);
    expect(ui.researchNodeTapCommands(w, ROOT2, cfg)).toEqual([]);
    expect(ui.researchNodeTapCommands(w, MILESTONE, cfg)).toEqual([]);
    expect(ui.researchNodeTapCommands(w, 'noSuchNode' as ResearchNodeId, cfg)).toEqual([]);
  });

  it('RES-30 [중단]: active -> setActiveResearch null; none -> []', () => {
    expect(ui.researchStopCommands(BASE)).toEqual([]);
    expect(ui.researchStopCommands(withResearch(BASE, { activeId: ROOT }))).toEqual([{ type: 'setActiveResearch', nodeId: null }]);
  });

  it('pure: inputs are never mutated', () => {
    const w = withResearch(BASE, { completed: [ROOT], progressById: { [ROOT2]: 1 }, activeId: ROOT2 });
    deepFreeze(w.research);
    const before = JSON.stringify(w.research);
    ui.researchTabModel(w, cfg);
    ui.researchNodeTapCommands(w, CHILD, cfg);
    ui.researchStopCommands(w);
    expect(JSON.stringify(w.research)).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// RES-32 [설비 ▸] catalog locks
// ---------------------------------------------------------------------------

describe('RES-32 facility catalog locks', () => {
  const entryOracle = (w: WorldState, kind: BuildingKindId) => {
    const req = cfg.build.buildings[kind].requiredResearch;
    const locked = req !== null && !w.research.completed.includes(req as ResearchNodeId);
    return { kind, locked, requiredNode: locked ? req : null };
  };

  it('RES-32 entries follow view.facilityCatalog order; locked = requiredResearch not completed', () => {
    for (const category of FACILITY_CATEGORY_IDS) {
      const entries = ui.facilityCatalogEntries(BASE, category, cfg, view);
      expect(entries.map((e) => e.kind), category).toEqual(view.facilityCatalog[category].kinds);
      expect(entries, category).toEqual(view.facilityCatalog[category].kinds.map((k) => entryOracle(BASE, k)));
    }
    const all = FACILITY_CATEGORY_IDS.flatMap((c) => ui.facilityCatalogEntries(BASE, c, cfg, view));
    expect(all.some((e) => e.locked)).toBe(true);
    expect(all.some((e) => !e.locked)).toBe(true);
  });

  it('RES-32 completing a node unlocks exactly the kinds that require it; everything completed -> nothing locked', () => {
    const gated = must(BUILDING_KIND_IDS.find((k) => cfg.build.buildings[k].requiredResearch !== null));
    const node = cfg.build.buildings[gated].requiredResearch as ResearchNodeId;
    const w = withResearch(BASE, { completed: [node] });
    for (const category of FACILITY_CATEGORY_IDS) {
      expect(ui.facilityCatalogEntries(w, category, cfg, view), category).toEqual(
        view.facilityCatalog[category].kinds.map((k) => entryOracle(w, k)),
      );
    }
    const done = withResearch(BASE, { completed: [...RESEARCH_NODE_IDS] });
    const all = FACILITY_CATEGORY_IDS.flatMap((c) => ui.facilityCatalogEntries(done, c, cfg, view));
    expect(all.every((e) => !e.locked && e.requiredNode === null)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// RES-40 / RES-41 생산 tab
// ---------------------------------------------------------------------------

describe('RES-40 생산 tab / R3 FOOD-56 4-row meal target', () => {
  const stoveKinds = BUILDING_KIND_IDS.filter((k) => cfg.food.stoves[k] !== undefined);
  const stoveKind = must(stoveKinds[0]);
  const rows = (w: WorldState) =>
    RECIPE_IDS.map((meal) => ({
      meal,
      stock: worldModule.mealStock(w, cfg.food.recipes[meal].product),
      target: w.mealTargets[meal],
      cooking: worldModule.inProgressCookCount(w, meal),
      kitchenOnly: cfg.food.recipes[meal].requiresKitchen,
    }));

  function kitchen(): { world: WorldState; a: number; b: number } {
    const s1 = withBuilding(BASE, stoveKind, at(2, 0));
    const s2 = withBuilding(s1.world, stoveKind, at(-4, -4));
    return { world: s2.world, a: s1.id, b: s2.id };
  }

  it('RES-40 no stove: empty state names the first still-locked stove research (else null); targets always 4 rows', () => {
    const firstLocked = (w: WorldState): ResearchNodeId | null => {
      for (const k of stoveKinds) {
        const req = cfg.build.buildings[k].requiredResearch;
        if (req !== null && !w.research.completed.includes(req as ResearchNodeId)) return req as ResearchNodeId;
      }
      return null;
    };
    expect(firstLocked(BASE)).not.toBeNull();
    expect(ui.productionTabModel(BASE, cfg)).toEqual({
      targets: rows(BASE),
      cards: [],
      emptyHint: { needsResearch: firstLocked(BASE) },
    });
    const unlocked = withResearch(BASE, { completed: [...RESEARCH_NODE_IDS] });
    expect(ui.productionTabModel(unlocked, cfg)).toMatchObject({ cards: [], emptyHint: { needsResearch: null } });
    expect(ui.productionTabModel(withBlueprintOnly(BASE, stoveKind, at(2, 0)), cfg).cards).toEqual([]);
  });

  it('FOOD-56 rows in RECIPE_IDS order (luxury → fine → simple → preserved): stock (hatch + ground) / target / cooking', () => {
    const w: WorldState = {
      ...BASE,
      storage: { ...BASE.storage, simpleMeal: 3 },
      mealTargets: { ...BASE.mealTargets, simpleMeal: 7 },
    };
    const m = ui.productionTabModel(w, cfg);
    expect(m.targets.map((r) => r.meal)).toEqual(['luxuryMeal', 'fineMeal', 'simpleMeal', 'preservedMeal']);
    expect(m.targets).toEqual(rows(w));
    expect(must(m.targets[2])).toMatchObject({ meal: 'simpleMeal', stock: 3, target: 7, cooking: 0 });
    expect(must(m.targets[0]).kitchenOnly).toBe(true);
    expect(must(m.targets[1]).kitchenOnly).toBe(false);
  });

  it('RES-40 cards = completed stoves (kind order, id ascending) = the stove sheet (R3: no bill order)', () => {
    const k = kitchen();
    const m = ui.productionTabModel(k.world, cfg);
    expect(m.emptyHint).toBeNull();
    expect(m.cards.map((c) => c.stove.id)).toEqual([k.a, k.b]);
    expect(must(m.cards[0])).toEqual({ stove: must(stoveUi.stoveSheetModel(k.world, k.a, cfg)) });
  });

  it('FOOD-56 -/+ : setMealTarget ± step clamped to [0, maxTarget]; an unchanged target -> []', () => {
    const step = VIEW_CONFIG.mealTargets.step;
    const max = cfg.food.cooking.maxTarget;
    const w: WorldState = { ...BASE, mealTargets: { luxuryMeal: 0, fineMeal: max, simpleMeal: 5, preservedMeal: 0 } };
    expect(ui.mealTargetCommands(w, 'simpleMeal', 1, cfg, VIEW_CONFIG)).toEqual([
      { type: 'setMealTarget', meal: 'simpleMeal', target: 5 + step },
    ]);
    expect(ui.mealTargetCommands(w, 'simpleMeal', -1, cfg, VIEW_CONFIG)).toEqual([
      { type: 'setMealTarget', meal: 'simpleMeal', target: 5 - step },
    ]);
    expect(ui.mealTargetCommands(w, 'luxuryMeal', -1, cfg, VIEW_CONFIG)).toEqual([]);
    expect(ui.mealTargetCommands(w, 'fineMeal', 1, cfg, VIEW_CONFIG)).toEqual([]);
    const big = { ...VIEW_CONFIG, mealTargets: { step: max * 2 } };
    expect(ui.mealTargetCommands(w, 'simpleMeal', 1, cfg, big)).toEqual([{ type: 'setMealTarget', meal: 'simpleMeal', target: max }]);
    expect(ui.mealTargetCommands(w, 'simpleMeal', -1, cfg, big)).toEqual([{ type: 'setMealTarget', meal: 'simpleMeal', target: 0 }]);
  });
});

// ---------------------------------------------------------------------------
// MOOD-40 / MOOD-41
// ---------------------------------------------------------------------------

describe('MOOD-40 roster ring band', () => {
  const { goodAtOrAbove, warnAtOrAbove } = cfg.mood.band;
  const bandOracle = (mood: number): MoodBand => (mood >= goodAtOrAbove ? 'good' : mood >= warnAtOrAbove ? 'warn' : 'critical');

  it('MOOD-22 boundaries (unrounded mood): good >= goodAtOrAbove, warn >= warnAtOrAbove, else critical', () => {
    for (const mood of [100, goodAtOrAbove, goodAtOrAbove - 0.01, warnAtOrAbove, warnAtOrAbove - 0.01, 0]) {
      const w = withMood(BASE, 'c1', { mood });
      expect(ui.rosterMoodBand(w, 'c1', cfg), String(mood)).toBe(bandOracle(mood));
    }
    expect(bandOracle(goodAtOrAbove - 0.01)).toBe('warn');
    expect(bandOracle(warnAtOrAbove - 0.01)).toBe('critical');
  });

  it('MOOD-40 incapacitated still shows its band; unknown -> null', () => {
    const down: WorldState = { ...withMood(BASE, 'c3', { mood: 0 }), lifeById: { ...BASE.lifeById, c3: 'incapacitated' } };
    expect(ui.rosterMoodBand(down, 'c3', cfg)).toBe('critical');
    expect(ui.rosterMoodBand(BASE, 'c9', cfg)).toBeNull();
  });
});

describe('MOOD-41 colonist mood block', () => {
  it('MOOD-41 rounded mood / band / rounded target / trend / chips from the world queries', () => {
    const tick = BASE.tick + 5;
    let w: WorldState = { ...BASE, tick };
    w = withMood(w, 'c1', {
      mood: 41.6,
      memoryUntilTick: { ...NO_MEMORIES, ateFineMeal: tick + 2 * tph + 1, sleptOnFloor: tick + 1 },
    });
    const m = must(ui.colonistMoodModel(w, 'c1', cfg));
    const factors = worldApi.getColonistMoodFactors(w, 'c1', cfg);
    const target = must(worldApi.getColonistMoodTarget(w, 'c1', cfg));
    expect(m.colonistId).toBe('c1');
    expect(m.mood).toBe(42);
    expect(m.band).toBe(ui.rosterMoodBand(w, 'c1', cfg));
    expect(m.target).toBe(Math.round(target));
    expect(m.trend).toBe(target > 41.6 ? 'up' : target < 41.6 ? 'down' : 'steady');
    expect(m.critical).toBe(false);
    expect(m.factors.map((f) => f.id)).toEqual(factors.map((f) => f.id));
    expect(m.factors.map((f) => f.id)).toEqual(MOOD_FACTOR_IDS.filter((id) => m.factors.some((f) => f.id === id)));
    expect(m.factors.every((f) => f.value !== 0)).toBe(true);
    expect(must(m.factors.find((f) => f.id === 'ateFineMeal'))).toEqual({
      id: 'ateFineMeal',
      value: cfg.mood.factors.ateFineMeal,
      hoursLeft: 3,
    });
    expect(must(m.factors.find((f) => f.id === 'sleptOnFloor')).hoursLeft).toBe(1);
    const memoryIds: readonly string[] = MOOD_MEMORY_IDS;
    for (const f of m.factors) if (!memoryIds.includes(f.id)) expect(f.hoursLeft, f.id).toBeNull();
  });

  it('MOOD-41 trend compares the unrounded target with the unrounded mood', () => {
    const target = must(worldApi.getColonistMoodTarget(BASE, 'c1', cfg));
    expect(must(ui.colonistMoodModel(withMood(BASE, 'c1', { mood: target }), 'c1', cfg)).trend).toBe('steady');
    if (target > 0) expect(must(ui.colonistMoodModel(withMood(BASE, 'c1', { mood: 0 }), 'c1', cfg)).trend).toBe('up');
    if (target < 100) expect(must(ui.colonistMoodModel(withMood(BASE, 'c1', { mood: 100 }), 'c1', cfg)).trend).toBe('down');
  });

  it('MOOD-41 an expired memory shows no chip; criticalLatched shows the warning', () => {
    const tick = BASE.tick + 10;
    const w = withMood({ ...BASE, tick }, 'c1', {
      mood: 10,
      criticalLatched: true,
      memoryUntilTick: { ...NO_MEMORIES, ateFineMeal: tick },
    });
    const m = must(ui.colonistMoodModel(w, 'c1', cfg));
    expect(m.factors.some((f) => f.id === 'ateFineMeal')).toBe(false);
    expect(m.critical).toBe(true);
    expect(m.band).toBe('critical');
  });

  it('MOOD-41 unknown -> null, a downed colonist still has a model; inputs are never mutated', () => {
    expect(ui.colonistMoodModel(down(BASE, 'c1'), 'c1', cfg)).not.toBeNull();
    expect(ui.colonistMoodModel(BASE, 'c9', cfg)).toBeNull();
    const w = withMood(BASE, 'c2', { mood: 33.3 });
    deepFreeze(w.moodById);
    const before = JSON.stringify(w.moodById);
    ui.colonistMoodModel(w, 'c2', cfg);
    ui.rosterMoodBand(w, 'c2', cfg);
    expect(JSON.stringify(w.moodById)).toBe(before);
  });
});
