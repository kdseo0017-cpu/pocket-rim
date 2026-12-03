/**
 * W2-1 UI pure models (ARCH-01). These functions only read WorldState / config and return models or SimCommands;
 * they never mutate their inputs. Player-facing text lives in src/ui/i18n/ko.ts, icons in src/ui/icons.ts.
 */

import { FACILITY_CATEGORY_IDS } from '../data/viewConfig';
import type { ViewConfig } from '../data/viewConfig';
import { getBuildingFootprint, getEmbedSides, placeBuildingBlueprint, toTilePos } from '../sim/map';
import type {
  BuildingKindId,
  Rotation,
  TileIndex,
  TilePos,
} from '../sim/map/types';
import { getPowerRole, getPowerSummary, readPowerSlots } from '../sim/power';
import {
  computeRoomThermals,
  getDeviceTarget,
  getIndoorSummary,
  getRoomStatus,
  getWeatherKind,
  illnessStage,
  outdoorTemperature,
  outdoorTrend,
} from '../sim/temp';
import type { HealthState } from '../sim/health/types';
import type { TempConfig } from '../sim/temp/types';
import type { SimCommand, SimConfig, WorldState } from '../sim/world/types';
import type {
  BuildingSheetAction,
  BuildingSheetModel,
  FacilityPreview,
  LensId,
  PowerIndicatorModel,
  RoomSheetModel,
  SignalLevel,
  TempBadge,
  TempIndicatorModel,
} from './types';
import type { PowerLensOverlay, PowerNetStatus, TempBand, TempLensOverlay } from '../render/types';

/** TMP-10 colour band against the comfort range (inclusive bounds). */
export function tempBand(c: number, temp: TempConfig): TempBand {
  if (c < temp.comfort.min) return 'cold';
  if (c > temp.comfort.max) return 'hot';
  return 'comfort';
}

/** UX-02 row 2 `⚡ 사용/총` (PWR-40). */
export function powerIndicator(world: WorldState, config: SimConfig): PowerIndicatorModel {
  const summary = getPowerSummary(
    world.map,
    world.tick,
    config.world.ticksPerGameHour,
    config.power,
    config.build,
  );
  const warnHoursLeft = Math.max(...config.power.shelterBattery.warnHoursLeft);
  const level: SignalLevel =
    summary.shedCount > 0
      ? 'red'
      : summary.brokenCount > 0 ||
          summary.demand > summary.supply ||
          (summary.shelterHoursLeft > 0 && summary.shelterHoursLeft <= warnHoursLeft)
        ? 'yellow'
        : 'green';
  return {
    used: Math.round(summary.demand),
    total: Math.round(summary.supply),
    level,
    shedCount: summary.shedCount,
    brokenCount: summary.brokenCount,
    stored: Math.round(summary.stored),
    capacity: Math.round(summary.capacity),
    shelterHoursLeft: summary.shelterHoursLeft,
  };
}

/** UX-02 row 1 temperature group (TMP-10 / 12 / 40). */
export function tempIndicator(world: WorldState, config: SimConfig): TempIndicatorModel {
  const outdoor = outdoorTemperature(world.tick, world.climate.weather, config.world, config.temp, config.weather);
  const indoor = getIndoorSummary(world.map, world.climate.roomTemps, outdoor, config.temp);
  const count = indoor.warn + indoor.danger;
  const indoorLevel: SignalLevel | null = count === 0 ? null : indoor.danger > 0 ? 'red' : 'yellow';
  return {
    outdoorC: Math.round(outdoor),
    trend: outdoorTrend(world.tick, world.climate.weather, config.world, config.temp, config.weather),
    band: tempBand(outdoor, config.temp),
    weather: getWeatherKind(world.climate.weather, world.tick),
    indoorWarn: indoor.warn,
    indoorDanger: indoor.danger,
    indoorLevel,
    indoorCount: count,
  };
}

