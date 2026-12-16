import type { FacilityCategoryId, ViewConfig } from '../../data/viewConfig';
import type { RecipeId } from '../../sim/food/types';
import type { BuildingKindId } from '../../sim/map/types';
import type { MoodBand, MoodFactorId } from '../../sim/mood/types';
import type {
  ResearchGroupId,
  ResearchNodeId,
  ResearchNodeStatus,
  ResearchUpcomingUnlockKey,
} from '../../sim/research/types';
import type { ColonistId, SimCommand, SimConfig, WorldState } from '../../sim/world/types';
import type { StoveSheetModel } from './needsFood';

// ---------------------------------------------------------------------------
// W2-4 research tab (RES-30), production tab (RES-40/41), facility catalog locks (RES-32), mood (MOOD-40/41).
// View models only — implemented in src/ui/researchMood.ts (phase 2). Text comes from the i18n catalog (ARCH-17).
// ---------------------------------------------------------------------------

/** RES-30 head line of the 연구 tab. */
export interface ResearchHeaderModel {
  /** world.research.activeId; null -> "연구를 골라 주세요". */
  readonly activeId: ResearchNodeId | null;
  /** Math.floor(getResearchProgress(active)); 0 when none. */
  readonly progress: number;
  /** nodes[active].cost; 0 when none. */
  readonly cost: number;
  /** Progress bar 0..1 = unfloored progress / cost (clamped); 0 when none. */
  readonly ratio: number;
  /** No completed building of research.benchKinds -> warning badge "연구대 없음" (display only). */
  readonly noBench: boolean;
  /** No living colonist with priority > 0 on work.research.workType -> warning badge "연구 담당 없음" (display only). */
  readonly noResearcher: boolean;
}

/** RES-30 one node row. */
export interface ResearchNodeRowModel {
  readonly nodeId: ResearchNodeId;
  /** RES-11 getResearchNodeStatus. */
  readonly status: ResearchNodeStatus;
  /** Math.floor(getResearchProgress) — a completed node shows cost / cost. */
  readonly progress: number;
  readonly cost: number;
  /** RES-04 building kinds whose buildConfig requiredResearch is this node, BUILDING_KIND_IDS order. */
  readonly unlocks: readonly BuildingKindId[];
  /** RES-05 display-only upcoming unlocks (config order) and their week tag ("3주차 예정"), null when none. */
  readonly upcomingUnlockKeys: readonly ResearchUpcomingUnlockKey[];
  readonly upcomingUnlockWeek: number | null;
  /** Prerequisites not completed yet, config order; [] unless status is 'prerequisitesMissing'. */
  readonly missingPrerequisites: readonly ResearchNodeId[];
  /** status === 'available' (a tap selects it); every other status only shows its tooltip. */
  readonly selectable: boolean;
}

/** RES-30 one display group (입문 · 전력 · 3주차 대비), RESEARCH_GROUP_IDS order; rows in RESEARCH_NODE_IDS order. */
export interface ResearchGroupModel {
  readonly group: ResearchGroupId;
  readonly nodes: readonly ResearchNodeRowModel[];
}

export interface ResearchTabModel {
  readonly header: ResearchHeaderModel;
  /** Every group, even when empty (none is in W2-4). */
  readonly groups: readonly ResearchGroupModel[];
}

/** RES-40 one production card: the W2-2 stove sheet model unchanged + 1-based order numbers of its bills. */
export interface ProductionCardModel {
  readonly stove: StoveSheetModel;
}

/**
 * Overhaul R3 FOOD-56 one row of the colony-wide 4-row meal target (RECIPE_IDS order = the order cooks are picked:
 * luxury → fine → simple → preserved).
 */
export interface MealTargetRowModel {
  readonly meal: RecipeId;
  /** world mealStock(meal product): hatch + ground / rack stacks + carried stacks. */
  readonly stock: number;
  /** world.mealTargets[meal]. */
  readonly target: number;
  /** inProgressCookCount(meal). */
  readonly cooking: number;
  /** food.recipes[meal].requiresKitchen. */
  readonly kitchenOnly: boolean;
}

