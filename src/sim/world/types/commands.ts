import type { SchedulePresetId } from '../../ai/types';
import type { AmmoKindId, BaseSupportKind, PulseRejectReason } from '../../combat/types';
import type { BillMode, RecipeId } from '../../food/types';
import type { BodyPartId } from '../../health/types';
import type { FoodPolicy, RationOverrideMode } from '../../orders/types';
import type {
  BuildingId,
  BuildingKindId,
  DesignationKind,
  OutwardChoice,
  ResourceId,
  StructureKind,
  TilePos,
  ZoneId,
  ZoneSettings,
} from '../../map/types';
import type { ResearchNodeId, ResearchSelectRejectReason } from '../../research/types';
import type { WeatherKind } from '../../temp/types';
import type { ColonistId, CombatOutfit, WorkTypeId } from './entities';

// ---------------------------------------------------------------------------
// Commands (ARCH-12, WLD-12)
// ---------------------------------------------------------------------------

export type SimCommand =
  | { readonly type: 'moveColonist'; readonly colonistId: ColonistId; readonly x: number; readonly y: number }
  | {
      readonly type: 'placeBlueprints';
      readonly structure: StructureKind;
      readonly tiles: readonly TilePos[];
      /** PR-S S2 WLD-157: outward side of a rampart / gate (MAP-77); absent = 'auto'. Ignored for other structures. */
      readonly outward?: OutwardChoice;
    }
  /** PR-S S2 WLD-157: add material to completed ramparts / gates (MAP-78 placeUpgradeBlueprints). */
  | { readonly type: 'upgradeStructures'; readonly tiles: readonly TilePos[] }
  | {
      readonly type: 'placeBuilding';
      readonly building: BuildingKindId;
      /** Anchor = top-left tile of the rotated footprint (MAP-51). */
      readonly x: number;
      readonly y: number;
      /** 0..3 (MAP-51); anything else is rejected with `invalidRotation` (MAP-53). */
      readonly rotation: number;
    }
  | { readonly type: 'createZone'; readonly zone: ZoneSettings; readonly tiles: readonly TilePos[] }
  | { readonly type: 'addZoneTiles'; readonly zoneId: ZoneId; readonly tiles: readonly TilePos[] }
  | { readonly type: 'removeZoneTiles'; readonly zoneId: ZoneId; readonly tiles: readonly TilePos[] }
  | { readonly type: 'deleteZone'; readonly zoneId: ZoneId }
  | { readonly type: 'cancelBlueprints'; readonly tiles: readonly TilePos[] }
  | { readonly type: 'undoLastPlacement' }
  | { readonly type: 'designateHarvest'; readonly designation: DesignationKind; readonly tiles: readonly TilePos[] }
  | { readonly type: 'cancelDesignations'; readonly tiles: readonly TilePos[] }
  | { readonly type: 'setSpeed'; readonly speed: number }
  | { readonly type: 'togglePause' }
  | { readonly type: 'debugAddResource'; readonly resource: ResourceId; readonly amount: number }
  | { readonly type: 'debugSkipTicks'; readonly ticks: number }
  | {
      readonly type: 'debugDamageColonist';
      readonly colonistId: ColonistId;
      readonly part: BodyPartId;
      readonly amount: number;
    }
  /** WLD-12 / PWR-24: switch a building on / off (vent: open / closed). */
  | { readonly type: 'setBuildingEnabled'; readonly buildingId: BuildingId; readonly enabled: boolean }
  /** PWR-14: fuel generator overdrive toggle. */
  | { readonly type: 'setGeneratorOverdrive'; readonly buildingId: BuildingId; readonly overdrive: boolean }
  /** PWR-15: fuel generator auto-refuel toggle. */
  | { readonly type: 'setGeneratorAutoRefuel'; readonly buildingId: BuildingId; readonly autoRefuel: boolean }
  /** PWR-31: ask colonists to repair a broken building. */
  | { readonly type: 'designateRepair'; readonly buildingId: BuildingId }
  /** TMP-31: heater / cooler target temperature (°C). */
  | { readonly type: 'setTargetTemperature'; readonly buildingId: BuildingId; readonly target: number }
  /** TMP-06 debug / test trigger: force a weather for `hours` game hours. */
  | { readonly type: 'debugSetWeather'; readonly weather: WeatherKind; readonly hours: number }
  /** MAP-62 (W2-2): replace a zone's settings (same kind). The UI debounces filter edits (OQ-126 ③). */
  | { readonly type: 'setZoneSettings'; readonly zoneId: ZoneId; readonly settings: ZoneSettings }
  /** NDS-20 (W2-2): a colonist's personal food policy. */
  | { readonly type: 'setFoodPolicy'; readonly colonistId: ColonistId; readonly policy: FoodPolicy }
  /** ORD-50~52 (W2-2): the colony-wide ration override (특식령 / 생존 배급령 / 해제). */
  | { readonly type: 'setRationOverride'; readonly mode: RationOverrideMode }
  /** FOOD-32 (W2-2): append a bill to a stove's list. */
  | {
      readonly type: 'addBill';
      readonly buildingId: BuildingId;
      readonly recipe: RecipeId;
      readonly mode: BillMode;
      readonly target: number;
    }
  /** FOOD-32 (W2-2): change a bill's target (doX / doUntilX). */
  | { readonly type: 'setBillTarget'; readonly buildingId: BuildingId; readonly billId: number; readonly target: number }
  /** FOOD-32 (W2-2): delete a bill (an in-progress cook of it is cancelled). */
  | { readonly type: 'removeBill'; readonly buildingId: BuildingId; readonly billId: number }
  /**
   * AI-10 (W2-3): one cell of the work tab. Priority 0 on the work type of the colonist's current job cancels that job
   * in the same stage 1 (cancelJob, WLD-51).
   */
  | {
      readonly type: 'setWorkPriority';
      readonly colonistId: ColonistId;
      readonly workType: WorkTypeId;
      readonly priority: number;
    }
  /** AI-11 (W2-3): a colonist's schedule preset (running jobs untouched; the next tick reads the new slot). */
  | { readonly type: 'setSchedulePreset'; readonly colonistId: ColonistId; readonly preset: SchedulePresetId }
  /**
   * RES-12 (W2-4): select / switch / clear the active research. null clears it and cancels every research job
   * (cancelJob); switching keeps every node's RP and keeps running research jobs (they progress the new node).
   */
  | { readonly type: 'setActiveResearch'; readonly nodeId: ResearchNodeId | null }
  /** RES-13 (W2-4, developer panel / browser audit): complete a node now (same validation as setActiveResearch). */
  | { readonly type: 'debugCompleteResearch'; readonly nodeId: ResearchNodeId }
  /**
   * OQ-127 / RES-41 (W2-4 1B): change a bill's mode and target together; `done` is kept (FOOD-32 isValidBill).
   * Shared by the hub [생산] tab and the stove sheet. Save schema unchanged.
   */
  | {
      readonly type: 'setBillMode';
      readonly buildingId: BuildingId;
      readonly billId: number;
      readonly mode: BillMode;
      readonly target: number;
    }
  /**
   * OQ-127 / RES-41 (W2-4 1B): move a bill inside its stove's list to `toIndex` (clamped to 0 .. length - 1; the other
   * bills keep their relative order). List order = cooking priority (WLD-109). Save schema unchanged.
   */
  | { readonly type: 'moveBill'; readonly buildingId: BuildingId; readonly billId: number; readonly toIndex: number }
  // --- PR-W3-2A combat world (WLD-133~135; PR-R: setGate / clearGate 🗑 — gate abolished) ---
  /** WLD-133 / ORD-30 formation slot editing. */
  | { readonly type: 'assignFormationSlot'; readonly colonistId: ColonistId; readonly tile: TilePos }
  | { readonly type: 'clearFormationSlot'; readonly colonistId: ColonistId }
  /** WLD-134 / ORD-36 / 37 / 49 muster (UI defaults: skipGearSwap false, evacuateNonCombatants true). */
  | { readonly type: 'musterBattleFormation'; readonly skipGearSwap: boolean; readonly evacuateNonCombatants: boolean }
  | { readonly type: 'dismissBattleFormation' }
  | { readonly type: 'setColonistDrafted'; readonly colonistId: ColonistId; readonly drafted: boolean }
  | { readonly type: 'repositionDeployedColonist'; readonly colonistId: ColonistId; readonly tile: TilePos }
  /** WLD-134 / ORD-47 / 49 shelter order on / off (a manual toggle clears shelterLinkedToMuster). */
  | { readonly type: 'setShelterActive'; readonly active: boolean }
  /** WLD-134 outfit to change into at a locker (null = none). */
  | { readonly type: 'setCombatOutfit'; readonly colonistId: ColonistId; readonly outfit: CombatOutfit | null }
  /** WLD-135 / CMB-51 base-support discharge pulse. */
  | { readonly type: 'activateBaseSupport'; readonly kind: BaseSupportKind; readonly center: TilePos }
  /** WLD-135 / CMB-25 shared colonist ammo kind. */
  | { readonly type: 'setAmmoKind'; readonly ammo: AmmoKindId };

