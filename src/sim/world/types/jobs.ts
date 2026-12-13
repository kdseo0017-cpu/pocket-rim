import type { RecipeId } from '../../food/types';
import type { FoodItemId, ItemKindId } from '../../items/types';
import type { BlueprintKey, BuildingId, DesignationKey, GrowingCropId, ResourceId, TileIndex } from '../../map/types';
import type { ColonistId, ItemId, TargetKey } from './entities';

/**
 * WLD-100 (W2-2, OQ-126 보완): where a supply (construction / refuel delivery, cooking ingredient, food) is taken
 * from — the shelter hatch storage or any one ground stack (inside or outside a stockpile zone, director 2026-12-03),
 * except a stack reserved by a haul (`item:<id>`). Claims are derived from the jobs (WLD-44 storage claims, WLD-100
 * item claims), never stored.
 */
export type SupplySource = { readonly kind: 'storage' } | { readonly kind: 'item'; readonly itemId: ItemId };

/** WLD-103 haul destination: the shelter hatch storage or one stockpile tile (`slot:<tile>` reserved, WLD-104). */
export type HaulDestination = { readonly kind: 'storage' } | { readonly kind: 'slot'; readonly tile: TileIndex };

/**
 * Jobs (finite state machine per colonist, WLD-41~52).
 * Goal tiles per stage (access tiles = MAP-54 getAccessTiles):
 *   harvest (travel)          -> access tiles of getTargetFootprint(target)
 *   build (travel)            -> access tiles of the blueprint footprint (getBlueprintFootprint)
 *   deliver toStorage         -> [map.hatchIndex];  deliver toSite -> access tiles of the blueprint footprint
 *   haul toItem               -> [item.tile];       haul toStorage  -> [map.hatchIndex]
 *   refuel toStorage          -> [map.hatchIndex];  refuel toSite   -> access tiles of the building footprint
 *   repair (travel)           -> access tiles of the building footprint (getBuildingFootprint)
 *   repairStructure (travel)  -> access tiles of the damaged feature (structure tile / building footprint) (PR-R)
 *   move                      -> [goal]
 * W2-2 (WLD-100~112): a supply stage whose source is `{ kind: 'item' }` goes to [item.tile] instead of the hatch;
 *   haul / unload toStorage -> [map.hatchIndex] or [destination tile] (slot);
 *   eat travel                -> [map.hatchIndex] (storage source) or [item.tile];
 *   sleep travel              -> [bed anchor tile] (bed) or [the colonist's own tile] (floor, no travel);
 *   sow / harvestCrop travel  -> [target] (the growing tile itself is passable soil);
 *   cook fetch                -> the current ingredient source; cook toStove / work -> access tiles of the stove.
 * W2-4 (WLD-113 / WLD-114):
 *   eat toTable               -> [table.tile] (the chosen access tile of the dining table);
 *   research (travel / work)  -> access tiles of the research bench footprint.
 * `reservedKey` is the reservation the job holds (null = none). A haul job may hold a second one, `slotKey`.
 */
export interface HarvestJob {
  readonly kind: 'harvest';
  readonly reservedKey: TargetKey;
  readonly target: TileIndex;
  readonly stage: 'travel' | 'work';
}

export interface BuildJob {
  readonly kind: 'build';
  readonly reservedKey: TargetKey;
  readonly blueprintKey: BlueprintKey;
  readonly target: TileIndex;
  readonly stage: 'travel' | 'work';
}

export interface DeliverJob {
  readonly kind: 'deliver';
  readonly reservedKey: TargetKey;
  readonly blueprintKey: BlueprintKey;
  readonly target: TileIndex;
  readonly resource: ResourceId;
  /**
   * Claimed amount (WLD-44). While stage === 'toStorage' it counts as a claim on `source` (storage claim, or an item
   * claim of the ground stack, WLD-100).
   */
  readonly amount: number;
  /** WLD-100 (W2-2): where the resource is picked up. v5 saves migrate to `{ kind: 'storage' }`. */
  readonly source: SupplySource;
  /** 'toStorage' = going to the source (hatch or ground stack), 'toSite' = carrying to the blueprint. */
  readonly stage: 'toStorage' | 'toSite';
}

/**
 * Ground stack -> a storage destination (WLD-103). Before W2-2 the destination was always the hatch; v5 saves migrate
 * to `destination: { kind: 'storage' }, slotKey: null`.
 */
export interface HaulJob {
  readonly kind: 'haul';
  /** `item:<itemId>` until pick-up, then null. */
  readonly reservedKey: TargetKey | null;
  readonly itemId: ItemId;
  /** WLD-103 where the stack goes. */
  readonly destination: HaulDestination;
  /** WLD-104 `slot:<tile>` while destination is a slot (held from assignment to drop-off), else null. */
  readonly slotKey: TargetKey | null;
  readonly stage: 'toItem' | 'toStorage';
}

