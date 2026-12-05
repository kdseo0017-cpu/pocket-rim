/**
 * W2-2 food indicator, stove sheet, colonist needs, roster badge, and building header status models (P1a-01 / 04 / 06).
 * Pure (ARCH-03/04): no input mutation, no randomness, no clocks.
 */

import type { ViewConfig } from '../data/viewConfig';
import { getStoveHygiene, isBillActive } from '../sim/food';
import type { BuildingId } from '../sim/map/types';
import { getMalnutritionStage, isWellFed } from '../sim/needs';
import { getEffectiveFoodPolicy } from '../sim/orders';
import { readPowerSlots } from '../sim/power';
import type { ColonistId, SimConfig, WorldState } from '../sim/world/types';
import { tempBadge } from './powerTemp';
import type {
  BillRowModel,
  BuildingHeaderStatus,
  BuildingSheetModel,
  ColonistNeedsModel,
  FoodIndicatorModel,
  RosterBadge,
  SignalLevel,
  StoveSheetModel,
} from './types';

/** P1a-01 `[식량 n일]`. */
export function foodIndicator(world: WorldState, config: SimConfig, view: ViewConfig): FoodIndicatorModel {
  const nutritionTable = config.needs.nutrition as Readonly<Record<string, number>>;
  let nutrition = 0;
  for (const kind of Object.keys(nutritionTable)) {
    const per = nutritionTable[kind] ?? 0;
    if (per === 0) continue;
    let amount = world.storage[kind as keyof WorldState['storage']] ?? 0;
    for (const item of Object.values(world.items)) {
      if (item.itemKind === kind) amount += item.amount;
    }
    nutrition += per * amount;
  }
  let living = 0;
  for (const id of world.colonistIds) {
    if (world.lifeById[id] !== 'dead') living += 1;
  }
  const dailyNeed =
    living * 24 * (100 / config.needs.hunger.hoursToEmpty) * config.needs.hunger.tierMultiplier.light;
  const days = dailyNeed > 0 ? Math.floor(nutrition / dailyNeed) : null;
  const level: SignalLevel =
    days === null || days >= view.signals.foodDays.yellowBelowDays
      ? 'green'
      : days >= view.signals.foodDays.redBelowDays
        ? 'yellow'
        : 'red';
  return { days, nutrition, dailyNeed, level };
}

/** P1a-04 electric stove sheet; null for an unknown building or a kind without food.stoves entry. */
export function stoveSheetModel(
  world: WorldState,
  buildingId: BuildingId,
  config: SimConfig,
): StoveSheetModel | null {
  const building = world.map.buildingsById[buildingId];
  if (building === undefined) return null;
  const spec = config.food.stoves[building.kind];
  if (spec === undefined) return null;
  const slots = readPowerSlots(building, config.power);
  const bills = world.billsByBuildingId[String(buildingId)] ?? [];
  const rows: BillRowModel[] = bills.map((bill) => {
    const product = config.food.recipes[bill.recipe].product;
    let stock = world.storage[product] ?? 0;
    for (const item of Object.values(world.items)) {
      if (item.itemKind === product) stock += item.amount;
    }
    return {
      id: bill.id,
      recipe: bill.recipe,
      mode: bill.mode,
      target: bill.target,
      done: bill.done,
      stock,
      active: isBillActive(bill, stock),
    };
  });
  return {
    id: building.id,
    kind: building.kind,
    powered: slots.powered && building.enabled && !slots.broken,
    hygiene: getStoveHygiene(world.map, building, config.food, config.build),
    recipes: spec.recipes,
    bills: rows,
    canAddBill: rows.length < spec.maxBills,
  };
}

/** P1a-04 colonist sheet needs block; null for an unknown colonist. */
export function colonistNeedsModel(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
): ColonistNeedsModel | null {
  const needs = world.needsById[colonistId];
  const health = world.healthById[colonistId];
  if (needs === undefined || health === undefined) return null;
  const policy = world.foodPolicyById[colonistId] ?? config.needs.defaultPolicy;
  const effectivePolicy = getEffectiveFoodPolicy(policy, world.rationOverride);
  const wellFed = isWellFed(needs, world.tick);
  return {
    colonistId,
    hunger: Math.round(needs.hunger),
    rest: Math.round(needs.rest),
    recreation: Math.round(needs.recreation),
    malnutritionPct: Math.round(100 * health.malnutrition),
    malnutritionStage: getMalnutritionStage(health.malnutrition, config.needs),
    exhaustionPct: Math.round(100 * health.exhaustion),
    wellFed,
    wellFedHoursLeft:
      wellFed && needs.wellFedUntilTick !== null
        ? Math.ceil((needs.wellFedUntilTick - world.tick) / config.world.ticksPerGameHour)
        : 0,
    policy,
    effectivePolicy,
    overridden: effectivePolicy !== policy,
  };
}

/** P1a-06 roster badge (UX-03: only the worst one). */
export function rosterBadge(
  world: WorldState,
  colonistId: ColonistId,
  config: SimConfig,
  view: ViewConfig,
): RosterBadge {
  if (world.lifeById[colonistId] === 'dead') return null;
  const needs = world.needsById[colonistId];
  const health = world.healthById[colonistId];
  if (needs === undefined || health === undefined) return null;
  let best: RosterBadge = null;
  let bestUrgency = 0;
  const illness = tempBadge(health, config.temp);
  if (illness !== null) {
    const urgency = health[illness];
    if (urgency > 0 && urgency > bestUrgency) {
      best = { kind: 'temp', illness };
      bestUrgency = urgency;
    }
  }
  if (needs.hunger < config.needs.hunger.hungryBelow) {
    const urgency = 1 - needs.hunger / config.needs.hunger.hungryBelow;
    if (urgency > bestUrgency) {
      best = { kind: 'hunger' };
      bestUrgency = urgency;
    }
  }
  if (needs.rest < view.rosterBadges.restBelow) {
    const urgency = 1 - needs.rest / view.rosterBadges.restBelow;
    if (urgency > bestUrgency) {
      best = { kind: 'rest' };
      bestUrgency = urgency;
    }
  }
  return best;
}

/** W2-1 memo: building sheet header status by role, first match wins. */
export function buildingHeaderStatus(model: BuildingSheetModel): BuildingHeaderStatus {
  if (model.broken) return 'broken';
  if (model.canToggle && !model.enabled) return model.isVent ? 'ventClosed' : 'off';
  if (model.isVent) return 'ventOpen';
  if (model.role === 'fuelGenerator') {
    if ((model.generator?.fuel ?? 0) <= 0) return 'noFuel';
    return model.output > 0 ? 'generating' : 'idle';
  }
  if (model.role === 'solar') return model.output > 0 ? 'generating' : 'idle';
  if (model.role === 'battery') return 'storing';
  if (model.role === 'consumer') {
    if (model.shed) return 'shed';
    return model.powered ? 'powered' : 'unpowered';
  }
  return null;
}
