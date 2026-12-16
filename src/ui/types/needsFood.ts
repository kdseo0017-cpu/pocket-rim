import type { ViewConfig } from '../../data/viewConfig';
import type { BillMode, RecipeId, StoveHygiene } from '../../sim/food/types';
import type { BuildingId, BuildingKindId } from '../../sim/map/types';
import type { MalnutritionStage } from '../../sim/needs/types';
import type { FoodPolicy } from '../../sim/orders/types';
import type { IllnessKind } from '../../sim/temp/types';
import type { ColonistId, SimConfig, WorldState } from '../../sim/world/types';
import type { SignalLevel } from './hud';
import type { BuildingSheetModel } from './powerTemp';

// ---------------------------------------------------------------------------
// W2-2 needs / food HUD and sheets (src/ui/needsFood.ts) — P1a-01 / 03 / 06 (overhaul R0: zone lens / sheets deleted)
// ---------------------------------------------------------------------------

/**
 * P1a-01 `[식량 n일]`. nutrition = Σ over food kinds of needs.nutrition[kind] × (storage[kind] + every ground stack of
 * that kind). dailyNeed = living (lifeById !== 'dead') colonists × 24 × (100 / needs.hunger.hoursToEmpty) ×
 * tierMultiplier.light. days = dailyNeed > 0 ? floor(nutrition / dailyNeed) : null.
 */
export interface FoodIndicatorModel {
  readonly days: number | null;
  readonly nutrition: number;
  readonly dailyNeed: number;
  /** days === null -> 'green'; days >= signals.foodDays.yellowBelowDays green, >= redBelowDays yellow, else red. */
  readonly level: SignalLevel;
}

/** P1a-04 one bill row of the stove sheet. */
export interface BillRowModel {
  readonly id: number;
  readonly recipe: RecipeId;
  readonly mode: BillMode;
  readonly target: number;
  readonly done: number;
  /** Product units in storage + on the ground (doUntilX reads it). */
  readonly stock: number;
  /** isBillActive(bill, stock). */
  readonly active: boolean;
}

/** P1a-04 electric stove sheet: power / hygiene + bills + [+지시] (recipes × modes) + delete. */
export interface StoveSheetModel {
  readonly id: BuildingId;
  readonly kind: BuildingKindId;
  /** readPowerSlots(building).powered && building.enabled && !broken. */
  readonly powered: boolean;
  readonly hygiene: StoveHygiene;
  /** food.stoves[kind].recipes. */
  readonly recipes: readonly RecipeId[];
  readonly bills: readonly BillRowModel[];
  /** bills.length < food.stoves[kind].maxBills. */
  readonly canAddBill: boolean;
}

/** P1a-04 colonist sheet needs block (hunger / rest gauges, malnutrition / well-fed, 1-tap policy). */
export interface ColonistNeedsModel {
  readonly colonistId: ColonistId;
  /** Math.round of the 0..100 gauges. */
  readonly hunger: number;
  readonly rest: number;
  readonly recreation: number;
  /** Math.round(100 × health.malnutrition). */
  readonly malnutritionPct: number;
  readonly malnutritionStage: MalnutritionStage;
  readonly exhaustionPct: number;
  readonly wellFed: boolean;
  /** ceil((wellFedUntilTick - tick) / ticksPerGameHour) while well-fed, else 0. */
  readonly wellFedHoursLeft: number;
  /** foodPolicyById[id] ?? needs.defaultPolicy. */
  readonly policy: FoodPolicy;
  /** getColonistFoodPolicy (ration override applied). */
  readonly effectivePolicy: FoodPolicy;
  /** effectivePolicy !== policy. */
  readonly overridden: boolean;
}

/**
 * P1a-06 roster badge (UX-03: only the worst one). Candidates with an urgency u in (0, 1]:
 * temp: tempBadge(health) !== null -> u = that illness severity; hunger: hunger < needs.hunger.hungryBelow ->
 * u = 1 - hunger / hungryBelow; rest: rest < view.rosterBadges.restBelow -> u = 1 - rest / restBelow.
 * The highest u wins; ties in the order temp > hunger > rest. No candidate (or dead) -> null.
 */
export type RosterBadge =
  | { readonly kind: 'temp'; readonly illness: IllnessKind }
  | { readonly kind: 'hunger' }
  | { readonly kind: 'rest' }
  | null;

/**
 * W2-1 memo (P1a-04): building sheet header status by role, first match: broken -> 'broken'; canToggle && !enabled ->
 * (isVent ? 'ventClosed' : 'off'); isVent -> 'ventOpen'; fuelGenerator -> generator.fuel <= 0 ? 'noFuel' :
 * output > 0 ? 'generating' : 'idle'; solar -> output > 0 ? 'generating' : 'idle'; battery -> 'storing';
 * consumer -> shed ? 'shed' : powered ? 'powered' : 'unpowered'; role 'none' -> null (no power header: bed, table, ...).
 */
export type BuildingHeaderStatus =
  | 'broken'
  | 'off'
  | 'ventOpen'
  | 'ventClosed'
  | 'noFuel'
  | 'generating'
  | 'idle'
  | 'storing'
  | 'shed'
  | 'powered'
  | 'unpowered'
  | null;

/** src/ui/needsFood.ts contract (phase 2 implements it; tests cast the module). */
export interface NeedsFoodUiApi {
  foodIndicator(world: WorldState, config: SimConfig, view: ViewConfig): FoodIndicatorModel;
  /** null for an unknown building or a kind without food.stoves entry. */
  stoveSheetModel(world: WorldState, buildingId: BuildingId, config: SimConfig): StoveSheetModel | null;
  /** null for an unknown colonist. */
  colonistNeedsModel(world: WorldState, colonistId: ColonistId, config: SimConfig): ColonistNeedsModel | null;
  rosterBadge(world: WorldState, colonistId: ColonistId, config: SimConfig, view: ViewConfig): RosterBadge;
  buildingHeaderStatus(model: BuildingSheetModel): BuildingHeaderStatus;
}
