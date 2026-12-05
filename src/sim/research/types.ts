/**
 * Research contract (headless, W2-4). SSOT: `docs/spec/research.md` (RES-xx).
 *
 * The basic research tree (12 nodes, RES-01~05), the colony research state (RES-10/11), selection / debug completion
 * validation (RES-12/13), the building unlock check (RES-14), the RP/h formula (RES-20) and progress / completion
 * (RES-24).
 *
 * ARCH-01: this domain imports only its own modules (`./x`) — never `../world`, `../map`, `../power`, `../food` or
 * `../temp`. The world derives every condition (work speed, dirty / dark / temperature flags) and passes plain
 * booleans / numbers. Building kinds are plain strings here (`requiredResearch` is MAP-50 metadata the world reads);
 * the world-only research settings (bench kinds, light sources, session length) are typed on the world side
 * (`ResearchWorldConfig`, src/sim/world/types/config.ts).
 * All functions are pure (inputs never mutated, the same object back when nothing changes), deterministic and take
 * every number from `ResearchConfig` (ARCH-03). No randomness (research.md §7).
 */

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

/** RES-01 the 12 basic research nodes. RESEARCH_NODE_IDS order = display / iteration order. */
export type ResearchNodeId =
  | 'electricCooking'
  | 'woodFiredPower'
  | 'basicCrafting'
  | 'climateControl'
  | 'componentCrafting'
  | 'solarPower'
  | 'windPower'
  | 'baseDefense'
  | 'warningRadar'
  | 't2LightArms'
  | 't2BasicArmor'
  | 'medicineRefining';
export const RESEARCH_NODE_IDS: readonly ResearchNodeId[] = [
  'electricCooking',
  'woodFiredPower',
  'basicCrafting',
  'climateControl',
  'componentCrafting',
  'solarPower',
  'windPower',
  'baseDefense',
  'warningRadar',
  't2LightArms',
  't2BasicArmor',
  'medicineRefining',
];

/** RES-01 hub display groups (입문 · 전력 · 3주차 대비), display order. */
export type ResearchGroupId = 'intro' | 'power' | 'week3Prep';
export const RESEARCH_GROUP_IDS: readonly ResearchGroupId[] = ['intro', 'power', 'week3Prep'];

/** RES-11 node status (완료 · 진행중 · 연구가능 · 선행미달 · 4주차잠금). Derived, never saved. */
export type ResearchNodeStatus = 'completed' | 'active' | 'available' | 'prerequisitesMissing' | 'lockedByMilestone';
export const RESEARCH_NODE_STATUSES: readonly ResearchNodeStatus[] = [
  'completed',
  'active',
  'available',
  'prerequisitesMissing',
  'lockedByMilestone',
];

/** RES-12/13 rejection reasons, in check order (first match wins). The world reports them as `commandRejected`. */
export type ResearchSelectRejectReason =
  | 'unknownResearch'
  | 'alreadyResearched'
  | 'lockedByMilestone'
  | 'prerequisitesMissing';
export const RESEARCH_SELECT_REJECT_REASONS: readonly ResearchSelectRejectReason[] = [
  'unknownResearch',
  'alreadyResearched',
  'lockedByMilestone',
  'prerequisitesMissing',
];

/**
 * RES-05 display-only unlock keys (i18n keys, ARCH-17) for content that is not in the registries yet (week 3 / 4).
 * The simulation never reads them; the hub shows them with a "N주차 예정" tag. The PR adding the content deletes the
 * key and sets `requiredResearch` on the real building / item instead.
 */
export type ResearchUpcomingUnlockKey =
  | 'basicWorkbench'
  | 'combatLocker'
  | 'workClothesT1'
  | 'sidearmPistolT1'
  | 'standardAmmo'
  | 'tools'
  | 'equipmentRepair'
  | 'partsMachining'
  | 'windTurbine'
  | 'sharedBatteryUnlock'
  | 'barbedWire'
  | 'reinforcedBarricade'
  | 'firingPlatform'
  | 'warningRadar'
  | 'standardCarbine'
  | 'huntingRifle'
  | 'thermalPack'
  | 'lightBodyArmor'
  | 'helmet'
  | 'medicineRefinery'
  | 'medicine'
  | 'hemostaticPack'
  | 'sterileTile';
