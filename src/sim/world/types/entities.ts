import type { ItemKindId } from '../../items/types';
import type { SkillId } from '../../ai/types';
import type { ArmorId, WeaponId } from '../../combat/types';
import type { TileIndex } from '../../map/types';

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

/** `"c" + sequence`, e.g. "c1" (WLD-21). */
export type ColonistId = string;

/** `"i" + sequence`, e.g. "i7". */
export type ItemId = string;

/**
 * `designation:<i>` | `blueprint:<layer>:<i>` | `item:<itemId>` (WLD-40) | `refuel:<buildingId>` |
 * `repair:<buildingId>` (WLD-55 / WLD-56, W2-1) | `slot:<tile>` (stockpile destination, WLD-104) |
 * `bed:<buildingId>` (WLD-107) | `crop:<tile>` (sow / harvest, WLD-108) | `stove:<buildingId>` (WLD-109) (W2-2).
 */
export type TargetKey = string;

/**
 * GDD §2-1 seven core skills, in GDD order. W2-3 (ARCH-01): defined in `sim/ai/types` (the world depends on `ai`, never
 * the reverse) and re-exported here — values and order unchanged.
 */
export type { SkillId } from '../../ai/types';
export { SKILL_IDS } from '../../ai/types';

/** GDD §2-5 seven work types (the default left-to-right order is data: WorkConfig.workTypeOrder). */
export type WorkTypeId =
  | 'doctor'
  | 'cooking'
  | 'construction'
  | 'growing'
  | 'crafting'
  | 'hauling'
  | 'research';
export const WORK_TYPE_IDS: readonly WorkTypeId[] = [
  'doctor',
  'cooking',
  'construction',
  'growing',
  'crafting',
  'hauling',
  'research',
];

/** Last evaluated life state (WLD-170, the HLT-48 latch). */
/** WLD-170 (overhaul R1): colonists never die — 'dead' is deleted (SSOT global principle 5, DAG invariant ①). */
export type LifeState = 'active' | 'incapacitated';
export const LIFE_STATES: readonly LifeState[] = ['active', 'incapacitated'];

// ---------------------------------------------------------------------------
// Entity tables
// ---------------------------------------------------------------------------

/** Continuous position in tiles (ARCH-16). Tile = (floor(x), floor(y)). */
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

/** Skill levels 0..12 for every SkillId (W2-3 AI-30: 0..ai.skill.maxLevel). */
export type Skills = Readonly<Record<SkillId, number>>;

/** Priority per work type: 1 (first) .. 4 (last), 0 = disabled (range = WorkConfig.priorityRange, AI-10). */
export type WorkPriorities = Readonly<Record<WorkTypeId, number>>;

export interface MovementState {
  /** Remaining waypoints (tile indices); path[0] is the next tile centre to reach. */
  readonly path: readonly TileIndex[];
  /**
   * PR-S S2 WLD-154: waiting in front of a rampart edge (MAP-79 'climb' / 'descend'). Created the first tick the colonist
   * stands at `from` with `to` next; it crosses once `tick >= readyAtTick`. Dropped when the path is replaced by a
   * different one (any new order cancels — WLD-154) or once `from` is left; also dropped when the rampart tile at
   * `from` or `to` is destroyed (WLD-156, 2026-12-14 correction). Saved (v13, WLD-98).
   */
  readonly edgeWait?: EdgeWait;
}

/** PR-S S2 WLD-154 rampart edge wait (flat JSON: integers + a string). */
export interface EdgeWait {
  readonly from: TileIndex;
  readonly to: TileIndex;
  readonly kind: 'climb' | 'descend';
  readonly readyAtTick: number;
}

/** WLD-93. What a colonist carries: one stack of one item kind. */
export interface CarriedStack {
  readonly itemKind: ItemKindId;
  readonly amount: number;
  /** null for a non-perishable kind, otherwise [0, 1] (WLD-93). */
  readonly freshness: number | null;
}

/** WLD-93 ground item stack (week 1 `resource` renamed to `itemKind`; v3 saves migrate, WLD-85). */
export interface GroundItem {
  readonly id: ItemId;
  /** Creation sequence number (tie-break, WLD-42). */
  readonly seq: number;
  readonly itemKind: ItemKindId;
  readonly amount: number;
  readonly tile: TileIndex;
  /** null for a non-perishable kind, otherwise [0, 1] (WLD-93). */
  readonly freshness: number | null;
  /**
   * 개편 R7 WLD-270 the stack belongs to the out-only supply crate on its tile (only WLD-271 creates such stacks;
   * dropItem never sets it). Absent = a plain ground stack.
   */
  readonly inCrate?: true;
}

/**
 * WLD-134 a combat outfit (week 3: equipment is not an item). Lives here (not in `./state`) so `./commands` does not
 * import `./state` — keeps the world type modules acyclic (commands -> state -> events -> commands).
 */
export interface CombatOutfit {
  readonly weapon: WeaponId;
  readonly armor: readonly ArmorId[];
}

export type WorkPriority = 0 | 1 | 2 | 3;
export interface BedCandidate {
  readonly id: number;
  readonly medical: boolean;
  readonly dedicated: boolean;
  readonly distance: number;
}
export interface CareCandidate {
  readonly id: ColonistId;
  readonly active: boolean;
  readonly drafted: boolean;
  readonly safeRoute: boolean;
  readonly sleeping: boolean;
  readonly convalescing: boolean;
  readonly priority: WorkPriority;
  readonly medicine: number;
  readonly distance: number;
}
export type CareTask = 'emergency' | 'rescue' | 'feed' | 'tend';
export interface BenchContest {
  readonly kind: 'cook' | 'craft' | 'research';
  readonly progressRatio: number;
  readonly incumbent: WorkPriority;
  readonly challenger: WorkPriority;
}
