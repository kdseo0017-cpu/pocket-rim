/**
 * 개편 R7 WLD-260~266 caravan / emergency pod pure helpers (docs/spec/world.md §12-4) — 1B RED tests.
 * Values derive from CARAVAN_CONFIG; the [F] arbitrage brake is pinned in the config spec block only.
 */
import { describe, expect, it } from 'vitest';
import { CARAVAN_CONFIG } from '../../data/caravanConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import { createRng, nextFloat, nextInt } from '../rng';
import type { ItemKindId } from '../items/types';
import type { RngState } from '../rng/types';
import { evaluatePodOrder, evaluateTrade, nextCaravanVisitTick, rollCaravanVisit } from './caravan';
import type { CaravanVisit, TradeLines } from './types';

const cfg = CARAVAN_CONFIG;
const HOUR = SIM_CONFIG.world.ticksPerGameHour;
const DAY = HOUR * SIM_CONFIG.world.hoursPerGameDay;
const KEYS = Object.keys(cfg.basePrice) as ItemKindId[];

describe('caravan config spec (the only place these values are pinned)', () => {
  it('[F] SSOT / GDD v2.0 §4-3-4 values and the arbitrage brake (lowest buy > highest sell)', () => {
    expect(cfg.firstVisit).toEqual({ fromDay: 6, toDay: 7 });
    expect(cfg.dockHours).toBe(12);
    expect(cfg.minDays).toBe(3.5);
    expect(cfg.maxDays).toBe(8);
    expect(cfg.sellRatio).toBe(0.55);
    expect(cfg.priceVariation).toBe(0.15);
    expect(cfg.specialBuyRatio).toBe(0.75);
    expect(cfg.highSellRatio).toBe(1.3);
    expect(cfg.specialBuyRatio).toBeGreaterThan(cfg.sellRatio * cfg.highSellRatio);
    expect(1 - cfg.priceVariation).toBeGreaterThan(cfg.sellRatio * cfg.highSellRatio);
    expect(cfg.specialBuyRatio).toBeGreaterThan(cfg.sellRatio * (1 + cfg.priceVariation));
    // integer prices: a base of 1 rounds buy and sell to the same 1 credit — every base is at least 2
    for (const k of KEYS) expect(cfg.basePrice[k]!, k).toBeGreaterThanOrEqual(2);
    // textile every visit (SSOT Q11-1 "직물 100% 고정 취급")
    expect(cfg.stock.textile).toBeGreaterThan(0);
    for (const k of Object.keys(cfg.stock) as ItemKindId[]) expect(cfg.basePrice[k]).toBeGreaterThan(0);
    for (const k of cfg.pod.items) expect(cfg.basePrice[k]).toBeGreaterThan(0);
    expect(cfg.pod.markup).toBeGreaterThanOrEqual(1.4);
    expect(cfg.pod.markup).toBeLessThanOrEqual(1.5);
    expect(SIM_CONFIG.caravan).toBe(cfg);
  });
});

/** WLD-262 oracle: buyVar, sellVar per key in config order, then the special-buy index then the high-sell index. */
function visitOracle(seq: number, tick: number, rng: RngState): { visit: CaravanVisit; rng: RngState } {
  let r = rng;
  const vars: { buy: number; sell: number }[] = [];
  const w = cfg.priceVariation;
  for (let i = 0; i < KEYS.length; i++) {
    const b = nextFloat(r);
    const s = nextFloat(b.rng);
    r = s.rng;
    vars.push({ buy: 1 - w + b.value * 2 * w, sell: 1 - w + s.value * 2 * w });
  }
  const special = nextInt(r, 0, KEYS.length - 1);
  const high = nextInt(special.rng, 0, KEYS.length - 1);
  r = high.rng;
  const buyPrice: Partial<Record<ItemKindId, number>> = {};
  const sellPrice: Partial<Record<ItemKindId, number>> = {};
  KEYS.forEach((k, i) => {
    const base = cfg.basePrice[k]!;
    buyPrice[k] = Math.ceil(base * (i === special.value ? cfg.specialBuyRatio : vars[i]!.buy));
    sellPrice[k] = Math.max(1, Math.floor(base * cfg.sellRatio * (i === high.value ? cfg.highSellRatio : vars[i]!.sell)));
  });
  return {
    visit: { seq, arrivedTick: tick, departTick: tick + cfg.dockHours * HOUR, stock: { ...cfg.stock }, buyPrice, sellPrice },
    rng: r,
  };
}

describe('WLD-262 rollCaravanVisit', () => {
  it('prices follow the draw order and the brake: every buy price > every same-item sell price', () => {
    for (let i = 0; i < 40; i++) {
      const rng = createRng(500 + i * 31);
      const got = rollCaravanVisit(3, 9000, HOUR, rng, cfg);
      expect(got).toEqual(visitOracle(3, 9000, rng));
      for (const k of KEYS) expect(got.visit.buyPrice[k]!).toBeGreaterThan(got.visit.sellPrice[k]!);
    }
  });
  it('never mutates the config stock (a copy)', () => {
    const got = rollCaravanVisit(1, 0, HOUR, createRng(1), cfg);
    expect(got.visit.stock).not.toBe(cfg.stock);
  });
});

