/**
 * Commander emergency orders contract (Block 2-6, headless).
 *
 * Four orders:
 *   1. emergencyWork   (labor)  — switch the work schedule to the emergency preset, restore on release.
 *   2. powerSaving     (power)  — physical switch-OFF reservations for every electric device
 *                                 except temperature devices; manual ON reservations made while the
 *                                 order is active exempt that device.
 *   3. battleFormation (combat) — one fixed formation preset; muster drafts and deploys colonists to
 *                                 their peacetime kill-zone tiles, skipping patients and colonists
 *                                 without a slot; deployed tiles can be changed by hand afterwards.
 *   4. shelter         (safety) — safe zone = enclosed indoor tiles + shortest 1-tile corridors between
 *                                 separate buildings (auto); any manual edit locks it to manual for good.
 *
 * This module is deliberately NOT coupled to other domains (health, pawn, power grid, schedule, map).
 * It only defines the minimal snapshots it needs; callers translate their own state into them.
 * All functions are pure: they never mutate their inputs and return new objects.
 * Balance/data values live in `src/data/ordersConfig.ts` and are passed in as `OrdersConfig`.
 *
 * "Unchanged" below means: the returned value is deep-equal to the input (identity not required).
 */

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

export type OrderId = 'emergencyWork' | 'powerSaving' | 'battleFormation' | 'shelter';

/** Fixed reporting order for anything that lists orders. */
export const ORDER_IDS: readonly OrderId[] = ['emergencyWork', 'powerSaving', 'battleFormation', 'shelter'];

export type OrderCategory = 'labor' | 'power' | 'combat' | 'safety';

// ---------------------------------------------------------------------------
// Minimal grid (independent of any map module)
// ---------------------------------------------------------------------------

/** Tile coordinate. x grows to the right, y grows downward. Row-major index = y * width + x. */
export interface TilePos {
  readonly x: number;
  readonly y: number;
}

/**
 * - 'open': walkable floor (indoor or outdoor — decided by enclosure, not by the tile itself).
 * - 'wall': impassable, forms enclosures.
 * - 'door': passable, but forms enclosures like a wall.
 */
export type GridTileKind = 'open' | 'wall' | 'door';

export interface OrdersGrid {
  readonly width: number;
  readonly height: number;
  /** Row-major, length = width * height: tiles[y * width + x]. */
  readonly tiles: readonly GridTileKind[];
}

// ---------------------------------------------------------------------------
// 1. Emergency work (labor)
// ---------------------------------------------------------------------------

export type SchedulePresetId = string;

/** Minimal schedule snapshot owned by an external schedule system. */
export interface ScheduleState {
  readonly activePresetId: SchedulePresetId;
}

export interface EmergencyWorkState {
  readonly active: boolean;
  /** Preset that was active right before activation. `null` while inactive. */
  readonly previousPresetId: SchedulePresetId | null;
}

export interface EmergencyWorkResult {
  readonly state: EmergencyWorkState;
  /** The schedule the caller should apply. */
  readonly schedule: ScheduleState;
}

// ---------------------------------------------------------------------------
// 2. Power saving (power)
// ---------------------------------------------------------------------------

export type DeviceId = string;

/** Free-form device kind, e.g. 'cooler', 'heater', 'lamp'. */
export type DeviceKind = string;

/** An electric device that has a physical power switch. Callers pass electric devices only. */
export interface PowerDevice {
  readonly id: DeviceId;
  readonly kind: DeviceKind;
}

export type SwitchTarget = 'on' | 'off';

/** A request for someone to physically flip a device's switch. */
export interface SwitchReservation {
  readonly deviceId: DeviceId;
  readonly target: SwitchTarget;
}

export interface PowerSavingState {
  readonly active: boolean;
  /**
   * Devices the user manually reserved ON while the order was active, in registration order, unique.
   * They are exempt from cutoff until the order is deactivated. Always empty while inactive.
   */
  readonly manualOnExemptions: readonly DeviceId[];
}

export interface PowerSavingActivation {
  readonly state: PowerSavingState;
  /** Newly created switch-OFF reservations. Empty when the order was already active. */
  readonly reservations: readonly SwitchReservation[];
}

// ---------------------------------------------------------------------------
// 3. Battle formation muster (combat)
// ---------------------------------------------------------------------------

export type ColonistId = string;

/** One colonist's kill-zone tile. */
export interface FormationSlot {
  readonly colonistId: ColonistId;
  readonly tile: TilePos;
}

/** Minimal per-colonist input for a muster, supplied by the caller (health is not imported). */
export interface MusterCandidate {
  readonly id: ColonistId;
  /** Seriously injured or incapacitated (a patient). Patients are never mustered. */
  readonly isPatient: boolean;
}

