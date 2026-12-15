import type { CombatEventDraft, EnemyKindId } from '../../combat/types';
import type { RecipeId } from '../../food/types';
import type { DeathCause, IncapacitationCause } from '../../health/types';
import type { FoodItemId, ItemKindId } from '../../items/types';
import type {
  BlueprintKind,
  BuildingId,
  BuildingKindId,
  BuildingPlacementRejectReason,
  DesignationKind,
  DesignationRejectReason,
  GrowingCropId,
  PlacementRejectReason,
  StructureKind,
  TileIndex,
  ZoneId,
  ZoneKind,
  ZoneTileRejectReason,
} from '../../map/types';
import type { PowerEventDraft } from '../../power/types';
import type { ResearchNodeId } from '../../research/types';
import type { TempEventDraft } from '../../temp/types';
import type { CommandRejectReason, SimCommandType } from './commands';
import type { ColonistId } from './entities';

// ---------------------------------------------------------------------------
// Events (ARCH-12, WLD-13) — identifier keys only, no display strings (ARCH-17)
// ---------------------------------------------------------------------------

/**
 * WLD-115 (W2-4) the world's building rejection reasons: the map's MAP-53 reasons (7, unchanged — sim/map never knows
 * research, ARCH-01) plus 'researchLocked', checked by the world command before any map check.
 */
export type WorldBuildingRejectReason = BuildingPlacementRejectReason | 'researchLocked';

export type CauseKey = 'power' | 'temp' | 'food' | 'injury' | 'mood' | 'combat' | 'labor' | 'system';

interface EventBase<K extends string, C extends CauseKey, P> {
  /** WLD-18: unique, strictly increasing in emission order (taken from world.nextEventSeq at stage 6). */
  readonly id: number;
  /** WLD-18: id of the earlier event that caused this one (chronicle chains). Absent when there is none. */
  readonly causeId?: number;
  /** The tick number simulated by the step that emitted the event (value before increment). */
  readonly tick: number;
  readonly kind: K;
  readonly causeKey: C;
  readonly payload: P;
}

