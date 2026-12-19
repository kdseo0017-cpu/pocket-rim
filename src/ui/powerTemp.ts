/**
 * W2-1 UI pure models (ARCH-01). These functions only read WorldState / config and return models or SimCommands;
 * they never mutate their inputs. Player-facing text lives in src/ui/i18n/ko.ts, icons in src/ui/icons.ts.
 */

import { relayProgressTarget } from '../sim/world/relay';
import { raidWarningView } from './combatHud';
import { FACILITY_CATEGORY_IDS } from '../data/viewConfig';
import type { ViewConfig } from '../data/viewConfig';
import {
  findHubBlueprintKey,
  getBuildingFootprint,
  getHubTier,
  placeBuildingBlueprint,
  placeHubUpgradeBlueprint,
  placeRelocationBlueprint,
  toTilePos,
} from '../sim/map';
import type { BuildingId, BuildingInstance, BuildingKindId, Rotation, TileIndex, TilePos } from '../sim/map/types';
import { getPowerRole, getPowerSummary, readPowerSlots } from '../sim/power';
import { getWeatherKind, outdoorTemperature } from '../sim/temp';
import type { HealthState } from '../sim/health/types';
import type { TempConfig } from '../sim/temp/types';
import { hasCompletedPowerPanel, isLockerCraftPaused, readLockerCraftSlots } from '../sim/world';
import type { SimCommand, SimConfig, WorldState } from '../sim/world/types';
import { LOCKER_RECIPE_IDS } from '../sim/world/types';
import type {
  BuildingSheetAction,
  BuildingSheetModel,
  FacilityPreview,
  HubSheetAction,
  LensId,
  PowerIndicatorModel,
  RoomSheetModel,
  SignalLevel,
  TempBadge,
  TempIndicatorModel,
} from './types';
import type { PowerLensOverlay, PowerNetStatus, TempLensOverlay } from '../render/types';