/** Generator / electric device / battery / vent sheet (UX-10). */
export function buildingSheetModel(
  world: WorldState,
  buildingId: number,
  config: SimConfig,
): BuildingSheetModel | null {
  const building = world.map.buildingsById[buildingId];
  if (building === undefined) return null;

  const role = getPowerRole(building.kind, config.power, config.build);
  const slots = readPowerSlots(building, config.power);
  const isVent = config.temp.vents[building.kind] !== undefined;
  const fuelSpec = config.power.fuelGenerators[building.kind];
  const batterySpec = config.power.batteries[building.kind];
  const target =
    config.temp.heaters[building.kind] !== undefined || config.temp.coolers[building.kind] !== undefined
      ? getDeviceTarget(building, config.temp)
      : null;

  return {
    id: building.id,
    kind: building.kind,
    anchor: building.anchorTile,
    role,
    enabled: building.enabled,
    canToggle: role !== 'none' || isVent,
    isVent,
    powered: slots.powered,
    shed: slots.shed,
    broken: slots.broken,
    repairRequested: slots.repairRequested,
    output: role === 'fuelGenerator' || role === 'solar' ? slots.output : 0,
    consumption: role === 'consumer' ? -config.build.buildings[building.kind].powerDelta : 0,
    generator:
      fuelSpec === undefined
        ? null
        : {
            fuel: slots.fuel,
            fuelCapacity: fuelSpec.fuelCapacity,
            heat: slots.heat,
            heatWarn: slots.heat >= fuelSpec.heatWarnRatio,
            overdrive: slots.overdrive,
            autoRefuel: slots.autoRefuel,
          },
    battery: batterySpec === undefined ? null : { stored: slots.stored, capacity: batterySpec.capacity },
    target,
    canTargetUp: target !== null && target < config.temp.targetRange.max,
    canTargetDown: target !== null && target > config.temp.targetRange.min,
  };
}

/** SimCommands for one building sheet verb; [] when the verb does not apply. */
export function buildingSheetCommands(
  model: BuildingSheetModel,
  action: BuildingSheetAction,
  config: SimConfig,
): SimCommand[] {
  switch (action) {
    case 'toggleEnabled':
      return model.canToggle
        ? [{ type: 'setBuildingEnabled', buildingId: model.id, enabled: !model.enabled }]
        : [];
    case 'toggleOverdrive':
      return model.generator === null
        ? []
        : [{ type: 'setGeneratorOverdrive', buildingId: model.id, overdrive: !model.generator.overdrive }];
    case 'toggleAutoRefuel':
      return model.generator === null
        ? []
        : [{ type: 'setGeneratorAutoRefuel', buildingId: model.id, autoRefuel: !model.generator.autoRefuel }];
    case 'repair':
      return model.broken && !model.repairRequested
        ? [{ type: 'designateRepair', buildingId: model.id }]
        : [];
    case 'targetUp':
      return model.target !== null && model.canTargetUp
        ? [{ type: 'setTargetTemperature', buildingId: model.id, target: model.target + config.temp.targetRange.step }]
        : [];
    case 'targetDown':
      return model.target !== null && model.canTargetDown
        ? [{ type: 'setTargetTemperature', buildingId: model.id, target: model.target - config.temp.targetRange.step }]
        : [];
  }
}

/** Room sheet (UX-10 방 바닥): indoor rooms only. */
export function roomSheetModel(world: WorldState, roomId: number, config: SimConfig): RoomSheetModel | null {
  const room = world.map.rooms.find((r) => r.id === roomId);
  if (room === undefined || !room.indoor) return null;

  const outdoor = outdoorTemperature(world.tick, world.climate.weather, config.world, config.temp, config.weather);
  const tempC = world.climate.roomTemps[String(roomId)] ?? outdoor;
  const thermal = computeRoomThermals(world.map, config.temp, config.build).find((t) => t.roomId === roomId);
  if (thermal === undefined) return null;

  return {
    roomId,
    tileCount: room.tileCount,
    tempC,
    band: tempBand(tempC, config.temp),
    status: getRoomStatus(world.map, roomId, world.climate.roomTemps, outdoor, config.temp),
    exposedEdges: thermal.exposedEdges,
    insulatedEdges: thermal.insulatedEdges,
    doorEdges: thermal.doorEdges,
    conductance: thermal.conductance,
  };
}

