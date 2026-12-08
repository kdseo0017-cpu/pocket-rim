import { getBuildingFootprint, toTilePos } from '../map';
import type {
  BuildingId,
  BuildingInstance,
  BuildConfig,
  MapState,
  TileIndex,
} from '../map/types';
import { getPowerRole, readPowerSlots, writePowerSlots } from './slots';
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

type ApplySlots = (building: BuildingInstance, patch: Partial<PowerSlots>) => BuildingInstance;
type Coords = (building: BuildingInstance) => { readonly x: number; readonly y: number };

/** PWR-10. Whole game hours elapsed since `tick` 0, clamped at 0. */
export function shelterBatteryHoursLeft(
  tick: number,
  ticksPerGameHour: number,
  config: PowerConfig,
): number {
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

/**
 * PWR-22. Load-shedding order, first shed first: farthest from the reference tile, then unprotected kinds
 * before `protectedKinds`, then larger anchor tile index. Unknown ids are dropped; the input is not sorted.
 */
export function getShedOrder(
  buildingIds: readonly BuildingId[],
  referenceTile: TileIndex,
  map: MapState,
  config: PowerConfig,
): readonly BuildingId[] {
  const width = map.width;
  const reference = toTilePos(width, referenceTile);
  const known = buildingIds.filter((id) => map.buildingsById[id] !== undefined);

  const distance = (building: BuildingInstance): number => {
    const pos = toTilePos(width, building.anchorTile);
    return Math.abs(pos.x - reference.x) + Math.abs(pos.y - reference.y);
  };

  const isProtected = (building: BuildingInstance): boolean =>
    config.loadShed.protectedKinds.includes(building.kind);

  return [...known].sort((a, b) => {
    const buildingA = map.buildingsById[a] as BuildingInstance;
    const buildingB = map.buildingsById[b] as BuildingInstance;

    const distanceA = distance(buildingA);
    const distanceB = distance(buildingB);
    if (distanceA !== distanceB) return distanceB - distanceA;

    const protectedA = isProtected(buildingA) ? 1 : 0;
    const protectedB = isProtected(buildingB) ? 1 : 0;
    if (protectedA !== protectedB) return protectedA - protectedB;

    return buildingB.anchorTile - buildingA.anchorTile;
  });
}

/** PWR-12 / PWR-14. Runs one hour of a fuel generator and returns its output. */
function runFuelGeneratorHour(
  building: BuildingInstance,
  config: PowerHourConfig,
  apply: ApplySlots,
  events: PowerEventDraft[],
  coords: Coords,
): number {
  const spec = config.power.fuelGenerators[building.kind];
  if (spec === undefined) return 0;

  const base = config.build.buildings[building.kind].powerDelta;
  const slots = readPowerSlots(building, config.power);
  const { x, y } = coords(building);

  if (!building.enabled || slots.broken) {
    const heat = Math.max(0, slots.heat - spec.heatRecoveryPerHour);
    apply(building, { output: 0, heat });
    return 0;
  }

  const overdrive = slots.overdrive;
  const need = spec.fuelPerHour * (overdrive ? spec.overdrive.fuelMultiplier : 1);
  const burned = Math.min(Math.max(0, slots.fuel), need);
  const fraction = need > 0 ? burned / need : 0;
  const output = base * (overdrive ? spec.overdrive.outputMultiplier : 1) * fraction;
  const fuel = snapToBound(Math.max(0, slots.fuel - burned), 0, config.power.boundarySnapEpsilon);

  const ranOverdrive = overdrive && burned > 0;
  const heat = ranOverdrive
    ? Math.min(1, slots.heat + spec.overdrive.heatPerHour)
    : Math.max(0, slots.heat - spec.heatRecoveryPerHour);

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

/** PWR-13. Runs one hour of a solar panel and returns its output. */
function runSolarHour(
  building: BuildingInstance,
  config: PowerHourConfig,
  hourOfDay: number,
  raining: boolean,
  apply: ApplySlots,
): number {
  const spec = config.power.solarPanels[building.kind];
  if (spec === undefined) return 0;

  const slots = readPowerSlots(building, config.power);
  let output = 0;
  if (building.enabled && !slots.broken) {
    output =
      config.build.buildings[building.kind].powerDelta *
      solarFactor(hourOfDay, spec) *
      (raining ? config.rain.solarMultiplier : 1);
  }
  apply(building, { output });
  return output;
}

/** PWR-20. One hourly balance of every net. */
export function runPowerHour(input: PowerHourInput, config: PowerHourConfig): PowerHourResult {
  const { map, grid, tick, hourOfDay, raining } = input;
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
  const elapsedHours =
    ticksPerGameHour > 0 ? Math.floor(tick / ticksPerGameHour) : 0;
  if (power.shelterBattery.warnHoursLeft.includes(hoursLeft)) {
    events.push({ kind: 'shelterBatteryLow', payload: { hoursLeft } });
  }
  if (elapsedHours === power.shelterBattery.durationHours) {
    events.push({ kind: 'shelterBatteryDepleted', payload: {} });
  }

  // 2. Rain shorts (PWR-30), batteries in ascending id.
  if (raining) {
    const ordered = Object.values(map.buildingsById).sort((a, b) => a.id - b.id);
    for (const original of ordered) {
      const building = buildings[original.id];
      if (building === undefined) continue;
      if (getPowerRole(building.kind, power, buildConfig) !== 'battery') continue;

      const slots = readPowerSlots(building, power);
      if (slots.broken) continue;

      const footprint =
        getBuildingFootprint(
          map,
          building.kind,
          toTilePos(map.width, building.anchorTile),
          building.rotation,
          buildConfig,
        ) ?? [];
      const exposed = footprint.some((tile) => (map.structures.roof[tile] ?? null) === null);
      if (!exposed) continue;

      apply(building, {
        stored: 0,
        durability: Math.max(0, slots.durability - config.rain.batteryShortDamage),
        broken: true,
      });
      const { x, y } = coords(building);
      events.push({ kind: 'batteryShorted', payload: { buildingId: building.id, x, y } });
    }
  }

  // 3. Every net in id order.
  for (const net of grid.nets) {
    // a. Generation.
    let generation = 0;
    if (net.hasHatch && hoursLeft > 0) generation += power.shelterBattery.output;

    for (const id of net.buildingIds) {
      const building = buildings[id];
      if (building === undefined) continue;
      const role = getPowerRole(building.kind, power, buildConfig);
      if (role === 'fuelGenerator') {
        generation += runFuelGeneratorHour(building, config, apply, events, coords);
      } else if (role === 'solar') {
        generation += runSolarHour(building, config, hourOfDay, raining, apply);
      }
    }

    const demandOf = (id: BuildingId): number => {
      const building = buildings[id];
      if (building === undefined) return 0;
      return -buildConfig.buildings[building.kind].powerDelta;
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
      if (!building.enabled) {
        apply(building, { powered: false, shed: false });
        continue;
      }
      if (slots.shed && slots.restartTick > tick) {
        apply(building, { powered: false });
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
    for (const id of net.buildingIds) {
      const building = buildings[id];
      if (building === undefined) continue;
      if (getPowerRole(building.kind, power, buildConfig) !== 'battery') continue;
      const spec = power.batteries[building.kind];
      if (spec === undefined) continue;
      const slots = readPowerSlots(building, power);
      const next = snapToBounds(
        slots.stored * (1 - spec.selfDischargePerHour),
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
    const shedThisHour: BuildingId[] = [];
    if (remainingDemand > generation + storedAfterLeak) {
      const order = getShedOrder(candidates, net.referenceTile, map, power);
      for (const id of order) {
        if (remainingDemand <= generation + storedAfterLeak) break;
        const building = buildings[id];
        if (building === undefined) continue;
        const slots = readPowerSlots(building, power);
        if (slots.shed) {
          apply(building, { powered: false });
        } else {
          apply(building, {
            powered: false,
            shed: true,
            restartTick: tick + power.loadShed.restartCooldownHours * ticksPerGameHour,
          });
          const { x, y } = coords(building);
          events.push({
            kind: 'powerShed',
            payload: { buildingId: id, building: building.kind, x, y },
          });
        }
        remainingDemand -= demandOf(id);
        shedThisHour.push(id);
      }
    }

    const restored: BuildingId[] = [];
    for (const id of candidates) {
      if (shedThisHour.includes(id)) continue;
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
    const delta = generation - remainingDemand;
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
        if (
          storedBefore / capacity > lowSpec.lowWarnRatio &&
          storedAfter / capacity <= lowSpec.lowWarnRatio
        ) {
          const { x, y } = coords(lowest);
          events.push({
            kind: 'batteryLow',
            payload: { buildingId: lowestId, x, y, stored: storedAfter, capacity },
          });
        }
      }
    }
  }

  return { buildingsById: buildings, events };
}

/** PWR-40. HUD summary derived from the last balance. */
export function getPowerSummary(
  map: MapState,
  tick: number,
  ticksPerGameHour: number,
  config: PowerConfig,
  buildConfig: BuildConfig,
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
      if (slots.powered) demand += -buildConfig.buildings[building.kind].powerDelta;
      if (slots.shed) shedCount++;
    } else if (role === 'battery') {
      if (building.enabled && !slots.broken) {
        stored += slots.stored;
        capacity += config.batteries[building.kind]?.capacity ?? 0;
      }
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
