/**
 * 개편 R7 act-1 HUD models (docs/spec/world.md §12-6 — minimal frame): the relay / caravan state chips and the caravan
 * trade sheet. Pure views of the world; commands go through the R7 SimCommands (tradeCaravan / orderEmergencyPod).
 */
import type { ItemKindId } from '../sim/items/types';
import type { SimCommand, SimConfig, TradeLines, WorldState } from '../sim/world/types';
import { relayProgressTarget } from '../sim/world/relay';

/** One act-1 state chip (icon + digits only — ARCH-15). */
export interface Act1ChipModel {
  readonly kind: 'relay' | 'caravan';
  /** relay: progress %, caravan: whole game hours until it leaves (ceil). */
  readonly value: number;
  /** relay: the building to jump to; caravan: null (opens the trade sheet). */
  readonly buildingId: number | null;
}

/** Relay chip while activated and not completed; caravan chip while docked. */
export function act1ChipModels(world: WorldState, config: SimConfig): Act1ChipModel[] {
  const chips: Act1ChipModel[] = [];
  if (world.relay.activatedTick !== null && world.relay.completedTick === null) {
    const relay = Object.values(world.map.buildingsById).find((b) => config.build.buildings[b.kind].latchActivation === true);
    chips.push({
      kind: 'relay',
      value: Math.floor((100 * world.relay.progressTicks) / relayProgressTarget(config)),
      buildingId: relay?.id ?? null,
    });
  }
  const visit = world.caravan.visit;
  if (visit !== null) {
    chips.push({
      kind: 'caravan',
      value: Math.max(0, Math.ceil((visit.departTick - world.tick) / config.world.ticksPerGameHour)),
      buildingId: null,
    });
  }
  return chips;
}

/** One trade row: the caravan prices / stock and the hatch stock. */
export interface TradeRowModel {
  readonly kind: ItemKindId;
  readonly stock: number;
  readonly buyPrice: number | null;
  readonly sellPrice: number | null;
  readonly hatch: number;
  /** Emergency-pod price (base × markup, ceil) when the pod sells this item, else null. */
  readonly podPrice: number | null;
}

export interface TradeSheetModel {
  readonly credits: number;
  /** null = no caravan docked (the pod tab may still be open). */
  readonly caravanSeq: number | null;
  readonly podAvailable: boolean;
  readonly podFee: number;
  readonly rows: readonly TradeRowModel[];
}

export function tradeSheetModel(world: WorldState, config: SimConfig): TradeSheetModel {
  const visit = world.caravan.visit;
  const cfg = config.caravan;
  const kinds = Object.keys(cfg.basePrice) as ItemKindId[];
  return {
    credits: world.credits,
    caravanSeq: visit?.seq ?? null,
    podAvailable: world.relay.activatedTick !== null,
    podFee: cfg.pod.fee,
    rows: kinds.map((kind) => ({
      kind,
      stock: visit?.stock[kind] ?? 0,
      buyPrice: visit?.buyPrice[kind] ?? null,
      sellPrice: visit?.sellPrice[kind] ?? null,
      hatch: world.storage[kind] ?? 0,
      podPrice: cfg.pod.items.includes(kind) ? Math.ceil((cfg.basePrice[kind] ?? 0) * cfg.pod.markup) : null,
    })),
  };
}

/** Running totals of a draft (cost, income, credits after). */
export function tradeTotals(model: TradeSheetModel, buy: TradeLines, sell: TradeLines): { cost: number; income: number; after: number } {
  let cost = 0;
  let income = 0;
  for (const row of model.rows) {
    cost += (row.buyPrice ?? 0) * (buy[row.kind] ?? 0);
    income += (row.sellPrice ?? 0) * (sell[row.kind] ?? 0);
  }
  return { cost, income, after: model.credits + income - cost };
}

const nonZero = (lines: TradeLines): TradeLines =>
  Object.fromEntries(Object.entries(lines).filter(([, n]) => (n ?? 0) > 0)) as TradeLines;

export function tradeCommand(buy: TradeLines, sell: TradeLines): SimCommand {
  return { type: 'tradeCaravan', buy: nonZero(buy), sell: nonZero(sell) };
}

export function podCommand(buy: TradeLines): SimCommand {
  return { type: 'orderEmergencyPod', buy: nonZero(buy) };
}