/**
 * WLD-105 (W2-2): shelter hatch storage -> a stockpile slot of strictly higher effective priority (OQ-126: the hatch is
 * fixed 'low' = 1). Work type = WorkConfig.hauling.workType. While stage === 'toStorage' (walking to the hatch) `amount`
 * counts as a storage claim of `itemKind`; at the hatch the units (with storageFreshness) move into carryById.
 */
export interface UnloadJob {
  readonly kind: 'unload';
  /** `slot:<tile>` of the destination (held until drop-off). */
  readonly reservedKey: TargetKey;
  readonly itemKind: ItemKindId;
  /** Claimed units (integer >= 1, <= min(carryCapacity, maxStack room of the slot)). */
  readonly amount: number;
  /** Destination stockpile tile. */
  readonly tile: TileIndex;
  readonly stage: 'toStorage' | 'toSlot';
}

export interface MoveJob {
  readonly kind: 'move';
  readonly reservedKey: null;
  readonly goal: TileIndex;
}

/**
 * WLD-55 (PWR-15) refuel: shelter fuel -> a fuel generator. Work type = `WorkConfig.hauling.workType` (no skill).
 * While stage === 'toStorage' `amount` counts as a storage claim of the generator's `fuelItem` (like DeliverJob).
 */
export interface RefuelJob {
  readonly kind: 'refuel';
  /** `refuel:<buildingId>`. */
  readonly reservedKey: TargetKey;
  readonly buildingId: BuildingId;
  /** Claimed fuel units (integer >= 1). */
  readonly amount: number;
  /** WLD-100 (W2-2): where the fuel is picked up. v5 saves migrate to `{ kind: 'storage' }`. */
  readonly source: SupplySource;
  readonly stage: 'toStorage' | 'toSite';
}

/**
 * WLD-56 (PWR-31) repair of a broken building. Work type + skill = `WorkConfig.construction`. `workDone` grows by
 * the WLD-46 work speed every tick of stage 'work' until it reaches `PowerConfig.repair.workTicks`.
 */
export interface RepairJob {
  readonly kind: 'repair';
  /** `repair:<buildingId>`. */
  readonly reservedKey: TargetKey;
  readonly buildingId: BuildingId;
  readonly stage: 'travel' | 'work';
  readonly workDone: number;
}

/**
 * PR-R WLD-151 automatic repair of a damaged structure / building (a structureHp entry — MAP-70). Work type + skill =
 * WorkConfig.construction; no material. Every 'work' tick restores work speed (WLD-46) × maxHp ÷ the feature's build
 * workTicks × buildConfig.structureRepair.speedRatio via repairStructureAt; the job ends (reservation released) on the
 * tick the entry disappears (full HP). No progress while a raid is active or while the feature is repair-locked
 * (CMB-44 / WLD-138). The HP itself is the progress — nothing else is saved. Travel character 'work' (WLD-142),
 * activity 'repair' in the work stage (WLD-101). Candidate order: harvest -> deliver -> build -> repairStructure ->
 * haul (WLD-42).
 */
export interface RepairStructureJob {
  readonly kind: 'repairStructure';
  /** `structureRepair:<key>` (WLD-40). */
  readonly reservedKey: TargetKey;
  /** MapState.structureHp key: the structure tile or the building anchor tile (`String(i)`). */
  readonly key: DesignationKey;
  readonly stage: 'travel' | 'work';
}

/** WLD-113 (W2-4) the dining table a meal walks to: the building and the access tile (MAP-54) the colonist eats on. */
export interface EatTable {
  readonly buildingId: BuildingId;
  readonly tile: TileIndex;
}

/**
 * WLD-106 / NDS-25 (W2-2) eat: walk to the food source, then eat units one by one. At the start of each unit (stage
 * 'eat') one unit leaves the source (storage count or ground stack) into carryById ({ itemKind, amount: 1, freshness });
 * after needs.meal.eatTicksPerUnit ticks eatFood applies and the held unit is consumed (carryById = null). Another unit
 * follows while continueEating and the same source still holds unclaimed `itemKind`. A job cancelled mid-unit
 * (cancelJob, WLD-51) drops the held unit on the colonist's tile like any carried stack (no nutrition, never lost).
 * While stage === 'travel' one unit counts as a claim on `source`.
 *
 * W2-4 (WLD-113) table meals: when `table !== null` (warning / normal meal layers 2-1 / 2-2 only — a critical meal
 * 1-2 never uses a table) the colonist picks up min(plannedUnits, available) units at once at the source (into
 * carryById), walks to `table.tile` (stage 'toTable', carrying), then eats them one by one from the carried stack;
 * leftovers are dropped on that tile at the end (WLD-93). While stage === 'travel' the claim on `source` is
 * `plannedUnits`. No reservation (tables are shared). If the path to `table.tile` is blocked (at pick-up or while
 * 'toTable'), the meal switches to stage 'eat' with table = null on the spot (eating from the carried stack,
 * ateWithoutTable). `table === null` keeps the W2-2 flow above (one unit at a time from the source).
 */
