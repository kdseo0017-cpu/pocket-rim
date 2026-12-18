import { getHubTier, toTilePos } from '../map';
import type {
  RealtimeLoads,
  PowerConsumer,
  PowerDispatchInput,
  PowerDispatchResult,
  RealtimePowerApi,
  PriorityKey,
  RoomLightCache,
  TileModulePowerState,
} from './types';
import type { BuildingId, BuildingInstance, BuildingKindId, BuildConfig, MapState, TileIndex, TilePowerSpec } from '../map/types';
import { getPowerRole, readPowerSlots, writePowerSlots } from './slots';
import { getCombatLockerLoad } from './lockerLoad';
import { snapToBound, snapToBounds } from './snap';
import type {
  PowerConfig,
  PowerEventDraft,
  PowerHourConfig,
  PowerHourInput,
  PowerHourResult,
  PowerSlots,
  PowerSummary,
  SolarSpec,
} from './types';

function isNight(hour: number, lighting: PowerConfig['lighting']) {
  return hour >= lighting.startHour || hour < lighting.endHour;
}

export const darknessMultiplier: RealtimePowerApi['darknessMultiplier'] = (hour, lit, activity, lighting) =>
  activity === 'domestic' && !lit && isNight(hour, lighting) ? lighting.darkWorkMultiplier : 1;

export const loadShed: RealtimePowerApi['loadShed'] = (loads, supply, reference, width) => {
  let need = loads.reduce((sum, load) => sum + load.demand, 0);
  if (need <= supply) return [];
  const distance = (tile: number) =>
    Math.abs((tile % width) - (reference % width)) + Math.abs(Math.floor(tile / width) - Math.floor(reference / width));
  const order = [...loads].sort(
    (a, b) =>
      b.priority - a.priority || distance(b.target.tile) - distance(a.target.tile) || b.target.tile - a.target.tile,
  );
  const shed = [];
  for (const load of order) {
    shed.push(load.target);
    need -= load.demand;
    if (need <= supply) break;
  }
  return shed;
};

function consumer(b: BuildingInstance, c: PowerConfig, demand: number, priority?: PowerConsumer['priority']): PowerConsumer {
  return {
    target: { kind: 'building', buildingId: b.id, tile: b.anchorTile },
    priority: priority ?? c.loadShed.priority[b.kind as PriorityKey] ?? c.loadShed.priority.combatLockerCraft,
    demand,
  };
}

type ApplySlots = (building: BuildingInstance, patch: Partial<PowerSlots>) => BuildingInstance;
type Coords = (building: BuildingInstance) => { readonly x: number; readonly y: number };

/** PWR-10. Whole game hours elapsed since `tick` 0, clamped at 0. */
export function shelterBatteryHoursLeft(tick: number, ticksPerGameHour: number, config: PowerConfig): number {
  const elapsed = ticksPerGameHour > 0 ? Math.floor(tick / ticksPerGameHour) : 0;
  return Math.max(0, config.shelterBattery.durationHours - elapsed);
}

/** PWR-13. Half-sine daylight curve, 0 outside [sunriseHour, sunsetHour]. */
export function solarFactor(hour: number, spec: SolarSpec): number {
  if (hour < spec.sunriseHour || hour > spec.sunsetHour) return 0;
  const span = spec.sunsetHour - spec.sunriseHour;
  if (span <= 0) return 0;
  return Math.sin((Math.PI * (hour - spec.sunriseHour)) / span);
}

export const dispatchPower: RealtimePowerApi['dispatchPower'] = (input, config) => {
  const kind = input.weather;
  const anomaly = kind === 'heatwave' || kind === 'coldSnap' ? config.weather.anomalies[kind] : null;
  const solar = anomaly?.solarMultiplier ?? (kind === 'rain' ? config.weather.rain.solarMultiplier : 1);
  return balance(input, config, solar, anomaly?.overdriveHeatMultiplier ?? 1);
};