/** Tile of an indoor room nearest its tile centroid (ties: smallest index). */
function roomLabelTile(world: WorldState, roomId: number): TileIndex {
  const { map } = world;
  const width = map.width;
  let count = 0;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < map.roomIdByTile.length; i++) {
    if (map.roomIdByTile[i] !== roomId) continue;
    count += 1;
    sumX += i % width;
    sumY += Math.floor(i / width);
  }
  const cx = count === 0 ? 0 : sumX / count;
  const cy = count === 0 ? 0 : sumY / count;

  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < map.roomIdByTile.length; i++) {
    if (map.roomIdByTile[i] !== roomId) continue;
    const x = i % width;
    const y = Math.floor(i / width);
    const dx = x - cx;
    const dy = y - cy;
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

/** UX-04 temperature lens: every indoor room (ascending id). */
export function tempLensOverlay(world: WorldState, config: SimConfig): TempLensOverlay {
  const rooms = world.map.rooms
    .filter((r) => r.indoor)
    .slice()
    .sort((a, b) => a.id - b.id)
    .flatMap((room) => {
      const sheet = roomSheetModel(world, room.id, config);
      if (sheet === null) return [];
      return [
        {
          roomId: room.id,
          labelTile: roomLabelTile(world, room.id),
          tempC: sheet.tempC,
          band: sheet.band,
          status: sheet.status,
        },
      ];
    });
  return { kind: 'temp', rooms };
}

/** UX-04 power lens: conducting tiles per net status + a state mark per power building. */
export function powerLensOverlay(world: WorldState, config: SimConfig): PowerLensOverlay {
  const netByTile = world.powerGrid.netByTile;
  const deficit: boolean[] = world.powerGrid.nets.map(() => false);
  const buildings = Object.values(world.map.buildingsById).sort((a, b) => a.id - b.id);

  const states: { id: number; anchor: TileIndex; tiles: readonly TileIndex[]; state: PowerLensOverlay['buildings'][number]['state'] }[] = [];
  for (const building of buildings) {
    const role = getPowerRole(building.kind, config.power, config.build);
    if (role === 'none') continue;
    const slots = readPowerSlots(building, config.power);
    const net = netByTile[building.anchorTile] ?? -1;
    if (role === 'consumer' && slots.shed && net >= 0 && deficit[net] !== undefined) deficit[net] = true;
    const anchor = toTilePos(world.map.width, building.anchorTile);
    const tiles =
      getBuildingFootprint(world.map, building.kind, anchor, building.rotation, config.build) ?? [building.anchorTile];
    const state =
      slots.broken
        ? 'broken'
        : !building.enabled
          ? 'off'
          : role === 'fuelGenerator' || role === 'solar'
            ? slots.output > 0
              ? 'producing'
              : 'idle'
            : role === 'battery'
              ? 'battery'
              : role === 'consumer'
                ? slots.shed
                  ? 'shed'
                  : slots.powered
                    ? 'consuming'
                    : 'idle'
                : 'idle';
    states.push({ id: building.id, anchor: building.anchorTile, tiles, state });
  }

  const netStatus: PowerNetStatus[] = world.powerGrid.nets.map((net) => (deficit[net.id] === true ? 'deficit' : 'ok'));
  return { kind: 'power', netByTile, netStatus, buildings: states };
}

/** UX-03 / UX-11 roster badge: the temperature illness that reached at least stage 1. */
export function tempBadge(health: HealthState, temp: TempConfig): TempBadge {
  const hypothermia = illnessStage(health.hypothermia, temp) >= 1;
  const heatstroke = illnessStage(health.heatstroke, temp) >= 1;
  if (!hypothermia && !heatstroke) return null;
  if (hypothermia && heatstroke) return health.hypothermia >= health.heatstroke ? 'hypothermia' : 'heatstroke';
  return hypothermia ? 'hypothermia' : 'heatstroke';
}

/** UX-07 facility placement preview: rotated in-grid footprint + wall-embedded front / back sides. */
export function facilityPreview(
  world: WorldState,
  kind: BuildingKindId,
  anchor: TilePos,
  rotation: Rotation,
  config: SimConfig,
): FacilityPreview {
  const spec = config.build.buildings[kind];
  const odd = rotation % 2 === 1;
  const w = odd ? spec.size.h : spec.size.w;
  const h = odd ? spec.size.w : spec.size.h;
  const { map } = world;

  const result = placeBuildingBlueprint(map, kind, anchor, rotation, config.map, config.build);
  const valid = result.rejected === null;

  const tiles: { x: number; y: number; valid: boolean }[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const x = anchor.x + dx;
      const y = anchor.y + dy;
      if (x < 0 || x >= map.width || y < 0 || y >= map.height) continue;
      tiles.push({ x, y, valid });
    }
  }

  let front: TilePos | null = null;
  let back: TilePos | null = null;
  const inside =
    anchor.x >= 0 && anchor.x < map.width && anchor.y >= 0 && anchor.y < map.height;
  if (spec.wallEmbedded && inside) {
    const anchorIndex = anchor.y * map.width + anchor.x;
    const sides = getEmbedSides(map, anchorIndex, rotation);
    front = sides.front >= 0 ? toTilePos(map.width, sides.front) : null;
    back = sides.back >= 0 ? toTilePos(map.width, sides.back) : null;
  }

  return { tiles, valid, reason: result.rejected, front, back };
}

/** UX-07: next rotation of a catalog kind (non-rotatable kinds stay north). */
export function nextRotation(kind: BuildingKindId, rotation: Rotation, config: SimConfig): Rotation {
  return config.build.buildings[kind].rotatable ? ((rotation + 1) % 4 as Rotation) : 0;
}

/** UX-07 / UX-04: lens opened while placing a kind (first catalog section containing it). */
export function facilityLens(kind: BuildingKindId, view: ViewConfig): LensId | null {
  for (const category of FACILITY_CATEGORY_IDS) {
    const section = view.facilityCatalog[category];
    if (section.kinds.includes(kind)) return section.lens;
  }
  return null;
}
