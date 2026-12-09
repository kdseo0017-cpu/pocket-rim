/**
 * Commander protocol contract (Block 2-6, headless). SSOT: `docs/spec/orders.md` (ORD-xx).
 *
 * Five orders:
 *   1. emergencyWork   (labor)  — switch the work schedule to the emergency preset, restore on release.
 *   2. powerSaving     (power)  — physical switch-OFF reservations for every electric device
 *                                 except temperature devices; manual ON reservations made while the
 *                                 order is active exempt that device; on release, switch-ON
 *                                 reservations restore the devices the order cut off.
 *   3. battleFormation (combat) — one fixed formation preset; muster drafts and deploys colonists to
 *                                 their peacetime kill-zone tiles (always via the combat locker gear
 *                                 swap when possible), skipping patients and colonists without a slot;
 *                                 deployed tiles can be changed by hand afterwards. One draft flag per
 *                                 colonist, shared with the individual draft toggle.
 *   4. shelter         (safety) — safe zone = enclosed indoor tiles + shortest 1-tile corridors between
 *                                 separate buildings (auto); any manual edit locks it to manual for good.
 *   5. rationOverride  (food)   — 'feast' or 'survival' overrides every colonist's personal food policy
 *                                 when read; the two are mutually exclusive. Personal policies are never
 *                                 overwritten.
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

export type OrderId = 'emergencyWork' | 'powerSaving' | 'battleFormation' | 'shelter' | 'rationOverride';

/** Fixed reporting order for anything that lists orders. */
export const ORDER_IDS: readonly OrderId[] = [
  'emergencyWork',
  'powerSaving',
  'battleFormation',
  'shelter',
  'rationOverride',
];

export type OrderCategory = 'labor' | 'power' | 'combat' | 'safety' | 'food';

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
  /**
   * Devices this order reserved switch-OFF at activation, in reservation order, minus devices later
   * exempted by a manual ON reservation (ORD-20, ORD-25). Restored with switch-ON on deactivation.
   * Always empty while inactive.
   */
  readonly cutOffDeviceIds: readonly DeviceId[];
}

export interface PowerSavingActivation {
  readonly state: PowerSavingState;
  /** Newly created switch-OFF reservations. Empty when the order was already active. */
  readonly reservations: readonly SwitchReservation[];
}

export interface PowerSavingDeactivation {
  readonly state: PowerSavingState;
  /** Switch-ON restore reservations (ORD-25). Empty when the order was already inactive. */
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
  /** The colonist has a combat outfit preset to change into (ORD-36). */
  readonly hasCombatOutfit: boolean;
}

/** Base-wide gear input for a muster, supplied by the caller (equipment is not imported). */
export interface MusterGear {
  /** At least one shared combat locker (2x4 rotatable `combatLocker`, director 2026-12-08 PR-W3-2A; was 2x2, 1x1) exists (ORD-36). */
  readonly hasCombatLocker: boolean;
}

/** ORD-37 (PR-W3-2A) muster options. Absent / false fields = the ORD-36 default muster. */
export interface MusterOptions {
  /** ORD-37 emergency muster: every deployment gets needsGearSwap = false. */
  readonly skipGearSwap?: boolean;
}

/** A mustered colonist: current tile + whether it should change outfit at a combat locker first. */
export interface DeployedColonist {
  readonly colonistId: ColonistId;
  readonly tile: TilePos;
  /**
   * ORD-36: true = go through a combat locker and change into the combat outfit before taking the tile.
   * Set at muster to (gear.hasCombatLocker && candidate.hasCombatOutfit); cleared by a manual
   * reposition (the user cancels the swap with an individual move order). The swap itself is executed
   * by the equipment/job domains.
   */
  readonly needsGearSwap: boolean;
}

export interface BattleFormationState {
  /**
   * The single, fixed formation preset, edited in peacetime. At most one slot per colonist.
   * A colonist with no slot here (e.g. a newly joined, unassigned colonist) is never mustered.
   */
  readonly preset: readonly FormationSlot[];
  /** The muster order itself (the emergency order chip). Individual drafts do not set it. */
  readonly active: boolean;
  /** Mustered colonists and their current tiles. Always empty while inactive. Every entry is drafted. */
  readonly deployment: readonly DeployedColonist[];
  /**
   * ORD-38: the single per-colonist draft flag, as a unique list in drafting order.
   * Muster turns it ON for every deployed colonist, the individual toggle turns one colonist ON/OFF,
   * dismissing the muster turns everyone OFF. Can be non-empty while the muster is inactive.
   */
  readonly drafted: readonly ColonistId[];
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
// 5. Ration override (food)
// ---------------------------------------------------------------------------

/** 'none' = order inactive. 'feast' and 'survival' are mutually exclusive (one value). */
export type RationOverrideMode = 'none' | 'feast' | 'survival';

export interface RationOverrideState {
  /** The order is active iff mode !== 'none'. */
  readonly mode: RationOverrideMode;
}

/**
 * A colonist's personal food policy, owned by the NDS domain (needs.md NDS-20, W2-2 director 2026-12-03):
 * feast 특식 / standard 정량 / ration 절식. The 생존 배급령 override (`RationOverrideMode` 'survival') reads as 'ration'.
 */
export type FoodPolicy = 'feast' | 'standard' | 'ration';

/** ORD-51 (W2-2): the policy each active override mode forces (mode 'survival' = 생존 배급령 -> 절식 'ration'). */
export const RATION_OVERRIDE_POLICY: Readonly<Record<Exclude<RationOverrideMode, 'none'>, FoodPolicy>> = {
  feast: 'feast',
  survival: 'ration',
};

// ---------------------------------------------------------------------------
// Aggregate state
// ---------------------------------------------------------------------------

export interface OrdersState {
  readonly emergencyWork: EmergencyWorkState;
  readonly powerSaving: PowerSavingState;
  readonly battleFormation: BattleFormationState;
  readonly shelter: ShelterState;
  readonly rationOverride: RationOverrideState;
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
   * powerSaving { active:false, manualOnExemptions:[], cutOffDeviceIds:[] }
   * battleFormation { preset:[], active:false, deployment:[], drafted:[] }
   * shelter { active:false, mode:'auto', safeZone:[] }
   * rationOverride { mode:'none' }
   */
  createOrdersState(): OrdersState;