export type SimEvent =
  | EventBase<'commandRejected', 'system', { readonly command: SimCommandType; readonly reason: CommandRejectReason }>
  | EventBase<'blueprintPlaced', 'labor', { readonly structure: BlueprintKind; readonly x: number; readonly y: number }>
  | EventBase<
      'blueprintRejected',
      'labor',
      {
        /** The kind being placed; PR-S S2 WLD-157 upgradeStructures: the tile's building-layer kind (null = none / off grid). */
        readonly structure: StructureKind | null;
        readonly x: number;
        readonly y: number;
        readonly reason: PlacementRejectReason;
      }
    >
  | EventBase<
      'buildingRejected',
      'labor',
      {
        readonly building: BuildingKindId;
        readonly x: number;
        readonly y: number;
        readonly rotation: number;
        readonly reason: WorldBuildingRejectReason;
      }
    >
  | EventBase<'blueprintCancelled', 'labor', { readonly structure: BlueprintKind; readonly x: number; readonly y: number }>
  | EventBase<
      'zoneTileRejected',
      'labor',
      { readonly zoneId: ZoneId | null; readonly x: number; readonly y: number; readonly reason: ZoneTileRejectReason }
    >
  | EventBase<
      'designationRejected',
      'labor',
      { readonly designation: DesignationKind; readonly x: number; readonly y: number; readonly reason: DesignationRejectReason }
    >
  | EventBase<
      'harvestCompleted',
      'labor',
      { readonly designation: DesignationKind; readonly x: number; readonly y: number; readonly colonistId: ColonistId }
    >
  /** A structure (wall, floor, door, roof, wire, ...) blueprint finished. Buildings emit buildingCompleted instead. */
  | EventBase<
      'structureCompleted',
      'labor',
      { readonly structure: StructureKind; readonly x: number; readonly y: number; readonly colonistId: ColonistId }
    >
  /** WLD-13 (W2-1): a building blueprint finished; x, y = its anchor tile. Replaces structureCompleted for buildings. */
  | EventBase<
      'buildingCompleted',
      'labor',
      {
        readonly building: BuildingKindId;
        readonly buildingId: BuildingId;
        readonly x: number;
        readonly y: number;
        readonly colonistId: ColonistId;
      }
    >
  /** TMP-27: a newly closed indoor room (no tile was indoor before); x, y = its smallest tile. */
  | EventBase<'roomFormed', 'labor', { readonly roomId: number; readonly tileCount: number; readonly x: number; readonly y: number }>
  /** A createZone command succeeded with `tileCount` accepted tiles. */
  | EventBase<'zoneCreated', 'labor', { readonly zoneId: ZoneId; readonly zone: ZoneKind; readonly tileCount: number }>
  /** PWR-31: a repair job finished; x, y = the building's anchor tile. */
  | EventBase<
      'buildingRepaired',
      'power',
      {
        readonly building: BuildingKindId;
        readonly buildingId: BuildingId;
        readonly x: number;
        readonly y: number;
        readonly colonistId: ColonistId;
      }
    >
  | EventBase<'itemsStored', 'labor', { readonly itemKind: ItemKindId; readonly amount: number; readonly colonistId: ColonistId }>
  /** causeKey 'food' when `causes` contains 'starvation' (W2-2, HLT-28), else 'injury'. */
  | EventBase<
      'colonistIncapacitated',
      'injury' | 'food',
      { readonly colonistId: ColonistId; readonly causes: readonly IncapacitationCause[] }
    >
  /**
   * causeKey 'temp' when `causes` contains 'hypothermia' or 'heatstroke' (TMP-30 / HLT-16), else 'food' when it contains
   * 'starvation' (W2-2, HLT-28), else 'injury'.
   */
  | EventBase<
      'colonistDied',
      'injury' | 'temp' | 'food',
      { readonly colonistId: ColonistId; readonly causes: readonly DeathCause[] }
    >
  /** WLD-106 (W2-2): a meal finished (`units` eaten from one source). */
  | EventBase<'mealEaten', 'food', { readonly colonistId: ColonistId; readonly itemKind: FoodItemId; readonly units: number }>
  /** WLD-108: a crop was sown on (x, y). */
  | EventBase<'cropSown', 'labor', { readonly crop: GrowingCropId; readonly x: number; readonly y: number; readonly colonistId: ColonistId }>
  /** WLD-108: a mature crop was harvested; `amount` units of its item dropped on (x, y) (0 = nothing dropped). */
  | EventBase<
      'cropHarvested',
      'labor',
      {
        readonly crop: GrowingCropId;
        readonly x: number;
        readonly y: number;
        readonly amount: number;
        readonly colonistId: ColonistId;
      }
    >
  /** FOOD-12: frost killed the crop on (x, y) (food bucket). */
  | EventBase<'cropDied', 'food', { readonly crop: GrowingCropId; readonly x: number; readonly y: number }>
  /** WLD-109: a cook finished; `amount` units of `product` dropped on (x, y) next to the stove. */
  | EventBase<
      'mealCooked',
      'food',
      {
        readonly buildingId: BuildingId;
        readonly recipe: RecipeId;
        readonly product: FoodItemId;
        readonly amount: number;
        readonly x: number;
        readonly y: number;
        readonly colonistId: ColonistId;
      }
    >
  /** FOOD-36: a cook at a dirty stove failed (ingredients consumed, nothing produced). */
  | EventBase<
      'cookingFailed',
      'food',
      { readonly buildingId: BuildingId; readonly recipe: RecipeId; readonly colonistId: ColonistId }
    >
  /**
   * FOOD-42: a stack spoiled (freshness <= 0) and was removed. `where` = 'ground' (x, y = its tile), 'carried'
   * (x, y = the carrier's tile) or 'storage' (x, y = the hatch tile).
   */
  | EventBase<
      'foodSpoiled',
      'food',
      {
        readonly itemKind: ItemKindId;
        readonly amount: number;
        readonly where: 'ground' | 'carried' | 'storage';
        readonly x: number;
        readonly y: number;
      }
    >
  /** RES-24 / WLD-114 (W2-4): a research node completed (by work or debugCompleteResearch). Milestone (kept in the log). */
  | EventBase<'researchCompleted', 'labor', { readonly nodeId: ResearchNodeId }>
  /**
   * MOOD-23 / WLD-116 (W2-4): a colonist's mood fell below mood.critical.enterBelow while unlatched (once until it
   * recovers to resetAtOrAbove). `mood` = the mood after the hourly update. Milestone (kept in the log).
   */
  | EventBase<'moodCritical', 'mood', { readonly colonistId: ColonistId; readonly mood: number }>
  /**
   * STY-21 / WLD-136 (PR-W3-2A): the raid `raidId` arrives at `arrivalTick`; source 'radar' only while an alarm radar
   * operates. Milestone.
   */
  | EventBase<
      'raidWarning',
      'combat',
      {
        readonly raidId: number;
        readonly source: RaidWarningSource;
        readonly arrivalTick: number;
        readonly enemyCount: number;
      }
    >
  /** WLD-131 (PR-W3-2A): an enemy died at (x, y) (loot dropped there). Milestone. */
  | EventBase<
      'enemyKilled',
      'combat',
      { readonly raidId: number; readonly enemyId: string; readonly kind: EnemyKindId; readonly x: number; readonly y: number }
    >
  /** WLD-131 (PR-W3-2A): a retreating enemy left the map. Milestone. */
  | EventBase<'enemyEscaped', 'combat', { readonly raidId: number; readonly enemyId: string; readonly kind: EnemyKindId }>
  /**
   * PR-R WLD-152 / MAP-73: completed roof tiles removed because their support is gone (row-major; never emitted for 0
   * tiles). causeKey 'labor'. Milestone.
   */
  | EventBase<'roofCollapsed', 'labor', { readonly tiles: readonly TileIndex[] }>
  /**
   * CMB-70 measurement hooks (CombatEventDraft — PR-R: breachDetonated 🗑, structureAttacked / structureDestroyed),
   * causeKey 'combat' (WLD-138).
   */
  | DraftEvent<CombatEventDraft, 'combat'>
  /** PWR-xx hourly power events (PowerEventDraft), causeKey 'power'. */
  | DraftEvent<PowerEventDraft, 'power'>
  /** TMP-03 / TMP-32 weather and temperature illness events (TempEventDraft), causeKey 'temp'. */
  | DraftEvent<TempEventDraft, 'temp'>;

