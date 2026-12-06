/**
 * W2-4 research tab (RES-30), production tab (RES-40/41), facility catalog locks (RES-32) and mood view models
 * (MOOD-40/41).
 *
 * Pure (ARCH-03/04): no input mutation, no randomness, no clocks. Every number comes from `config` / `view`.
 * Contract: `ResearchMoodUiApi` in ./types.
 */

import type { FacilityCategoryId, ViewConfig } from '../data/viewConfig';
import type { BillMode } from '../sim/food/types';
import { BUILDING_KIND_IDS } from '../sim/map/types';
import type { BuildingId } from '../sim/map/types';
import { getMoodBand } from '../sim/mood';
import { MOOD_MEMORY_IDS } from '../sim/mood/types';
import type { MoodBand, MoodFactorId, MoodMemoryId } from '../sim/mood/types';
import {
  getResearchNodeStatus,
  getResearchProgress,
  isBuildingUnlocked,
  isResearchNodeId,
} from '../sim/research';
import { RESEARCH_GROUP_IDS, RESEARCH_NODE_IDS } from '../sim/research/types';
import type { ResearchNodeId } from '../sim/research/types';
import { getColonistMoodFactors, getColonistMoodTarget } from '../sim/world';
import type { ColonistId, SimCommand, SimConfig, WorldState } from '../sim/world/types';
import { stoveSheetModel } from './needsFood';
import type {
  ColonistMoodModel,
  FacilityCatalogEntryModel,
  MoodFactorChipModel,
  MoodTrend,
  ProductionCardModel,
  ProductionTabModel,
  ResearchGroupModel,
  ResearchHeaderModel,
  ResearchMoodUiApi,
  ResearchNodeRowModel,
  ResearchTabModel,
} from './types';

/** RES-30 one node row (RES-11 status, RES-04 unlocks, RES-05 display-only upcoming unlocks). */
function researchNodeRow(world: WorldState, nodeId: ResearchNodeId, config: SimConfig): ResearchNodeRowModel {
  const spec = config.research.nodes[nodeId];
  const status = getResearchNodeStatus(world.research, nodeId, config.research);
  return {
    nodeId,
    status,
    progress: Math.floor(
      status === 'completed' ? spec.cost : getResearchProgress(world.research, nodeId, config.research),
    ),
    cost: spec.cost,
    unlocks: BUILDING_KIND_IDS.filter((kind) => config.build.buildings[kind].requiredResearch === nodeId),
    upcomingUnlockKeys: spec.upcomingUnlockKeys,
    upcomingUnlockWeek: spec.upcomingUnlockWeek,
    missingPrerequisites:
      status === 'prerequisitesMissing'
        ? spec.prerequisites.filter((prerequisite) => !world.research.completed.includes(prerequisite))
        : [],
    selectable: status === 'available',
  };
}

/** RES-30 the 연구 tab: header + every group in RESEARCH_GROUP_IDS order, rows in RESEARCH_NODE_IDS order. */
export function researchTabModel(world: WorldState, config: SimConfig): ResearchTabModel {
  const research = world.research;
  const activeId = research.activeId;

  let progress = 0;
  let cost = 0;
  let ratio = 0;
  if (activeId !== null) {
    const raw = getResearchProgress(research, activeId, config.research);
    cost = config.research.nodes[activeId].cost;
    progress = Math.floor(raw);
    ratio = cost > 0 ? Math.min(1, Math.max(0, raw / cost)) : 0;
  }

  const benchKinds = config.research.benchKinds;
  const noBench = !Object.values(world.map.buildingsById).some((building) => benchKinds.includes(building.kind));
  const researchWorkType = config.work.research.workType;
  const noResearcher = !world.colonistIds.some(
    (id) => world.lifeById[id] !== 'dead' && (world.workPrioritiesById[id]?.[researchWorkType] ?? 0) > 0,
  );

  const header: ResearchHeaderModel = { activeId, progress, cost, ratio, noBench, noResearcher };

  const groups: ResearchGroupModel[] = RESEARCH_GROUP_IDS.map((group) => ({
    group,
    nodes: RESEARCH_NODE_IDS.filter((id) => config.research.nodes[id].group === group).map((id) =>
      researchNodeRow(world, id, config),
    ),
  }));

  return { header, groups };
}

/** RES-30 row tap: an 'available' node -> [setActiveResearch nodeId]; any other status or unknown id -> []. */
export function researchNodeTapCommands(
  world: WorldState,
  nodeId: ResearchNodeId,
  config: SimConfig,
): readonly SimCommand[] {
  if (!isResearchNodeId(nodeId)) return [];
  if (getResearchNodeStatus(world.research, nodeId, config.research) !== 'available') return [];
  return [{ type: 'setActiveResearch', nodeId }];
}

/** RES-30 [중단]: activeId !== null -> [setActiveResearch null]; else []. */
export function researchStopCommands(world: WorldState): readonly SimCommand[] {
  return world.research.activeId === null ? [] : [{ type: 'setActiveResearch', nodeId: null }];
}

