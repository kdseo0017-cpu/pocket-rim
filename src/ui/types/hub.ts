import type { ViewConfig } from '../../data/viewConfig';
import type { OccupationKey, SchedulePresetId, ScheduleSlot, SkillId, SkillTalent } from '../../sim/ai/types';
import type { ItemCategory, ItemKindId } from '../../sim/items/types';
import type { ColonistId, SimCommand, SimConfig, WorkTypeId, WorldState } from '../../sim/world/types';
import type { FoodIndicatorModel } from './needsFood';

// ---------------------------------------------------------------------------
// Management hub ≡ (UX-13)
// ---------------------------------------------------------------------------

/**
 * Hub tabs (AI-40, W2-3; RES-30 W2-4): 정착민 · 연구 · 생산 · 물자 · 시스템 (연대기 P1c). UI order (UX-13). Labels <= 4
 * characters.
 */
export type HubTabId = 'colonists' | 'research' | 'production' | 'stock' | 'system';
export const HUB_TAB_IDS: readonly HubTabId[] = ['colonists', 'research', 'production', 'stock', 'system'];

/** Pages of the 정착민 tab (AI-41/42): 개인 · 작업 · 일과. */
export type ColonistsPageId = 'personal' | 'work' | 'schedule';
export const COLONISTS_PAGE_IDS: readonly ColonistsPageId[] = ['personal', 'work', 'schedule'];

/** RES-30 (W2-4) pages of the 연구 tab: one page (the sub-tab row is hidden). */
export type ResearchPageId = 'researchTree';
export const RESEARCH_PAGE_IDS: readonly ResearchPageId[] = ['researchTree'];

/** RES-40 (W2-4) pages of the 생산 tab: one page (the sub-tab row is hidden). */
export type ProductionPageId = 'productionBills';
export const PRODUCTION_PAGE_IDS: readonly ProductionPageId[] = ['productionBills'];

/** Pages of the 물자 tab (AI-43): 재고. */
export type StockPageId = 'inventory';
export const STOCK_PAGE_IDS: readonly StockPageId[] = ['inventory'];

/** Pages of the 시스템 tab. P0: 저장 · 개발자 (설정 · 지원 later). 개발자 only when HostConfig.debug.devTools. */
/** PR-W3-3B: 설정 (UX_V1 §A 시스템 = 저장 · 설정 · 지원 · 개발자; first setting = sound). */
export type SystemPageId = 'save' | 'settings' | 'developer';
export const SYSTEM_PAGE_IDS: readonly SystemPageId[] = ['save', 'settings', 'developer'];

export type HubPageId = ColonistsPageId | ResearchPageId | ProductionPageId | StockPageId | SystemPageId;

/** AI-40 pages of every tab, UI order (every HubPageId belongs to exactly one tab). */
export const HUB_PAGES_BY_TAB: Readonly<Record<HubTabId, readonly HubPageId[]>> = {
  colonists: COLONISTS_PAGE_IDS,
  research: RESEARCH_PAGE_IDS,
  production: PRODUCTION_PAGE_IDS,
  stock: STOCK_PAGE_IDS,
  system: SYSTEM_PAGE_IDS,
};

/**
 * AI-40 hub navigation, remembered for the session (App state, never saved): the open tab and the last page of every
 * tab. First open = 정착민 › 개인.
 */
export interface HubNav {
  readonly tab: HubTabId;
  readonly pageByTab: {
    readonly colonists: ColonistsPageId;
    readonly research: ResearchPageId;
    readonly production: ProductionPageId;
    readonly stock: StockPageId;
    readonly system: SystemPageId;
  };
}

/** AI-41 one skill row of 정착민 › 개인 (SKILL_IDS order). */
export interface SkillRowModel {
  readonly skill: SkillId;
  /** 0..maxLevel. */
  readonly level: number;
  readonly talent: SkillTalent;
  /** level >= getSkillCap(talent) (a level above the cap counts as the cap). Shown as MAX. */
  readonly atCap: boolean;
  /**
   * XP bar 0..1: below the cap xp / xpToNext[level]; at the cap xp / getSkillCapBuffer(talent) (buffer fill).
   * Clamped to [0, 1].
   */
  readonly progress: number;
}

/** AI-41 정착민 › 개인 identity + skills (needs / health / policy reuse colonistNeedsModel and the colonist sheet). */
export interface ColonistProfileModel {
  readonly colonistId: ColonistId;
  /** null = no generation info (old saves): shown as —. */
  readonly occupationKey: OccupationKey | null;
  readonly age: number | null;
  /** AI-32 flaw slot present -> the flaw preview badge (tooltip: revealed when traits arrive). */
  readonly hasFlaw: boolean;
  readonly skills: readonly SkillRowModel[];
}

/** AI-41 one column of 정착민 › 작업. */
export interface WorkGridColumn {
  readonly workType: WorkTypeId;
  /** A column the simulation has work for (tappable); otherwise dimmed + lock icon, taps ignored. */
  readonly active: boolean;
}

