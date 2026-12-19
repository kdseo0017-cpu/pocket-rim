/**
 * 개편 R7 act-1 world contracts — relay (WLD-240~245), recruitment (WLD-250~256), caravan / emergency pod
 * (WLD-260~266) and the out-only supply crate (WLD-270~273). SSOT: docs/spec/world.md §12.
 *
 * Every state block is flat JSON (ARCH-13, Save v1 — WLD-280). Numbers live in src/data/recruitmentConfig.ts and
 * src/data/caravanConfig.ts (ARCH-03); the relay timeline lives in storytellerConfig.relay (STY-76).
 */

import type { ItemKindId } from '../../items/types';
import type { TileIndex } from '../../map/types';
import type { RngState } from '../../rng/types';

// ---------------------------------------------------------------------------
// Relay (WLD-240~245)
// ---------------------------------------------------------------------------

/** WLD-240 the act-1 relay state (saved). */
export interface RelayState {
  /** Tick of the first [가동] (latch); null before. */
  readonly activatedTick: number | null;
  /** WLD-243 powered ticks so far, capped at storyteller.relay.progressHours × ticksPerGameHour. */
  readonly progressTicks: number;
  /** WLD-244 act-1 completion tick; null before. */
  readonly completedTick: number | null;
}

// ---------------------------------------------------------------------------
// Recruitment (WLD-250~256)
// ---------------------------------------------------------------------------

/** WLD-250 recruitment state (saved). */
export interface RecruitmentState {
  /** WLD-251 the fixed early joiner has joined. */
  readonly fixedJoined: boolean;
  /** WLD-252 next track-C join tick; null before the fixed joiner and after the cap latch. */
  readonly nextJoinTick: number | null;
  /** WLD-255 the cap latch (never reopens). */
  readonly closed: boolean;
}

export type JoinKind = 'fixed' | 'wanderer' | 'survivor';
export const JOIN_KINDS: readonly JoinKind[] = ['fixed', 'wanderer', 'survivor'];

/** src/data/recruitmentConfig.ts. */
export interface RecruitmentConfig {
  readonly fixedJoiner: {
    /** [T 3] calendar day of the fixed joiner. */
    readonly day: number;
    /** [T 9] hour of that day (the first storyteller bucket at or after it). */
    readonly hour: number;
    /** [F 4] crafting level floor (SSOT Q11-1 "제작★ Lv4+"). */
    readonly minCraftingLevel: number;
  };
  /** [F 3] start colonists (the mtb scale reference). */
  readonly startColonists: number;
  /** [T 4] track-C mean days at startColonists; mtb(n) = baseMtbDays × n / startColonists. */
  readonly baseMtbDays: number;
  /** [T 2] track-C minimum days between joins. */
  readonly minDays: number;
  /** [T 0.35] chance a track-C join is a downed survivor. */
  readonly survivorChance: number;
  /** [T −10] survivor HP on arrival (≤ 0 → incapacitated, bleed 0). */
  readonly survivorHp: number;
  /** [F 8] colony size cap (latch). */
  readonly cap: number;
}

// ---------------------------------------------------------------------------
// Caravan / emergency pod (WLD-260~266)
// ---------------------------------------------------------------------------

/** WLD-262 one docked caravan (prices fixed for the visit). */
export interface CaravanVisit {
  readonly seq: number;
  readonly arrivedTick: number;
  readonly departTick: number;
  readonly stock: Readonly<Partial<Record<ItemKindId, number>>>;
  /** Credits per unit the player pays. */
  readonly buyPrice: Readonly<Partial<Record<ItemKindId, number>>>;
  /** Credits per unit the player receives. */
  readonly sellPrice: Readonly<Partial<Record<ItemKindId, number>>>;
}

/** WLD-260 caravan state (saved). */
export interface CaravanState {
  readonly nextVisitTick: number | null;
  readonly visit: CaravanVisit | null;
  readonly visitsCompleted: number;
}

/** src/data/caravanConfig.ts. */
export interface CaravanConfig {
  /** [T 60] credits of a new colony. */
  readonly startCredits: number;
  /** [F 6~7] first visit window (calendar days, arrival before toDay ends). */
  readonly firstVisit: { readonly fromDay: number; readonly toDay: number };
  /** [F 12] docked game hours. */
  readonly dockHours: number;
  /** [T 5.5] mean days between visits. */
  readonly mtbDays: number;
  /** [F 3.5] minimum days between visits. */
  readonly minDays: number;
  /** [F 8] ceiling days between visits. */
  readonly maxDays: number;
  /** Base credit value per unit (the price table — config order = draw order). Items missing here are not traded. */
  readonly basePrice: Readonly<Partial<Record<ItemKindId, number>>>;
  /** Units stocked each visit (textile always — SSOT Q11-1 "직물 100% 고정 취급"). */
  readonly stock: Readonly<Partial<Record<ItemKindId, number>>>;
  /** [F 0.55] sell price = base × sellRatio × variation. */
  readonly sellRatio: number;
  /** [F 0.15] variation half-width (uniform [1 − w, 1 + w)). */
  readonly priceVariation: number;
  /** [F 0.75] the special-buy item's buy ratio (replaces its variation). */
  readonly specialBuyRatio: number;
  /** [F 1.3] the high-sell item's sell multiplier (replaces its variation). */
  readonly highSellRatio: number;
  readonly pod: {
    /** Items the emergency pod sells (unlimited stock). */
    readonly items: readonly ItemKindId[];
    /** [T 1.45] price = ceil(base × markup). */
    readonly markup: number;
    /** [T 25] one-off delivery fee. */
    readonly fee: number;
  };
}

