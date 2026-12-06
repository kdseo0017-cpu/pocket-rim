/**
 * W2-3 colony hub view models (P1a-05, AI-40~43): hub navigation, 정착민 › 개인 · 작업 · 일과, 물자 › 재고.
 *
 * Pure (ARCH-03/04): no input mutation, no randomness, no clocks. Every number comes from `config` / `view`.
 * Contract: `ColonyHubUiApi` in ./types.ts.
 */

import type { ViewConfig } from '../data/viewConfig';
import { getSkillCap, getSkillCapBuffer, SKILL_IDS } from '../sim/ai';
import type { SkillTalent } from '../sim/ai/types';
import { ITEM_CATEGORIES, ITEM_KIND_IDS } from '../sim/items/types';
import { getGameTime } from '../sim/world';
import type { ColonistId, SimCommand, SimConfig, WorkTypeId, WorldState } from '../sim/world/types';
import { foodIndicator } from './needsFood';
import { HUB_PAGES_BY_TAB, HUB_TAB_IDS } from './types';
import type {
  ColonistProfileModel,
  HubNav,
  HubPageId,
  HubTabId,
  InventoryCategoryModel,
  InventoryModel,
  InventoryRowModel,
  ScheduleModel,
  ScheduleRowModel,
  SkillRowModel,
  WorkGridModel,
  WorkGridRow,
} from './types';

/** AI-40 first open: 정착민 › 개인 (every tab starts on its first page). */
export function initialHubNav(): HubNav {
  return {
    tab: 'colonists',
    pageByTab: {
      colonists: 'personal',
      research: 'researchTree',
      production: 'productionBills',
      stock: 'inventory',
      system: 'save',
    },
  };
}

/** AI-40 switch tab, keeping every tab's last page. The open tab again -> the same object. */
export function selectHubTab(nav: HubNav, tab: HubTabId): HubNav {
  if (nav.tab === tab) return nav;
  return { ...nav, tab };
}

/** AI-40 open `page`: tab = the tab owning it (HUB_PAGES_BY_TAB). Already open -> the same object. */
export function selectHubPage(nav: HubNav, page: HubPageId): HubNav {
  const owner = HUB_TAB_IDS.find((tab) => (HUB_PAGES_BY_TAB[tab] as readonly HubPageId[]).includes(page));
  if (owner === undefined) return nav;
  if (nav.tab === owner && nav.pageByTab[owner] === page) return nav;
  return { ...nav, tab: owner, pageByTab: { ...nav.pageByTab, [owner]: page } };
}

/** AI-40 the open page: nav.pageByTab[nav.tab]. */
export function currentHubPage(nav: HubNav): HubPageId {
  return nav.pageByTab[nav.tab];
}

/** AI-41 colonist shown by 개인: the selected one when living, else the first living one, else null. */
export function defaultHubColonist(world: WorldState, selected: ColonistId | null): ColonistId | null {
  if (selected !== null && world.colonistIds.includes(selected) && world.lifeById[selected] !== 'dead') {
    return selected;
  }
  for (const id of world.colonistIds) {
    if (world.lifeById[id] !== 'dead') return id;
  }
  return null;
}

/** AI-41 개인 identity + skills; null for an unknown colonist. Missing entries read as none / 0 / null. */
export function colonistProfileModel(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
): ColonistProfileModel | null {
  if (!world.colonistIds.includes(colonistId)) return null;
  const profile = world.profileById[colonistId] ?? null;
  const levels = world.skillsById[colonistId];
  const talents = world.skillTalentsById[colonistId];
  const xps = world.skillXpById[colonistId];
  const skills: SkillRowModel[] = SKILL_IDS.map((skill) => {
    const level = levels?.[skill] ?? 0;
    const talent: SkillTalent = talents?.[skill] ?? 'none';
    const xp = xps?.[skill] ?? 0;
    const cap = getSkillCap(talent, config.ai);
    const atCap = level >= cap;
    const denom = atCap ? getSkillCapBuffer(talent, config.ai) : (config.ai.skill.xpToNext[level] ?? 0);
    const raw = denom > 0 ? xp / denom : xp > 0 ? 1 : 0;
    return { skill, level, talent, atCap, progress: Math.min(1, Math.max(0, raw)) };
  });
  return {
    colonistId,
    occupationKey: profile?.occupationKey ?? null,
    age: profile?.age ?? null,
    hasFlaw: profile?.flawTraitId != null,
    skills,
  };
}