/** RES-40 the 생산 tab: completed stove buildings (kind order, id ascending) + the empty state. */
export function productionTabModel(world: WorldState, config: SimConfig): ProductionTabModel {
  const cards: ProductionCardModel[] = [];
  for (const kind of BUILDING_KIND_IDS) {
    if (config.food.stoves[kind] === undefined) continue;
    const buildingIds = Object.values(world.map.buildingsById)
      .filter((building) => building.kind === kind)
      .map((building) => building.id)
      .sort((a, b) => a - b);
    for (const buildingId of buildingIds) {
      const stove = stoveSheetModel(world, buildingId, config);
      if (stove === null) continue;
      const order = stove.bills.map((_bill, index) => index + 1);
      cards.push({ stove, order });
    }
  }

  let emptyHint: ProductionTabModel['emptyHint'] = null;
  if (cards.length === 0) {
    let needsResearch: ResearchNodeId | null = null;
    for (const kind of BUILDING_KIND_IDS) {
      if (config.food.stoves[kind] === undefined) continue;
      const requiredResearch = config.build.buildings[kind].requiredResearch;
      if (!isBuildingUnlocked(world.research, requiredResearch)) {
        needsResearch = requiredResearch as ResearchNodeId;
        break;
      }
    }
    emptyHint = { needsResearch };
  }

  return { cards, emptyHint };
}

/** RES-41 ▲ / ▼: moveBill index + delta when the bill exists and the target index is inside the list. */
export function billMoveCommands(
  world: WorldState,
  buildingId: BuildingId,
  billId: number,
  delta: -1 | 1,
): readonly SimCommand[] {
  const bills = world.billsByBuildingId[String(buildingId)] ?? [];
  const index = bills.findIndex((bill) => bill.id === billId);
  if (index < 0) return [];
  const toIndex = index + delta;
  if (toIndex < 0 || toIndex > bills.length - 1) return [];
  return [{ type: 'moveBill', buildingId, billId, toIndex }];
}

/** RES-41 mode chip: setBillMode with a valid target; the same mode or a missing bill -> []. */
export function billModeCommands(
  world: WorldState,
  buildingId: BuildingId,
  billId: number,
  mode: BillMode,
): readonly SimCommand[] {
  const bills = world.billsByBuildingId[String(buildingId)] ?? [];
  const bill = bills.find((candidate) => candidate.id === billId);
  if (bill === undefined) return [];
  if (bill.mode === mode) return [];
  const target = mode === 'forever' ? 0 : Math.max(1, bill.target);
  return [{ type: 'setBillMode', buildingId, billId, mode, target }];
}

/** MOOD-40 roster ring colour: getMoodBand(current mood); null for an unknown or dead colonist. */
export function rosterMoodBand(world: WorldState, colonistId: ColonistId, config: SimConfig): MoodBand | null {
  if (!world.colonistIds.includes(colonistId)) return null;
  if (world.lifeById[colonistId] === 'dead') return null;
  const mood = world.moodById[colonistId];
  if (mood === undefined) return null;
  return getMoodBand(mood.mood, config.mood);
}

/** MOOD-41 mood block; null for an unknown or dead colonist. */
export function colonistMoodModel(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
): ColonistMoodModel | null {
  if (!world.colonistIds.includes(colonistId)) return null;
  if (world.lifeById[colonistId] === 'dead') return null;
  const state = world.moodById[colonistId];
  if (state === undefined) return null;
  const target = getColonistMoodTarget(world, colonistId, config);
  if (target === null) return null;

  const memoryIds: readonly MoodFactorId[] = MOOD_MEMORY_IDS;
  const factors: MoodFactorChipModel[] = getColonistMoodFactors(world, colonistId, config)
    .filter((factor) => factor.value !== 0)
    .map((factor) => {
      let hoursLeft: number | null = null;
      if (memoryIds.includes(factor.id)) {
        const until = state.memoryUntilTick[factor.id as MoodMemoryId];
        if (until !== null) {
          hoursLeft = Math.ceil((until - world.tick) / config.world.ticksPerGameHour);
        }
      }
      return { id: factor.id, value: factor.value, hoursLeft };
    });

  const mood = Math.round(state.mood);
  const band = getMoodBand(state.mood, config.mood);
  const trend: MoodTrend = target > state.mood ? 'up' : target < state.mood ? 'down' : 'steady';

  return {
    colonistId,
    mood,
    band,
    target: Math.round(target),
    trend,
    factors,
    critical: state.criticalLatched,
  };
}

/** RES-32 entries of one [설비 ▸] section, view.facilityCatalog[category].kinds order. */
export function facilityCatalogEntries(
  world: WorldState,
  category: FacilityCategoryId,
  config: SimConfig,
  view: ViewConfig,
): readonly FacilityCatalogEntryModel[] {
  return view.facilityCatalog[category].kinds.map((kind) => {
    const requiredResearch = config.build.buildings[kind].requiredResearch;
    const locked = !isBuildingUnlocked(world.research, requiredResearch);
    return {
      kind,
      locked,
      requiredNode: locked ? (requiredResearch as ResearchNodeId) : null,
    };
  });
}

const _api: ResearchMoodUiApi = {
  researchTabModel,
  researchNodeTapCommands,
  researchStopCommands,
  productionTabModel,
  billMoveCommands,
  billModeCommands,
  rosterMoodBand,
  colonistMoodModel,
  facilityCatalogEntries,
};
void _api;