export const RESEARCH_UPCOMING_UNLOCK_KEYS: readonly ResearchUpcomingUnlockKey[] = [
  'basicWorkbench',
  'combatLocker',
  'workClothesT1',
  'sidearmPistolT1',
  'standardAmmo',
  'tools',
  'equipmentRepair',
  'partsMachining',
  'windTurbine',
  'sharedBatteryUnlock',
  'barbedWire',
  'reinforcedBarricade',
  'firingPlatform',
  'warningRadar',
  'standardCarbine',
  'huntingRifle',
  'thermalPack',
  'lightBodyArmor',
  'helmet',
  'medicineRefinery',
  'medicine',
  'hemostaticPack',
  'sterileTile',
];

// ---------------------------------------------------------------------------
// State (plain JSON, saved — WLD-89)
// ---------------------------------------------------------------------------

/** RES-10 colony-wide research state (`world.research`, saved from v9). */
export interface ResearchState {
  /** Completed node ids in completion order (appended, no duplicates). */
  readonly completed: readonly ResearchNodeId[];
  /**
   * Accumulated RP per node. Sparse: a node never progressed or already completed has no entry (= 0). Kept when the
   * active node switches (RES-12). Every value satisfies 0 < rp < nodes[id].cost.
   */
  readonly progressById: Readonly<Partial<Record<ResearchNodeId, number>>>;
  /** The active node, or null. */
  readonly activeId: ResearchNodeId | null;
}

/** RES-20 rate inputs (ARCH-02: four fields, derived by the world every work tick). */
export interface ResearchRateInput {
  /** WLD-46 getWorkSpeed of the research skill (> 0). */
  readonly workSpeed: number;
  /** RES-21 the bench fails FOOD-35 hygiene (soil floor in its room / footprint). */
  readonly dirty: boolean;
  /** RES-22 the bench anchor is not lit (isTileLit false). */
  readonly dark: boolean;
  /** RES-23 the bench anchor temperature is outside tempConfig.comfort (boundaries = comfortable). */
  readonly temperatureOutOfRange: boolean;
}

/** RES-24 result of one progress step. */
export interface ResearchProgressResult {
  readonly state: ResearchState;
  /** The node this step completed (it is now the last entry of `completed`), or null. */
  readonly completedNodeId: ResearchNodeId | null;
}

// ---------------------------------------------------------------------------
// Config (values live in src/data/researchConfig.ts)
// ---------------------------------------------------------------------------

/** RES-01~05 one node of the registry. */
export interface ResearchNodeSpec {
  /** RES-01 hub display group. */
  readonly group: ResearchGroupId;
  /** [F] RES-01 cost in RP (> 0). */
  readonly cost: number;
  /** [F] RES-02 every one of these must be completed first (AND). Acyclic (config test). */
  readonly prerequisites: readonly ResearchNodeId[];
  /** [F] RES-03 true = shown but never selectable / completable (windPower until week 4, OQ-125). */
  readonly milestoneLocked: boolean;
  /** RES-05 display-only upcoming unlocks (hub only). */
  readonly upcomingUnlockKeys: readonly ResearchUpcomingUnlockKey[];
  /**
   * RES-05 / RES-30 the week the upcoming unlocks arrive ("3주차 예정" / "4주차 예정" tag). null iff
   * `upcomingUnlockKeys` is empty (config test).
   */
  readonly upcomingUnlockWeek: number | null;
}

/** RES-20 speed multipliers. */
export interface ResearchSpeedConfig {
  /** [F 12.5] RP per game hour at work speed 1.00 with no penalty (GDD §3-6-1: 100 RP per 8-hour day). */
  readonly baseRpPerHour: number;
  /** [F 0.85] RES-21 dirty bench. */
  readonly dirtyMultiplier: number;
  /** [F 0.85] RES-22 dark bench. */
  readonly darkMultiplier: number;
  /** [F 0.90] RES-23 temperature outside the comfort range. */
  readonly temperatureMultiplier: number;
}

