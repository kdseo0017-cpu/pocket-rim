/**
 * PWR-35 base-support discharge (PR-W3-0.5). SSOT: `docs/spec/power.md` PWR-35.
 *
 * The combat `[기지 지원]` draws a fixed amount of 🔋 from the working batteries of the whole map (any net), never
 * taking a battery below its `supportReserveRatio` reserve. Pure (ARCH-01/03/05): inputs are never mutated.
 */

import type { BuildConfig, BuildingId, BuildingInstance, MapState } from '../map/types';
import { getPowerRole, readPowerSlots, writePowerSlots } from './slots';
import { snapToBounds } from './snap';
import type { PowerConfig, SupportDischargeResult } from './types';

/** A working battery and the energy it can give above its reserve. */
interface Givable {
  readonly id: BuildingId;
  readonly building: BuildingInstance;
  readonly capacity: number;
  readonly stored: number;
  readonly reserve: number;
  readonly givable: number;
}

/** PWR-35: working batteries (role battery, enabled, not broken) with their givable energy, id ascending. */
function workingBatteries(
  map: MapState,
  config: PowerConfig,
  buildConfig: BuildConfig,
): Givable[] {
  const ordered = Object.values(map.buildingsById).sort((a, b) => a.id - b.id);
  const result: Givable[] = [];
  for (const building of ordered) {
    if (!building.enabled) continue;
    if (getPowerRole(building.kind, config, buildConfig) !== 'battery') continue;
    const spec = config.batteries[building.kind];
    if (spec === undefined) continue;
    const slots = readPowerSlots(building, config);
    if (slots.broken) continue;
    const reserve = spec.capacity * spec.supportReserveRatio;
    result.push({
      id: building.id,
      building,
      capacity: spec.capacity,
      stored: slots.stored,
      reserve,
      givable: Math.max(0, slots.stored - reserve),
    });
  }
  return result;
}

/** PWR-35: max(0, Σ stored − Σ capacity × reserve) over the working batteries of every net. */
export function getSupportAvailableEnergy(
  map: MapState,
  config: PowerConfig,
  buildConfig: BuildConfig,
): number {
  let stored = 0;
  let reserve = 0;
  for (const battery of workingBatteries(map, config, buildConfig)) {
    stored += battery.stored;
    reserve += battery.reserve;
  }
  return Math.max(0, stored - reserve);
}

/** PWR-35: spend exactly `amount` 🔋 from the working batteries, or nothing (all or nothing). */
export function dischargeBatteriesForSupport(
  map: MapState,
  amount: number,
  config: PowerConfig,
  buildConfig: BuildConfig,
): SupportDischargeResult {
  const available = getSupportAvailableEnergy(map, config, buildConfig);

  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, reason: 'invalidAmount', buildingsById: map.buildingsById, available };
  }
  if (amount > available) {
    return { ok: false, reason: 'insufficientEnergy', buildingsById: map.buildingsById, available };
  }

  const ordered = [...workingBatteries(map, config, buildConfig)].sort((a, b) =>
    a.givable !== b.givable ? a.givable - b.givable : a.id - b.id,
  );

  let buildingsById: Readonly<Record<BuildingId, BuildingInstance>> = map.buildingsById;
  const count = ordered.length;
  let remaining = amount;
  for (let k = 0; k < count; k++) {
    const battery = ordered[k] as Givable;
    const give = Math.min(battery.givable, remaining / (count - k));
    const stored = snapToBounds(
      battery.stored - give,
      0,
      battery.capacity,
      config.boundarySnapEpsilon,
    );
    if (stored !== battery.stored) {
      buildingsById = {
        ...buildingsById,
        [battery.id]: writePowerSlots(battery.building, { stored }),
      };
    }
    remaining -= give;
  }

  const remainingAvailable = getSupportAvailableEnergy(
    { ...map, buildingsById },
    config,
    buildConfig,
  );

  return { ok: true, buildingsById, spent: amount, remainingAvailable };
}
