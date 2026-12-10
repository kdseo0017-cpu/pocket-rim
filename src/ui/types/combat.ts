import type { AmmoKindId, BaseSupportKind } from '../../sim/combat/types';
import type { ResourceId } from '../../sim/map/types';
import type { ColonistId, Vec2 } from '../../sim/world/types';

// ---------------------------------------------------------------------------
// PR-W3-3A minimal combat HUD (UX-04 / UX-08 / UX-12 / UX-14, P1b-01~03 subset). View models only — implemented in
// src/ui/combatHud.ts. Read-only snapshots of the world; every command goes through runtime.dispatch (ARCH-04).
// Field HUD parts carry icons + numbers only (ARCH-15), the hero label is the one text exception (UX-08), the result
// banner and the base-support popup are overlays with catalog text (ARCH-17).
// ---------------------------------------------------------------------------

/**
 * UX-14 combat state of the field HUD:
 * - 'combat': a raid is active (world.combat.raid !== null) or raiders are on the map;
 * - 'warning': a planned raid whose STY-21 warning was issued (a `raidWarning` event of that raid id in eventLog);
 * - 'peace': otherwise.
 */
export type CombatPhase = 'peace' | 'warning' | 'combat';
export const COMBAT_PHASES: readonly CombatPhase[] = ['peace', 'warning', 'combat'];

/** UX-04 raid banner (top of the top-right stack): warning countdown or the live engagement count. */
export interface RaidBannerModel {
  readonly phase: 'warning' | 'combat';
  readonly raidId: number;
  /** warning: whole real seconds at 1× until the arrival tick (ceil, >= 0); combat: null. */
  readonly secondsLeft: number | null;
  /**
   * warning: share of the warning lead still left (UX-04 "남은 시간 링"), 0..1 — the lead runs from the first issued
   * warning of the raid (earliest raidWarning in eventLog, else the detector tick) to the arrival tick; combat: null.
   */
  readonly warningLeft: number | null;
  /** warning: planned wave size; combat: raiders on the map. */
  readonly enemies: number;
  /** combat: whether a commander (CMB-33) is still on the map; null when the wave has none / during the warning. */
  readonly commanderAlive: boolean | null;
  /** Tap = camera jump: the canyon mouth during the warning, the raider centroid in combat (mouth when none). */
  readonly at: Vec2;
}

/** UX-08 hero one-touch label (`전투준비` / `소집해제`, OQ-118). */
export type HeroAction = 'muster' | 'dismiss';
export const HERO_ACTIONS: readonly HeroAction[] = ['muster', 'dismiss'];

/** Bottom-right combat group (UX-08 / UX-12). */
export interface CombatControlsModel {
  /** null = hidden (peace with no formation preset and nobody drafted — the pre-combat HUD stays unchanged). */
  readonly hero: HeroAction | null;
  /** Warning / combat while not mustered: red blink emphasis (UX-08 / UX-14 alert priority). */
  readonly heroUrgent: boolean;
  /** `[기지 지원]` button shown (warning / combat). */
  readonly support: boolean;
  /** At least one pulse can fire now (the button lights up). */
  readonly supportReady: boolean;
}

/** Why a pulse cannot fire now (CMB-51 cooldown / PWR-35 energy above the reserve). */
export type SupportBlockReason = 'coolingDown' | 'insufficientEnergy';
export const SUPPORT_BLOCK_REASONS: readonly SupportBlockReason[] = ['coolingDown', 'insufficientEnergy'];

export interface SupportPulseOption {
  readonly kind: BaseSupportKind;
  /** 🔋 spent (config.combat.support.pulses[kind].cost). */
  readonly cost: number;
  /** Tiles (config.combat.support.pulses[kind].radius). */
  readonly radius: number;
  readonly available: boolean;
  /** First blocking reason (cooldown before energy, as activateDischargePulse checks), null when available. */
  readonly reason: SupportBlockReason | null;
  /** Whole real seconds at 1× until the cooldown ends (ceil, >= 0; 0 when ready). */
  readonly cooldownSeconds: number;
}

/** `[기지 지원]` popup (auto-pause while open). Battery numbers are summed over the working batteries (PWR-35). */
export interface SupportPopupModel {
  readonly stored: number;
  readonly capacity: number;
  /** Σ capacity × supportReserveRatio: the reserve line of the bar. */
  readonly reserve: number;
  /** getSupportAvailableEnergy (stored above the reserve). */
  readonly available: number;
  readonly pulses: readonly SupportPulseOption[];
  /** CMB-25 shared colonist ammo kind and its options (AMMO_KIND_IDS order, PR-W3-3B with the CMB-27 stock). */
  readonly ammo: AmmoKindId;
  readonly ammoOptions: readonly AmmoOptionModel[];
}

/** PR-W3-3B one shared-ammo choice (support popup and the muster sheet). */
export interface AmmoOptionModel {
  readonly kind: AmmoKindId;
  /** Rounds in the shared stock (readAmmoStock) for a stocked kind (CMB-27); null = unlimited. */
  readonly stock: number | null;
  /** Selectable: unlimited, or at least 1 round in stock (setAmmoKind rejects `ammoOutOfStock` otherwise). */
  readonly enabled: boolean;
}

