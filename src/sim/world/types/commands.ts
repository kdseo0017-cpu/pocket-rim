import type { ActivityPolicy } from '../../ai/types';
import type { AmmoKindId, BaseSupportKind, PulseRejectReason, SpellKind } from '../../combat/types';
import type { AimResolution } from '../../assist/types';
import type { RecipeId } from '../../food/types';
import type { HealthDamageKind } from '../../health/types';
import type { FoodPolicy } from '../../orders/types';
import type {
  BuildingId,
  BuildingKindId,
  DesignationKind,
  HubUpgradeRejectReason,
  RelocationRejectReason,
  GrowingCropId,
  OutwardChoice,
  ResourceId,
  StructureKind,
  TilePos,
} from '../../map/types';
import type { ResearchNodeId, ResearchSelectRejectReason } from '../../research/types';
import type { WeatherKind } from '../../temp/types';
import type { LockerRecipeId } from './config';
import type { TradeLines, TradeRejectReason } from './act1';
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
  | { readonly type: 'cancelBlueprints'; readonly tiles: readonly TilePos[] }
  | { readonly type: 'undoLastPlacement' }
  | { readonly type: 'designateHarvest'; readonly designation: DesignationKind; readonly tiles: readonly TilePos[] }
  | { readonly type: 'cancelDesignations'; readonly tiles: readonly TilePos[] }
  | { readonly type: 'setSpeed'; readonly speed: number }
  | { readonly type: 'togglePause' }
  | { readonly type: 'debugAddResource'; readonly resource: ResourceId; readonly amount: number }
  | { readonly type: 'debugSkipTicks'; readonly ticks: number }
  /**
   * WLD-172 (overhaul R1): one applyDamage hit — amount + damageKind instead of a body part. The hit uses the colonist's
   * armour slots (computeArmorProfile(...).slotPhysical) and one 'combat' nextFloat as injuryRoll.
   */
  | {
      readonly type: 'debugDamageColonist';
      readonly colonistId: ColonistId;
      readonly amount: number;
      readonly damageKind: HealthDamageKind;
    }
  /** WLD-12 / PWR-24: switch a building on / off. */
  | { readonly type: 'setBuildingEnabled'; readonly buildingId: BuildingId; readonly enabled: boolean }
  /** PWR-14: fuel generator overdrive toggle. */
  | { readonly type: 'setGeneratorOverdrive'; readonly buildingId: BuildingId; readonly overdrive: boolean }
  /** PWR-15: fuel generator auto-refuel toggle. */
  | { readonly type: 'setGeneratorAutoRefuel'; readonly buildingId: BuildingId; readonly autoRefuel: boolean }
  /** PWR-31: ask colonists to repair a broken building. */
  | { readonly type: 'designateRepair'; readonly buildingId: BuildingId }
  /** TMP-06 debug / test trigger: force a weather for `hours` game hours. */
  | { readonly type: 'debugSetWeather'; readonly weather: WeatherKind; readonly hours: number }
  /** NDS-20 (W2-2): a colonist's personal food policy. */
  | { readonly type: 'setFoodPolicy'; readonly colonistId: ColonistId; readonly policy: FoodPolicy }
  | { readonly type: 'setAllFoodPolicy'; readonly policy: FoodPolicy }
  | { readonly type: 'setAllActivityPolicy'; readonly policy: ActivityPolicy }
  | { readonly type: 'setActivityPolicy'; readonly colonistId: ColonistId; readonly policy: ActivityPolicy }
  /** ORD-50~52 (W2-2): the colony-wide ration override (특식령 / 생존 배급령 / 해제). */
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
  /**
   * RES-12 (W2-4): select / switch / clear the active research. null clears it and cancels every research job
   * (cancelJob); switching keeps every node's RP and keeps running research jobs (they progress the new node).
   */
  | { readonly type: 'setActiveResearch'; readonly nodeId: ResearchNodeId | null }
  /** RES-13 (W2-4, developer panel / browser audit): complete a node now (same validation as setActiveResearch). */
  | { readonly type: 'debugCompleteResearch'; readonly nodeId: ResearchNodeId }
  // --- PR-W3-2A combat world (WLD-133~135; PR-R: setGate / clearGate 🗑 — gate abolished) ---
  /** WLD-133 / ORD-30 formation slot editing. */
  | { readonly type: 'assignFormationSlot'; readonly colonistId: ColonistId; readonly tile: TilePos }
  | { readonly type: 'clearFormationSlot'; readonly colonistId: ColonistId }
  /**
   * 개편 R5 WLD-200 / ORD-70 / 72 / 49 the single [전투 소집] (the ORD-37 emergency swap-skip is deleted). UI defaults: evacuateNonCombatants
   * true; combatPowerSwitch false unless the sheet locks it on (getCombatPowerSwitchUi 'locked').
   */
  | {
      readonly type: 'musterBattleFormation';
      readonly evacuateNonCombatants: boolean;
      readonly combatPowerSwitch: boolean;
    }
  | { readonly type: 'dismissBattleFormation' }
  | { readonly type: 'setColonistDrafted'; readonly colonistId: ColonistId; readonly drafted: boolean }
  | { readonly type: 'repositionDeployedColonist'; readonly colonistId: ColonistId; readonly tile: TilePos }
  /** WLD-134 / ORD-47 / 49 shelter order on / off (a manual toggle clears shelterLinkedToMuster). */
  | { readonly type: 'setShelterActive'; readonly active: boolean }
  /** WLD-134 outfit to change into at a locker (null = none). */
  | { readonly type: 'setCombatOutfit'; readonly colonistId: ColonistId; readonly outfit: CombatOutfit | null }
  /** WLD-135 / CMB-51 base-support discharge pulse (legacy arena / domestic popup). */
  | { readonly type: 'activateBaseSupport'; readonly kind: BaseSupportKind; readonly center: TilePos }
  /** 개편 R6 CMB-80~86 act-1 spell with the AST-03 recorded aim resolution. */
  | { readonly type: 'activateSpell'; readonly kind: SpellKind; readonly aim: AimResolution }
  /** 개편 R6 CMB-90~92 [엄폐] toggle on a rampart tile. */
  | { readonly type: 'setColonistCover'; readonly colonistId: ColonistId; readonly covered: boolean }
  /** 개편 R6 CMB-93~95 self-tend (지혈) action. */
  | { readonly type: 'startSelfTend'; readonly colonistId: ColonistId }
  /** 개편 R7 WLD-241 the relay [가동] (latch). */
  | { readonly type: 'activateRelay'; readonly buildingId: BuildingId }
  /** 개편 R7 WLD-264 trade with the docked caravan (atomic). */
  | { readonly type: 'tradeCaravan'; readonly buy: TradeLines; readonly sell: TradeLines }
  /** 개편 R7 WLD-265 order the emergency pod (relay activated, buy only). */
  | { readonly type: 'orderEmergencyPod'; readonly buy: TradeLines }
  /** WLD-135 / CMB-25 shared colonist ammo kind. */
  | { readonly type: 'setAmmoKind'; readonly ammo: AmmoKindId }
  // --- 개편 R5 (world.md §4-22 WLD-200) ---
  /** WLD-200 / 202 the power panel tapped directly: a lever request toward `on` (source 'manual'). */
  | { readonly type: 'toggleCombatPower'; readonly on: boolean }
  /** WLD-200 / MAP-123 `[이설]` blueprint for a relocatableOnly building (anchor = top-left of the rotated footprint). */
  | {
      readonly type: 'placeRelocation';
      readonly buildingId: BuildingId;
      readonly x: number;
      readonly y: number;
      readonly rotation: number;
    }
  /** WLD-200 / MAP-125 hub upgrade blueprint (powerPanelCompleted = >= 1 completed combatWorld.powerPanelKinds). */
  | { readonly type: 'upgradeHub'; readonly buildingId: BuildingId }
  /** WLD-206 one craft slot of a combat locker (recipe null or count 0 = empty the slot). */
  | {
      readonly type: 'setLockerCraft';
      readonly buildingId: BuildingId;
      readonly slot: number;
      readonly recipe: LockerRecipeId | null;
      readonly count: number;
    }
  // --- Overhaul R3 (foodLogistics.md) ---
  /** MAP-111 tab switch of field tiles to the field kind that grows `crop` (0 ticks, structure key only). */
  | { readonly type: 'setFieldCrop'; readonly tiles: readonly TilePos[]; readonly crop: GrowingCropId }
  /** PWR-60 manual ON / OFF of `tilePower.manualToggle` tiles (mushroom rack). */
  | { readonly type: 'setTileModuleEnabled'; readonly tiles: readonly TilePos[]; readonly enabled: boolean }
  /** FOOD-56 one row of the colony-wide 4-row meal target. */
  | { readonly type: 'setMealTarget'; readonly meal: RecipeId; readonly target: number };