/** PWR-41. Higher priority number, then greater distance, then larger tile index. */
export function getShedOrder(
  buildingIds: readonly BuildingId[],
  referenceTile: TileIndex,
  map: MapState,
  config: PowerConfig,
): readonly BuildingId[] {
  return loadShed(
    buildingIds.flatMap((id) => (map.buildingsById[id] ? [consumer(map.buildingsById[id]!, config, 1)] : [])),
    0,
    referenceTile,
    map.width,
  ).flatMap((t) => (t.kind === 'building' ? [t.buildingId] : []));
}

/** PWR-12 / PWR-14. Dispatches a generator for one interval. Only dt > 0 changes fuel or heat. */
function dispatchGenerator(
  building: BuildingInstance,
  config: BalanceConfig,
  apply: ApplySlots,
  events: PowerEventDraft[],
  coords: Coords,
  dt: number,
  period: number,
  heatFactor: number,
): number {
  const spec = config.power.fuelGenerators[building.kind];
  if (spec === undefined) return 0;

  const base = config.build.buildings[building.kind].powerDelta;
  const slots = readPowerSlots(building, config.power);
  const { x, y } = coords(building);

  if (!building.enabled || slots.broken) {
    const heat = Math.max(0, slots.heat - spec.heatRecoveryPerHour * dt);
    apply(building, { output: 0, heat });
    return 0;
  }

  const overdrive = slots.overdrive;
  const need = spec.fuelPerHour * period * (overdrive ? spec.overdrive.fuelMultiplier : 1);
  const burned = Math.min(Math.max(0, slots.fuel), need);
  const fraction = need > 0 ? burned / need : 0;
  const output = base * (overdrive ? spec.overdrive.outputMultiplier : 1) * fraction;
  if (!dt) {
    apply(building, { output });
    return output;
  }
  const fuel = snapToBound(Math.max(0, slots.fuel - burned), 0, config.power.boundarySnapEpsilon);

  const ranOverdrive = overdrive && burned > 0;
  const heat = ranOverdrive
    ? Math.min(1, slots.heat + spec.overdrive.heatPerHour * dt * heatFactor)
    : Math.max(0, slots.heat - spec.heatRecoveryPerHour * dt);

  if (heat >= 1) {
    apply(building, { fuel, heat, output, broken: true });
  } else {
    apply(building, { fuel, heat, output });
  }

  if (slots.fuel > 0 && fuel <= 0) {
    events.push({ kind: 'generatorOutOfFuel', payload: { buildingId: building.id, x, y } });
  }
  if (heat >= 1) {
    events.push({ kind: 'generatorOverheated', payload: { buildingId: building.id, x, y } });
  } else if (heat >= spec.heatWarnRatio && slots.heat < spec.heatWarnRatio) {
    events.push({ kind: 'generatorOverheatWarning', payload: { buildingId: building.id, x, y, heat } });
  }

  return output;
}

/** PWR-13. Instantaneous solar output at a continuous hour. */
function dispatchSolar(
  building: BuildingInstance,
  config: BalanceConfig,
  hourOfDay: number,
  solarMultiplier: number,
  apply: ApplySlots,
): number {
  const spec = config.power.solarPanels[building.kind];
  if (spec === undefined) return 0;

  const slots = readPowerSlots(building, config.power);
  let output = 0;
  if (building.enabled && !slots.broken) {
    output = config.build.buildings[building.kind].powerDelta * solarFactor(hourOfDay, spec) * solarMultiplier;
  }
  apply(building, { output });
  return output;
}