/** UX-02 row 2 `⚡ 사용/총` (PWR-40). */
export function powerIndicator(world: WorldState, config: SimConfig): PowerIndicatorModel {
  const summary = getPowerSummary(
    world.map,
    world.tick,
    config.world.ticksPerGameHour,
    config.power,
    config.build,
    world,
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

  return {
    outdoorC: Math.round(outdoor),

    weather: getWeatherKind(world.climate.weather, world.tick),
  };
}

/** Generator / electric device / battery sheet (UX-10). */
export function buildingSheetModel(
  world: WorldState,
  buildingId: number,
  config: SimConfig,
): BuildingSheetModel | null {
  const building = world.map.buildingsById[buildingId];
  if (building === undefined) return null;

  const role = getPowerRole(building.kind, config.power, config.build);
  const slots = readPowerSlots(building, config.power);

  const fuelSpec = config.power.fuelGenerators[building.kind];
  const batterySpec = config.power.batteries[building.kind];
  const spec = config.build.buildings[building.kind];
  const hub = spec.relocatableOnly === true ? hubSheetModel(world, building, config) : null;
  // 개편 R7 WLD-241~244: the relay block (latch kind only).
  const relay =
    spec.latchActivation === true
      ? (() => {
          const plan = world.storyteller.plannedRaid;
          // 개편 R7 STY-74 (R7 독립 검수): the countdown follows the same radar rule as the raid banner — a sign hides
          // the exact time until the detector alert.
          const view = plan !== null && plan.relayWave !== null ? raidWarningView(world, plan, config) : null;
          const next = plan !== null && view !== null && (view.scan || view.imminent) ? plan.arrivalTick - world.tick : null;
          return {
            activated: world.relay.activatedTick !== null,
            progress: Math.min(1, world.relay.progressTicks / relayProgressTarget(config)),
            completed: world.relay.completedTick !== null,
            nextWaveSeconds: next === null ? null : Math.max(0, Math.ceil(next / config.world.ticksPerRealSecond1x)),
          };
        })()
      : null;

  return {
    id: building.id,
    kind: building.kind,
    anchor: building.anchorTile,
    role,
    enabled: building.enabled,
    // 개편 R7 WLD-242: the relay switches only through [가동] (no plain on/off).
    canToggle: role !== 'none' && spec.latchActivation !== true,
    powered: slots.powered,
    shed: slots.shed,
    broken: slots.broken,
    repairRequested: slots.repairRequested,
    output: role === 'fuelGenerator' || role === 'solar' ? slots.output : 0,
    consumption:
      world.hvacCoverage.demandByHvacId[building.id] ??
      (role === 'consumer' ? -config.build.buildings[building.kind].powerDelta : 0),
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
    hub,
    relay,
  };
}

function hubSheetModel(world: WorldState, building: BuildingInstance, config: SimConfig) {
  const blueprintKey = findHubBlueprintKey(world.map, building.id);
  const blueprint = blueprintKey === null ? undefined : world.map.blueprints[blueprintKey];
  const busy = blueprintKey !== null;
  const relocating = blueprint?.relocateFromBuildingId === building.id;
  const locker =
    config.build.lockerTiers.kinds.includes(building.kind)
      ? (() => {
          const tier = getHubTier(building);
          const dry = placeHubUpgradeBlueprint(
            world.map,
            building.id,
            { powerPanelCompleted: hasCompletedPowerPanel(world, config) },
            config.build,
          );
          const recipes = config.combatWorld.lockerCraft.recipes;
          return {
            tier,
            upgradeRejected: dry.rejected,
            upgradeCost:
              tier >= config.build.lockerTiers.maxTierAct1
                ? null
                : (config.build.lockerTiers.tiers[tier + 1]?.cost ?? null),
            slots: readLockerCraftSlots(building),
            craftPaused: isLockerCraftPaused(world),
            recipes: LOCKER_RECIPE_IDS.filter((id) => {
              const node = recipes[id].research;
              return node === null || world.research.completed.includes(node);
            }),
          };
        })()
      : null;
  const panel = config.combatWorld.powerPanelKinds.includes(building.kind)
    ? {
        combatPowerOn: world.combat.combatPowerMode,
        pendingTarget: world.combat.powerLever?.target ?? null,
      }
    : null;
  return { busy, relocating, canRelocate: !busy, locker, panel };
}

/** 개편 R5 WLD-213: the SimCommand of one hub sheet verb; [] when it does not apply (model.hub null / wrong hub). */
export function hubSheetCommands(
  world: WorldState,
  model: BuildingSheetModel,
  action: HubSheetAction,
  config: SimConfig,
): SimCommand[] {
  const hub = model.hub;
  if (hub === null) return [];
  switch (action.kind) {
    case 'upgrade':
      return hub.locker === null ? [] : [{ type: 'upgradeHub', buildingId: model.id }];
    case 'setCraft':
      return hub.locker === null
        ? []
        : [
            {
              type: 'setLockerCraft',
              buildingId: model.id,
              slot: action.slot,
              recipe: action.recipe,
              count: action.count,
            },
          ];
    case 'toggleCombatPower': {
      if (hub.panel === null) return [];
      const on = !(hub.panel.pendingTarget ?? hub.panel.combatPowerOn);
      void world;
      void config;
      return [{ type: 'toggleCombatPower', on }];
    }
  }
}

/** SimCommands for one building sheet verb; [] when the verb does not apply. */
export function buildingSheetCommands(
  model: BuildingSheetModel,
  action: BuildingSheetAction,
  _config: SimConfig,
): SimCommand[] {
  switch (action) {
    case 'toggleEnabled':
      return model.canToggle ? [{ type: 'setBuildingEnabled', buildingId: model.id, enabled: !model.enabled }] : [];
    case 'toggleOverdrive':
      return model.generator === null
        ? []
        : [{ type: 'setGeneratorOverdrive', buildingId: model.id, overdrive: !model.generator.overdrive }];
    case 'toggleAutoRefuel':
      return model.generator === null
        ? []
        : [{ type: 'setGeneratorAutoRefuel', buildingId: model.id, autoRefuel: !model.generator.autoRefuel }];
    case 'repair':
      return model.broken && !model.repairRequested ? [{ type: 'designateRepair', buildingId: model.id }] : [];
    case 'activateRelay':
      return model.relay !== null && !model.relay.activated ? [{ type: 'activateRelay', buildingId: model.id }] : [];
  }
}

/** Room sheet (UX-10 방 바닥): indoor rooms only. */
export function roomSheetModel(world: WorldState, roomId: number, _config: SimConfig): RoomSheetModel | null {
  const room = world.map.rooms.find((r) => r.id === roomId);
  if (room === undefined || !room.indoor) return null;

  return { roomId, tileCount: room.tileCount };
}
export function tempLensOverlay(world: WorldState, _config: SimConfig): TempLensOverlay {
  return { kind: 'temp', thermalValues: world.thermalBuffer.values };
}

/** UX-04 power lens: conducting tiles per net status + a state mark per power building. */
export function powerLensOverlay(world: WorldState, config: SimConfig): PowerLensOverlay {
  const netByTile = world.powerGrid.netByTile;
  const deficit: boolean[] = world.powerGrid.nets.map(() => false);
  const buildings = Object.values(world.map.buildingsById).sort((a, b) => a.id - b.id);

  const states: {
    id: number;
    anchor: TileIndex;
    tiles: readonly TileIndex[];
    state: PowerLensOverlay['buildings'][number]['state'];
  }[] = [];
  for (const building of buildings) {
    const role = getPowerRole(building.kind, config.power, config.build);
    if (role === 'none') continue;
    const slots = readPowerSlots(building, config.power);
    const net = netByTile[building.anchorTile] ?? -1;
    if (role === 'consumer' && slots.shed && net >= 0 && deficit[net] !== undefined) deficit[net] = true;
    const anchor = toTilePos(world.map.width, building.anchorTile);
    const tiles = getBuildingFootprint(world.map, building.kind, anchor, building.rotation, config.build) ?? [
      building.anchorTile,
    ];
    const state = slots.broken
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

export function tempBadge(
  health: HealthState,
  temp: TempConfig,
  weather: import('../sim/temp/types').WeatherKind,
): TempBadge {
  if (health.climateExposure < temp.exposure.threshold) return null;
  return weather === 'heatwave' ? 'hot' : weather === 'coldSnap' ? 'cold' : 'discomfort';
}

/**
 * UX-07 facility placement preview: the rotated in-grid footprint and the placeBuildingBlueprint dry-run verdict.

 */
export function facilityPreview(
  world: WorldState,
  kind: BuildingKindId,
  anchor: TilePos,
  rotation: Rotation,
  config: SimConfig,
  relocateFrom: BuildingId | null = null,
): FacilityPreview {
  const spec = config.build.buildings[kind];
  const odd = rotation % 2 === 1;
  const w = odd ? spec.size.h : spec.size.w;
  const h = odd ? spec.size.w : spec.size.h;
  const { map } = world;

  const rejected =
    relocateFrom === null
      ? placeBuildingBlueprint(map, kind, anchor, rotation, config.map, config.build).rejected
      : placeRelocationBlueprint(map, relocateFrom, anchor, rotation, config.map, config.build).rejected;
  const valid = rejected === null;

  const tiles: { x: number; y: number; valid: boolean }[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const x = anchor.x + dx;
      const y = anchor.y + dy;
      if (x < 0 || x >= map.width || y < 0 || y >= map.height) continue;
      tiles.push({ x, y, valid });
    }
  }

  return { tiles, valid, reason: rejected };
}

/** UX-07: next rotation of a catalog kind (non-rotatable kinds stay north). */
export function nextRotation(kind: BuildingKindId, rotation: Rotation, config: SimConfig): Rotation {
  return config.build.buildings[kind].rotatable ? (((rotation + 1) % 4) as Rotation) : 0;
}

/** UX-07 / UX-04: lens opened while placing a kind (first catalog section containing it). */
export function facilityLens(kind: BuildingKindId, view: ViewConfig): LensId | null {
  if (kind === 'researchBench') return 'power';
  for (const category of FACILITY_CATEGORY_IDS) {
    const section = view.facilityCatalog[category];
    if (section.kinds.includes(kind)) return section.lens;
  }
  return null;
}