export interface BattleFormationState {
  /**
   * The single, fixed formation preset, edited in peacetime. At most one slot per colonist.
   * A colonist with no slot here (e.g. a newly joined, unassigned colonist) is never mustered.
   */
  readonly preset: readonly FormationSlot[];
  readonly active: boolean;
  /** Drafted colonists and their current tiles. Always empty while inactive. */
  readonly deployment: readonly FormationSlot[];
}

// ---------------------------------------------------------------------------
// 4. Shelter in place (safety)
// ---------------------------------------------------------------------------

/**
 * - 'auto': the safe zone follows `computeAutoSafeZone` whenever it is refreshed.
 * - 'manual': the user edited the zone at least once. Permanent: never goes back to 'auto'.
 */
export type ShelterMode = 'auto' | 'manual';

export interface ShelterState {
  readonly active: boolean;
  readonly mode: ShelterMode;
  /** Safe-zone tiles, unique, sorted row-major (by y, then x). Kept while the order is inactive. */
  readonly safeZone: readonly TilePos[];
}

// ---------------------------------------------------------------------------
// Aggregate state
// ---------------------------------------------------------------------------

export interface OrdersState {
  readonly emergencyWork: EmergencyWorkState;
  readonly powerSaving: PowerSavingState;
  readonly battleFormation: BattleFormationState;
  readonly shelter: ShelterState;
}

// ---------------------------------------------------------------------------
// Config (values live in src/data/ordersConfig.ts)
// ---------------------------------------------------------------------------

export interface OrdersConfig {
  readonly categories: Readonly<Record<OrderId, OrderCategory>>;
  readonly emergencyWork: {
    /** Schedule preset applied while the emergency work order is active. */
    readonly presetId: SchedulePresetId;
  };
  readonly powerSaving: {
    /** Temperature device kinds that are never cut off (cooler, heater). */
    readonly exemptDeviceKinds: readonly DeviceKind[];
  };
}