/** UX-08 / PR-W3-3B [전투 준비 시트] deploy choices: change at the combat locker first (ORD-36) or skip it (ORD-37). */
export type MusterMode = 'standard' | 'emergency';
export const MUSTER_MODES: readonly MusterMode[] = ['standard', 'emergency'];

export interface MusterOptionModel {
  readonly mode: MusterMode;
  /**
   * Whole real seconds at 1× until the slowest deployed colonist stands on its slot (estimateMusterTicks, ceil);
   * null = no estimate (nobody would deploy / reach a slot).
   */
  readonly seconds: number | null;
}

/** UX-08 wave summary on top of the sheet during a warning / combat. */
export interface MusterWaveModel {
  readonly enemies: number;
  /** The wave has a commander (warning: in the planned kinds; combat: still on the map). */
  readonly commander: boolean;
  /** Warning: seconds to the arrival; combat: null. */
  readonly secondsLeft: number | null;
}

/**
 * UX-08 / PR-W3-3B [전투 준비 시트] (opened by the [전투준비] hero; the app pauses while it is open): the wave summary,
 * the two deploy choices with their estimates, and the shared ammo choice with the stock.
 */
export interface MusterSheetModel {
  /** null in peace. */
  readonly wave: MusterWaveModel | null;
  readonly options: readonly MusterOptionModel[];
  readonly ammo: AmmoKindId;
  readonly ammoOptions: readonly AmmoOptionModel[];
}

/** PR-W3-3B layer-2 numbers of the popup / sheet choices (cheap; the muster estimate is computed on demand). */
export interface CombatTipsModel {
  readonly pulses: Readonly<Record<BaseSupportKind, CombatTipDetail>>;
  readonly ammo: Readonly<Record<AmmoKindId, CombatTipDetail>>;
}

/**
 * PR-W3-3B two-layer tooltip detail numbers (layer 2 `[자세히]`; layer 1 = the catalog tip line). All from config:
 * - muster: gear swap seconds (combatWorld.gearSwapTicks), standard / emergency estimates (null = none)
 * - pulse: 🔋 cost, radius tiles, cooldown seconds, disruption seconds and accuracy penalty % (CMB-51 / 52)
 * - ammo: damage ×, penetration bonus %, on-hit disruption seconds (0 = none), stock (null = unlimited)
 */
export type CombatTipDetail =
  | {
      readonly kind: 'muster';
      readonly swapSeconds: number;
      readonly standardSeconds: number | null;
      readonly emergencySeconds: number | null;
    }
  | {
      readonly kind: 'pulse';
      readonly cost: number;
      readonly radius: number;
      readonly cooldownSeconds: number;
      readonly disruptSeconds: number;
      readonly accuracyPenaltyPct: number;
    }
  | {
      readonly kind: 'ammo';
      readonly damageMultiplier: number;
      readonly penetrationPct: number;
      readonly disruptSeconds: number;
      readonly accuracyPenaltyPct: number;
      readonly stock: number | null;
    };

/** Base-support aim mode: the pulse picked in the popup, waiting for one map tap. */
export interface SupportAimState {
  readonly kind: BaseSupportKind;
  /** Preview centre (continuous tiles) until the tap: the raider centroid, else the canyon mouth, else the hatch. */
  readonly preview: Vec2;
}

/** Running tally of the current raid (session UI state from SimEvents; never saved). */
export interface RaidTally {
  readonly raidId: number;
  /** enemyKilled events of this raid. */
  readonly killed: number;
  /** Colonists hit at least once (shotResolved hit on a colonist), first-hit order. */
  readonly injuredIds: readonly ColonistId[];
  /** Σ baseSupportUsed.spent since the raid started. */
  readonly energySpent: number;
  /** PR-W3-3B Σ WLD-131 loot (combatWorld.loot[kind]) of this raid's enemyKilled events — what dropLoot left. */
  readonly loot: Readonly<Partial<Record<ResourceId, number>>>;
}

/** The raid outcome (RaidOutcome) or an ally wipe (every colonist incapacitated / dead while the raid runs). */
export type RaidResultKind = 'repelled' | 'retreated' | 'moppedUp' | 'wiped';
export const RAID_RESULT_KINDS: readonly RaidResultKind[] = ['repelled', 'retreated', 'moppedUp', 'wiped'];

/** PR-W3-3B UX-14 result card ([확인] closes): outcome, kills, allies hit, 🔋 spent, loot summary. */
export interface RaidResultModel {
  readonly raidId: number;
  readonly kind: RaidResultKind;
  readonly killed: number;
  readonly injured: number;
  readonly energySpent: number;
  /** Loot of the tally, resource kinds in RESOURCE order with an amount > 0. */
  readonly loot: readonly { readonly resource: ResourceId; readonly amount: number }[];
}

/** reduceRaidTally output: the next tally (null between raids) and a result banner when a raid closed. */
export interface RaidTallyStep {
  readonly tally: RaidTally | null;
  readonly result: RaidResultModel | null;
}

/** Colonist sheet draft toggle (ORD-38 individual draft). */
export interface DraftToggleModel {
  readonly drafted: boolean;
  /** Only living colonists can be drafted / released. */
  readonly enabled: boolean;
}