export type SimCommandType = SimCommand['type'];

/**
 * Whole-command rejection reasons.
 * moveColonist checks, in order: unknownColonist -> colonistUnavailable (incapacitated)
 *   -> outOfBounds -> impassable -> unreachable (PR-R WLD-52: canReachRegion(nav.regionGraph, region(colonist),
 *   region(goal)) false — one-way reachability, PTH-11).
 * debugDamageColonist: unknownColonist. setSpeed: invalidSpeed. debugSkipTicks: invalidTicks.
 * W2-1 building commands check `unknownBuilding` (no `map.buildingsById[buildingId]`) first, then:
 *   setBuildingEnabled: notApplicable unless getPowerRole(kind) !== 'none'. A locked hvac rejects reactivation with hvacCooldown.
 *   setGeneratorOverdrive / setGeneratorAutoRefuel: notApplicable unless getPowerRole(kind) === 'fuelGenerator'.
 *   designateRepair: notBroken unless readPowerSlots(building).broken.
 * debugSetWeather: invalidWeather unless WEATHER_KINDS includes `weather`, then invalidTicks unless `hours` is an
 *   integer >= 1.
 * W2-2:
 *   setFoodPolicy: unknownColonist -> invalidFoodPolicy (not in FOOD_POLICIES).
 * W2-3 (AI-10 / AI-11; the same value again = the same world object, no event):
 *   setWorkPriority: unknownColonist (not in colonistIds) -> invalidWorkType (not in WORK_TYPE_IDS) -> invalidPriority
 *     (not an integer in WorkConfig.priorityRange).
 * W2-4 (RES-12/13; the same value again = the same world object, no event):
 *   setActiveResearch (nodeId !== null) / debugCompleteResearch: unknownResearch (not a RESEARCH_NODE_IDS entry) ->
 *     alreadyResearched -> lockedByMilestone -> prerequisitesMissing (getResearchSelectRejection). A null nodeId is
 *     never rejected.
 *   placeBuilding: a locked kind is reported as buildingRejected { reason: 'researchLocked' } (WLD-115), not here.
 * PR-W3-2A (WLD-133~135; an unchanged result = the same world object, no event):
 *   (PR-R: setGate / clearGate and `invalidGate` removed.)
 *   assignFormationSlot: unknownColonist -> invalidTile (outside the map or impassable). clearFormationSlot:
 *     unknownColonist.
 *   setColonistDrafted / repositionDeployedColonist: unknownColonist -> colonistUnavailable (incapacitated);
 *     repositionDeployedColonist then invalidTile.
 *   setCombatOutfit: unknownColonist -> invalidOutfit (a kind missing from combatWorld.outfitResearch) ->
 *     researchLocked (its node not completed).
 *   activateBaseSupport: outOfBounds -> the CMB-51 reason ('coolingDown' | 'insufficientEnergy' | 'invalidAmount').
 *   setAmmoKind: invalidAmmo (not in AMMO_KIND_IDS) -> ammoOutOfStock (PR-W3-3B CMB-27: a stocked kind with less than 1
 *     round in readAmmoStock — an unstocked kind is never out of stock).
 *   dismissBattleFormation / setShelterActive: never rejected (ORD-33 / 34 no-ops).
 * 개편 R5 (WLD-200 / 206 / 207; an unchanged result = the same world object, no event):
 *   musterBattleFormation: noCombatLocker (no completed combatWorld.lockerKinds building — checked even while active).
 *   setColonistDrafted: unknownColonist -> colonistUnavailable -> noCombatLocker (drafted true only).
 *   setCombatOutfit: ... -> researchLocked -> lockerTierLocked (an armour whose combatWorld.armorLockerTier is greater
 *     than max(1, the highest tier among completed lockers)).
 *   toggleCombatPower: noPowerPanel (no completed combatWorld.powerPanelKinds building). on === combatPowerMode with no
 *     pending lever, or on === the pending lever's target => unchanged.
 *   placeRelocation: unknownBuilding -> the MAP-123 RelocationRejectReason (map order).
 *   upgradeHub: unknownBuilding -> the MAP-125 HubUpgradeRejectReason (map order).
 *   setLockerCraft: unknownBuilding -> notApplicable (not a lockerKinds building) -> invalidSlot (slot not 0 / 1) ->
 *     invalidRecipe (non-null and not a LOCKER_RECIPE_IDS entry) -> invalidCount (not an integer in
 *     [0, combatWorld.lockerCraft.maxCount]) -> researchLocked (the recipe's research node not completed; skipped when the
 *     slot is being emptied).
 * Overhaul R3 (whole command, atomic — any bad tile rejects all; an unchanged result = the same world object, no event):
 *   setFieldCrop: invalidCrop (no `fieldSite` structure kind has `crop`) -> outOfBounds (a tile outside the map) ->
 *     notField (a tile whose building-layer structure is not `fieldSite`).
 *   setTileModuleEnabled: outOfBounds -> notToggleable (a tile whose structure has no `tilePower.manualToggle`).
 *   setMealTarget: invalidMeal (not in RECIPE_IDS) -> invalidTarget (isValidMealTarget false).
 *   (FOOD-32 bills — addBill / setBillTarget / removeBill / setBillMode / moveBill and their reasons — are deleted.)
 */