/** AI-41 the work types the simulation wires work to (W2-3: cooking · construction · growing · hauling; W2-4: + research). */
function activeWorkTypes(config: SimConfig): ReadonlySet<WorkTypeId> {
  const work = config.work;
  const active = new Set<WorkTypeId>();
  for (const designation of Object.values(work.designationWork)) active.add(designation.workType);
  active.add(work.construction.workType);
  active.add(work.hauling.workType);
  active.add(work.growing.workType);
  active.add(work.cooking.workType);
  active.add(work.research.workType);
  return active;
}

/** AI-41 작업 grid: columns = workTypeOrder without firefighting; rows = living colonists. */
export function workGridModel(world: WorldState, config: SimConfig): WorkGridModel {
  const columns = config.work.workTypeOrder.filter((workType) => workType !== 'firefighting');
  const active = activeWorkTypes(config);
  const rows: WorkGridRow[] = [];
  for (const id of world.colonistIds) {
    if (world.lifeById[id] === 'dead') continue;
    const priorities = world.workPrioritiesById[id];
    rows.push({
      colonistId: id,
      priorities: columns.map((workType) => priorities?.[workType] ?? config.work.defaultPriority),
    });
  }
  return { columns: columns.map((workType) => ({ workType, active: active.has(workType) })), rows };
}

/** AI-41 cell tap: an active column of a living colonist -> [setWorkPriority next]; otherwise []. */
export function workPriorityTapCommands(
  world: WorldState,
  colonistId: ColonistId,
  workType: WorkTypeId,
  config: SimConfig,
): readonly SimCommand[] {
  if (!world.colonistIds.includes(colonistId)) return [];
  if (world.lifeById[colonistId] === 'dead') return [];
  if (!activeWorkTypes(config).has(workType)) return [];
  const { min, max } = config.work.priorityRange;
  const current = world.workPrioritiesById[colonistId]?.[workType] ?? config.work.defaultPriority;
  return [{ type: 'setWorkPriority', colonistId, workType, priority: current >= max ? min : current + 1 }];
}

/** AI-42 일과 rows (living colonists) + the current hour marker. */
export function scheduleModel(world: WorldState, config: SimConfig): ScheduleModel {
  const rows: ScheduleRowModel[] = [];
  for (const id of world.colonistIds) {
    if (world.lifeById[id] === 'dead') continue;
    const preset = world.schedulePresetById[id] ?? config.ai.defaultPreset;
    rows.push({ colonistId: id, preset, slots: config.ai.presets[preset] });
  }
  return { currentHour: getGameTime(world.tick, config.world).hour, rows };
}

/** AI-43 물자 › 재고: the food header + per-category item rows. */
export function inventoryModel(world: WorldState, config: SimConfig, view: ViewConfig): InventoryModel {
  const food = foodIndicator(world, config, view);
  const ground = new Map<string, { amount: number; weighted: number }>();
  for (const item of Object.values(world.items)) {
    const entry = ground.get(item.itemKind) ?? { amount: 0, weighted: 0 };
    entry.amount += item.amount;
    entry.weighted += (item.freshness ?? 1) * item.amount;
    ground.set(item.itemKind, entry);
  }
  const categories: InventoryCategoryModel[] = [];
  for (const category of ITEM_CATEGORIES) {
    const rows: InventoryRowModel[] = [];
    for (const itemKind of ITEM_KIND_IDS) {
      if (config.item.items[itemKind].category !== category) continue;
      const storage = world.storage[itemKind] ?? 0;
      const stack = ground.get(itemKind);
      const groundAmount = stack?.amount ?? 0;
      const total = storage + groundAmount;
      if (category !== 'material' && total === 0) continue;
      let freshnessPct: number | null = null;
      if (config.item.items[itemKind].spoilageGroup !== 'none' && total > 0) {
        const weighted = storage * (world.storageFreshness[itemKind] ?? 1) + (stack?.weighted ?? 0);
        freshnessPct = Math.round((100 * weighted) / total);
      }
      rows.push({ itemKind, total, storage, ground: groundAmount, freshnessPct });
    }
    if (rows.length === 0) continue;
    categories.push({ category, rows });
  }
  return { food, categories };
}
