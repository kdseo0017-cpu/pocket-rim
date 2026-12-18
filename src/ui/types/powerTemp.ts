import type { LensId } from '../../data/viewConfig';
import type {
  BuildingId,
  BuildingKindId,
  BuildingPlacementRejectReason,
  HubUpgradeRejectReason,
  RelocationRejectReason,
  ResourceAmounts,
  TileIndex,
} from '../../sim/map/types';
import type { LockerCraftSlot, LockerRecipeId } from '../../sim/world/types';
import type { PowerRole } from '../../sim/power/types';
import type { WeatherKind } from '../../sim/temp/types';
import type { SignalLevel } from './hud';
import type { PreviewTile } from './tools';

// ---------------------------------------------------------------------------
// W2-1 power / temperature HUD, sheets, lenses and facility placement (src/ui/powerTemp.ts)
// ---------------------------------------------------------------------------

/** UX-02 row 2 `⚡ 사용/총` (PWR-40 getPowerSummary of world.map at world.tick). */
export interface PowerIndicatorModel {
  /** Math.round(summary.demand). */
  readonly used: number;
  /** Math.round(summary.supply). */
  readonly total: number;
  /**
   * 'red' when summary.shedCount > 0; else 'yellow' when summary.brokenCount > 0, or summary.demand >
   * summary.supply (batteries draining), or 0 < shelterHoursLeft <= max(config.power.shelterBattery.warnHoursLeft);
   * else 'green'.
   */
  readonly level: SignalLevel;
  readonly shedCount: number;
  readonly brokenCount: number;
  /** Math.round(summary.stored) / Math.round(summary.capacity) (long-press tooltip). */
  readonly stored: number;
  readonly capacity: number;
  readonly shelterHoursLeft: number;
}

/** UX-02 row 1 temperature group (TMP-10 / 12 / 40). */
export interface TempIndicatorModel {
  /** Math.round(outdoorTemperature(world.tick, world.climate.weather, ...)). */
  readonly outdoorC: number;
  /** getWeatherKind(world.climate.weather, world.tick) (UX-11 weather icon). */
  readonly weather: WeatherKind;
}

/** Generator / electric device / battery sheet (UX-10, W2-1). */
export interface BuildingSheetModel {
  readonly id: BuildingId;
  readonly kind: BuildingKindId;
  readonly anchor: TileIndex;
  /** getPowerRole(kind). */
  readonly role: PowerRole;
  readonly enabled: boolean;
  /** [전원] is shown: role !== 'none'. */
  readonly canToggle: boolean;
  /** readPowerSlots(building) values. */
  readonly powered: boolean;
  readonly shed: boolean;
  readonly broken: boolean;
  readonly repairRequested: boolean;
  /** fuelGenerator / solar: slots.output (last balance); every other role 0. */
  readonly output: number;
  /** consumer: -powerDelta (its draw while powered); every other role 0. */
  readonly consumption: number;
  /** fuelGenerator only (spec = config.power.fuelGenerators[kind]), else null. */
  readonly generator: {
    readonly fuel: number;
    readonly fuelCapacity: number;
    /** slots.heat (0..1). */
    readonly heat: number;
    /** slots.heat >= spec.heatWarnRatio. */
    readonly heatWarn: boolean;
    readonly overdrive: boolean;
    readonly autoRefuel: boolean;
  } | null;
  /** battery only (spec = config.power.batteries[kind]), else null. */
  readonly battery: { readonly stored: number; readonly capacity: number } | null;
  /** 개편 R5 WLD-213 hub block (spec has relocatableOnly — locker / power panel), else null. */
  readonly hub: HubSheetModel | null;
  /**
   * 개편 R7 WLD-241~244 relay block (spec has latchActivation), else null: [가동] while not activated, then the
   * progress share (0..1), the next relay wave countdown (whole real seconds at 1×, null when none) and completion.
   */
  readonly relay: {
    readonly activated: boolean;
    readonly progress: number;
    readonly completed: boolean;
    readonly nextWaveSeconds: number | null;
  } | null;
}

/** 개편 R5 WLD-213 the hub part of the building sheet (minimal frame: existing sheet rows · text · plain colours). */
export interface HubSheetModel {
  /** findHubBlueprintKey !== null: a relocation / upgrade is under construction ([이설] / [업그레이드] disabled). */
  readonly busy: boolean;
  /** busy because of a relocation blueprint (else an upgrade one, or not busy). */
  readonly relocating: boolean;
  /** [이설] enabled = !busy. */
  readonly canRelocate: boolean;
  /** Tiered hub (buildConfig.lockerTiers.kinds) only, else null. */
  readonly locker: {
    readonly tier: number;
    /** The MAP-125 dry run (placeHubUpgradeBlueprint on world.map): null = [업그레이드] enabled. */
    readonly upgradeRejected: HubUpgradeRejectReason | null;
    /** lockerTiers.tiers[tier + 1].cost, or null at tierMax. */
    readonly upgradeCost: ResourceAmounts | null;
    /** readLockerCraftSlots (index 0, 1). */
    readonly slots: readonly [LockerCraftSlot, LockerCraftSlot];
    /** isLockerCraftPaused (shows "전투 중 일시정지"). */
    readonly craftPaused: boolean;
    /** Recipes whose research is done (LOCKER_RECIPE_IDS order) — the slot picker choices. */
    readonly recipes: readonly LockerRecipeId[];
  } | null;
  /** Power panel (combatWorld.powerPanelKinds) only, else null. */
  readonly panel: {
    /** combat.combatPowerMode. */
    readonly combatPowerOn: boolean;
    /** combat.powerLever?.target ?? null (a lever request waiting for its operator). */
    readonly pendingTarget: boolean | null;
  } | null;
}

/** 개편 R5 WLD-213 hub sheet verbs (each maps to its SimCommands — hubSheetCommands in src/ui/powerTemp.ts). */
export type HubSheetAction =
  | { readonly kind: 'upgrade' }
  /** [전투 전력 전환] toggle: toggleCombatPower { on: !(pendingTarget ?? combatPowerOn) }. */
  | { readonly kind: 'toggleCombatPower' }
  | {
      readonly kind: 'setCraft';
      readonly slot: 0 | 1;
      readonly recipe: LockerRecipeId | null;
      readonly count: number;
    };

/** Building sheet verbs: [전원] [과출력] [자동급유] [수리] and target ±. */
export type BuildingSheetAction = 'toggleEnabled' | 'toggleOverdrive' | 'toggleAutoRefuel' | 'repair' | 'activateRelay';

/** Room sheet (UX-10 방 바닥, W2-1): size in tiles. */
export interface RoomSheetModel {
  readonly roomId: number;
  readonly tileCount: number;
}

/** UX-07 blueprint preview. */
export interface FacilityPreview {
  /** In-grid tiles of the rotated footprint rectangle anchored at `anchor` (row-major), each with valid === `valid`. */
  readonly tiles: readonly PreviewTile[];
  /**
   * placeBuildingBlueprint(world.map, kind, anchor, rotation, ...).rejected === null; 개편 R5 with `relocateFrom` (the
   * [이설] placement mode) placeRelocationBlueprint(world.map, relocateFrom, anchor, rotation, ...).rejected === null.
   */
  readonly valid: boolean;
  readonly reason: BuildingPlacementRejectReason | RelocationRejectReason | null;
}

/** UX-03 / UX-11 roster badge: climate exposure warning. */
export type TempBadge = 'discomfort' | 'cold' | 'hot' | null;

export type { LensId };