export type CommandRejectReason =
  | 'unknownColonist'
  | 'colonistUnavailable'
  | 'outOfBounds'
  | 'impassable'
  | 'unreachable'
  | 'invalidSpeed'
  | 'invalidTicks'
  | 'unknownBuilding'
  | 'notApplicable'
  | 'notBroken'
  | 'hvacCooldown'
  | 'invalidWeather'
  | 'invalidFoodPolicy'
  | 'invalidActivityPolicy'
  | 'invalidWorkType'
  | 'invalidPriority'
  /** W2-4 RES-12/13. */
  | ResearchSelectRejectReason
  /** PR-W3-2A WLD-133~135. */
  | 'invalidTile'
  | 'invalidOutfit'
  | 'researchLocked'
  | 'invalidAmmo'
  /** PR-W3-3B WLD-135 / CMB-27. */
  | 'ammoOutOfStock'
  /** Overhaul R3. */
  | 'invalidCrop'
  | 'notField'
  | 'notToggleable'
  | 'invalidMeal'
  | 'invalidTarget'
  | PulseRejectReason
  /** 개편 R5 WLD-200 / 206 / 207. */
  | 'noCombatLocker'
  | 'noPowerPanel'
  | 'lockerTierLocked'
  | 'invalidSlot'
  | 'invalidRecipe'
  | 'invalidCount'
  | RelocationRejectReason
  | HubUpgradeRejectReason
  /** 개편 R6 (CMB-80~95). */
  | 'noPoweredFortification'
  | 'invalidAim'
  | 'notOnRampart'
  | 'notBleeding'
  /** 개편 R7 WLD-241 / 242 / 264 / 265. */
  | 'relayAlreadyActive'
  | 'relayLatched'
  | 'relayNotActivated'
  | TradeRejectReason;
