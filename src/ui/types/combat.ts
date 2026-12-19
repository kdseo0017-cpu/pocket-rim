import type { RaidDirection } from '../../sim/storyteller/types';
import type { AmmoKindId, BaseSupportKind, SpellKind, SupportKind } from '../../sim/combat/types';
import type { ResourceId } from '../../sim/map/types';
import type { ColonistId, SimCommand, Vec2 } from '../../sim/world/types';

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
   * 개편 R7 STY-74 (R7 독립 검수 B2): a sign (no radar) = null (fixed full ring) until the detector alert, then the
   * share of the detector window left.
   */
  readonly warningLeft: number | null;
  /** warning: planned wave size (null without a radar scan — 개편 R7 STY-74); combat: raiders on the map. */
  readonly enemies: number | null;
  /** combat: whether a commander (CMB-33) is still on the map; null when the wave has none / during the warning. */
  readonly commanderAlive: boolean | null;
  /** Tap = camera jump: the hatch during the warning, the raider centroid in combat (hatch when none). */
  readonly at: Vec2;
  /**
   * 개편 R7 STY-74 / WLD-249 warning intel: 'sign' = no radar (direction only — no wave size, no countdown until the
   * 30~60 s detector warning), 'scan' = a radar operates (countdown + wave size + direction, jump = main attack tile);
   * null in combat.
   */
  readonly intel: 'sign' | 'scan' | null;
  /** 개편 R7 STY-73 the raid directions (warning only; [] in combat). */
  readonly directions: readonly RaidDirection[];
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