export interface ProductionTabModel {
  /** FOOD-56 always 4 rows, RECIPE_IDS order. */
  readonly targets: readonly MealTargetRowModel[];
  /** Completed buildings of a food.stoves kind: kinds in BUILDING_KIND_IDS order, then building id ascending. */
  readonly cards: readonly ProductionCardModel[];
  /**
   * null when cards is not empty. Otherwise the empty state "생산 설비가 없어요" + needsResearch = the requiredResearch
   * of the first food.stoves kind (BUILDING_KIND_IDS order) that is still locked (RES-14), else null.
   */
  readonly emptyHint: { readonly needsResearch: ResearchNodeId | null } | null;
}

/** RES-32 one [설비 ▸] catalog entry. */
export interface FacilityCatalogEntryModel {
  readonly kind: BuildingKindId;
  /** !isBuildingUnlocked(world.research, buildConfig.buildings[kind].requiredResearch): dimmed + lock, tap = tooltip. */
  readonly locked: boolean;
  /** The required node shown on a locked entry; null when unlocked. */
  readonly requiredNode: ResearchNodeId | null;
}

/** MOOD-41 one active factor chip. */
export interface MoodFactorChipModel {
  readonly id: MoodFactorId;
  /** Signed value (`라벨 +N` green / `라벨 −N` red). */
  readonly value: number;
  /** Memory factors: ⌈(until − tick) / ticksPerGameHour⌉ game hours left (tooltip); other factors null. */
  readonly hoursLeft: number | null;
}

/** MOOD-41 trend arrow: unrounded target > mood 'up' (▲), < 'down' (▼), equal 'steady' (–). */
export type MoodTrend = 'up' | 'down' | 'steady';
export const MOOD_TRENDS: readonly MoodTrend[] = ['up', 'down', 'steady'];

/** MOOD-41 colonist sheet / 정착민 › 개인 mood block. */
export interface ColonistMoodModel {
  readonly colonistId: ColonistId;
  /** Math.round(moodById[id].mood). */
  readonly mood: number;
  /** MOOD-22 getMoodBand(current mood, unrounded). */
  readonly band: MoodBand;
  /** Math.round(getColonistMoodTarget). */
  readonly target: number;
  readonly trend: MoodTrend;
  /** getColonistMoodFactors order (MOOD_FACTOR_IDS), value !== 0 only. [] -> "특별한 일 없음". */
  readonly factors: readonly MoodFactorChipModel[];
  /** moodById[id].criticalLatched -> warning icon. */
  readonly critical: boolean;
}

export interface ResearchMoodUiApi {
  /** RES-30 the 연구 tab. */
  researchTabModel(world: WorldState, config: SimConfig): ResearchTabModel;
  /** RES-30 row tap: an 'available' node -> [setActiveResearch nodeId]; any other status (or unknown id) -> []. */
  researchNodeTapCommands(world: WorldState, nodeId: ResearchNodeId, config: SimConfig): readonly SimCommand[];
  /** RES-30 [중단]: activeId !== null -> [setActiveResearch null]; else []. */
  researchStopCommands(world: WorldState): readonly SimCommand[];
  /** RES-40 the 생산 tab. */
  productionTabModel(world: WorldState, config: SimConfig): ProductionTabModel;
  /**
   * Overhaul R3 FOOD-56 row -/+ : [setMealTarget meal clamp(target + delta × view.mealTargets.step, 0, maxTarget)];
   * an unchanged target -> [] (RES-41 bill order / mode commands are deleted with bills).
   */
  mealTargetCommands(world: WorldState, meal: RecipeId, delta: -1 | 1, config: SimConfig, view: ViewConfig): readonly SimCommand[];
  /** MOOD-40 roster ring colour: getMoodBand(current mood); null for an unknown or dead colonist (death mark wins). */
  rosterMoodBand(world: WorldState, colonistId: ColonistId, config: SimConfig): MoodBand | null;
  /** MOOD-41 mood block; null for an unknown or dead colonist. */
  colonistMoodModel(world: WorldState, colonistId: ColonistId, config: SimConfig): ColonistMoodModel | null;
  /** RES-32 entries of one [설비 ▸] section, view.facilityCatalog[category].kinds order. */
  facilityCatalogEntries(
    world: WorldState,
    category: FacilityCategoryId,
    config: SimConfig,
    view: ViewConfig,
  ): readonly FacilityCatalogEntryModel[];
}
