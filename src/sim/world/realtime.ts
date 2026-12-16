import { computeFunctionalRooms } from '../map';
import { readPowerSlots, dispatchPower, darknessMultiplier } from '../power';
import type { PowerDispatchMode, RoomLightCache } from '../power/types';
import { computeHvacCoverage, advanceThermalBuffer, advanceClimateExposure, getWeatherKind } from '../temp';
import { hourOfDay } from './calendar';
import { getColonistTile } from './create';
import type { WorldState, SimConfig, ColonistId, SimEventDraft } from './types';

export function coverage(
  world: Pick<WorldState, 'map' | 'tick' | 'climate'>,
  config: SimConfig,
  dispatch: boolean,
) {
  const ids = Object.values(world.map.buildingsById)
    .filter((building) => {
      if (config.build.buildings[building.kind].dynamicLoad !== 'hvac' || !building.enabled) return false;
      const slots = readPowerSlots(building, config.power);
      return !slots.broken && (dispatch ? !slots.shed || world.tick >= slots.restartTick : slots.powered);
    })
    .map((building) => building.id);
  return computeHvacCoverage(world.map, ids, getWeatherKind(world.climate.weather, world.tick), config.temp);
}
function metadata(world: WorldState, config: SimConfig) {
  return computeFunctionalRooms(
    world.map,
    world.thermalBuffer.values,
    world.powerGrid.netByTile,
    config.power.lighting,
    config.build,
  );
}
// Room IDs can change after a rebuild. Keep light state by the first tile, as in the save.
export function deriveRooms(world: WorldState, config: SimConfig): WorldState {
  const functionalRooms = metadata(world, config);
  const byTile = new Map(
    Object.values(world.functionalRooms).map((room) => [room.firstTile, world.roomLights[room.roomId]]),
  );
  const roomLights: Record<number, RoomLightCache[number]> = {};
  for (const room of Object.values(functionalRooms)) {
    const light = byTile.get(room.firstTile);
    if (light && room.indoor && room.powerNetId >= 0) roomLights[room.roomId] = light;
  }
  return { ...world, functionalRooms, roomLights, hvacCoverage: coverage(world, config, false) };
}
export function refreshCoverage(world: WorldState, config: SimConfig): WorldState {
  return {
    ...world,
    functionalRooms: world.map.dirtyFlags.hvac ? metadata(world, config) : world.functionalRooms,
    hvacCoverage: coverage(world, config, false),
    map: { ...world.map, dirtyFlags: { ...world.map.dirtyFlags, hvac: false } },
  };
}
// Startup locks are handled by the command. Only clear protection lost to this switch.
export function manualOff(before: WorldState, world: WorldState, config: SimConfig): WorldState {
  // Commands can precede the deferred refresh after a shed. Compare actual running sets.
  const previous = before.map.dirtyFlags.hvac ? coverage(before, config, false) : before.hvacCoverage;
  const next = refreshCoverage(world, config);
  const values = world.thermalBuffer.values.slice(),
    activeBits = world.thermalBuffer.activeBits.slice();
  previous.coveredMask.forEach((covered, tile) => {
    if (covered && !next.hvacCoverage.coveredMask[tile]) {
      values[tile] = 0;
      activeBits[tile >>> 5] = activeBits[tile >>> 5]! & ~(1 << (tile & 31));
    }
  });
  const updated = { ...next, thermalBuffer: { values, activeBits } };
  return { ...updated, functionalRooms: metadata(updated, config) };
}

export function runPower(
  world: WorldState,
  config: SimConfig,
  events: SimEventDraft[],
  mode: PowerDispatchMode,
): WorldState {
  const { tick, map, powerGrid: grid } = world;
  const weather = getWeatherKind(world.climate.weather, tick);
  // A new or restarting unit participates in the estimate before deciding whether it can be powered.
  const retry = Object.values(map.buildingsById).some((building) => {
    if (
      config.build.buildings[building.kind].dynamicLoad !== 'hvac' ||
      !building.enabled ||
      world.hvacCoverage.demandByHvacId[building.id] !== undefined ||
      !map.rooms[map.roomIdByTile[building.anchorTile]!]?.indoor
    )
      return false;
    const slots = readPowerSlots(building, config.power);
    return !slots.broken && (!slots.shed || slots.restartTick <= tick);
  });
  const hvac = retry ? coverage(world, config, true) : world.hvacCoverage;
  const result = dispatchPower(
    {
      map,
      grid,
      tick,
      hourOfDay: hourOfDay(tick, config.world),
      ticksPerGameHour: config.world.ticksPerGameHour,
      mode,
      ticksPerStep: config.world.realtime.ticksPerStep,
      weather,
      tileModules: world.tileModulePower,
      hvac,
      rooms: world.functionalRooms,
      lights: world.roomLights,
      combatPowerMode: false,
    },
    config,
  );
  for (const e of result.events) events.push({ ...e, tick, causeKey: 'power' });
  const dirtyFlags = result.hvacDirty ? { ...map.dirtyFlags, hvac: true } : map.dirtyFlags;
  const nextMap =
    dirtyFlags === map.dirtyFlags && result.buildingsById === map.buildingsById
      ? map
      : { ...map, dirtyFlags, buildingsById: result.buildingsById };
  // Never publish a speculative restart mask when dispatch shed a unit (TMP-50).
  const hvacCoverage = result.hvacDirty ? world.hvacCoverage : hvac;
  return { ...world, map: nextMap, roomLights: result.lights, hvacCoverage };
}
export function runThermal(world: WorldState, config: SimConfig): WorldState {
  const dt = config.world.realtime.ticksPerStep / config.world.ticksPerGameHour;
  const weather = getWeatherKind(world.climate.weather, world.tick);
  const thermalBuffer = advanceThermalBuffer(world.thermalBuffer, world.hvacCoverage, weather, dt, config.temp);
  const healthById = { ...world.healthById };
  for (const id of world.colonistIds) {
    const health = world.healthById[id];
    if (!health) continue;
    healthById[id] = advanceClimateExposure(
      health,
      thermalBuffer.values[getColonistTile(world, id)]! > 0,
      weather,
      dt,
      config.temp,
    );
  }
  const next = { ...world, thermalBuffer, healthById };
  return thermalBuffer !== world.thermalBuffer &&
    thermalBuffer.activeBits.some((v, i) => v !== world.thermalBuffer.activeBits[i])
    ? { ...next, functionalRooms: metadata(next, config) }
    : next;
}
export function domesticMultiplier(world: WorldState, id: ColonistId, config: SimConfig) {
  const room = world.map.roomIdByTile[getColonistTile(world, id)]!;
  const lit = world.roomLights[room]?.powered ?? false;
  const exposure = config.temp.exposure;
  return (
    darknessMultiplier(hourOfDay(world.tick, config.world), lit, 'domestic', config.power.lighting) *
    ((world.healthById[id]?.climateExposure ?? 0) >= exposure.threshold ? exposure.workMultiplier : 1)
  );
}