/** AI-41 one living colonist row: priorities in column order (0 = —). */
export interface WorkGridRow {
  readonly colonistId: ColonistId;
  readonly priorities: readonly number[];
}

export interface WorkGridModel {
  /** workTypeOrder without firefighting (OQ-111), in order. */
  readonly columns: readonly WorkGridColumn[];
  /** Living (not dead) colonists, colonistIds order. */
  readonly rows: readonly WorkGridRow[];
}

/** AI-42 one living colonist row of 정착민 › 일과. */
export interface ScheduleRowModel {
  readonly colonistId: ColonistId;
  /** Effective preset (getColonistSchedulePreset). */
  readonly preset: SchedulePresetId;
  /** config.ai.presets[preset] (24 slots, read only). */
  readonly slots: readonly ScheduleSlot[];
}

export interface ScheduleModel {
  /** getGameTime(world.tick).hour (current-time marker). */
  readonly currentHour: number;
  readonly rows: readonly ScheduleRowModel[];
}

/** AI-43 one item row of 물자 › 재고. */
export interface InventoryRowModel {
  readonly itemKind: ItemKindId;
  /** storage + ground stacks (carried units excluded). */
  readonly total: number;
  readonly storage: number;
  readonly ground: number;
  /**
   * Count-weighted freshness % (Math.round(100 × Σ freshness × amount / Σ amount) over storage (storageFreshness) and
   * ground stacks) of a perishable kind (spoilageGroup !== 'none') with total > 0; otherwise null.
   */
  readonly freshnessPct: number | null;
}

export interface InventoryCategoryModel {
  readonly category: ItemCategory;
  /** ITEM_KIND_IDS order; kinds with total 0 hidden except the material category (always all shown). */
  readonly rows: readonly InventoryRowModel[];
}

export interface InventoryModel {
  /** `[식량 n일]` at the top: the same model as foodIndicator. */
  readonly food: FoodIndicatorModel;
  /** ITEM_CATEGORIES order; a category without any row is omitted. */
  readonly categories: readonly InventoryCategoryModel[];
}

// ---------------------------------------------------------------------------
// W2-3 colony hub (P1a-05, AI-40~44) — implemented in src/ui/colonyHub.ts (phase 2)
// ---------------------------------------------------------------------------

export interface ColonyHubUiApi {
  /**
   * AI-40 first open: { tab: 'colonists', pageByTab: { colonists: 'personal', research: 'researchTree',
   * production: 'productionBills', stock: 'inventory', system: 'save' } } (W2-4: every tab starts on its first page).
   */
  initialHubNav(): HubNav;
  /** AI-40 switch tab, keeping every tab's last page. The open tab again -> the same object. */
  selectHubTab(nav: HubNav, tab: HubTabId): HubNav;
  /**
   * AI-40 open `page`: tab = the tab owning it (HUB_PAGES_BY_TAB), pageByTab[tab] = page. Already open -> the same
   * object. UX-02: the `[식량 n일]` tap = open the hub with selectHubPage(nav, 'inventory').
   */
  selectHubPage(nav: HubNav, page: HubPageId): HubNav;
  /** AI-40 the open page: nav.pageByTab[nav.tab]. */
  currentHubPage(nav: HubNav): HubPageId;
  /**
   * AI-41 colonist shown by 개인: `selected` when it is in colonistIds and not dead, else the first living colonist
   * (colonistIds order), else null.
   */
  defaultHubColonist(world: WorldState, selected: ColonistId | null): ColonistId | null;
  /** AI-41 개인 identity + skills; null for an unknown colonist. Missing W2-3 table entries read as none / 0 / null. */
  colonistProfileModel(world: WorldState, colonistId: ColonistId, config: SimConfig): ColonistProfileModel | null;
  /**
   * AI-41 작업 grid. active columns = the work types workConfig actually wires: designationWork[*].workType ∪
   * construction.workType ∪ hauling.workType ∪ growing.workType ∪ cooking.workType ∪ research.workType (RES-31, W2-4:
   * cooking · construction · growing · hauling · research).
   */
  workGridModel(world: WorldState, config: SimConfig): WorkGridModel;
  /**
   * AI-41 cell tap: an active column of a living colonist -> [setWorkPriority next] with next = p >= priorityRange.max
   * ? priorityRange.min : p + 1 (1 -> 2 -> 3 -> 4 -> 0 -> 1). Locked / non-grid column (firefighting), unknown or dead
   * colonist -> [].
   */
  workPriorityTapCommands(world: WorldState, colonistId: ColonistId, workType: WorkTypeId, config: SimConfig): readonly SimCommand[];
  /** AI-42 일과 rows (living colonists, colonistIds order) + the current hour. */
  scheduleModel(world: WorldState, config: SimConfig): ScheduleModel;
  /** AI-43 물자 › 재고. */
  inventoryModel(world: WorldState, config: SimConfig, view: ViewConfig): InventoryModel;
}