export interface EatJob {
  readonly kind: 'eat';
  /** null (food is claimed by amount through `source`, WLD-100). */
  readonly reservedKey: null;
  readonly source: SupplySource;
  readonly itemKind: FoodItemId;
  /** W2-4: 'toTable' = carrying the planned units to `table.tile` (WLD-113). */
  readonly stage: 'travel' | 'toTable' | 'eat';
  /**
   * WLD-113 (W2-4) the dining table chosen at assignment, or null (no table within mood.table.maxManhattan, a critical
   * meal, or the blocked-path / demolished-table fallback). v8 saves migrate to null (WLD-89).
   */
  readonly table: EatTable | null;
  /**
   * WLD-113 (W2-4) units to pick up at once for a table meal: min(available, max(1, ceil((meal.satisfiedBelow - hunger)
   * / nutrition[itemKind])), work.carryCapacity, items.kinds[itemKind].maxStack), integer >= 1. Also the travel claim.
   * v8 saves migrate to 1 (WLD-89).
   */
  readonly plannedUnits: number;
  /** Ticks spent on the current unit (0 .. eatTicksPerUnit). */
  readonly progress: number;
  /** Units finished in this meal. */
  readonly unitsEaten: number;
  /** AI-22 (W2-3, was NDS-24): a sleeper woke up for this critical meal -> a sleep job follows it. */
  readonly resumeSleep: boolean;
  /**
   * AI-22 (W2-3): the `emergency` flag of the sleep this meal interrupted; the sleep job that follows the meal inherits
   * it. false when resumeSleep is false. v6 saves migrate to false (WLD-87).
   */
  readonly resumeSleepEmergency: boolean;
}

/**
 * WLD-107 / NDS-11 (W2-2) sleep in a bed (`bed:<buildingId>` reserved) or on the floor where the colonist stands.
 * W2-3: started by the AI-20 sleep layers; once asleep it runs to rest 100 (AI-21 full-rest lock) unless layer 0, a
 * critical meal (AI-22) or the emergency wake ends it.
 */
export interface SleepJob {
  readonly kind: 'sleep';
  /** `bed:<buildingId>` or null (floor). */
  readonly reservedKey: TargetKey | null;
  readonly bedId: BuildingId | null;
  /** Bed anchor tile, or the colonist's tile when sleeping on the floor. */
  readonly target: TileIndex;
  readonly stage: 'travel' | 'sleep';
  /**
   * AI-21 (W2-3): started by criticalSleep (1-3) while the effective preset was 'emergencyWork' (kept when the preset
   * changes later). Such a sleep also ends (stage 4) when shouldEndEmergencySleep: slot !== 'sleep' AND rest >= 25 AND
   * exhaustion < 0.85. v6 saves migrate to false (WLD-87).
   */
  readonly emergency: boolean;
}

/** WLD-108 / FOOD-14 (W2-2) sow the growing zone's crop on one empty soil tile. Work type + skill = WorkConfig.growing. */
export interface SowJob {
  readonly kind: 'sow';
  /** `crop:<tile>`. */
  readonly reservedKey: TargetKey;
  readonly target: TileIndex;
  readonly crop: GrowingCropId;
  readonly stage: 'travel' | 'work';
  readonly workDone: number;
}

/** WLD-108 / FOOD-13 (W2-2) harvest one mature crop (growth >= 1). Work type + skill = WorkConfig.growing. */
export interface HarvestCropJob {
  readonly kind: 'harvestCrop';
  /** `crop:<tile>`. */
  readonly reservedKey: TargetKey;
  readonly target: TileIndex;
  readonly stage: 'travel' | 'work';
  readonly workDone: number;
}

/** WLD-109 one ingredient taken by a cook job (FOOD-33 pick resolved to a source). */
export interface CookIngredient {
  readonly source: SupplySource;
  readonly itemKind: FoodItemId;
  readonly amount: number;
  /** Count-weighted freshness of the units picked up; null until fetched. cancelJob drops fetched units with it. */
  readonly freshness: number | null;
}

/**
 * WLD-109 / FOOD-31~36 (W2-2) cook one bill product at a stove. Work type + skill = WorkConfig.cooking.
 * fetch: visit `ingredients[fetched]` sources in order (each pick-up removes its units from the source); toStove: walk to
 * the stove; work: workDone grows by
 * the WLD-46 cooking speed until recipes[recipe].workTicks, then the hygiene roll (FOOD-36) decides product vs failure.
 * The product starts at initialFreshness (FOOD-34: ingredient freshness is not inherited). Not-yet-fetched ingredients
 * count as claims on their sources (WLD-100); cancelJob drops the fetched ones on the colonist's tile.
 */
