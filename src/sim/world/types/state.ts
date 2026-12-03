import type { HealthState } from '../../health/types';
import type { ItemKindId } from '../../items/types';
import type { MapState, ResourceId } from '../../map/types';
import type { PathGrid } from '../../pathfinding/types';
import type { PowerGrid } from '../../power/types';
import type { RngStreams } from '../../rng/types';
import type { ClimateState } from '../../temp/types';
import type {
  CarriedStack,
  ColonistId,
  GroundItem,
  ItemId,
  LifeState,
  MovementState,
  Skills,
  TargetKey,
  Vec2,
  WorkPriorities,
} from './entities';
import type { SimEvent } from './events';
import type { Job } from './jobs';

/**
 * Movement graph cache rebuilt only when map.dirtyFlags.nav (WLD-70). Derived, never saved; TypedArrays (WLD-73):
 * passable 1 / 0, moveCost = 1 / tileSpeed as float32, regionByTile = PTH-06 labels (-1 = impassable).
 * Never mutated in place (a rebuild makes new arrays).
 */
export interface NavCache extends PathGrid {
  readonly passable: Readonly<Uint8Array>;
  readonly moveCost: Readonly<Float32Array>;
  readonly regionByTile: Readonly<Int32Array>;
}

export interface WorldState {
  /**
   * World seed (WLD-20), uint32-normalized (`seed >>> 0` of the createWorld argument): `createRngStreams(seed)`
   * reproduces every stream's starting state. Saved (WLD-81); a stream missing from an older save is derived
   * from it (WLD-84).
   */
  readonly seed: number;
  /** Ticks simulated so far. */
  readonly tick: number;
  readonly paused: boolean;
  /** Host speed (one of WorldConfig.speedOptions). Never affects simulation results (WLD-10). */
  readonly speed: number;
  readonly rng: RngStreams;
  readonly map: MapState;
  readonly nav: NavCache;
  /** Spawn order. Every per-colonist iteration uses this order. */
  readonly colonistIds: readonly ColonistId[];
  /** Next colonist sequence number (ids are "c" + seq). */
  readonly nextColonistSeq: number;
  readonly positionById: Readonly<Record<ColonistId, Vec2>>;
  readonly healthById: Readonly<Record<ColonistId, HealthState>>;
  readonly lifeById: Readonly<Record<ColonistId, LifeState>>;
  readonly skillsById: Readonly<Record<ColonistId, Skills>>;
  readonly workPrioritiesById: Readonly<Record<ColonistId, WorkPriorities>>;
  readonly movementById: Readonly<Record<ColonistId, MovementState>>;
  readonly jobById: Readonly<Record<ColonistId, Job | null>>;
  readonly carryById: Readonly<Record<ColonistId, CarriedStack | null>>;
  readonly items: Readonly<Record<ItemId, GroundItem>>;
  /** Next item sequence number (ids are "i" + seq). */
  readonly nextItemSeq: number;
  /**
   * Shelter built-in storage at map.hatchIndex (WLD-90, WLD-94): every material always present; other item kinds
   * only once deposited (missing = 0).
   */
  readonly storage: Readonly<Record<ResourceId, number>> & Readonly<Partial<Record<ItemKindId, number>>>;
  /**
   * WLD-94 count-weighted freshness of each perishable kind held in `storage` (present iff its count > 0).
   * Non-perishable kinds never appear. Spoilage over time is W2-2.
   */
  readonly storageFreshness: Readonly<Partial<Record<ItemKindId, number>>>;
  /** Reservation table (ARCH-08, WLD-40). */
  readonly reservations: Readonly<Record<TargetKey, ColonistId>>;
  /** WLD-18: id of the next emitted event (starts at 1, +1 per event, never reused). */
  readonly nextEventSeq: number;
  /**
   * WLD-19 recent milestone events, oldest first: every emitted event whose kind is not in EVENT_LOG_EXCLUDED_KINDS,
   * pruned to the last eventLog.maxAgeHours and eventLog.maxEntries. Saved.
   */
  readonly eventLog: readonly SimEvent[];
  /**
   * PWR-02 power nets, rebuilt only when map.dirtyFlags.power (WLD-70) = `computePowerGrid(map, build, power)`.
   * Derived, never saved (rebuilt on load, ARCH-13). Never mutated in place.
   */
  readonly powerGrid: PowerGrid;
  /** TMP-01 weather + indoor room temperatures. Saved. */
  readonly climate: ClimateState;
}
