/**
 * Pure research domain (headless, W2-4). Implements `ResearchApi` (RES-10~14, RES-20, RES-24).
 *
 * ARCH-01: imports only its own modules (`./types`). ARCH-03: pure, deterministic, inputs never mutated (the same
 * state object comes back when nothing changes) and every balance number comes from the `ResearchConfig` argument.
 */
import { RESEARCH_NODE_IDS } from './types';
import type {
  ResearchApi,
  ResearchConfig,
  ResearchNodeId,
  ResearchNodeStatus,
  ResearchProgressResult,
  ResearchRateInput,
  ResearchSelectRejectReason,
  ResearchState,
} from './types';

/** RES-10: a fresh, empty colony research state. */
export function createResearchState(): ResearchState {
  return { completed: [], progressById: {}, activeId: null };
}

/** RES-01 type guard: `RESEARCH_NODE_IDS` includes `value`. */
export function isResearchNodeId(value: unknown): value is ResearchNodeId {
  return typeof value === 'string' && (RESEARCH_NODE_IDS as readonly string[]).includes(value);
}

/** RES-11 (first match): completed > active > lockedByMilestone > prerequisitesMissing > available. */
export function getResearchNodeStatus(state: ResearchState, id: ResearchNodeId, config: ResearchConfig): ResearchNodeStatus {
  if (state.completed.includes(id)) return 'completed';
  if (state.activeId === id) return 'active';
  const node = config.nodes[id];
  if (node.milestoneLocked) return 'lockedByMilestone';
  if (node.prerequisites.some((pre) => !state.completed.includes(pre))) return 'prerequisitesMissing';
  return 'available';
}

/** RES-11 displayed RP: completed -> cost; else the accumulated entry (or 0). */
export function getResearchProgress(state: ResearchState, id: ResearchNodeId, config: ResearchConfig): number {
  if (state.completed.includes(id)) return config.nodes[id].cost;
  return state.progressById[id] ?? 0;
}

/** RES-12/13 rejection (first match) for selecting / debug-completing `nodeId`, or null when allowed. */
export function getResearchSelectRejection(
  state: ResearchState,
  nodeId: unknown,
  config: ResearchConfig,
): ResearchSelectRejectReason | null {
  if (!isResearchNodeId(nodeId)) return 'unknownResearch';
  if (state.completed.includes(nodeId)) return 'alreadyResearched';
  const node = config.nodes[nodeId];
  if (node.milestoneLocked) return 'lockedByMilestone';
  if (node.prerequisites.some((pre) => !state.completed.includes(pre))) return 'prerequisitesMissing';
  return null;
}

/** RES-12 set the active node (null clears); progress and completed are kept untouched. */
export function setActiveResearchNode(state: ResearchState, nodeId: ResearchNodeId | null): ResearchState {
  if (state.activeId === nodeId) return state;
  return { ...state, activeId: nodeId };
}

/** RES-13 / RES-24 complete a node now: append, drop its progress entry, clear activeId if it was active. */
export function completeResearchNode(state: ResearchState, nodeId: ResearchNodeId): ResearchState {
  if (state.completed.includes(nodeId)) return state;
  const { [nodeId]: _removed, ...progressById } = state.progressById;
  void _removed;
  return {
    completed: [...state.completed, nodeId],
    progressById,
    activeId: state.activeId === nodeId ? null : state.activeId,
  };
}

/** RES-14: tier 0 (`null`) is always unlocked; otherwise the required node must be completed. */
export function isBuildingUnlocked(state: ResearchState, requiredResearch: string | null): boolean {
  return requiredResearch === null || (state.completed as readonly string[]).includes(requiredResearch);
}

/** RES-20 RP per game hour (base × work speed × penalty multipliers). */
export function getResearchRatePerHour(input: ResearchRateInput, config: ResearchConfig): number {
  return (
    config.speed.baseRpPerHour *
    input.workSpeed *
    (input.dirty ? config.speed.dirtyMultiplier : 1) *
    (input.dark ? config.speed.darkMultiplier : 1) *
    (input.temperatureOutOfRange ? config.speed.temperatureMultiplier : 1)
  );
}

/** RES-24 add `rp` to the active node; completes it when the cost is reached (overflow dropped). */
export function addResearchProgress(state: ResearchState, rp: number, config: ResearchConfig): ResearchProgressResult {
  if (!Number.isFinite(rp) || rp < 0) throw new RangeError(`Invalid research progress: ${rp}`);
  const activeId = state.activeId;
  if (activeId === null || rp === 0) return { state, completedNodeId: null };
  const progress = (state.progressById[activeId] ?? 0) + rp;
  if (progress >= config.nodes[activeId].cost) {
    return { state: completeResearchNode(state, activeId), completedNodeId: activeId };
  }
  return {
    state: { ...state, progressById: { ...state.progressById, [activeId]: progress } },
    completedNodeId: null,
  };
}

// Compile-time conformance check: every ResearchApi member is implemented with its contract signature.
const _api: ResearchApi = {
  createResearchState,
  isResearchNodeId,
  getResearchNodeStatus,
  getResearchProgress,
  getResearchSelectRejection,
  setActiveResearchNode,
  completeResearchNode,
  isBuildingUnlocked,
  getResearchRatePerHour,
  addResearchProgress,
};
void _api;