/** PWR-20. One hourly balance of every net. */
export function runPowerHour(input: PowerHourInput, config: PowerHourConfig): PowerHourResult {
  const { buildingsById, events } = balance(input, config, input.raining ? config.rain.solarMultiplier : 1, 1);
  return { buildingsById, events };
}
type BalanceConfig = Pick<PowerHourConfig, 'power' | 'build'>;
function balance(
  input: PowerHourInput | PowerDispatchInput,
  config: BalanceConfig,
  solarMultiplier: number,
  heatFactor: number,
): PowerDispatchResult {
  const rt = 'mode' in input ? input : undefined;
  const period = rt ? rt.ticksPerStep / rt.ticksPerGameHour : 1;
  const dt = rt?.mode === 'dispatchOnly' ? 0 : period;
  const lights: Record<number, RoomLightCache[number]> = {};
  const tileModules: Record<string, TileModulePowerState> = {};
  let hvacDirty = false;
  const { map, grid, tick, hourOfDay } = input;
  const ticksPerGameHour = input.ticksPerGameHour;
  const power = config.power;
  const buildConfig = config.build;

  const events: PowerEventDraft[] = [];
  let buildings: Readonly<Record<BuildingId, BuildingInstance>> = map.buildingsById;

  const apply: ApplySlots = (building, patch) => {
    const next = writePowerSlots(building, patch);
    if (next !== building) {
      buildings = { ...buildings, [building.id]: next };
    }
    return next;
  };
  const coords: Coords = (building) => toTilePos(map.width, building.anchorTile);

  // 1. Shelter battery pack events (PWR-10).
  const hoursLeft = shelterBatteryHoursLeft(tick, ticksPerGameHour, power);
  const elapsedHours = ticksPerGameHour > 0 ? Math.floor(tick / ticksPerGameHour) : 0;
  if (dt && tick % ticksPerGameHour === 0 && power.shelterBattery.warnHoursLeft.includes(hoursLeft)) {
    events.push({ kind: 'shelterBatteryLow', payload: { hoursLeft } });
  }
  if (dt && tick % ticksPerGameHour === 0 && elapsedHours === power.shelterBattery.durationHours) {
    events.push({ kind: 'shelterBatteryDepleted', payload: {} });
  }

  const retryAt = tick + Math.ceil(power.loadShed.restartCooldownHours * ticksPerGameHour);
  const light = power.lighting;
  for (const room of Object.values(rt?.rooms ?? {})) {
    const restartTick = rt?.lights[room.roomId]?.restartTick ?? 0;
    const powered =
      room.indoor && room.powerNetId >= 0 && !rt?.combatPowerMode && tick >= restartTick && isNight(hourOfDay, light);
    if (powered || restartTick > tick)
      lights[room.roomId] = { powered, restartTick: restartTick > tick ? restartTick : 0 };
  }
  for (const net of grid.nets) {
    // a. Generation.
    let generation = 0;
    if (net.hasHatch && hoursLeft > 0) generation += power.shelterBattery.output;

    for (const id of net.buildingIds) {
      const building = buildings[id];
      if (building === undefined) continue;
      const role = getPowerRole(building.kind, power, buildConfig);
      if (role === 'fuelGenerator') {
        generation += dispatchGenerator(building, config, apply, events, coords, dt, period, heatFactor);
      } else if (role === 'solar') {
        generation += dispatchSolar(building, config, hourOfDay, solarMultiplier, apply);
      }
    }

    const lockerLoadOf = (id: BuildingId, building: BuildingInstance) => {
      return getCombatLockerLoad(
        getHubTier(building),
        rt?.combatPowerMode === true,
        rt?.craftingLockerIds?.includes(id) ?? false,
        power,
      );
    };
    const isLockerKind = (kind: BuildingKindId): boolean => {
      const load = buildConfig.buildings[kind].dynamicLoad;
      return load !== undefined && load !== 'hvac';
    };
    const demandOf = (id: BuildingId): number => {
      const building = buildings[id];
      if (building === undefined) return 0;
      if (isLockerKind(building.kind)) return lockerLoadOf(id, building).demand;
      return rt?.hvac.demandByHvacId[id] ?? -buildConfig.buildings[building.kind].powerDelta;
    };
    const priorityOf = (id: BuildingId): PowerConsumer['priority'] => {
      const building = buildings[id];
      if (building === undefined) return power.loadShed.priority.combatLockerCraft;
      if (isLockerKind(building.kind)) return lockerLoadOf(id, building).priority;
      return power.loadShed.priority[building.kind as PriorityKey];
    };

    // b. Consumers: disabled off, locked (restarting) off, everyone else a candidate.
    const consumerIds = net.buildingIds.filter((id) => {
      const building = buildings[id];
      return building !== undefined && getPowerRole(building.kind, power, buildConfig) === 'consumer';
    });

    const candidates: BuildingId[] = [];
    for (const id of consumerIds) {
      const building = buildings[id];
      if (building === undefined) continue;
      const slots = readPowerSlots(building, power);
      const dynamicLoad = buildConfig.buildings[building.kind].dynamicLoad;
      const lockerKind = isLockerKind(building.kind);
      // PWR-71: combatPowerMode stops every priority-4 building consumer (powered false, shed false, restartTick untouched).
      if (rt?.combatPowerMode === true && priorityOf(id) === power.loadShed.priority.combatLockerCraft) {
        apply(building, { powered: false, shed: false });
        continue;
      }
      if (slots.shed && slots.restartTick > tick) {
        apply(building, { powered: false });
        continue;
      }
      if (
        !building.enabled ||
        slots.broken ||
        (rt && dynamicLoad === 'hvac' && !demandOf(id)) ||
        (lockerKind && !demandOf(id))
      ) {
        apply(building, { powered: false, shed: false });
        continue;
      }
      candidates.push(id);
    }

    let remainingDemand = 0;
    for (const id of candidates) remainingDemand += demandOf(id);

    // c. Working batteries: energy and capacity (E₀ = pre-leak energy, C = capacity).
    const workingBatteries: BuildingId[] = [];
    let storedBefore = 0;
    let capacity = 0;
    for (const id of net.buildingIds) {
      const building = buildings[id];
      if (building === undefined) continue;
      if (getPowerRole(building.kind, power, buildConfig) !== 'battery') continue;
      if (!building.enabled) continue;
      const slots = readPowerSlots(building, power);
      if (slots.broken) continue;
      const spec = power.batteries[building.kind];
      if (spec === undefined) continue;
      workingBatteries.push(id);
      storedBefore += slots.stored;
      capacity += spec.capacity;
    }

    // c. Self-discharge (PWR-16 / PWR-20 c): every battery of the net (on, off or broken) leaks before the
    //    balance. An empty battery loses nothing and is not written (keeps its object).
    if (dt)
      for (const id of net.buildingIds) {
        const building = buildings[id];
        if (building === undefined) continue;
        if (getPowerRole(building.kind, power, buildConfig) !== 'battery') continue;
        const spec = power.batteries[building.kind];
        if (spec === undefined) continue;
        const slots = readPowerSlots(building, power);
        const next = snapToBounds(
          slots.stored * (1 - spec.selfDischargePerHour * dt),
          0,
          spec.capacity,
          power.boundarySnapEpsilon,
        );
        if (next !== slots.stored) apply(building, { stored: next });
      }

    // c. E = post-leak stored energy of the working batteries (PWR-20 d uses this).
    let storedAfterLeak = 0;
    for (const id of workingBatteries) {
      const building = buildings[id];
      if (building === undefined) continue;
      storedAfterLeak += readPowerSlots(building, power).stored;
    }

    // d. Load shedding.
    const shedIds: BuildingId[] = [];
    const loads = candidates.map((id) => consumer(buildings[id]!, power, demandOf(id), priorityOf(id)));
    for (const room of Object.values(rt?.rooms ?? {})) {
      if (room.powerNetId !== net.id || !lights[room.roomId]?.powered) continue;
      loads.push({
        priority: power.loadShed.priority.roomLight,
        target: { kind: 'roomLight', roomId: room.roomId, tile: room.firstTile },
        demand: room.lightPowerDraw,
      });
      remainingDemand += room.lightPowerDraw;
    }
    // Overhaul R3 PWR-60: tile modules (manual OFF / restart lock => off, else a loadShed candidate).
    if (rt)
      for (const tile of net.tileModuleTiles) {
        const kind = map.structures.building[tile] ?? null;
        const spec = kind === null ? undefined : buildConfig.structures[kind].tilePower;
        if (kind === null || spec === undefined) continue;
        const key = String(tile);
        const restartTick = rt.tileModules[key]?.restartTick ?? 0;
        if (map.disabledTileModules[key] === true || restartTick > tick) {
          tileModules[key] = { powered: false, restartTick: restartTick > tick ? restartTick : 0 };
          continue;
        }
        tileModules[key] = { powered: true, restartTick: 0 };
        loads.push({
          priority: power.loadShed.priority[spec.shedKey],
          target: { kind: 'tileModule', tile, structureKind: kind as TilePowerSpec['shedKey'] },
          demand: spec.demand,
        });
        remainingDemand += spec.demand;
      }
    for (const t of loadShed(loads, generation + storedAfterLeak / period, net.referenceTile, map.width)) {
      if (t.kind === 'tileModule') {
        tileModules[String(t.tile)] = { powered: false, restartTick: retryAt };
        const kind = map.structures.building[t.tile] ?? null;
        remainingDemand -= kind === null ? 0 : buildConfig.structures[kind].tilePower?.demand ?? 0;
        continue;
      }
      if (t.kind === 'roomLight') {
        lights[t.roomId] = {
          powered: false,
          restartTick: retryAt,
        };
        remainingDemand -= rt!.rooms[t.roomId]!.lightPowerDraw;
        continue;
      }
      if (t.kind !== 'building') continue;
      const id = t.buildingId;
      const building = buildings[id];
      if (building === undefined) continue;
      if (buildConfig.buildings[building.kind].dynamicLoad === 'hvac') hvacDirty = true;
      const slots = readPowerSlots(building, power);
      apply(building, { powered: false, shed: true, restartTick: retryAt });
      if (!slots.shed) {
        const { x, y } = coords(building);
        events.push({
          kind: 'powerShed',
          payload: { buildingId: id, building: building.kind, x, y },
        });
      }
      remainingDemand -= demandOf(id);
      shedIds.push(id);
    }

    const restored: BuildingId[] = [];
    for (const id of candidates) {
      if (shedIds.includes(id)) continue;
      const building = buildings[id];
      if (building === undefined) continue;
      const wasShed = readPowerSlots(building, power).shed;
      apply(building, { powered: true, shed: false });
      if (wasShed) restored.push(id);
    }
    for (const id of restored) {
      const building = buildings[id];
      if (building === undefined) continue;
      const { x, y } = coords(building);
      events.push({
        kind: 'powerRestored',
        payload: { buildingId: id, building: building.kind, x, y },
      });
    }

    // e. Charge / discharge by water-filling.
    const delta = (generation - remainingDemand) * dt;
    if (delta > 0 && workingBatteries.length > 0) {
      const headroomOf = (id: BuildingId): number => {
        const building = buildings[id];
        if (building === undefined) return 0;
        const spec = power.batteries[building.kind];
        if (spec === undefined) return 0;
        return Math.max(0, spec.capacity - readPowerSlots(building, power).stored);
      };
      const ordered = [...workingBatteries].sort((a, b) => {
        const headroomA = headroomOf(a);
        const headroomB = headroomOf(b);
        return headroomA !== headroomB ? headroomA - headroomB : a - b;
      });

      const count = ordered.length;
      let remaining = delta;
      for (let k = 0; k < count; k++) {
        const id = ordered[k] as BuildingId;
        const building = buildings[id];
        if (building === undefined) continue;
        const spec = power.batteries[building.kind];
        if (spec === undefined) continue;

        const slots = readPowerSlots(building, power);
        const room = Math.max(0, spec.capacity - slots.stored);
        const maxInput = spec.efficiency > 0 ? room / spec.efficiency : 0;
        const input = Math.min(maxInput, remaining / (count - k));
        const stored = snapToBounds(
          Math.min(spec.capacity, Math.max(0, slots.stored + input * spec.efficiency)),
          0,
          spec.capacity,
          power.boundarySnapEpsilon,
        );
        apply(building, { stored });
        remaining -= input;
      }
    } else if (delta < 0 && workingBatteries.length > 0) {
      const storedOf = (id: BuildingId): number => {
        const building = buildings[id];
        return building === undefined ? 0 : readPowerSlots(building, power).stored;
      };
      const ordered = [...workingBatteries].sort((a, b) => {
        const storedA = storedOf(a);
        const storedB = storedOf(b);
        return storedA !== storedB ? storedA - storedB : a - b;
      });

      const count = ordered.length;
      let remaining = -delta;
      for (let k = 0; k < count; k++) {
        const id = ordered[k] as BuildingId;
        const building = buildings[id];
        if (building === undefined) continue;
        const spec = power.batteries[building.kind];
        if (spec === undefined) continue;

        const slots = readPowerSlots(building, power);
        const give = Math.min(Math.max(0, slots.stored), remaining / (count - k));
        const stored = snapToBounds(
          Math.min(spec.capacity, Math.max(0, slots.stored - give)),
          0,
          spec.capacity,
          power.boundarySnapEpsilon,
        );
        apply(building, { stored });
        remaining -= give;
      }
    }

    // f. Battery low crossing.
    if (workingBatteries.length > 0 && capacity > 0) {
      const lowestId = workingBatteries[0] as BuildingId;
      const lowest = buildings[lowestId];
      const lowSpec = lowest === undefined ? undefined : power.batteries[lowest.kind];
      if (lowest !== undefined && lowSpec !== undefined) {
        let storedAfter = 0;
        for (const id of workingBatteries) {
          const building = buildings[id];
          if (building === undefined) continue;
          storedAfter += readPowerSlots(building, power).stored;
        }
        if (storedBefore / capacity > lowSpec.lowWarnRatio && storedAfter / capacity <= lowSpec.lowWarnRatio) {
          const { x, y } = coords(lowest);
          events.push({
            kind: 'batteryLow',
            payload: { buildingId: lowestId, x, y, stored: storedAfter, capacity },
          });
        }
      }
    }
  }

  return { buildingsById: buildings, events, lights, hvacDirty, tileModules };
}

