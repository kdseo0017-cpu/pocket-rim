import type { LensId } from '../../data/viewConfig';
import type { TempBand } from '../../render/types';
import type {
  BuildingId,
  BuildingKindId,
  BuildingPlacementRejectReason,
  TileIndex,
  TilePos,
} from '../../sim/map/types';
import type { PowerRole } from '../../sim/power/types';
import type { IllnessKind, RoomTempStatus, TemperatureTrend, WeatherKind } from '../../sim/temp/types';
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
  /** outdoorTrend(world.tick, world.climate.weather, ...). */
  readonly trend: TemperatureTrend;
  /** tempBand of the unrounded outdoor temperature. */
  readonly band: TempBand;
  /** getWeatherKind(world.climate.weather, world.tick) (UX-11 rain / anomaly icon; 'clear' shows none). */
  readonly weather: WeatherKind;
  /** getIndoorSummary(world.map, world.climate.roomTemps, outdoor, config.temp). */
  readonly indoorWarn: number;
  readonly indoorDanger: number;
  /** Indoor summary dot: null (hidden) when warn + danger === 0, 'red' when danger > 0, else 'yellow'. */
  readonly indoorLevel: SignalLevel | null;
  /** warn + danger (the number next to the dot). */
  readonly indoorCount: number;
}

/** Generator / electric device / battery / vent sheet (UX-10, W2-1). */
export interface BuildingSheetModel {
  readonly id: BuildingId;
  readonly kind: BuildingKindId;
  readonly anchor: TileIndex;
  /** getPowerRole(kind). */
  readonly role: PowerRole;
  readonly enabled: boolean;
  /** [전원] is shown: role !== 'none' or the kind is in config.temp.vents. */
  readonly canToggle: boolean;
  /** The kind is in config.temp.vents ([전원] reads 열림 / 닫힘, no power). */
  readonly isVent: boolean;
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
  /** Kinds in config.temp.heaters / coolers: getDeviceTarget(building); else null. */
  readonly target: number | null;
  /** target !== null && target < config.temp.targetRange.max. */
  readonly canTargetUp: boolean;
  /** target !== null && target > config.temp.targetRange.min. */
  readonly canTargetDown: boolean;
}

/** Building sheet verbs: [전원] [과출력] [자동급유] [수리] and target ±. */
export type BuildingSheetAction = 'toggleEnabled' | 'toggleOverdrive' | 'toggleAutoRefuel' | 'repair' | 'targetUp' | 'targetDown';

/** Room sheet (UX-10 방 바닥, W2-1): temperature, size in tiles, insulation (TMP-21). */
export interface RoomSheetModel {
  readonly roomId: number;
  readonly tileCount: number;
  /** roomTemps[id] ?? outdoor temperature (unrounded). */
  readonly tempC: number;
  readonly band: TempBand;
  /** getRoomStatus. */
  readonly status: RoomTempStatus;
  /** computeRoomThermals entry of the room. */
  readonly exposedEdges: number;
  readonly insulatedEdges: number;
  readonly doorEdges: number;
  readonly conductance: number;
}

/** Facility placement preview (UX-07): footprint marks + wall-embedded front / back sides. */
export interface FacilityPreview {
  /** In-grid tiles of the rotated footprint rectangle anchored at `anchor` (row-major), each with valid === `valid`. */
  readonly tiles: readonly PreviewTile[];
  /** placeBuildingBlueprint(world.map, kind, anchor, rotation, ...).rejected === null. */
  readonly valid: boolean;
  readonly reason: BuildingPlacementRejectReason | null;
  /** wallEmbedded kinds with the anchor inside the grid: getEmbedSides (a side outside the grid => null). Else both null. */
  readonly front: TilePos | null;
  readonly back: TilePos | null;
}

/** UX-03 / UX-11 roster badge: the temperature illness that is visibly progressing. */
export type TempBadge = IllnessKind | null;

export type { LensId };