export interface CookJob {
  readonly kind: 'cook';
  /** `stove:<buildingId>` (one cook per stove). */
  readonly reservedKey: TargetKey;
  readonly buildingId: BuildingId;
  readonly billId: number;
  readonly recipe: RecipeId;
  readonly ingredients: readonly CookIngredient[];
  /** Ingredients already picked up (0 .. ingredients.length). */
  readonly fetched: number;
  readonly stage: 'fetch' | 'toStove' | 'work';
  readonly workDone: number;
}

/**
 * WLD-114 (W2-4) research at a research bench (`research.benchKinds`). Work type + skill = WorkConfig.research.
 * travel -> work; every work tick (bench still in buildingsById, active research present) adds
 * getResearchRatePerHour / tph RP to the active node (RES-20/24) and research XP (RES-25 / AI-33), sessionTicks + 1.
 * Ends when sessionTicks >= research.job.sessionHours × tph (re-assigned at stage 3), when the active node completes
 * (every research job ends), when research is cleared, or when the bench is gone (work-tick guard -> cancelJob).
 */
export interface ResearchJob {
  readonly kind: 'research';
  /** `bench:<buildingId>` (one researcher per bench, WLD-40). */
  readonly reservedKey: TargetKey;
  readonly benchId: BuildingId;
  readonly stage: 'travel' | 'work';
  /** Work-stage ticks spent in this session (0 .. sessionHours × tph). */
  readonly sessionTicks: number;
}

/**
 * WLD-137 (PR-W3-2A stage 3 — the 1B contract named the doctor tasks in prose only) emergency tend. Work type
 * 'doctor'. travel (to the patient tile or a 4-neighbour) -> work: `workDone` + 1 per tick until
 * combatWorld.tendWorkTicks, then tendWounds (HLT-14). Ends early when the patient is dead, tended or no longer
 * bleeding.
 */
export interface TendJob {
  readonly kind: 'tend';
  /** `patient:<colonistId>` (one doctor per patient). */
  readonly reservedKey: TargetKey;
  readonly patientId: ColonistId;
  readonly stage: 'travel' | 'work';
  readonly workDone: number;
}

/**
 * WLD-137 (PR-W3-2A stage 3) rescue of an incapacitated colonist to the nearest free bed. Work type 'doctor'.
 * toPatient (to the patient tile) -> toBed (the patient is carried: its position follows the doctor) -> laid on the
 * bed's anchor tile. Holds `bed:<bedId>` as well (released with the job).
 */
export interface RescueJob {
  readonly kind: 'rescue';
  /** `patient:<colonistId>`. */
  readonly reservedKey: TargetKey;
  readonly patientId: ColonistId;
  readonly bedId: BuildingId;
  readonly stage: 'toPatient' | 'toBed';
}

export type Job =
  | HarvestJob
  | BuildJob
  | DeliverJob
  | HaulJob
  | MoveJob
  | RefuelJob
  | RepairJob
  | RepairStructureJob
  | UnloadJob
  | EatJob
  | SleepJob
  | SowJob
  | HarvestCropJob
  | CookJob
  | ResearchJob
  | TendJob
  | RescueJob;
export type JobKind = Job['kind'];

/**
 * WLD-142 ① (PR-GAIT, OQ-335) travel character of a colonist's current job and stage — the first layer of the gait
 * rule (`getGaitMode`). Derived, never saved.
 * - `urgent` (급함 — 플레이어가 기다리는 이동 · 생명 이동): every `move` (move order, muster slot / locker gear-swap
 *   legs, drafted moves, evacuation into the safe zone — all the same `move` job), every `rescue` stage, `tend` travel.
 * - `leisure` (휴식 — 쉬러 가는 길): `eat` travel / toTable, `sleep` travel.
 * - `work` (작업): the travel stages of every other job kind; also no job, and any non-travel stage (`isTravelStage`
 *   false — e.g. eat 'eat', sleep 'sleep', tend 'work').
 * Implementations classify with an exhaustive `switch` over `Job['kind']` (no `default`), so a new job kind fails the
 * type check until it is classified (4th-week extension point: firefighting / berserk → urgent, wander / recreation /
 * binge → leisure, hunting → work, self-admission / temperature flight → urgent — reserved, WLD-142).
 */
export type TravelCharacter = 'urgent' | 'leisure' | 'work';
export const TRAVEL_CHARACTERS: readonly TravelCharacter[] = ['urgent', 'leisure', 'work'];