describe('WLD-263 nextCaravanVisitTick', () => {
  it('one draw: min(maxDays, minDays + f × (2 × mtb − 2 × min)) game days later, at least 3.5 days', () => {
    for (let i = 0; i < 30; i++) {
      const rng = createRng(77 + i);
      const f = nextFloat(rng);
      const days = Math.min(cfg.maxDays, cfg.minDays + f.value * (2 * cfg.mtbDays - 2 * cfg.minDays));
      const got = nextCaravanVisitTick(1000, DAY, rng, cfg);
      expect(got).toEqual({ tick: 1000 + Math.floor(days * DAY), rng: f.rng });
      expect(got.tick - 1000).toBeGreaterThanOrEqual(Math.floor(cfg.minDays * DAY));
      expect(got.tick - 1000).toBeLessThanOrEqual(Math.floor(cfg.maxDays * DAY));
    }
  });
});

describe('WLD-264 evaluateTrade', () => {
  const visit: CaravanVisit = {
    seq: 1,
    arrivedTick: 0,
    departTick: 4500,
    stock: { textile: 10, steel: 5 },
    buyPrice: { textile: 3, steel: 5, wood: 2 },
    sellPrice: { textile: 1, steel: 2, wood: 1 },
  };
  const storage = { wood: 20, steel: 3, textile: 0 };
  const base = { visit, storage, credits: 30 };

  it('totals: cost, income, credits after and stock after', () => {
    const r = evaluateTrade({ ...base, buy: { textile: 4, steel: 1 }, sell: { wood: 10, steel: 2 } });
    expect(r).toEqual({ ok: true, cost: 4 * 3 + 5, income: 10 * 1 + 2 * 2, creditsAfter: 30 - 17 + 14, stockAfter: { textile: 6, steel: 4 } });
  });
  it('reject order: invalidTrade → outOfStock → notEnoughItems → notEnoughCredits', () => {
    expect(evaluateTrade({ ...base, buy: {}, sell: {} })).toEqual({ ok: false, reason: 'invalidTrade' });
    expect(evaluateTrade({ ...base, buy: { textile: 1.5 }, sell: {} })).toEqual({ ok: false, reason: 'invalidTrade' });
    // R7 독립 검수: a prototype key is not a priced item (no NaN credits)
    const proto = JSON.parse('{"constructor":1}') as TradeLines;
    expect(evaluateTrade({ ...base, buy: proto, sell: {} })).toEqual({ ok: false, reason: 'invalidTrade' });
    expect(evaluateTrade({ ...base, buy: { textile: -1 }, sell: {} })).toEqual({ ok: false, reason: 'invalidTrade' });
    expect(evaluateTrade({ ...base, buy: { parts: 1 }, sell: {} })).toEqual({ ok: false, reason: 'invalidTrade' });
    expect(evaluateTrade({ ...base, buy: {}, sell: { parts: 1 } })).toEqual({ ok: false, reason: 'invalidTrade' });
    expect(evaluateTrade({ ...base, buy: { textile: 11 }, sell: { parts: 1 } })).toEqual({ ok: false, reason: 'invalidTrade' });
    expect(evaluateTrade({ ...base, buy: { textile: 11 }, sell: { steel: 9 } })).toEqual({ ok: false, reason: 'outOfStock' });
    expect(evaluateTrade({ ...base, buy: { textile: 1 }, sell: { steel: 9 } })).toEqual({ ok: false, reason: 'notEnoughItems' });
    expect(evaluateTrade({ ...base, buy: { textile: 10, steel: 5 }, sell: {} })).toEqual({ ok: false, reason: 'notEnoughCredits' });
  });
  it('a zero count line is allowed beside a real line (ignored), sells alone are fine', () => {
    expect(evaluateTrade({ ...base, buy: { textile: 0 }, sell: { wood: 1 } })).toMatchObject({ ok: true, cost: 0, income: 1 });
  });
});

describe('WLD-265 evaluatePodOrder', () => {
  it('podUnavailable → invalidTrade → notEnoughCredits; cost = Σ ceil(base × markup) × n + fee', () => {
    const buy = { textile: 2, parts: 1 };
    const cost = 2 * Math.ceil(cfg.basePrice.textile! * cfg.pod.markup) + Math.ceil(cfg.basePrice.parts! * cfg.pod.markup) + cfg.pod.fee;
    expect(evaluatePodOrder({ available: false, buy, credits: 999 }, cfg.basePrice, cfg)).toEqual({ ok: false, reason: 'podUnavailable' });
    expect(evaluatePodOrder({ available: true, buy: { wood: 1 }, credits: 999 }, cfg.basePrice, cfg)).toEqual({ ok: false, reason: 'invalidTrade' });
    expect(evaluatePodOrder({ available: true, buy: {}, credits: 999 }, cfg.basePrice, cfg)).toEqual({ ok: false, reason: 'invalidTrade' });
    expect(evaluatePodOrder({ available: true, buy, credits: cost - 1 }, cfg.basePrice, cfg)).toEqual({ ok: false, reason: 'notEnoughCredits' });
    expect(evaluatePodOrder({ available: true, buy, credits: cost }, cfg.basePrice, cfg)).toEqual({ ok: true, cost, creditsAfter: 0 });
  });
});