/** PWR-40. HUD summary derived from the last balance. */
export function getPowerSummary(
  map: MapState,
  tick: number,
  ticksPerGameHour: number,
  config: PowerConfig,
  buildConfig: BuildConfig,
  realtime?: RealtimeLoads,
): PowerSummary {
  const hoursLeft = shelterBatteryHoursLeft(tick, ticksPerGameHour, config);
  let supply = hoursLeft > 0 ? config.shelterBattery.output : 0;
  let demand = 0;
  let stored = 0;
  let capacity = 0;
  let shedCount = 0;
  let brokenCount = 0;

  for (const building of Object.values(map.buildingsById)) {
    const slots = readPowerSlots(building, config);
    const role = getPowerRole(building.kind, config, buildConfig);

    supply += slots.output;
    if (slots.broken) brokenCount++;

    if (role === 'consumer') {
      if (slots.powered)
        demand +=
          realtime?.hvacCoverage.demandByHvacId[building.id] ?? -buildConfig.buildings[building.kind].powerDelta;
      if (slots.shed) shedCount++;
    } else if (role === 'battery') {
      if (building.enabled && !slots.broken) {
        stored += slots.stored;
        capacity += config.batteries[building.kind]?.capacity ?? 0;
      }
    }
  }

  if (realtime) {
    for (const room of Object.values(realtime.functionalRooms)) {
      const light = realtime.roomLights[room.roomId];
      if (light?.powered) demand += room.lightPowerDraw;
      else if (light) shedCount++;
    }
  }
  return {
    supply,
    demand,
    stored,
    capacity,
    shedCount,
    brokenCount,
    shelterHoursLeft: hoursLeft,
  };
}
