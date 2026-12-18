/**
 * Commander protocol contract (Block 2-6, headless). SSOT: `docs/spec/orders.md` (ORD-xx).
 *
 * Two orders (overhaul R0 ORD-60: the emergency work / power saving / ration override orders are deleted —
 * Q3-1/Q3-2 replace them with the colonist 3-step toggles and the power panel lever in R4/R5):
 *   1. battleFormation (combat) — one fixed formation preset; muster drafts and deploys colonists to
 *                                 their peacetime kill-zone tiles (always via the combat locker gear
 *                                 swap when possible), skipping patients and colonists without a slot;
 *                                 deployed tiles can be changed by hand afterwards. One draft flag per
 *                                 colonist, shared with the individual draft toggle.
 *   2. shelter         (safety) — safe zone = enclosed indoor tiles + shortest 1-tile corridors between
 *                                 separate buildings, always automatic (ORD-61: manual editing deleted).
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

export type OrderId = 'battleFormation' | 'shelter';

/** Fixed reporting order for anything that lists orders. */
export const ORDER_IDS: readonly OrderId[] = ['battleFormation', 'shelter'];

export type OrderCategory = 'combat' | 'safety';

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
  /** 개편 R6 ORD-80: completed fortifications (optional — absent = all 'none'). */
  readonly fortifications?: readonly FortGridTile[];
  /** 개편 R6 ORD-80: shelter hatch tile index (optional — absent = citadel never sealed). */
  readonly hatchIndex?: number;
}

/** 개편 R6 ORD-80: completed fortification role of a tile (missing / 'none' = ordinary tile). */
export type FortGridTile = 'none' | 'rampart' | 'gate';

/** 개편 R6 ORD-80~82 citadel status derived from OrdersGrid (never saved). */
export interface CitadelStatus {
  /** 1 = reachable from the map border through non-fortification tiles (outside), 0 = inside or a fortification tile. */
  readonly outsideCitadelMask: Readonly<Uint8Array>;
  /** True when the hatch is inside a closed completed rampart/gate ring (outsideCitadelMask[hatch] === 0). */
  readonly sealed: boolean;
  /** True when sealed and no completed gate touches the outside (the "성문 없음" warning, ORD-82). */
  readonly sealedWithoutGate: boolean;
}

// ---------------------------------------------------------------------------
// 1. Battle formation muster (combat)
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
  /**
   * 개편 R5 ORD-70 (replaces `hasCombatOutfit`): the colonist already wears its locker combat gear (world
   * `combat.gearedById`). needsGearSwap = !geared — there is no other way to skip the locker.
   */
  readonly geared: boolean;
}

// 개편 R5 ORD-70 / 71: `MusterGear` and `MusterOptions` (the ORD-37 emergency swap-skip option) are deleted — a single [전투 소집].

/** A mustered colonist: current tile + whether it should change outfit at a combat locker first. */
export interface DeployedColonist {
  readonly colonistId: ColonistId;
  readonly tile: TilePos;
  /**
   * ORD-36: true = go through a combat locker and change into the combat outfit before taking the tile.
   * 개편 R5 ORD-70: set at muster to !candidate.geared. Cleared only by the world when the locker swap finishes
   * (WLD-203); a manual reposition never clears it (ORD-71). The swap itself is executed by the world.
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
// 2. Shelter in place (safety)
// ---------------------------------------------------------------------------

/** ORD-61 (overhaul R0): the safe zone always follows `computeAutoSafeZone` (no manual mode). */
export interface ShelterState {
  readonly active: boolean;
  /** Safe-zone tiles, unique, sorted row-major (by y, then x). Kept while the order is inactive. */
  readonly safeZone: readonly TilePos[];
}

// ---------------------------------------------------------------------------
// Food policy (owned by NDS; kept here for the existing imports)
// ---------------------------------------------------------------------------

/**
 * A colonist's personal food policy, owned by the NDS domain (needs.md NDS-20, W2-2 director 2026-12-03):
 * luxury 특식 / standard 정량 / ration 절식. Overhaul R0 (ORD-60): no order overrides it any more — the effective
 * policy is the personal one.
 */
export type FoodPolicy = 'luxury' | 'standard' | 'ration';

// ---------------------------------------------------------------------------
// Aggregate state
// ---------------------------------------------------------------------------

export interface OrdersState {
  readonly battleFormation: BattleFormationState;
  readonly shelter: ShelterState;
}

// ---------------------------------------------------------------------------
// Config (values live in src/data/ordersConfig.ts)
// ---------------------------------------------------------------------------

export interface OrdersConfig {
  readonly categories: Readonly<Record<OrderId, OrderCategory>>;
}

// ---------------------------------------------------------------------------
// Public API contract (implemented under ./ and re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface OrdersApi {
  // --- aggregate -----------------------------------------------------------

  /**
   * Everything inactive:
   * battleFormation { preset:[], active:false, deployment:[], drafted:[] }
   * shelter { active:false, safeZone:[] }
   */
  createOrdersState(): OrdersState;

  /** Active orders (their `active` flag) in ORDER_IDS order. */
  getActiveOrders(state: OrdersState): readonly OrderId[];

  // --- 1. battle formation -------------------------------------------------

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
   *              { colonistId, tile: <preset tile>, needsGearSwap: !candidate.geared } (개편 R5 ORD-70).
   *              drafted = previous drafted, then each deployed colonistId not already drafted (deployment order).
   *              Preset slots of colonists missing from `colonists` are ignored. Preset unchanged.
   * (개편 R5: the `gear` / `options` arguments and the ORD-37 emergency swap-skip are deleted.)
   */
  musterBattleFormation(state: BattleFormationState, colonists: readonly MusterCandidate[]): BattleFormationState;

  /**
   * Manual repositioning after muster (an individual move order).
   * Active and the colonist is deployed => that deployment entry's tile is replaced in place; needsGearSwap is kept
   *   (개편 R5 ORD-71 — a move order never cancels the locker swap).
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

  // --- 2. shelter ----------------------------------------------------------

  /**
   * 개편 R6 ORD-80~82 citadel status of `grid`: outsideCitadelMask (flood fill from the map border through
   * non-fortification tiles), sealed (hatch inside the ring) and sealedWithoutGate (sealed with no completed gate
   * touching the outside). Pure; inputs never mutated.
   */
  computeCitadelStatus(grid: OrdersGrid): CitadelStatus;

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

  /** Call when the building structure changes: safeZone = computeAutoSafeZone(grid) (regardless of `active`). */
  refreshShelterZone(state: ShelterState, grid: OrdersGrid): ShelterState;

  /** Already active => unchanged. Otherwise => active=true, safeZone = computeAutoSafeZone(grid). */
  activateShelter(state: ShelterState, grid: OrdersGrid): ShelterState;

  /** Inactive => unchanged. Otherwise => active=false; safeZone kept. */
  deactivateShelter(state: ShelterState): ShelterState;
}
