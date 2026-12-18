/**
 * 개편 R7 WLD-260~266 caravan / emergency pod pure helpers (docs/spec/world.md §12-4).
 */
import { ITEM_KIND_IDS } from '../items/types';
import type { ItemKindId } from '../items/types';
import { nextFloat, nextInt } from '../rng';
import type { RngState } from '../rng/types';
import type {
  Act1PureApi,
  CaravanConfig,
  CaravanVisit,
  PodEvaluation,
  PodEvaluationInput,
  TradeEvaluation,
  TradeEvaluationInput,
  TradeLines,
} from './types';

type Counts = Partial<Record<ItemKindId, number>>;

const keysOf = (o: object): ItemKindId[] => Object.keys(o) as ItemKindId[];

export const rollCaravanVisit: Act1PureApi['rollCaravanVisit'] = (
  seq: number,
  tick: number,
  ticksPerGameHour: number,
  rng: RngState,
  config: CaravanConfig,
): { readonly visit: CaravanVisit; readonly rng: RngState } => {
  const keys = keysOf(config.basePrice);
  const w = config.priceVariation;
  let r = rng;
  const buyVar: Counts = {};
  const sellVar: Counts = {};
  for (const k of keys) {
    const b = nextFloat(r);
    r = b.rng;
    buyVar[k] = 1 - w + b.value * 2 * w;
    const s = nextFloat(r);
    r = s.rng;
    sellVar[k] = 1 - w + s.value * 2 * w;
  }
  const sp = nextInt(r, 0, keys.length - 1);
  r = sp.rng;
  const hi = nextInt(r, 0, keys.length - 1);
  r = hi.rng;
  const special = keys[sp.value];
  const high = keys[hi.value];
  const buyPrice: Counts = {};
  const sellPrice: Counts = {};
  for (const k of keys) {
    const base = config.basePrice[k] ?? 0;
    buyPrice[k] = Math.ceil(base * (k === special ? config.specialBuyRatio : (buyVar[k] ?? 0)));
    sellPrice[k] = Math.max(1, Math.floor(base * config.sellRatio * (k === high ? config.highSellRatio : (sellVar[k] ?? 0))));
  }
  return {
    visit: {
      seq,
      arrivedTick: tick,
      departTick: tick + config.dockHours * ticksPerGameHour,
      stock: { ...config.stock },
      buyPrice,
      sellPrice,
    },
    rng: r,
  };
};

export const nextCaravanVisitTick: Act1PureApi['nextCaravanVisitTick'] = (
  tick: number,
  ticksPerGameDay: number,
  rng: RngState,
  config: CaravanConfig,
): { readonly tick: number; readonly rng: RngState } => {
  const f = nextFloat(rng);
  const days = Math.min(config.maxDays, config.minDays + f.value * (2 * config.mtbDays - 2 * config.minDays));
  return { tick: tick + Math.floor(days * ticksPerGameDay), rng: f.rng };
};

const badCount = (n: number): boolean => !Number.isInteger(n) || n < 0;

const ITEM_KINDS: ReadonlySet<string> = new Set(ITEM_KIND_IDS);

/** A line key must be a real item kind priced by this visit as an own key (R7 독립 검수 — `constructor` etc. rejected). */
const linesInvalid = (lines: TradeLines, priced: object): boolean => {
  for (const k of keysOf(lines)) {
    const n = lines[k] ?? 0;
    if (badCount(n) || !ITEM_KINDS.has(k) || !Object.prototype.hasOwnProperty.call(priced, k)) return true;
  }
  return false;
};

const total = (lines: TradeLines): number => keysOf(lines).reduce((a, k) => a + (lines[k] ?? 0), 0);

export const evaluateTrade: Act1PureApi['evaluateTrade'] = (input: TradeEvaluationInput): TradeEvaluation => {
  const { visit, buy, sell, storage, credits } = input;
  if (linesInvalid(buy, visit.buyPrice) || linesInvalid(sell, visit.sellPrice) || total(buy) + total(sell) === 0) {
    return { ok: false, reason: 'invalidTrade' };
  }
  for (const k of keysOf(buy)) {
    if ((buy[k] ?? 0) > (visit.stock[k] ?? 0)) return { ok: false, reason: 'outOfStock' };
  }
  for (const k of keysOf(sell)) {
    if ((sell[k] ?? 0) > (storage[k] ?? 0)) return { ok: false, reason: 'notEnoughItems' };
  }
  let cost = 0;
  for (const k of keysOf(buy)) cost += (visit.buyPrice[k] ?? 0) * (buy[k] ?? 0);
  let income = 0;
  for (const k of keysOf(sell)) income += (visit.sellPrice[k] ?? 0) * (sell[k] ?? 0);
  const creditsAfter = credits + income - cost;
  if (creditsAfter < 0) return { ok: false, reason: 'notEnoughCredits' };
  const stockAfter: Counts = {};
  for (const k of keysOf(visit.stock)) stockAfter[k] = (visit.stock[k] ?? 0) - (buy[k] ?? 0);
  return { ok: true, cost, income, creditsAfter, stockAfter };
};

export const evaluatePodOrder: Act1PureApi['evaluatePodOrder'] = (
  input: PodEvaluationInput,
  basePrice: Readonly<Partial<Record<ItemKindId, number>>>,
  config: CaravanConfig,
): PodEvaluation => {
  if (!input.available) return { ok: false, reason: 'podUnavailable' };
  const ks = keysOf(input.buy);
  let count = 0;
  for (const k of ks) {
    const n = input.buy[k] ?? 0;
    if (!config.pod.items.includes(k) || badCount(n)) return { ok: false, reason: 'invalidTrade' };
    count += n;
  }
  if (count === 0) return { ok: false, reason: 'invalidTrade' };
  let cost = config.pod.fee;
  for (const k of ks) cost += Math.ceil((basePrice[k] ?? 0) * config.pod.markup) * (input.buy[k] ?? 0);
  if (input.credits < cost) return { ok: false, reason: 'notEnoughCredits' };
  return { ok: true, cost, creditsAfter: input.credits - cost };
};
