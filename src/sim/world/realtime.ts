import { moraleEffect } from '../mood';
import { computeFunctionalRooms } from '../map';
import { readPowerSlots, dispatchPower, darknessMultiplier, getPowerRole } from '../power';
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
  const craftingLockerIds = [
    ...new Set(
      Object.keys(world.reservations).flatMap((key) => {
        const match = /^craftSlot:(\d+):[01]$/.exec(key);
        return match === null ? [] : [Number(match[1])];
      }),
    ),
  ].sort((a, b) => a - b);
  // A base whose own producers exist but are all switched off is a blackout: the shelter emergency pack does not
  // mask it (WLD-204 0⚡ / 0🔋).
  const producers = Object.values(map.buildingsById).filter((b) => {
    const role = getPowerRole(b.kind, config.power, config.build);
    return role === 'battery' || role === 'solar' || role === 'fuelGenerator';
  });
  const blackout = producers.length > 0 && producers.every((b) => !b.enabled);
  const dispatchGrid = blackout
    ? { ...grid, nets: grid.nets.map((net) => (net.hasHatch ? { ...net, hasHatch: false } : net)) }
    : grid;
  const result = dispatchPower(
    {
      map,
      grid: dispatchGrid,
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
      combatPowerMode: world.combat.combatPowerMode,
      craftingLockerIds,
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
  const next = { ...world, map: nextMap, roomLights: result.lights, hvacCoverage, tileModulePower: result.tileModules };
  return mode === 'integrate' ? advanceCoolingBuffer(next, config) : next;
}

/**
 * Overhaul R3 WLD-193 freezer cold hold, right after the integrating power step: each freezer-rack tile (shelf index)
 * moves by h / fillHours while its tile module is powered, else by −h / drainHours (h = step hours), clamped to [0, 1]
 * with the boundary snap; every other tile loses its value. Same object when nothing changes.
 */
export function advanceCoolingBuffer(world: WorldState, config: SimConfig): WorldState {
  const h = config.world.realtime.ticksPerStep / config.world.ticksPerGameHour;
  const { fillHours, drainHours } = config.world.storage.cooling;
  const eps = config.food.boundarySnapEpsilon;
  const prev = world.coolingBuffer;
  let values: Float32Array | null = null;
  let activeBits: Uint32Array | null = null;
  const write = (tile: number, value: number): void => {
    if ((values ?? prev.values)[tile] === value) return;
    values ??= prev.values.slice();
    activeBits ??= prev.activeBits.slice();
    values[tile] = value;
    const word = tile >>> 5;
    activeBits[word] = value > 0 ? activeBits[word]! | (1 << (tile & 31)) : activeBits[word]! & ~(1 << (tile & 31));
  };
  const freezers = new Set<number>(world.shelfIndex.freezerTiles);
  prev.activeBits.forEach((bits, word) => {
    for (let b = 0; bits !== 0 && b < 32; b++) {
      if ((bits & (1 << b)) === 0) continue;
      const tile = word * 32 + b;
      if (!freezers.has(tile)) write(tile, 0);
    }
  });
  for (const tile of world.shelfIndex.freezerTiles) {
    const powered = world.tileModulePower[String(tile)]?.powered === true;
    let v = (prev.values[tile] ?? 0) + (powered ? h / fillHours : -h / drainHours);
    if (v >= 1 - eps) v = 1;
    else if (v <= eps) v = 0;
    write(tile, Math.fround(v));
  }
  return values === null ? world : { ...world, coolingBuffer: { values, activeBits: activeBits! } };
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
    moraleEffect(world.moodById[id]?.mood ?? config.mood.baseMood, config.mood).work *
    darknessMultiplier(hourOfDay(world.tick, config.world), lit, 'domestic', config.power.lighting) *
    ((world.healthById[id]?.climateExposure ?? 0) >= exposure.threshold ? exposure.workMultiplier : 1)
  );
}