/** Lifts a domain `{ kind, payload }` draft union into world events with a fixed causeKey (distributive). */
type DraftEvent<D, C extends CauseKey> = D extends { readonly kind: infer K extends string; readonly payload: infer P }
  ? EventBase<K, C, P>
  : never;

export type SimEventKind = SimEvent['kind'];

/**
 * WLD-19 (2026-12-03 director W2-1 §0): per-tile / per-command noise kinds that are still returned by stepWorld
 * every tick but never stored in `eventLog` (and are filtered out of older saves' logs by v4 -> v5).
 */
export const EVENT_LOG_EXCLUDED_KINDS: readonly SimEventKind[] = [
  'commandRejected',
  'blueprintPlaced',
  'blueprintRejected',
  'buildingRejected',
  'blueprintCancelled',
  'zoneTileRejected',
  'designationRejected',
  'harvestCompleted',
  'structureCompleted',
  'itemsStored',
  'mealEaten',
  'cropSown',
  'cropHarvested',
  'mealCooked',
  // PR-W3-2A WLD-138: one per shot — returned by stepWorld, never logged (keeps the milestone log readable).
  'shotResolved',
  // PR-R WLD-138: one per structure-attack cycle — same reason (structureDestroyed stays a milestone).
  'structureAttacked',
];

/** STY-21 warning sources. */
export type RaidWarningSource = 'detector' | 'radar';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** An event before stage 6 numbers it (WLD-18): producers build drafts, stage 6 adds `id`. */
export type SimEventDraft = DistributiveOmit<SimEvent, 'id'>;