export type SimCommandType = SimCommand['type'];

/**
 * Whole-command rejection reasons.
 * moveColonist checks, in order: unknownColonist -> colonistUnavailable (dead or incapacitated)
 *   -> outOfBounds -> impassable -> unreachable (PR-R WLD-52: canReachRegion(nav.regionGraph, region(colonist),
 *   region(goal)) false — one-way reachability, PTH-11).
 * debugDamageColonist: unknownColonist. setSpeed: invalidSpeed. debugSkipTicks: invalidTicks.
 * createZone: invalidZoneSettings (MAP-60 isValidZoneSettings). addZoneTiles / removeZoneTiles / deleteZone:
 *   unknownZone.
 * W2-1 building commands check `unknownBuilding` (no `map.buildingsById[buildingId]`) first, then:
 *   setBuildingEnabled: notApplicable unless getPowerRole(kind) !== 'none' or `temp.vents[kind]` exists.
 *   setGeneratorOverdrive / setGeneratorAutoRefuel: notApplicable unless getPowerRole(kind) === 'fuelGenerator'.
 *   designateRepair: notBroken unless readPowerSlots(building).broken.
 *   setTargetTemperature: notApplicable unless `temp.heaters[kind]` or `temp.coolers[kind]` exists, then
 *     invalidTemperature when normalizeTargetTemperature(target) is null.
 * debugSetWeather: invalidWeather unless WEATHER_KINDS includes `weather`, then invalidTicks unless `hours` is an
 *   integer >= 1.
 * W2-2:
 *   setZoneSettings: unknownZone -> invalidZoneSettings (isValidZoneSettings false, or settings.kind differs from the
 *     zone's kind).
 *   setFoodPolicy: unknownColonist -> invalidFoodPolicy (not in FOOD_POLICIES).
 *   setRationOverride: invalidRationMode (not 'none' / 'feast' / 'survival').
 *   addBill: unknownBuilding -> notApplicable (config.food.stoves[kind] missing) -> invalidBill (isValidBill false)
 *     -> tooManyBills (the list already holds stoves[kind].maxBills bills).
 *   setBillTarget: unknownBuilding -> unknownBill (no bill with that id on the building) -> invalidBill
 *     (isValidBill(kind, bill.recipe, bill.mode, target) false).
 *   removeBill: unknownBuilding -> unknownBill.
 * W2-3 (AI-10 / AI-11; the same value again = the same world object, no event):
 *   setWorkPriority: unknownColonist (not in colonistIds) -> invalidWorkType (not in WORK_TYPE_IDS) -> invalidPriority
 *     (not an integer in WorkConfig.priorityRange).
 *   setSchedulePreset: unknownColonist -> invalidSchedulePreset (not in SCHEDULE_PRESET_IDS).
 * W2-4 (RES-12/13; the same value again = the same world object, no event):
 *   setActiveResearch (nodeId !== null) / debugCompleteResearch: unknownResearch (not a RESEARCH_NODE_IDS entry) ->
 *     alreadyResearched -> lockedByMilestone -> prerequisitesMissing (getResearchSelectRejection). A null nodeId is
 *     never rejected.
 *   placeBuilding: a locked kind is reported as buildingRejected { reason: 'researchLocked' } (WLD-115), not here.
 * W2-4 1B (OQ-127; a result equal to the current list = the same world object, no event):
 *   setBillMode: unknownBuilding -> unknownBill -> invalidBill (isValidBill(kind, bill.recipe, mode, target) false).
 *   moveBill: unknownBuilding -> unknownBill -> invalidBill (toIndex is not an integer; integers are clamped).
 * PR-W3-2A (WLD-133~135; an unchanged result = the same world object, no event):
 *   (PR-R: setGate / clearGate and `invalidGate` removed.)
 *   assignFormationSlot: unknownColonist -> invalidTile (outside the map or impassable). clearFormationSlot:
 *     unknownColonist.
 *   setColonistDrafted / repositionDeployedColonist: unknownColonist -> colonistUnavailable (dead or incapacitated);
 *     repositionDeployedColonist then invalidTile.
 *   setCombatOutfit: unknownColonist -> invalidOutfit (a kind missing from combatWorld.outfitResearch) ->
 *     researchLocked (its node not completed).
 *   activateBaseSupport: outOfBounds -> the CMB-51 reason ('coolingDown' | 'insufficientEnergy' | 'invalidAmount').
 *   setAmmoKind: invalidAmmo (not in AMMO_KIND_IDS) -> ammoOutOfStock (PR-W3-3B CMB-27: a stocked kind with less than 1
 *     round in readAmmoStock — an unstocked kind is never out of stock).
 *   musterBattleFormation / dismissBattleFormation / setShelterActive: never rejected (ORD-33 / 34 no-ops).
 */
export type CommandRejectReason =
  | 'unknownColonist'
  | 'colonistUnavailable'
  | 'outOfBounds'
  | 'impassable'
  | 'unreachable'
  | 'invalidSpeed'
  | 'invalidTicks'
  | 'invalidZoneSettings'
  | 'unknownZone'
  | 'unknownBuilding'
  | 'notApplicable'
  | 'notBroken'
  | 'invalidTemperature'
  | 'invalidWeather'
  | 'invalidFoodPolicy'
  | 'invalidRationMode'
  | 'invalidBill'
  | 'tooManyBills'
  | 'unknownBill'
  | 'invalidWorkType'
  | 'invalidPriority'
  | 'invalidSchedulePreset'
  /** W2-4 RES-12/13. */
  | ResearchSelectRejectReason
  /** PR-W3-2A WLD-133~135. */
  | 'invalidTile'
  | 'invalidOutfit'
  | 'researchLocked'
  | 'invalidAmmo'
  /** PR-W3-3B WLD-135 / CMB-27. */
  | 'ammoOutOfStock'
  | PulseRejectReason;