/** The pure research domain's config (the world adds `ResearchWorldConfig` on top, same `research` object). */
export interface ResearchConfig {
  readonly nodes: Readonly<Record<ResearchNodeId, ResearchNodeSpec>>;
  readonly speed: ResearchSpeedConfig;
}

// ---------------------------------------------------------------------------
// Public API contract (implemented under ./, re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface ResearchApi {
  /** RES-10: `{ completed: [], progressById: {}, activeId: null }`. */
  createResearchState(): ResearchState;

  /** RES-01 type guard: `RESEARCH_NODE_IDS` includes `value` (plain JSON commands may carry anything). */
  isResearchNodeId(value: unknown): value is ResearchNodeId;

  /**
   * RES-11 (first match): `completed` includes id -> 'completed'; activeId === id -> 'active';
   * nodes[id].milestoneLocked -> 'lockedByMilestone'; some prerequisite not completed -> 'prerequisitesMissing';
   * else 'available'.
   */
  getResearchNodeStatus(state: ResearchState, id: ResearchNodeId, config: ResearchConfig): ResearchNodeStatus;

  /** RES-11 displayed RP: completed -> nodes[id].cost; else progressById[id] ?? 0. */
  getResearchProgress(state: ResearchState, id: ResearchNodeId, config: ResearchConfig): number;

  /**
   * RES-12/13 rejection (first match) for selecting or debug-completing `nodeId`, or null when allowed:
   * not a node id -> 'unknownResearch'; completed -> 'alreadyResearched'; milestoneLocked -> 'lockedByMilestone';
   * some prerequisite not completed -> 'prerequisitesMissing'. (The currently active node is allowed.)
   */
  getResearchSelectRejection(state: ResearchState, nodeId: unknown, config: ResearchConfig): ResearchSelectRejectReason | null;

  /**
   * RES-12 `activeId = nodeId` (null clears). `progressById` / `completed` untouched (switching keeps every node's RP).
   * Returns `state` itself when activeId already equals nodeId. Does not validate (the caller checked
   * getResearchSelectRejection for a non-null id).
   */
  setActiveResearchNode(state: ResearchState, nodeId: ResearchNodeId | null): ResearchState;

  /**
   * RES-13 / RES-24 complete `nodeId` now: append it to `completed`, delete its `progressById` entry, and clear
   * `activeId` when it was the active node (other active nodes stay active). Returns `state` itself when the node is
   * already completed. Does not validate prerequisites (the caller did).
   */
  completeResearchNode(state: ResearchState, nodeId: ResearchNodeId): ResearchState;

  /**
   * RES-14 `requiredResearch === null` OR `state.completed` includes it. `requiredResearch` is the MAP-50
   * `buildConfig.buildings.<kind>.requiredResearch` string (never validated here; an unknown id is simply not
   * completed). Shared by the world command guard (WLD-115) and the build catalog (RES-32).
   */
  isBuildingUnlocked(state: ResearchState, requiredResearch: string | null): boolean;

  /**
   * RES-20 RP per game hour = speed.baseRpPerHour × workSpeed × (dirty ? dirtyMultiplier : 1)
   *   × (dark ? darkMultiplier : 1) × (temperatureOutOfRange ? temperatureMultiplier : 1).
   */
  getResearchRatePerHour(input: ResearchRateInput, config: ResearchConfig): number;

  /**
   * RES-24 add `rp` (>= 0, finite; RangeError otherwise) to the active node. activeId === null or rp === 0 -> the same
   * state, completedNodeId null. Else p = (progressById[activeId] ?? 0) + rp: p >= nodes[activeId].cost -> complete
   * (completeResearchNode: appended, entry deleted — the overflow is dropped —, activeId null) and completedNodeId =
   * that node; else progressById[activeId] = p.
   */
  addResearchProgress(state: ResearchState, rp: number, config: ResearchConfig): ResearchProgressResult;
}
