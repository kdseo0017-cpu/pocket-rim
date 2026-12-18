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

/**
 * Overhaul R3 WLD-191 haul destination (물류안 A): the shelter hatch storage or one shelf tile (rack, `slot:<tile>`
 * reserved from assignment to drop-off — WLD-104 arrival rules). Always destRank > srcRank.
 */
export type HaulDestination = { readonly kind: 'storage' } | { readonly kind: 'shelf'; readonly tile: TileIndex };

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
 *   haul toStorage            -> [map.hatchIndex] (overhaul R0 WLD-166: the hatch is the only haul destination);
 *   eat travel                -> [map.hatchIndex] (storage source) or [item.tile];
 *   sleep travel              -> [bed anchor tile] (bed) or [the colonist's own tile] (floor, no travel);
 *   sow / harvestCrop travel  -> [target] (the growing tile itself is passable soil);
 *   cook fetch                -> the current ingredient source; cook toStove / work -> access tiles of the stove.
 * W2-4 (WLD-113 / WLD-114):
 *   research (travel / work)  -> access tiles of the research bench footprint.
 * `reservedKey` is the reservation the job holds (null = none).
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
 * Ground stack -> a higher-ranked place (overhaul R3 WLD-191: the hatch or a shelf tile, destRank > srcRank; a ground
 * stack on a rack is a source too). Stage names kept: 'toStorage' = carrying to the destination.
 */
export interface HaulJob {
  readonly kind: 'haul';
  /** `item:<itemId>` until pick-up, then null. */
  readonly reservedKey: TargetKey | null;
  readonly itemId: ItemId;
  /** Overhaul R3 WLD-191 where the stack goes. */
  readonly destination: HaulDestination;
  /** Overhaul R3 WLD-191 `slot:<tile>` while destination is a shelf (held from assignment to drop-off), else null. */
  readonly slotKey: TargetKey | null;
  readonly stage: 'toItem' | 'toStorage';
}

/**
 * Overhaul R3 WLD-191 (restores pre-R0 WLD-105): shelter hatch storage -> a shelf tile of higher rank (perishable
 * food -> freezer rack, non-perishable -> storage rack). Work type = WorkConfig.hauling.workType. While stage ===
 * 'toStorage' (walking to the hatch) `amount` counts as a storage claim of `itemKind`; at the hatch the units (with
 * storageFreshness) move into carryById. Subject to the logistics cooldown (srcRank >= 1).
 */
export interface UnloadJob {
  readonly kind: 'unload';
  /** `slot:<tile>` of the destination (held until drop-off). */
  readonly reservedKey: TargetKey;
  readonly itemKind: ItemKindId;
  /** Claimed units (integer >= 1, <= min(carryCapacity, maxStack room of the shelf tile)). */
  readonly amount: number;
  /** Destination shelf tile. */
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

/**
 * WLD-106 / NDS-25 (W2-2) eat: walk to the food source, then eat units one by one. At the start of each unit (stage
 * 'eat') one unit leaves the source (storage count or ground stack) into carryById ({ itemKind, amount: 1, freshness });
 * after needs.meal.eatTicksPerUnit ticks eatFood applies and the held unit is consumed (carryById = null). Another unit
 * follows while continueEating and the same source still holds unclaimed `itemKind`. A job cancelled mid-unit
 * (cancelJob, WLD-51) drops the held unit on the colonist's tile like any carried stack (no nutrition, never lost).
 * While stage === 'travel' one unit counts as a claim on `source`.
 */
export interface EatJob {
  readonly kind: 'eat';
  /** null (food is claimed by amount through `source`, WLD-100). */
  readonly reservedKey: null;
  readonly source: SupplySource;
  readonly itemKind: FoodItemId;
  /** (Overhaul R0 deletes the WLD-113 dining-table stage 'toTable'.) */
  readonly stage: 'travel' | 'eat';
  /** Ticks spent on the current unit (0 .. eatTicksPerUnit). */
  readonly progress: number;
  /** Units finished in this meal. */
  readonly unitsEaten: number;
  /** AI-22 (W2-3, was NDS-24): a sleeper woke up for this critical meal -> a sleep job follows it. */
  readonly resumeSleep: boolean;
}

/**
 * WLD-107 / NDS-11 (W2-2) sleep in a bed (`bed:<buildingId>` reserved) or on the floor where the colonist stands.
 * W2-3: started by the AI-20 sleep layers; once asleep it runs to rest 100 (AI-21 full-rest lock) unless layer 0, a
 * critical meal (AI-22) ends it (overhaul R0: the emergency sleep / wake is deleted with the emergencyWork preset).
 */
export interface SleepJob {
  readonly kind: 'sleep';
  /** `bed:<buildingId>` or null (floor). */
  readonly reservedKey: TargetKey | null;
  readonly bedId: BuildingId | null;
  /** Bed anchor tile, or the colonist's tile when sleeping on the floor. */
  readonly target: TileIndex;
  readonly stage: 'travel' | 'sleep';
}

/**
 * Overhaul R3 FOOD-51 (restores pre-R0 WLD-108) sow the tile's `StructureSpec.crop` on an empty crop tile (field or
 * mushroom rack). Work type + skill = WorkConfig.growing; work = getSowWork. Completion writes { crop, growth: 0 }.
 */
export interface SowJob {
  readonly kind: 'sow';
  /** `crop:<tile>`. */
  readonly reservedKey: TargetKey;
  readonly target: TileIndex;
  readonly crop: GrowingCropId;
  readonly stage: 'travel' | 'work';
  readonly workDone: number;
}

/**
 * Overhaul R3 FOOD-51 (restores pre-R0 WLD-108) harvest one mature crop (growth >= 1): harvestYield units dropped on
 * the tile (freshness 1.0), the crop entry removed. Work type + skill = WorkConfig.growing.
 */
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
 * WLD-137 / WLD-173 (overhaul R1) emergency tend = stop the bleeding. Work type 'doctor'. travel (to the patient tile
 * or a 4-neighbour) -> work: `workDone` + 1 per tick until combatWorld.tendWorkTicks, then
 * tendWounds(health, doctor skills.medicine, config.health) (HLT-44). Ends early when the patient no longer bleeds
 * (bleedRatePerHour === 0).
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

/**
 * 개편 R5 WLD-202 pull the power-panel lever (switch combatPowerMode to combat.powerLever.target). Assigned by the stage-3
 * lever selection (not by the work assignment; no work type / priority). travel (run — `urgent`) -> work: workDone + 1
 * per tick; at combatWorld.leverTicks: combatPowerMode = target, powerLever = null, PWR-73 dispatch, event
 * combatPowerSwitched, job ends. Goal tiles = access tiles of the panel footprint.
 */
export interface OperateLeverJob {
  readonly kind: 'operateLever';
  /** `lever:<panelId>` (one operator per panel). */
  readonly reservedKey: TargetKey;
  readonly panelId: BuildingId;
  readonly stage: 'travel' | 'work';
  readonly workDone: number;
}

/**
 * 개편 R5 WLD-203 change into the combat gear at a locker. Assigned by the stage-3 combat moves to a drafted colonist
 * that needs it (deployment needsGearSwap, or an individual draft with gearedById false). travel (run — `urgent`) to the
 * nearest locker access tile -> wait (while !canSwapAtLocker) -> swap: workDone + 1 per tick; at
 * combatWorld.gearSwapTicks: weapon / armour = combatOutfit ?? colonistLoadout, gearedById = true, needsGearSwap = false,
 * job ends (the combat moves then send it to its slot).
 */
export interface GearSwapJob {
  readonly kind: 'gearSwap';
  readonly reservedKey: null;
  readonly lockerId: BuildingId;
  readonly stage: 'travel' | 'wait' | 'swap';
  readonly workDone: number;
}

/**
 * 개편 R5 WLD-205 return the combat gear at a locker (healthy colonists after a dismiss / individual undraft). Assigned
 * in stage 3 to an undrafted, able colonist with gearedById true. travel (walk — `work`) -> work: workDone + 1 per tick;
 * at combatWorld.gearReturnTicks: weapon / armour = colonistLoadout, gearedById = false, job ends. No power needed.
 */
export interface GearReturnJob {
  readonly kind: 'gearReturn';
  readonly reservedKey: null;
  readonly lockerId: BuildingId;
  readonly stage: 'travel' | 'work';
  readonly workDone: number;
}

/**
 * 개편 R5 WLD-206 work one craft slot of a combat locker. Work type `crafting` (skill crafting). travel -> work: at the
 * first work tick of a unit (slot workDone 0) the inputs are taken remotely; each work tick the SLOT's workDone grows by
 * the work speed (the progress lives in the locker state, never in the job — WLD-206 / DAG ④-2); T2+ progresses only
 * while isCombatLockerPowered. Ends when the slot empties, the locker pauses (muster / combatPowerMode) or the job is
 * cancelled (the slot keeps its workDone).
 */
export interface LockerCraftJob {
  readonly kind: 'lockerCraft';
  /** `craftSlot:<lockerId>:<slot>` (DAG 기교 ⑥ — two slots, two workers). */
  readonly reservedKey: TargetKey;
  readonly lockerId: BuildingId;
  readonly slot: 0 | 1;
  readonly stage: 'travel' | 'work';
}

export type Job =
  | OperateLeverJob
  | GearSwapJob
  | GearReturnJob
  | LockerCraftJob
  | FeedJob
  | HarvestJob
  | BuildJob
  | DeliverJob
  | HaulJob
  | UnloadJob
  | MoveJob
  | RefuelJob
  | RepairJob
  | RepairStructureJob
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
 * - `urgent` (급함 — 플레이어가 기다리는 이동 · 생명 이동): every `move` (move order, muster slot, drafted moves,
 *   evacuation into the safe zone — all the same `move` job), every `rescue` stage, `tend` travel; 개편 R5: `operateLever`
 *   travel and `gearSwap` travel (WLD-202 / 203 — run ×1.3).
 *   (`gearReturn` / `lockerCraft` travel = `work`, WLD-205 걸음 normal.)
 * - `leisure` (휴식 — 쉬러 가는 길): `eat` travel, `sleep` travel.
 * - `work` (작업): the travel stages of every other job kind; also no job, and any non-travel stage (`isTravelStage`
 *   false — e.g. eat 'eat', sleep 'sleep', tend 'work').
 * Implementations classify with an exhaustive `switch` over `Job['kind']` (no `default`), so a new job kind fails the
 * type check until it is classified (4th-week extension point: firefighting / berserk → urgent, wander / recreation /
 * binge → leisure, hunting → work, self-admission / temperature flight → urgent — reserved, WLD-142).
 */
export type TravelCharacter = 'urgent' | 'leisure' | 'work';
export const TRAVEL_CHARACTERS: readonly TravelCharacter[] = ['urgent', 'leisure', 'work'];

/** R4-02 환자 예약과 음식 1개 수량 청구. 수령 뒤 취소 시 운반품을 드롭한다. */
export interface FeedJob {
  readonly kind: 'feed';
  readonly reservedKey: TargetKey;
  readonly patientId: ColonistId;
  readonly source: SupplySource;
  readonly itemKind: FoodItemId;
  readonly stage: 'fetch' | 'toPatient' | 'feed';
  readonly progress: number;
}