/** WLD-264 / 265 item → integer count. */
export type TradeLines = Readonly<Partial<Record<ItemKindId, number>>>;

export type TradeRejectReason =
  | 'noCaravan'
  | 'podUnavailable'
  | 'invalidTrade'
  | 'outOfStock'
  | 'notEnoughItems'
  | 'notEnoughCredits';

/** Pure trade evaluation (./caravan.ts) — no world, the caller applies it. */
export interface TradeEvaluationInput {
  readonly visit: CaravanVisit;
  readonly buy: TradeLines;
  readonly sell: TradeLines;
  /** Hatch storage counts (sell only from the hatch — WLD-264 해석 ⑤). */
  readonly storage: Readonly<Partial<Record<ItemKindId, number>>>;
  readonly credits: number;
}

export type TradeEvaluation =
  | {
      readonly ok: true;
      /** Σ buy price × count. */
      readonly cost: number;
      /** Σ sell price × count. */
      readonly income: number;
      /** credits + income − cost. */
      readonly creditsAfter: number;
      /** visit.stock − buy. */
      readonly stockAfter: Readonly<Partial<Record<ItemKindId, number>>>;
    }
  | { readonly ok: false; readonly reason: TradeRejectReason };

export interface PodEvaluationInput {
  readonly available: boolean;
  readonly buy: TradeLines;
  readonly credits: number;
}

export type PodEvaluation =
  | { readonly ok: true; readonly cost: number; readonly creditsAfter: number }
  | { readonly ok: false; readonly reason: TradeRejectReason };

/** Act-1 pure helpers implemented in ./caravan.ts and ./recruitment.ts (re-exported from ./index.ts). */
export interface Act1PureApi {
  /**
   * WLD-262 roll one visit: for each basePrice key in object order buyVar then sellVar (nextFloat each), then the
   * special-buy index then the high-sell index (nextInt over the basePrice keys). buy = ceil(base × (special ?
   * specialBuyRatio : buyVar)), sell = max(1, floor(base × sellRatio × (highSell ? highSellRatio : sellVar))).
   * stock = config.stock (copy). departTick = tick + dockHours × ticksPerGameHour.
   */
  rollCaravanVisit(
    seq: number,
    tick: number,
    ticksPerGameHour: number,
    rng: RngState,
    config: CaravanConfig,
  ): { readonly visit: CaravanVisit; readonly rng: RngState };
  /** WLD-263 one nextFloat: tick + floor(min(maxDays, minDays + f × (2 × mtbDays − 2 × minDays)) × ticksPerGameDay). */
  nextCaravanVisitTick(
    tick: number,
    ticksPerGameDay: number,
    rng: RngState,
    config: CaravanConfig,
  ): { readonly tick: number; readonly rng: RngState };
  /**
   * WLD-264 reject order noCaravan (never here — the caller checks the visit) → invalidTrade (a count not a positive
   * integer, an item missing from the visit price table for its side, both sides empty) → outOfStock → notEnoughItems →
   * notEnoughCredits.
   */
  evaluateTrade(input: TradeEvaluationInput): TradeEvaluation;
  /** WLD-265 podUnavailable → invalidTrade (not in pod.items / bad count / empty) → notEnoughCredits. */
  evaluatePodOrder(input: PodEvaluationInput, basePrice: Readonly<Partial<Record<ItemKindId, number>>>, config: CaravanConfig): PodEvaluation;
  /** WLD-252 mtb(n) = baseMtbDays × n / startColonists; days = minDays + f × (2 × mtb − 2 × minDays) (no floor). */
  trackCJoinDays(colonists: number, f: number, config: RecruitmentConfig): number;
}

/** WLD-270 one derived supply crate (`listSupplyCrates`). */
export interface SupplyCrateView {
  readonly tile: TileIndex;
  /** Total count per item kind on the tile's inCrate stacks. */
  readonly items: Readonly<Partial<Record<ItemKindId, number>>>;
}
