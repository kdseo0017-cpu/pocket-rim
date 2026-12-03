import type { DeathCause, IncapacitationCause } from '../../health/types';
import type { ItemKindId } from '../../items/types';
import type {
  BlueprintKind,
  BuildingId,
  BuildingKindId,
  BuildingPlacementRejectReason,
  DesignationKind,
  DesignationRejectReason,
  PlacementRejectReason,
  StructureKind,
  ZoneId,
  ZoneKind,
  ZoneTileRejectReason,
} from '../../map/types';
import type { PowerEventDraft } from '../../power/types';
import type { TempEventDraft } from '../../temp/types';
import type { CommandRejectReason, SimCommandType } from './commands';
import type { ColonistId } from './entities';

// ---------------------------------------------------------------------------
// Events (ARCH-12, WLD-13) — identifier keys only, no display strings (ARCH-17)
// ---------------------------------------------------------------------------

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
      { readonly structure: StructureKind; readonly x: number; readonly y: number; readonly reason: PlacementRejectReason }
    >
  | EventBase<
      'buildingRejected',
      'labor',
      {
        readonly building: BuildingKindId;
        readonly x: number;
        readonly y: number;
        readonly rotation: number;
        readonly reason: BuildingPlacementRejectReason;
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
  | EventBase<
      'colonistIncapacitated',
      'injury',
      { readonly colonistId: ColonistId; readonly causes: readonly IncapacitationCause[] }
    >
  /** causeKey 'temp' when `causes` contains 'hypothermia' or 'heatstroke' (TMP-30 / HLT-16), else 'injury'. */
  | EventBase<'colonistDied', 'injury' | 'temp', { readonly colonistId: ColonistId; readonly causes: readonly DeathCause[] }>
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
];

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** An event before stage 6 numbers it (WLD-18): producers build drafts, stage 6 adds `id`. */
export type SimEventDraft = DistributiveOmit<SimEvent, 'id'>;
