import type { BodyPartId } from '../../health/types';
import type {
  BuildingId,
  BuildingKindId,
  DesignationKind,
  ResourceId,
  StructureKind,
  TilePos,
  ZoneId,
  ZoneSettings,
} from '../../map/types';
import type { WeatherKind } from '../../temp/types';
import type { ColonistId } from './entities';

// ---------------------------------------------------------------------------
// Commands (ARCH-12, WLD-12)
// ---------------------------------------------------------------------------

export type SimCommand =
  | { readonly type: 'moveColonist'; readonly colonistId: ColonistId; readonly x: number; readonly y: number }
  | { readonly type: 'placeBlueprints'; readonly structure: StructureKind; readonly tiles: readonly TilePos[] }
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
  | { readonly type: 'debugSetWeather'; readonly weather: WeatherKind; readonly hours: number };

export type SimCommandType = SimCommand['type'];

/**
 * Whole-command rejection reasons.
 * moveColonist checks, in order: unknownColonist -> colonistUnavailable (dead or incapacitated)
 *   -> outOfBounds -> impassable -> unreachable (different nav region).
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
  | 'invalidWeather';