// ---------------------------------------------------------------------------
// Public API contract (implemented under ./ and re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface OrdersApi {
  // --- aggregate -----------------------------------------------------------

  /**
   * Everything inactive:
   * emergencyWork { active:false, previousPresetId:null }
   * powerSaving { active:false, manualOnExemptions:[] }
   * battleFormation { preset:[], active:false, deployment:[] }
   * shelter { active:false, mode:'auto', safeZone:[] }
   */
  createOrdersState(): OrdersState;

  /** Active orders in ORDER_IDS order. */
  getActiveOrders(state: OrdersState): readonly OrderId[];

  // --- 1. emergency work ---------------------------------------------------

  /**
   * Already active => state and schedule unchanged (previousPresetId is NOT overwritten).
   * Otherwise => active=true, previousPresetId = schedule.activePresetId,
   *              schedule.activePresetId = config.emergencyWork.presetId.
   */
  activateEmergencyWork(
    state: EmergencyWorkState,
    schedule: ScheduleState,
    config: OrdersConfig,
  ): EmergencyWorkResult;

  /**
   * Inactive => state and schedule unchanged.
   * Otherwise => schedule.activePresetId = previousPresetId (always, even if the schedule was changed
   *              while the order was active), state = { active:false, previousPresetId:null }.
   */
  deactivateEmergencyWork(state: EmergencyWorkState, schedule: ScheduleState): EmergencyWorkResult;

  // --- 2. power saving -----------------------------------------------------

  /**
   * Already active => { state unchanged, reservations: [] }.
   * Otherwise => state = { active:true, manualOnExemptions:[] } and
   *              reservations = getPowerSavingReservations(newState, devices, config).
   */
  activatePowerSaving(
    state: PowerSavingState,
    devices: readonly PowerDevice[],
    config: OrdersConfig,
  ): PowerSavingActivation;

  /** Inactive => unchanged. Otherwise => { active:false, manualOnExemptions:[] }. */
  deactivatePowerSaving(state: PowerSavingState): PowerSavingState;

  /**
   * The user placed a manual switch-ON reservation on `deviceId`.
   * Active and not yet exempt => deviceId appended to manualOnExemptions.
   * Inactive or already exempt => unchanged.
   */
  registerManualOnReservation(state: PowerSavingState, deviceId: DeviceId): PowerSavingState;

  /**
   * Switch-OFF reservations the order currently demands.
   * Inactive => [].
   * Active => one { deviceId, target:'off' } per device, in `devices` order, skipping devices whose
   *           kind is in config.powerSaving.exemptDeviceKinds or whose id is in manualOnExemptions.
   */
  getPowerSavingReservations(
    state: PowerSavingState,
    devices: readonly PowerDevice[],
    config: OrdersConfig,
  ): readonly SwitchReservation[];

  // --- 3. battle formation -------------------------------------------------

  /**
   * Peacetime preset edit: sets the colonist's kill-zone tile.
   * Existing slot => its tile is replaced in place (list position kept). No slot => appended.
   * Never changes `active` or `deployment`.
   */
  assignFormationSlot(
    state: BattleFormationState,
    colonistId: ColonistId,
    tile: TilePos,
  ): BattleFormationState;

  /** Removes the colonist's preset slot (unchanged if none). Never changes `active` or `deployment`. */
  clearFormationSlot(state: BattleFormationState, colonistId: ColonistId): BattleFormationState;

  /**
   * Already active => unchanged (manual repositions are kept).
   * Otherwise => active=true, deployment = for each candidate in `colonists` order that is not a
   *              patient and has a preset slot: { colonistId, tile: <preset tile> }.
   *              Preset slots of colonists missing from `colonists` are ignored. Preset unchanged.
   */
  musterBattleFormation(
    state: BattleFormationState,
    colonists: readonly MusterCandidate[],
  ): BattleFormationState;

  /**
   * Manual repositioning after muster.
   * Active and the colonist is deployed => that deployment entry's tile is replaced in place.
   * Otherwise (inactive, or colonist not deployed) => unchanged.
   * The preset is never changed by this.
   */
  repositionDeployedColonist(
    state: BattleFormationState,
    colonistId: ColonistId,
    tile: TilePos,
  ): BattleFormationState;

  /** Inactive => unchanged. Otherwise => active=false, deployment=[]; preset kept. */
  dismissBattleFormation(state: BattleFormationState): BattleFormationState;

  // --- 4. shelter ----------------------------------------------------------

  /**
   * Auto safe zone, unique and sorted row-major (by y, then x). Deterministic algorithm:
   *
   * 1. Outside = 4-neighbour flood fill starting from every 'open' tile on the grid border,
   *    moving only through 'open' tiles ('wall' and 'door' both stop it).
   * 2. Indoor = 'open' tiles not in Outside.
   * 3. Building tiles = Indoor + every 'door' tile 4-adjacent to at least one Indoor tile.
   * 4. Buildings = 4-connected components of Building tiles, ordered by their smallest row-major index.
   *    No buildings => [].
   * 5. Every Building tile is in the safe zone. Connected set = tiles of Buildings[0].
   * 6. Repeat while some building is not connected:
   *    multi-source BFS seeded with every tile of the connected set (connected buildings + corridor
   *    tiles added so far), seeds in ascending row-major index; neighbours visited in the order
   *    up (y-1), left (x-1), right (x+1), down (y+1).
   *    - If a neighbour is a tile of a not-yet-connected building: stop. Add the BFS path tiles from the
   *      seed (exclusive) to the tile being expanded (inclusive, if it is not a seed) to the safe zone as
   *      corridor, add them and that whole building to the connected set, and repeat.
   *    - Otherwise the neighbour is traversable when it is inside the grid, not 'wall', not a Building
   *      tile, and not yet visited.
   *    - BFS exhausted without reaching a building => stop; unreachable buildings stay in the safe zone
   *      but get no corridor.
   */
  computeAutoSafeZone(grid: OrdersGrid): readonly TilePos[];

  /**
   * Call when the building structure changes.
   * mode 'auto' => safeZone = computeAutoSafeZone(grid) (regardless of `active`).
   * mode 'manual' => unchanged (never overwritten by auto recomputation).
   */
  refreshShelterZone(state: ShelterState, grid: OrdersGrid): ShelterState;

  /**
   * Already active => unchanged.
   * Otherwise => active=true; in 'auto' mode safeZone = computeAutoSafeZone(grid),
   *              in 'manual' mode safeZone is kept.
   */
  activateShelter(state: ShelterState, grid: OrdersGrid): ShelterState;

  /** Inactive => unchanged. Otherwise => active=false; mode and safeZone kept. */
  deactivateShelter(state: ShelterState): ShelterState;

  /**
   * Manual edit: always sets mode='manual' (even if nothing new is added), whether or not the order is
   * active. safeZone = safeZone ∪ tiles, unique, sorted row-major. No grid validation.
   */
  addSafeZoneTiles(state: ShelterState, tiles: readonly TilePos[]): ShelterState;

  /**
   * Manual edit: always sets mode='manual' (even if nothing is removed), whether or not the order is
   * active. safeZone = safeZone \ tiles (sorted row-major).
   */
  removeSafeZoneTiles(state: ShelterState, tiles: readonly TilePos[]): ShelterState;
}