// 개편 R5 ORD-70 / WLD-213: `MusterMode` ('standard' | 'emergency'), `MUSTER_MODES` and `MusterOptionModel` are deleted
// — the sheet has one [전투 소집] with two checkboxes (MusterChoice).
/** UX-08 wave summary on top of the sheet during a warning / combat. */
export interface MusterWaveModel {
  /** 개편 R7: 'warning' / 'combat' (the countdown may be hidden in a sign-only warning). */
  readonly phase: 'warning' | 'combat';
  /** null = unknown (a sign-only warning without a radar scan — STY-74). */
  readonly enemies: number | null;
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
  /** 개편 R5 WLD-200: false = no completed locker — [전투 소집] disabled with the musterNoLocker hint. */
  readonly canMuster: boolean;
  /** 개편 R5 ORD-72 getCombatPowerSwitchUi. */
  readonly powerSwitch: 'hidden' | 'locked' | 'optional';
  /**
   * 개편 R5 WLD-209 whole real seconds at 1× (ceil) of estimateMusterTicks(world, config, powerSwitch === 'locked') for
   * the unchecked / locked case and of estimateMusterTicks(world, config, true) for the checked case; null = none.
   */
  readonly seconds: { readonly powerOff: number | null; readonly powerOn: number | null };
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
      /** 개편 R5: MusterSheetModel.seconds.powerOff (the default checkbox state); null = no estimate. */
      readonly seconds: number | null;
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

/** Base-support / spell aim mode: the pulse or act-1 spell picked, waiting for one map tap. */
export interface SupportAimState {
  readonly kind: SupportKind;
  /** Preview centre (continuous tiles) until the tap: the raider centroid, else the hatch. */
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

// ---------------------------------------------------------------------------
// Combat screen HUD v4 (UX-12 v4 / UX-03 / UX-16, director 2026-12-13 — message T). View models only — implemented in
// src/ui/combatScreen.ts. Read-only snapshots of the world + session UI state; every command still goes through
// runtime.dispatch with the commands that already exist (no new sim rule, no new command).
// ---------------------------------------------------------------------------

/**
 * Which HUD the field shows: the domestic HUD (UX-01~11) or the combat screen (UX-12 v4). The combat screen opens on a
 * muster from the [전투 준비 시트] and closes on [소집해제], on the raid end (result card) and whenever the formation is
 * no longer mustered.
 */
export type CombatScreen = 'domestic' | 'combat';
export const COMBAT_SCREENS: readonly CombatScreen[] = ['domestic', 'combat'];

/** One step of the screen switch (session state, from UI actions and the runtime's SimEvents). */
export interface CombatScreenInput {
  /** world.battleFormation.active after the step. */
  readonly mustered: boolean;
  /** The player just mustered from the [전투 준비 시트] this step. */
  readonly musterIssued: boolean;
  /** A raidStarted event arrived this step. */
  readonly raidStarted: boolean;
  /** The raid closed this step (raidEnded / ally wipe — the result card). */
  readonly raidClosed: boolean;
}

/**
 * Top-centre timer of the combat screen:
 * - 'arrival': the raid has not arrived yet (warning) — countdown to the arrival tick;
 * - 'assault': raiders staging at the map edge — countdown to their assault (display only until the siege PR S);
 * - 'engaged': elapsed time since the first shot of the raid (1×, m:ss).
 */
export type CombatTimerMode = 'arrival' | 'assault' | 'engaged';
export const COMBAT_TIMER_MODES: readonly CombatTimerMode[] = ['arrival', 'assault', 'engaged'];

export interface CombatTimerModel {
  readonly mode: CombatTimerMode;
  /** Whole real seconds at 1× (>= 0): left for 'arrival' / 'assault', elapsed for 'engaged'. */
  readonly seconds: number;
}

/** Wave morale bar (CMB-32): what is left of the wave's morale and the retreat line on the same 0..1 scale. */
export interface EnemyMoraleModel {
  /** 1 − moraleLoss, clamped to [0, 1] (full = 1 while the raid has not started). */
  readonly remaining: number;
  /** 1 − config.combat.morale.retreatMoraleLoss: the wave retreats once `remaining` reaches this line. */
  readonly retreatLine: number;
}

/** Battery bar of the top band (PWR-35): cyan fill = stored / capacity, the reserve tick, "available / capacity". */
export interface CombatBatteryModel {
  readonly stored: number;
  readonly capacity: number;
  /** Σ capacity × supportReserveRatio (the 20% line). */
  readonly reserve: number;
  /** getSupportAvailableEnergy (what [기지 지원] may spend). */
  readonly available: number;
}

/** Read-only top band: enemies left / total + commander + morale (left), timer (centre), battery (right). */
export interface CombatTopModel {
  /** null = no raid planned / warned / running (a peace muster): the enemy block is hidden. */
  readonly enemies: {
    readonly left: number;
    readonly total: number;
    /** A commander (CMB-33) is still on the map (warning: one is in the planned kinds). */
    readonly commanderAlive: boolean;
  } | null;
  /** null with `enemies`. */
  readonly morale: EnemyMoraleModel | null;
  /** null = nothing to count (peace muster). */
  readonly timer: CombatTimerModel | null;
  readonly battery: CombatBatteryModel;
}

/** 3-colour HP bar band. */
export type HpBand = 'green' | 'yellow' | 'red';
export const HP_BANDS: readonly HpBand[] = ['green', 'yellow', 'red'];

/** One colonist card of the combat dock (fixed colonistIds order — a card never moves). */
export interface ColonistCardModel {
  readonly id: ColonistId;
  /** Index in world.colonistIds (portrait individual = atlas roster.colonists[index mod length]). */
  readonly index: number;
  readonly life: 'active' | 'incapacitated';
  /** CMB-31 remaining eHP / combat.morale.colonistBaseEhp, clamped to [0, 1] (개편 R1 HLT-40 hp / maxHp). */
  readonly hpRatio: number;
  readonly hpBand: HpBand;
  /** HLT bleed rate > 0 (the red bleed warning). */
  readonly bleeding: boolean;
  /** Active and (hpRatio < crisisHpBelow or bleeding — director "체력이 낮거나 출혈"): the big cyan cover overlay. */
  readonly crisis: boolean;
  /** [엄폐] ON on a rampart tile (combat.coveredById, R6). */
  readonly covered: boolean;
  /** CMB-93~95 self-tend (지혈) action in progress. */
  readonly tending: boolean;
  /** Mustered screen, alive and able, but without a formation spot (no deployment entry): "대기". */
  readonly waiting: boolean;
  /** WLD-134 personal smoke charges carried (the left slot; 0 = empty slot). */
  readonly smokeCharges: number;
  /** The wrench (work order) can be used: alive and able. */
  readonly canWork: boolean;
}

/** Tap / double-tap split of a colonist card (session state; pure steps in combatScreen.ts). */
export interface PendingCardTap {
  readonly id: ColonistId;
  /** Event time (ms) of the first tap. */
  readonly at: number;
}

export type CardTapFire = { readonly kind: 'single' | 'double'; readonly id: ColonistId };

export interface CardTapStep {
  /** The gesture decided by this step (a double tap now, or a single tap whose window passed). */
  readonly fire: CardTapFire | null;
  readonly pending: PendingCardTap | null;
}

/** Combat-screen spell cards (1st act base support, director 2026-12-13): fixed order. */
export type SpellCardId = 'emPulse' | 'barrierPulse' | 'emergencyReinforce';
export const SPELL_CARD_IDS: readonly SpellCardId[] = ['emPulse', 'barrierPulse', 'emergencyReinforce'];

/**
 * Card state: ready / 🔋 short (20% reserve included) / cooling down / locked (no rule yet) / no powered rampart or
 * gate (개편 R6 Q8-1 — review B-7-1: CMB-83 rejects every spell with noPoweredFortification).
 */
export type SpellCardState = 'ready' | 'insufficientEnergy' | 'coolingDown' | 'locked' | 'noFortPower';
export const SPELL_CARD_STATES: readonly SpellCardState[] = ['ready', 'insufficientEnergy', 'coolingDown', 'locked', 'noFortPower'];

export interface SpellCardModel {
  readonly id: SpellCardId;
  /** The act-1 spell the card fires (개편 R6: empPulse / rampartPulse / emergencyReinforce). */
  readonly pulse: SpellKind | null;
  readonly state: SpellCardState;
  /** 🔋 cost read from config (null when locked). */
  readonly cost: number | null;
  /** Share of the cooldown still left, 0..1 (the shrinking overlay); 0 unless cooling down. */
  readonly cooldownLeft: number;
  /** Whole real seconds at 1× until ready (0 unless cooling down). */
  readonly cooldownSeconds: number;
  /** Temporary wiring (barrierPulse fires the strong pulse until PR S): the small "임시" tag. */
  readonly provisional: boolean;
}

/** One ammo button of the dock (CMB-25 shared ammo, AMMO_KIND_IDS order). */
export interface AmmoButtonModel {
  readonly kind: AmmoKindId;
  readonly selected: boolean;
  /** CMB-27 stock of a stocked kind (the EMP badge); null = unlimited (no badge). */
  readonly stock: number | null;
  /** Unlimited, or at least 1 round (0 = greyed, cannot be picked). */
  readonly enabled: boolean;
}

/** What a map tap means while a colonist card's wrench (work order) is picking a target. */
export type WorkOrderKind = 'rescue' | 'treat' | 'move';
export const WORK_ORDER_KINDS: readonly WorkOrderKind[] = ['rescue', 'treat', 'move'];

export interface WorkOrderTarget {
  /** null = nothing to do on that tile (the actor itself, a dead colonist, outside the map). */
  readonly kind: WorkOrderKind | null;
  /** The colonist on the tile for rescue / treat. */
  readonly targetId: ColonistId | null;
  /**
   * The existing command that carries the order out, or null when no command exists yet (rescue / treat are automatic
   * doctor jobs today — WLD-137 — so the UI only names them; the siege PR S wires them).
   */
  readonly command: SimCommand | null;
}

/** 개편 R5 WLD-213 the two checkboxes of the single [전투 소집] (musterCommand). */
export interface MusterChoice {
  /** ☑ 전투 전력 전환 (forced true by the world when locked). */
  readonly combatPowerSwitch: boolean;
  /** ☑ 비전투원 대피 (default true, ORD-49). */
  readonly evacuateNonCombatants: boolean;
}