  /**
   * Active orders in ORDER_IDS order. `active` flag for the first four; rationOverride is active
   * iff its mode !== 'none'.
   */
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
   * Otherwise => reservations = getPowerSavingReservations({ active:true, manualOnExemptions:[],
   *              cutOffDeviceIds:[] }, devices, config) and
   *              state = { active:true, manualOnExemptions:[], cutOffDeviceIds: <deviceIds of reservations, same order> }.
   */
  activatePowerSaving(
    state: PowerSavingState,
    devices: readonly PowerDevice[],
    config: OrdersConfig,
  ): PowerSavingActivation;

  /**
   * Inactive => { state unchanged, reservations: [] }.
   * Otherwise => state = { active:false, manualOnExemptions:[], cutOffDeviceIds:[] } and
   *              reservations = one { deviceId, target:'on' } per id in cutOffDeviceIds, same order (ORD-25).
   */
  deactivatePowerSaving(state: PowerSavingState): PowerSavingDeactivation;

  /**
   * The user placed a manual switch-ON reservation on `deviceId`.
   * Active and not yet exempt => deviceId appended to manualOnExemptions and removed from
   *   cutOffDeviceIds (if present; order of the rest kept).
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
   * Never changes `active`, `deployment` or `drafted`.
   */
  assignFormationSlot(
    state: BattleFormationState,
    colonistId: ColonistId,
    tile: TilePos,
  ): BattleFormationState;

  /**
   * Removes the colonist's preset slot (unchanged if none).
   * Never changes `active`, `deployment` or `drafted`.
   */
  clearFormationSlot(state: BattleFormationState, colonistId: ColonistId): BattleFormationState;

  /**
   * Already active => unchanged (manual repositions are kept).
   * Otherwise => active=true, deployment = for each candidate in `colonists` order that is not a
   *              patient and has a preset slot:
   *              { colonistId, tile: <preset tile>, needsGearSwap: gear.hasCombatLocker && candidate.hasCombatOutfit }.
   *              drafted = previous drafted, then each deployed colonistId not already drafted (deployment order).
   *              Preset slots of colonists missing from `colonists` are ignored. Preset unchanged.
   * PR-W3-2A ORD-37: options.skipGearSwap === true => every deployment's needsGearSwap = false (absent = default).
   * Options are ignored while already active (ORD-33).
   */
  musterBattleFormation(
    state: BattleFormationState,
    colonists: readonly MusterCandidate[],
    gear: MusterGear,
    options?: MusterOptions,
  ): BattleFormationState;

  /**
   * Manual repositioning after muster (an individual move order).
   * Active and the colonist is deployed => that deployment entry's tile is replaced in place and its
   *   needsGearSwap becomes false (the move cancels the gear swap, ORD-36).
   * Otherwise (inactive, or colonist not deployed) => unchanged.
   * The preset and `drafted` are never changed by this.
   */
  repositionDeployedColonist(
    state: BattleFormationState,
    colonistId: ColonistId,
    tile: TilePos,
  ): BattleFormationState;

  /** Inactive => unchanged. Otherwise => active=false, deployment=[], drafted=[] (everyone OFF); preset kept. */
  dismissBattleFormation(state: BattleFormationState): BattleFormationState;

  /**
   * Individual draft toggle on the colonist sheet (ORD-38), works whether or not the muster is active.
   * drafted=true:  already drafted => unchanged; otherwise colonistId appended to `drafted`.
   * drafted=false: not drafted => unchanged; otherwise removed from `drafted` and from `deployment`
   *                (if deployed; order of the rest kept).
   * Never changes `active` or `preset`; never adds a deployment entry.
   */
  setColonistDrafted(
    state: BattleFormationState,
    colonistId: ColonistId,
    drafted: boolean,
  ): BattleFormationState;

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

  // --- 5. ration override --------------------------------------------------

  /**
   * Presses a ration button or releases the order: returns { mode }.
   * 'feast' / 'survival' switch directly between each other (mutually exclusive, ORD-51);
   * 'none' releases (ORD-52). Setting the current mode again => unchanged.
   */
  setRationOverride(state: RationOverrideState, mode: RationOverrideMode): RationOverrideState;

  /**
   * Read-time override layer (ORD-50~52): the food policy a colonist (patients included) follows.
   * mode 'feast' => 'feast', mode 'survival' => 'ration' (W2-2: RATION_OVERRIDE_POLICY), mode 'none' => `personal`.
   * The personal policy itself is never changed.
   */
  getEffectiveFoodPolicy(personal: FoodPolicy, state: RationOverrideState): FoodPolicy;
}
