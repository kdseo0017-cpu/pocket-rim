/**
 * Combat core contract (headless, PR-W3-1). SSOT: `docs/spec/combat.md` (CMB-01~71) and `docs/spec/assist.md`
 * AST-20~23 (player-side PRD lives in ./prd.ts).
 *
 * Pure functions over minimal snapshots (ARCH-02): the combat domain never sees the world. Inputs are never mutated
 * (ARCH-03), every number comes from `CombatConfig` (src/data/combatConfig.ts), the only randomness is the injected
 * `combat` stream (ARCH-05) and every event is a key-only `{ kind, payload }` draft (ARCH-12 / ARCH-17) that the world
 * lifts with causeKey 'combat' (PR-W3-2).
 *
 * Units: tiles (Euclidean distance between tile centres, CMB-01), ticks (1 real second at 1x = 10 ticks), 🔋.
 */

import type {
  HealthConfig,
  HealthContext,
  HealthDamageKind,
  HealthState,
  HealthTrait,
  InjuryArmor,
} from '../health/types';
import type {
  BlueprintKind,
  BuildConfig,
  BuildingId,
  BuildingInstance,
  BuildingKindId,
  MapConfig,
  MapState,
  MapObjectId,
  StructureKind,
} from '../map/types';
import type { FlowField, PathGrid, TileIndex } from '../pathfinding/types';
import type { PowerConfig, PowerGrid, SupportDischargeRejectReason } from '../power/types';
import type { RngState } from '../rng/types';

export type { TileIndex };

/** Colonist ids are the world's `ColonistId` (string); enemies use their own unique strings. */
export type CombatantId = string;
export type CombatFaction = 'colonist' | 'enemy';

// ---------------------------------------------------------------------------
// Grid snapshot (CMB-10~12, CMB-05 / CMB-46) — built by the world on Dirty (PR-W3-2), never saved
// ---------------------------------------------------------------------------

export interface CombatGrid {
  readonly width: number;
  readonly height: number;
  /** Truthy = a colonist can stand on / walk through the tile (MAP-30 — the colonist rule). */
  readonly passable: ArrayLike<boolean | number>;
  /** Truthy = blocks line of sight when the tile lies strictly between shooter and target (CMB-10). */
  readonly blocksSight: ArrayLike<boolean | number>;
  /** Cover ratio (0..1) this tile gives to a target standing right behind it (the "front" tile, CMB-11). */
  readonly cover: ArrayLike<number>;
  /** Cover ratio (0..1) of someone standing ON this tile — PR-S S2: the rampart top (CMB-11). */
  readonly standCover: ArrayLike<number>;
  /** Accuracy bonus (≥ 0, applied as × (1 + bonus)) of a shooter standing on this tile — rampart top +0.15 (CMB-13). */
  readonly standAccuracyBonus: ArrayLike<number>;
  /**
   * PR-R CMB-05 / CMB-46: max HP (MAP-70 maxHp from BuildConfig) of the feature an ENEMY must break to pass this tile
   * (MAP-74 enemy traversal 'breakable'); 0 = not breakable (walk through when passable, else blocked). Natural
   * objects are always 0 (CMB-03). Replaces the PR-W3-2A `breachable` mask (contact breach abolished, CMB-40~42 🗑).
   */
  readonly enemyBreakMaxHp: ArrayLike<number>;
}

/** CMB-14 / CMB-53 smoke: covers tiles with distance(center, tile) <= radius while tick < expiresAtTick. */
export interface SmokeArea {
  readonly center: TileIndex;
  /** Tiles (Euclidean). */
  readonly radius: number;
  /** First tick at which the smoke is gone (exclusive end). */
  readonly expiresAtTick: number;
}

// ---------------------------------------------------------------------------
// Registries (CMB-02 data-driven — values in src/data/combatConfig.ts)
// ---------------------------------------------------------------------------

/** CMB-22 three damage attributes. */
export type DamageKind = 'physical' | 'thermal' | 'emp';
/** CMB-21 two defence tracks: physical armour / heat shielding. */
export type DefenseTrack = 'physical' | 'heat';
/**
 * CMB-22 / OQ-318 damage kind handed to the health domain (`burn` = no bleeding, keeps bleedingTended). PR-W3-2A
 * HLT-29: owned by the health contract, re-exported here (ARCH-01).
 */
export type { HealthDamageKind } from '../health/types';
/** CMB-22 EMP target tags. Week 3 targets are all 'bio'; the others are 2nd-act hooks. */
export type EmpTargetTag = 'bio' | 'machine' | 'shield' | 'empShield' | 'siegeEngine';
/** CMB-22 EMP outcome, by tag precedence empShield > shield > machine > bio. */
export type EmpEffect = 'immune' | 'shieldDamage' | 'machineDamage' | 'disrupt';

/** CMB-24 week-3 weapons (all physical). `smg` is enemy-only; `emergencyStrike` replaces melee weapons (OQ-310). */
/** 개편 R7 CMB-101 `ramStrike` = the siege ram's contact strike (enemy-only). */
export type WeaponId = 'pistol' | 'carbine' | 'huntingRifle' | 'smg' | 'emergencyStrike' | 'ramStrike';
export const WEAPON_IDS: readonly WeaponId[] = ['pistol', 'carbine', 'huntingRifle', 'smg', 'emergencyStrike', 'ramStrike'];

/** CMB-13 three-band accuracy anchors (0..1). */
export interface AccuracyAnchors {
  /** Hit chance at distance <= CombatConfig.pointBlankMaxTiles. */
  readonly pointBlank: number;
  /** Hit chance at `nearTiles`. */
  readonly near: number;
  /** Anchor distance of `near` (tiles). Must satisfy pointBlankMaxTiles < nearTiles < rangeTiles when rangeTiles > pointBlankMaxTiles. */
  readonly nearTiles: number;
  /** Hit chance at the end of the range (`rangeTiles`). */
  readonly far: number;
}

export interface WeaponSpec {
  /** Base damage per shot. */
  readonly damage: number;
  /** Shots per firing cycle (carbine burst 3). Each shot is resolved on its own (CMB-17). */
  readonly shotsPerCycle: number;
  /** Ticks per firing cycle. */
  readonly cycleTicks: number;
  /** Max distance (tiles, inclusive). */
  readonly rangeTiles: number;
  /** Armour penetration 0..1 (added to the ammo bonus, capped by damage.penetrationCap). */
  readonly penetration: number;
  readonly damageKind: DamageKind;
  /** Ammo units per shot; 0 = no ammo (emergency strike — ammo kind ignored, CMB-20). */
  readonly ammoPerShot: number;
  readonly accuracy: AccuracyAnchors;
  /** false = fixed stats, the shooting-skill term is not applied (emergency strike, OQ-310). */
  readonly usesShootingSkill: boolean;
  /** 0..1 share of the effective cover ignored by the damage reduction (hunting rifle 0.5). */
  readonly coverIgnore: number;
  /** Damage multiplier against giant targets (hunting rifle ×2). */
  readonly giantMultiplier: number;
  /**
   * PR-R CMB-47 [T] HP removed from a structure per shot of an attack cycle (no hit roll, no armour, no cover):
   * a cycle deals shotsPerCycle × structureDamage. Initial value = `damage` (pistol 10 · carbine 9 · smg 6 ·
   * hunting rifle 32 · emergency strike 5). Siege engines (S3) get their own.
   */
  readonly structureDamage: number;
}

/** CMB-25 shared ammo kinds (superalloy is 2nd act). PR-W3-3B: the 1st-act EMP round `emp` (CMB-27). */
export type AmmoKindId = 'standard' | 'armorPiercing' | 'emp';
export const AMMO_KIND_IDS: readonly AmmoKindId[] = ['standard', 'armorPiercing', 'emp'];

export interface AmmoSpec {
  /** Added to the weapon penetration (%p, 0..1). */
  readonly penetrationBonus: number;
  /** Damage multiplier (×). */
  readonly damageMultiplier: number;
  /**
   * CMB-27 (PR-W3-3B) on-hit equipment disruption in ticks: a hit of this ammo extends the target's
   * `disruptedUntilTick` to `max(current, tick + disruptTicks)` when the target's CMB-22 outcome is 'disrupt'
   * (`resolveEmpEffect(tags)`). 0 = no on-hit effect. Ammo-less weapons (emergency strike) never apply it (CMB-20).
   */
  readonly disruptTicks: number;
  /**
   * CMB-27 (PR-W3-3B) true = colonist shots of this kind draw from the shared stock (world `combat.ammoStock`,
   * WLD-135); false = unlimited in week 3 (CMB-18 — standard / armour-piercing).
   */
  readonly stocked: boolean;
}

/** CMB-26 week-3 armour. */
export type ArmorId = 'workwear' | 'lightArmor' | 'lightHelmet';
export const ARMOR_IDS: readonly ArmorId[] = ['workwear', 'lightArmor', 'lightHelmet'];

/** CMB-26 (overhaul R1) armour slot: 'body' (workwear · light armour) or 'helmet'. Replaces the 5-part `covers`. */
export type ArmorSlot = 'body' | 'helmet';
export const ARMOR_SLOTS: readonly ArmorSlot[] = ['body', 'helmet'];

export interface ArmorSpec {
  /** Overhaul R1: the slot this piece occupies (SSOT Q5-1 "방탄복 + 헬멧"). */
  readonly slot: ArmorSlot;
  readonly defense: Readonly<Record<DefenseTrack, number>>;
}

/**
 * CMB-21 (overhaul R1) armour profile of one combatant.
 * defense = per track, Σ over every worn piece (SSOT Q5-1 simple sum — no per-part coverage);
 * slotPhysical = physical defence summed per slot, handed to HLT-43 as `HealthHit.armor` (severe-injury softening only).
 */
export interface ArmorProfile {
  readonly defense: Readonly<Record<DefenseTrack, number>>;
  readonly slotPhysical: InjuryArmor;
}

/** CMB-30 act-1 enemy roster. */
/** 개편 R7 CMB-100 `siegeRam` (파성추, siege line, siegeEngine tag). */
export type EnemyKindId = 'vagrantRaider' | 'raiderAssault' | 'raiderShooter' | 'raiderSupport' | 'raiderCommander' | 'siegeRam';
export const ENEMY_KIND_IDS: readonly EnemyKindId[] = [
  'vagrantRaider',
  'raiderAssault',
  'raiderShooter',
  'raiderSupport',
  'raiderCommander',
  'siegeRam',
];
/** CMB-30 humanoid lines (assault · shooter · support). */
/** 개편 R7 STY-79 / CMB-100 adds the siege line. */
export type EnemyLine = 'assault' | 'shooter' | 'support' | 'siege';
/** CMB-32: 'wave' = retreats with the wave morale; 'vagrantIndividual' = HLT-49 vagrant 60% rule (as well). */
export type EnemyRetreatRule = 'wave' | 'vagrantIndividual';

export interface EnemyRosterSpec {
  readonly line: EnemyLine;
  readonly weapon: WeaponId;
  readonly ammo: AmmoKindId;
  readonly armor: readonly ArmorId[];
  readonly shootingLevel: number;
  /** Base eHP (combat power of a full-health member, CMB-31). */
  readonly baseEhp: number;
  /** HLT-49 maxHp multiplier (scaleHealthConfig); 1 = normal human. */
  readonly healthScale: number;
  readonly tags: readonly EmpTargetTag[];
  /** Giant targets take the weapon giantMultiplier (CMB-20). */
  readonly giant: boolean;
  readonly retreat: EnemyRetreatRule;
  /** Support-variant commander (OQ-330): killing it lowers the wave morale (CMB-33). */
  readonly commander: boolean;
  /** AST-16 threat rank (higher = more threatening). */
  readonly threatRank: number;
}

/** CMB-50 base-support discharge pulses. */
export type BaseSupportKind = 'weakPulse' | 'strongPulse';
export const BASE_SUPPORT_KINDS: readonly BaseSupportKind[] = ['weakPulse', 'strongPulse'];

export interface PulseSpec {
  /** 🔋 drawn through PWR-35 dischargeBatteriesForSupport. */
  readonly cost: number;
  /** Tiles (Euclidean, inclusive). */
  readonly radius: number;
  /** Own cooldown after use (ticks). */
  readonly cooldownTicks: number;
}

/** 개편 R6 CMB-80~83 the three act-1 [기지 지원] spells (SSOT Q8-2). */
export type SpellKind = 'empPulse' | 'rampartPulse' | 'emergencyReinforce';
export const SPELL_KINDS: readonly SpellKind[] = ['empPulse', 'rampartPulse', 'emergencyReinforce'];
export type SupportKind = BaseSupportKind | SpellKind;

export interface EmpPulseSpec {
  readonly kind: 'empPulse';
  /** [F 250] 🔋 drawn through PWR-35. */
  readonly cost: number;
  /** [F 150] ticks (15 s at 1x). */
  readonly cooldownTicks: number;
  /** [F 12] max distance from the nearest powered rampart / gate (tiles, Euclidean). */
  readonly rangeTiles: number;
  /** [F 3] effect radius (tiles, Euclidean). */
  readonly radius: number;
  /** [T 12 (10~15)] HP damage. */
  readonly damage: number;
  /** [T 9 (8~10)] stun ticks (0.8~1.0 s). */
  readonly stunTicks: number;
  /** [T 35 (30~40)] after-stun disruption / slow ticks (3~4 s). */
  readonly slowTicks: number;
  /** [T 0.30] accuracy penalty and movement slow while active. */
  readonly slowPenalty: number;
}

export interface RampartPulseSpec {
  readonly kind: 'rampartPulse';
  /** [F 700] 🔋. */
  readonly cost: number;
  /** [F 450] ticks (45 s at 1x). */
  readonly cooldownTicks: number;
  /** [T 8 (5~10)] connected rampart segment length. */
  readonly segmentLength: number;
  /** [T 3] effect radius from any segment tile (tiles, Euclidean). */
  readonly effectRadius: number;
  /** [T 52 (45~60)] HP damage. */
  readonly damage: number;
  /** [T 2] tiles knocked back away from the segment. */
  readonly knockbackTiles: number;
  /** [T 20] ticks (2 s) stun for infantry. */
  readonly infantryStunTicks: number;
  /** [T 45 (40~50)] ticks (4~5 s) stun for siege engines. */
  readonly siegeStunTicks: number;
  /** [T 35 (30~40)] slow ticks. */
  readonly slowTicks: number;
  /** [T 0.30] slow / after-stun accuracy penalty. */
  readonly slowPenalty: number;
}

export interface EmergencyReinforceSpec {
  readonly kind: 'emergencyReinforce';
  /** [T 350 (300~400)] 🔋. */
  readonly cost: number;
  /** [T 270 (250~300)] ticks (27 s). */
  readonly cooldownTicks: number;
  /** [T 8 (5~10)] connected rampart + gate segment length. */
  readonly segmentLength: number;
  /** [T 70 (60~80)] ticks (7 s) force-field duration. */
  readonly durationTicks: number;
  /** [T 0.35] structure damage multiplier (60~70% reduction; colonists unaffected). */
  readonly structureDamageMultiplier: number;
}

export type SpellSpec = EmpPulseSpec | RampartPulseSpec | EmergencyReinforceSpec;

export interface SpellConfig {
  readonly empPulse: EmpPulseSpec;
  readonly rampartPulse: RampartPulseSpec;
  readonly emergencyReinforce: EmergencyReinforceSpec;
}

/** 개편 R6 CMB-93~95 self-tend (지혈) action duration by medicine skill. */
export interface SelfTendSpec {
  /** [F 45] ticks (4.5 s at 1x) at medicine level 0. */
  readonly maxTicks: number;
  /** [F 20] ticks (2.0 s at 1x) at the max medicine level. */
  readonly minTicks: number;
}

/** CMB-12 cover table (the world fills CombatGrid from it, PR-W3-2). Ratios 0..1. */
export interface CoverTable {
  readonly barricade: number;
  /**
   * standCover of a stand tile. PR-S S2: the firing platform is removed — the RAMPART TOP (standPlatform rows of the
   * grid table) inherits this value temporarily (CMB-12; S3 re-decides the rampart bonus bundle).
   */
  readonly platform: number;
  /** standAccuracyBonus of a stand tile (× (1 + bonus)) — PR-S S2: the rampart top (CMB-12 / 13). */
  readonly platformAccuracyBonus: number;
  /** Combat debris (CMB-43). */
  readonly debris: number;
  readonly furniture: number;
  readonly tree: number;
  readonly ruin: number;
}

/** CMB-05 (PR-W3-2A) cover classes of the grid table = the ratio keys of CoverTable (platform keys excluded). */
export type CoverKind = 'barricade' | 'debris' | 'furniture' | 'tree' | 'ruin';
export const COVER_KINDS: readonly CoverKind[] = ['barricade', 'debris', 'furniture', 'tree', 'ruin'];

/** CMB-05 (PR-W3-2A) combat traits of one map feature kind (one row of the grid table). */
export interface CombatTileTraits {
  readonly blocksSight: boolean;
  /** cover[i] = config.cover[cover] (null = 0). */
  readonly cover: CoverKind | null;
  /** true = standCover / standAccuracyBonus of a stand tile — PR-S S2 the rampart top (cover.platform / platformAccuracyBonus). */
  readonly standPlatform: boolean;
}

/**
 * CMB-05 (PR-W3-2A) grid table: feature kind -> traits (ARCH-18 — no kind id branches). A missing row = an empty
 * tile (no sight block, no cover, no platform). `structures` is read for the building layer only. PR-R: the
 * `breachable` column is gone — HP lives in BuildConfig (`enemyBreakMaxHp`, CMB-05), never twice.
 */
export interface CombatGridTable {
  readonly structures: Readonly<Partial<Record<StructureKind, CombatTileTraits>>>;
  readonly buildings: Readonly<Partial<Record<BuildingKindId, CombatTileTraits>>>;
  readonly objects: Readonly<Partial<Record<MapObjectId, CombatTileTraits>>>;
}

export interface CombatConfig {
  /** [T 2] point-blank band upper bound (tiles, inclusive): cover 0, `pointBlank` accuracy (CMB-11 / CMB-13). */
  readonly pointBlankMaxTiles: number;
  readonly accuracy: {
    /** [F 5] shooting level with no skill term (OQ-301). */
    readonly skillBaselineLevel: number;
    /** [T 0.02] %p per shooting level above / below the baseline. */
    readonly skillAccuracyPerLevel: number;
  };
  readonly smoke: {
    /** [T 0.50] shooter outside, target inside. */
    readonly intoSmokeAccuracyPenalty: number;
    /** [T 0.15] shooter inside. */
    readonly fromSmokeAccuracyPenalty: number;
  };
  readonly cover: CoverTable;
  readonly prd: {
    /** [F 64] bisection steps for C(p) on [0, p] (AST-21 — mathematical constant). */
    readonly solveIterations: number;
  };
  readonly damage: {
    /** [T 100] K in K / (K + defence × (1 − pen)). */
    readonly armorConstant: number;
    /** [T 0.60] cap of weapon + ammo penetration. */
    readonly penetrationCap: number;
  };
  readonly weapons: Readonly<Record<WeaponId, WeaponSpec>>;
  readonly ammo: Readonly<Record<AmmoKindId, AmmoSpec>>;
  readonly armor: Readonly<Record<ArmorId, ArmorSpec>>;
  readonly enemies: Readonly<Record<EnemyKindId, EnemyRosterSpec>>;
  readonly morale: {
    /** [T 95] eHP of one actionable colonist (CMB-31 ally power). */
    readonly colonistBaseEhp: number;
    /** [F 0.60] wave retreats when morale loss >= this (OQ-305). */
    readonly retreatMoraleLoss: number;
    /** [T 0.20 (0.20~0.25)] %p morale loss per killed commander (OQ-330). */
    readonly commanderKillMoraleLoss: number;
    /** [F 0.30] auto mop-up when enemy power < ally power × this (UX-12). */
    readonly mopUpPowerRatio: number;
  };
  readonly pressure: {
    /** [F 60] ticks without a shootable target before an advance (OQ-328, 6 s). */
    readonly noTargetTicks: number;
    /** [F 2] flow-field steps per advance. */
    readonly advanceTiles: number;
  };
  /** PR-R CMB-46 enemy break-through cost (CMB-40~42 contact breach abolished — minPassageWidth / detonationWidth 🗑). */
  readonly breach: {
    /**
     * [T 0.1] entry cost of a breakable tile = 1 + enemyBreakMaxHp × costPerHp ("tiles an enemy could walk while
     * breaking it": run 0.325 tiles/tick ÷ 3 reference raiders ≈ 3.14 structure damage/tick). Wall 300 ≈ 31, door 180
     * ≈ 19.
     */
    readonly costPerHp: number;
  };
  readonly repairLock: {
    /** [T 40 (30~50)] ticks a hit structure cannot be repaired (CMB-44). */
    readonly ticks: number;
  };
  readonly support: {
    readonly pulses: Readonly<Record<BaseSupportKind, PulseSpec>>;
    readonly disruption: {
      /** [T 0.30] accuracy × (1 − penalty) while disrupted (CMB-52). */
      readonly accuracyPenalty: number;
      /** [T 30] ticks (3 s). */
      readonly durationTicks: number;
    };
  };
  readonly personalSmoke: {
    /** [F 2.5] tiles. */
    readonly radius: number;
    /** [F 60] ticks (6 s). */
    readonly durationTicks: number;
  };
  /** 개편 R6 CMB-80~86 the three act-1 base-support spells. */
  readonly spells: SpellConfig;
  /** 개편 R6 CMB-93~95 self-tend (지혈) duration by medicine skill. */
  readonly selfTend: SelfTendSpec;
  /** CMB-05 (PR-W3-2A) feature kind -> combat traits. (PR-R: `gate` 🗑 — CMB-60·61 abolished.) */
  readonly grid: CombatGridTable;
}

// ---------------------------------------------------------------------------
// Shot snapshots and results (CMB-13~17, CMB-20~22)
// ---------------------------------------------------------------------------

export interface ShooterSnapshot {
  readonly id: CombatantId;
  readonly faction: CombatFaction;
  readonly tile: TileIndex;
  readonly weapon: WeaponId;
  readonly ammo: AmmoKindId;
  /** AI-30 shooting level (0..12). Ignored when the weapon has usesShootingSkill false. */
  readonly shootingLevel: number;
  /**
   * Overhaul R1 (CMB-13 step 2): HealthStatus.injuryEffect.accuracy — percentage points subtracted additively
   * (vision 0.15; 0 otherwise / for enemies / while berserker-suppressed). Replaces the deleted pain multiplier.
   */
  readonly injuryAccuracyPenalty: number;
  /**
   * Overhaul R1 (CMB-18): HealthStatus.injuryEffect.fireRate (arm 0.12; 0 otherwise). The cycle after firing is
   * getShotCycleTicks(weapon, fireRatePenalty).
   */
  readonly fireRatePenalty: number;
  /** true while tick < disruptedUntilTick (CMB-52), computed by the caller. */
  readonly disrupted: boolean;
  /** AST-22 consecutive misses `m` (colonists). Ignored for enemies. */
  readonly prdStreak: number;
}

export interface ShotTarget {
  readonly id: CombatantId;
  readonly tile: TileIndex;
  readonly tags: readonly EmpTargetTag[];
  /** Overhaul R1: computeArmorProfile of the target's armour (replaces armorByPart). */
  readonly armor: ArmorProfile;
  readonly giant: boolean;
}

export interface HitChanceInput {
  readonly shooter: ShooterSnapshot;
  readonly targetTile: TileIndex;
  readonly grid: CombatGrid;
  readonly smokeAreas: readonly SmokeArea[];
  readonly tick: number;
}

export interface ShotInput {
  readonly shooter: ShooterSnapshot;
  readonly target: ShotTarget;
  readonly grid: CombatGrid;
  readonly smokeAreas: readonly SmokeArea[];
  readonly tick: number;
  /** AST-07 PRD setting (colonists only; enemies always roll purely). */
  readonly prdEnabled: boolean;
}

/** CMB-17 reasons a shot is not fired (no random draw). */
export type ShotBlocker = 'outOfRange' | 'noLineOfSight';

export interface HitRollInput {
  /** Nominal hit chance 0..1 (CMB-13). */
  readonly p: number;
  readonly faction: CombatFaction;
  readonly prdEnabled: boolean;
  /** AST-22 `m` before this shot. */
  readonly prdStreak: number;
}

export interface HitRollResult {
  readonly hit: boolean;
  /** AST-22 `m` after this shot (colonist PRD ON: 0 on hit, m + 1 on miss; colonist PRD OFF: 0; enemy: input unchanged). */
  readonly prdStreak: number;
  readonly rng: RngState;
}

export interface ShotDamage {
  /** Damage to apply to the target's single HP (≥ 0). */
  readonly amount: number;
  readonly damageKind: DamageKind;
  /** null for 'emp' (CMB-22). */
  readonly healthKind: HealthDamageKind | null;
  /**
   * Overhaul R1 (CMB-17 ⑤): one 'combat' nextFloat drawn on every hit, in [0, 1) — the HLT-43 severe-injury roll
   * (`HealthHit.injuryRoll`). Takes the place of the deleted part roll (same draws per shot).
   */
  readonly injuryRoll: number;
}

export type ShotResolution =
  | {
      readonly fired: false;
      readonly blocker: ShotBlocker;
      /** === the input RngState (nothing drawn). */
      readonly rng: RngState;
      /** === the shooter's prdStreak. */
      readonly prdStreak: number;
    }
  | {
      readonly fired: true;
      readonly distance: number;
      readonly effectiveCover: number;
      readonly p: number;
      readonly hit: boolean;
      /** null on a miss. */
      readonly damage: ShotDamage | null;
      readonly prdStreak: number;
      readonly rng: RngState;
      /** CMB-70 shotResolved draft. */
      readonly event: CombatEventDraft;
    };

export interface HitDamageInput {
  readonly weapon: WeaponId;
  readonly ammo: AmmoKindId;
  /** CMB-11 effective cover of this shot. */
  readonly effectiveCover: number;
  readonly target: ShotTarget;
}

// ---------------------------------------------------------------------------
// Morale / power / outcome (CMB-31~35)
// ---------------------------------------------------------------------------

export interface WaveMoraleState {
  readonly raidId: number;
  /** Σ baseEhp of the wave members at raid start (CMB-32). */
  readonly initialPower: number;
  /** Ids of killed commanders, in kill order, each at most once (CMB-33). */
  readonly commanderKillIds: readonly CombatantId[];
  /** true once a retreat was triggered (CMB-35). */
  readonly retreatTriggered: boolean;
}

export interface MoraleEvaluation {
  /** Input morale with retreatTriggered = old || shouldRetreat. */
  readonly morale: WaveMoraleState;
  /** 1 − currentPower / initialPower (0 when initialPower is 0). */
  readonly casualtyLoss: number;
  /** commanderKillIds.length × commanderKillMoraleLoss. */
  readonly commanderLoss: number;
  /** min(1, casualtyLoss + commanderLoss). */
  readonly moraleLoss: number;
  /** moraleLoss >= retreatMoraleLoss. */
  readonly shouldRetreat: boolean;
}

export type RaidOutcome = 'repelled' | 'retreated' | 'moppedUp';

// ---------------------------------------------------------------------------
// Pressure (CMB-36)
// ---------------------------------------------------------------------------

export interface EnemyPressureState {
  /** Consecutive ticks without a shootable target. */
  readonly noTargetTicks: number;
  /**
   * 개편 R8 CMB-37 hunt: set (by the world) once the enemy stood at the end of its approach field — the hatch reached
   * or unreachable — with no target; from then on its pressure advances follow the field toward the colonists. Absent =
   * false (flat JSON; old saves load unchanged — the pressure object is only checked to be a plain object).
   */
  readonly hunting?: true;
}

export interface PressureStep {
  readonly state: EnemyPressureState;
  /** true on the tick the advance fires. */
  readonly advance: boolean;
}

// ---------------------------------------------------------------------------
// PR-R structure attack (CMB-45~48; CMB-40~42 contact breach 🗑, CMB-43 debris · CMB-44 repair lock kept)
// ---------------------------------------------------------------------------

/** PR-R CMB-47 one enemy's structure-attack cycle on the CMB-18 firing beat (no hit roll, no rng). */
export interface StructureAttackCycle {
  /** false when tick < nextShotTick (the enemy just waits in place). */
  readonly fired: boolean;
  /** shotsPerCycle × weapons[weapon].structureDamage when fired, else 0. */
  readonly damage: number;
  /** tick + cycleTicks when fired, else the input nextShotTick. */
  readonly nextShotTick: number;
}

/** PR-R CMB-47 what one attack did (from map MAP-71 damageStructureAt, or the arena's per-tile HP). */
export interface StructureAttackOutcome {
  readonly enemyId: CombatantId;
  /** The tile the enemy attacked (the breakable next tile). */
  readonly tile: TileIndex;
  /** HP actually removed (MAP-71 `applied`). */
  readonly applied: number;
  /** HP left after the hit (0 when destroyed). */
  readonly hpLeft: number;
  /** null when the feature survived. */
  readonly destroyed: { readonly kind: BlueprintKind; readonly tiles: readonly TileIndex[] } | null;
}

// ---------------------------------------------------------------------------
// Base support / personal smoke (CMB-50~53)
// ---------------------------------------------------------------------------

/** First tick each pulse kind can be used again (0 = ready from the start). */
export type SupportCooldowns = Readonly<Record<BaseSupportKind, number>>;

export interface PulseTarget {
  readonly id: CombatantId;
  readonly faction: CombatFaction;
  readonly alive: boolean;
  readonly tile: TileIndex;
  readonly tags: readonly EmpTargetTag[];
  readonly disruptedUntilTick: number;
}

export interface PulseActivationInput {
  readonly map: MapState;
  readonly width: number;
  readonly kind: BaseSupportKind;
  /** AimResolution centre tile from the Command (AST-03 / AST-11). */
  readonly centerTile: TileIndex;
  readonly cooldowns: SupportCooldowns;
  readonly targets: readonly PulseTarget[];
  readonly tick: number;
}

export interface CombatPowerDeps {
  readonly config: CombatConfig;
  readonly powerConfig: PowerConfig;
  readonly buildConfig: BuildConfig;
}

export type PulseRejectReason = 'coolingDown' | SupportDischargeRejectReason;

export type PulseActivationResult =
  | {
      readonly ok: true;
      readonly buildingsById: Readonly<Record<BuildingId, BuildingInstance>>;
      readonly cooldowns: SupportCooldowns;
      /** Disrupted targets in input order with their new disruptedUntilTick (CMB-52). */
      readonly disrupted: readonly { readonly id: CombatantId; readonly disruptedUntilTick: number }[];
      readonly spent: number;
      readonly remainingAvailable: number;
      /** baseSupportUsed draft. */
      readonly event: CombatEventDraft;
    }
  | {
      readonly ok: false;
      readonly reason: PulseRejectReason;
      /** === input map.buildingsById. */
      readonly buildingsById: Readonly<Record<BuildingId, BuildingInstance>>;
      /** === input cooldowns. */
      readonly cooldowns: SupportCooldowns;
    };

export interface AutoSmokeInput {
  /** The colonist was hit (a resolved shot hit it) this tick. */
  readonly hitThisTick: boolean;
  readonly incapacitated: boolean;
  readonly smokeCharges: number;
  /** Always-on personal-support core (개편 R6: AST-07 toggle deleted; kept as a pure function guard for tests). */
  readonly autoReflexEnabled: boolean;
  /** 개편 R6 CMB-91: [엄폐] ON (100% hidden) — the personal smoke never auto-deploys. */
  readonly covered?: boolean;
  readonly tile: TileIndex;
  readonly width: number;
  readonly smokeAreas: readonly SmokeArea[];
  readonly tick: number;
}

/** 개편 R6 CMB-80~86 spell cooldowns (first tick each spell is ready again). */
export type SpellCooldowns = Readonly<Record<SpellKind, number>>;

/** 개편 R6 CMB-86 emergency-reinforce force field: structure-only damage reduction on `tiles` until expiresAtTick. */
export interface ReinforceField {
  readonly tiles: readonly TileIndex[];
  readonly expiresAtTick: number;
  readonly structureDamageMultiplier: number;
}

/** 개편 R6 CMB-80~86 one enemy snapshot for a spell (minimal contract; health is updated through health domain). */
export interface SpellTarget {
  readonly id: CombatantId;
  readonly faction: CombatFaction;
  readonly alive: boolean;
  readonly tile: TileIndex;
  readonly tags: readonly EmpTargetTag[];
  readonly health: HealthState;
  readonly healthConfig: HealthConfig;
  readonly stunnedUntilTick: number;
  readonly slowedUntilTick: number;
  readonly disruptedUntilTick: number;
}

export interface SpellActivationInput {
  readonly map: MapState;
  readonly width: number;
  readonly kind: SpellKind;
  /** AST-03 recorded aim resolution from the Command. */
  readonly aim: import('../assist/types').AimResolution;
  readonly cooldowns: SpellCooldowns;
  readonly targets: readonly SpellTarget[];
  readonly tick: number;
  readonly reinforceFields?: readonly ReinforceField[];
  /** Optional map config for knockback traversal (world passes config.map; pure tests without objects may omit). */
  readonly mapConfig?: MapConfig;
  /**
   * 개편 R6 B-6 (ARCH-09): the world's derived power grid (`world.powerGrid`, rebuilt on dirtyFlags.power). When
   * absent the function computes it from the map (pure tests).
   */
  readonly grid?: PowerGrid;
}

export type SpellRejectReason = 'coolingDown' | SupportDischargeRejectReason | 'noPoweredFortification' | 'invalidAim';

export interface SpellTargetUpdate {
  readonly id: CombatantId;
  readonly tile: TileIndex;
  readonly health: HealthState;
  readonly stunnedUntilTick: number;
  readonly slowedUntilTick: number;
  readonly disruptedUntilTick: number;
}

export type SpellActivationResult =
  | {
      readonly ok: true;
      readonly buildingsById: Readonly<Record<BuildingId, BuildingInstance>>;
      readonly cooldowns: SpellCooldowns;
      /** Updated targets in input order. */
      readonly targets: readonly SpellTargetUpdate[];
      /** New force fields (emergencyReinforce appends one; other spells return the input list). */
      readonly reinforceFields: readonly ReinforceField[];
      readonly spent: number;
      readonly remainingAvailable: number;
      readonly event: CombatEventDraft;
    }
  | {
      readonly ok: false;
      readonly reason: SpellRejectReason;
      readonly buildingsById: Readonly<Record<BuildingId, BuildingInstance>>;
      readonly cooldowns: SpellCooldowns;
    };

// ---------------------------------------------------------------------------
// Measurement-hook events (CMB-70)
// ---------------------------------------------------------------------------

export type CombatEventDraft =
  | {
      readonly kind: 'raidStarted';
      readonly payload: { readonly raidId: number; readonly enemyKinds: readonly EnemyKindId[] };
    }
  | { readonly kind: 'raidEnded'; readonly payload: { readonly raidId: number; readonly outcome: RaidOutcome } }
  | {
      readonly kind: 'commanderKilled';
      readonly payload: { readonly raidId: number; readonly enemyId: CombatantId; readonly moraleLossAdded: number };
    }
  | {
      readonly kind: 'baseSupportUsed';
      readonly payload: {
        readonly supportKind: SupportKind;
        readonly spent: number;
        readonly remainingAvailable: number;
        readonly centerTile: TileIndex;
        readonly affectedIds: readonly CombatantId[];
      };
    }
  /** PR-R CMB-47 every attack cycle on a structure (excluded from the world event log — WLD-138). */
  | {
      readonly kind: 'structureAttacked';
      readonly payload: {
        readonly enemyId: CombatantId;
        readonly tile: TileIndex;
        /** HP actually removed (MAP-71 `applied`). */
        readonly damage: number;
        /** HP left (0 when destroyed). */
        readonly hpLeft: number;
      };
    }
  /** PR-R CMB-47 a structure / building reached 0 HP: its tiles are now debris (row-major). Milestone. */
  | {
      readonly kind: 'structureDestroyed';
      readonly payload: {
        readonly enemyId: CombatantId;
        readonly kind: BlueprintKind;
        readonly tiles: readonly TileIndex[];
      };
    }
  | {
      readonly kind: 'shotResolved';
      readonly payload: {
        readonly shooterId: CombatantId;
        readonly targetId: CombatantId;
        readonly weapon: WeaponId;
        readonly p: number;
        readonly hit: boolean;
        /** Damage amount (0 on a miss). */
        readonly damage: number;
        /** `m` used for this shot (colonists), null for enemies. */
        readonly prdStreak: number | null;
      };
    }
  | {
      readonly kind: 'repairBlockedByCombat';
      readonly payload: {
        readonly tile: TileIndex;
        /** null for a structure (wall / door). */
        readonly buildingId: BuildingId | null;
        readonly unlockAtTick: number;
      };
    };

export type CombatEventKind = CombatEventDraft['kind'];
export const COMBAT_EVENT_KINDS: readonly CombatEventKind[] = [
  'raidStarted',
  'raidEnded',
  'commanderKilled',
  'baseSupportUsed',
  'structureAttacked',
  'structureDestroyed',
  'shotResolved',
  'repairBlockedByCombat',
];

// ---------------------------------------------------------------------------
// 2nd-layer combat arena (CMB-71, BALANCE_BENCH §5)
// ---------------------------------------------------------------------------

export interface DefenderPreset {
  readonly id: CombatantId;
  readonly tile: TileIndex;
  readonly weapon: WeaponId;
  readonly ammo: AmmoKindId;
  readonly armor: readonly ArmorId[];
  readonly shootingLevel: number;
  readonly smokeCharges: number;
}

export interface WaveMember {
  readonly id: CombatantId;
  readonly kind: EnemyKindId;
  readonly tile: TileIndex;
}

export interface CombatArenaSetup {
  readonly seed: number;
  readonly raidId: number;
  /** Map holding the batteries (PWR-35). */
  readonly map: MapState;
  readonly grid: CombatGrid;
  /** Starting 🔋 written into the working batteries, id ascending (CMB-71 2). */
  readonly startingEnergy: number;
  readonly loadout: readonly DefenderPreset[];
  readonly wave: readonly WaveMember[];
}

export interface ArenaCombatant {
  readonly id: CombatantId;
  readonly faction: CombatFaction;
  /** null for colonists. */
  readonly kind: EnemyKindId | null;
  readonly tile: TileIndex;
  readonly weapon: WeaponId;
  readonly ammo: AmmoKindId;
  readonly armor: readonly ArmorId[];
  readonly shootingLevel: number;
  /** 1 for colonists; roster healthScale for enemies. */
  readonly healthScale: number;
  readonly health: HealthState;
  readonly prdStreak: number;
  readonly smokeCharges: number;
  readonly disruptedUntilTick: number;
  readonly pressure: EnemyPressureState;
}

export interface CombatArenaWorld {
  readonly tick: number;
  readonly raidId: number;
  /** createRngStreams(seed).combat. */
  readonly rng: RngState;
  readonly map: MapState;
  readonly grid: CombatGrid;
  /** Colonists (loadout order) then enemies (wave order). */
  readonly combatants: readonly ArenaCombatant[];
  readonly morale: WaveMoraleState;
  readonly supportReadyAtTick: SupportCooldowns;
  readonly smokeAreas: readonly SmokeArea[];
  readonly events: readonly CombatEventDraft[];
}

export interface CombatArenaDeps extends CombatPowerDeps {
  readonly healthConfig: HealthConfig;
}

// ---------------------------------------------------------------------------
// Enemy FSM · target selection · shot cycle (CMB-18, CMB-37, CMB-38 — PR-W3-2A)
// ---------------------------------------------------------------------------

/** CMB-37 enemy AI states (ARCH-07). 'retreat' is terminal. The 2nd-act 'siege' is reserved (not in this union). */
export type EnemyAiState = 'approach' | 'skirmish' | 'assault' | 'retreat';
export const ENEMY_AI_STATES: readonly EnemyAiState[] = ['approach', 'skirmish', 'assault', 'retreat'];

export interface EnemyDecisionInput {
  readonly state: EnemyAiState;
  /** CMB-36 hasShootableTarget for this enemy this tick. */
  readonly hasShootableTarget: boolean;
  readonly pressure: EnemyPressureState;
  /** CMB-32 wave retreat triggered and this enemy's retreat rule is 'wave', or HLT-49 vagrant 60% individually. */
  readonly shouldRetreat: boolean;
  /** Remaining pressure-advance path (CMB-36), next tile first; [] = none. */
  readonly advancePath: readonly TileIndex[];
  /** Enemy tile and the approach flow field (for planPressureAdvance). */
  readonly tile: TileIndex;
  readonly field: FlowField;
}

export interface EnemyDecision {
  readonly state: EnemyAiState;
  readonly pressure: EnemyPressureState;
  /** Path to follow while 'assault' ([] in every other state). */
  readonly advancePath: readonly TileIndex[];
}

/** CMB-38 / BNC-22 target policy. The world always uses 'nearest'; the other two are arena bench policies. */
export type TargetPolicy = 'nearest' | 'prioritizeCommander' | 'ignoreCommander';
export const TARGET_POLICIES: readonly TargetPolicy[] = ['nearest', 'prioritizeCommander', 'ignoreCommander'];

export interface TargetShooter {
  readonly faction: CombatFaction;
  readonly tile: TileIndex;
  readonly weapon: WeaponId;
}

export interface TargetCandidate {
  readonly id: CombatantId;
  readonly faction: CombatFaction;
  readonly tile: TileIndex;
  readonly alive: boolean;
  readonly incapacitated: boolean;
  /** Roster `commander` (OQ-330); false for colonists. */
  readonly commander: boolean;
}

/** CMB-18 the target of one shot cycle with what is needed to apply and judge the damage. */
export interface ShotCycleTarget {
  readonly target: ShotTarget;
  readonly health: HealthState;
  /** The target's health config (scaleHealthConfig for enemies with healthScale !== 1). */
  readonly healthConfig: HealthConfig;
  readonly traits: readonly HealthTrait[];
  /** evaluateHealth context; the cycle stops once the target is dead or incapacitated. */
  readonly context: HealthContext;
}

export interface ShotCycleInput {
  readonly tick: number;
  readonly nextShotTick: number;
  /** resolveShot input without the target (shooter, grid, smokeAreas, tick, prdEnabled). */
  readonly shot: Omit<ShotInput, 'target'>;
  readonly target: ShotCycleTarget;
}

export interface ShotCycleResult {
  /** Shots resolved with fired: true (0 = cycle not started or first shot blocked). */
  readonly shotsFired: number;
  /** tick + getShotCycleTicks(weapon, shooter.fireRatePenalty) when shotsFired >= 1, else the input nextShotTick (overhaul R1). */
  readonly nextShotTick: number;
  readonly prdStreak: number;
  readonly targetHealth: HealthState;
  /** At least one shot of the cycle hit. */
  readonly targetHit: boolean;
  readonly rng: RngState;
  /** shotResolved drafts in firing order. */
  readonly events: readonly CombatEventDraft[];
}

// ---------------------------------------------------------------------------
// 2nd-layer arena run (CMB-72 · CMB-73 — PR-W3-2A)
// ---------------------------------------------------------------------------

/** CMB-72 per-combatant run state kept beside CombatArenaWorld (the CMB-71 contract is unchanged). */
export interface ArenaCombatantRuntime {
  readonly id: CombatantId;
  /** null for colonists (they hold their tile). */
  readonly aiState: EnemyAiState | null;
  readonly nextShotTick: number;
  readonly advancePath: readonly TileIndex[];
  /** Fraction (0..1) of the way to the next tile. */
  readonly moveProgress: number;
  /** Left the map while retreating (removed from play, not dead). */
  readonly exited: boolean;
}

export type CombatArenaOutcome = RaidOutcome | 'defeated' | 'timeout';

export interface CombatArenaRunState {
  readonly world: CombatArenaWorld;
  /** Same order as world.combatants. */
  readonly runtime: readonly ArenaCombatantRuntime[];
  /**
   * PR-R CMB-72 3 arena structure HP, sparse: `String(tile)` -> current HP of a DAMAGED breakable tile (missing =
   * grid.enemyBreakMaxHp[tile]). Every tile counts on its own (the arena grid knows no building groups). A tile at
   * <= 0 becomes the debris row (config.grid.objects.debris) and leaves the record. Replaces `breachRequired`.
   */
  readonly structureHp: Readonly<Record<string, number>>;
  readonly mopUpTriggered: boolean;
  /** null while running. */
  readonly outcome: CombatArenaOutcome | null;
}

export interface ArenaPulseOrder {
  readonly tick: number;
  readonly kind: BaseSupportKind;
  readonly center: TileIndex;
}

export interface CombatArenaRunOptions {
  /** 'timeout' once tick >= maxTicks. */
  readonly maxTicks: number;
  readonly targetPolicy: TargetPolicy;
  /** AST-07 colonist PRD. */
  readonly prdEnabled: boolean;
  /** AST-07 personal smoke auto-reflex. */
  readonly autoSmokeEnabled: boolean;
  /** Scripted base-support pulses (CMB-51); a rejected order is skipped. */
  readonly pulsePlan: readonly ArenaPulseOrder[];
  /** Enemy approach goals (flow field over buildEnemyPathGrid with openCost 1 — CMB-46 / CMB-72). */
  readonly goalTiles: readonly TileIndex[];
  /** Retreat exits: an enemy on one of these tiles exits. (PR-R: `entranceTiles` 🗑 — no width test.) */
  readonly exitTiles: readonly TileIndex[];
  /** Enemy movement speed on every arena tile (tiles per tick). */
  readonly tilesPerTick: number;
  /** WLD-16 ticks per game hour: bleeding advances h = 1 / ticksPerGameHour game hours per tick (CMB-72 5). */
  readonly ticksPerGameHour: number;
}

/** CMB-72 arena-only timeline marks (deaths / downs / exits are not CombatEventDraft kinds). */
export type CombatArenaMark =
  | {
      readonly kind: 'combatantDown';
      readonly payload: { readonly id: CombatantId; readonly faction: CombatFaction; readonly dead: boolean };
    }
  | { readonly kind: 'enemyExited'; readonly payload: { readonly id: CombatantId } };

export interface CombatArenaTimelineEntry {
  readonly tick: number;
  readonly event: CombatEventDraft | CombatArenaMark;
}

export interface CombatArenaRun {
  readonly final: CombatArenaRunState;
  readonly timeline: readonly CombatArenaTimelineEntry[];
  readonly outcome: CombatArenaOutcome;
  /** Ticks stepped. */
  readonly ticks: number;
}

/** CMB-73 timeline aggregate (the BNC-21 KPI input). */
export interface CombatArenaSummary {
  readonly outcome: CombatArenaOutcome;
  readonly ticks: number;
  /** End tick − first shotResolved tick (0 when nobody fired). */
  readonly engagementTicks: number;
  /** Mean of (death tick − first hit tick) over killed enemies; null when none died. */
  readonly meanTtkTicks: number | null;
  /** Σ shotResolved.damage whose target is a colonist. */
  readonly allyDamageTaken: number;
  /** combatantDown marks of colonists. */
  readonly alliesDowned: number;
  readonly enemiesKilled: number;
  readonly enemiesExited: number;
  /** Σ baseSupportUsed.spent. */
  readonly energySpent: number;
  /** Per pulse kind: Σ affectedIds × disruption.durationTicks / Σ spent; null when the kind was never used. */
  readonly pulseEfficiency: Readonly<Record<BaseSupportKind, number | null>>;
  /** PR-R CMB-73 structureDestroyed count (replaces the breachDetonated `breaches` count). */
  readonly structuresDestroyed: number;
}

// ---------------------------------------------------------------------------
// Public API contract (implemented in ./*.ts, re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface CombatApi {
  // --- sight / cover / smoke (CMB-01, 10, 11, 14) ---

  /** CMB-01 Euclidean distance between the centres of tiles a and b (row-major, grid width `width`). */
  tileDistance(width: number, a: TileIndex, b: TileIndex): number;

  /** CMB-10 all-octant integer Bresenham line from `from` to `to`, both ends included, in walking order. */
  traceSightLine(width: number, from: TileIndex, to: TileIndex): readonly TileIndex[];

  /** CMB-10 true unless a tile of traceSightLine strictly between the ends is blocksSight. */
  hasLineOfSight(grid: CombatGrid, from: TileIndex, to: TileIndex): boolean;

  /**
   * CMB-11 effective cover of `target` against `shooter`: 0 when distance <= pointBlankMaxTiles, else
   * max(cover[front], standCover[target]) with front = the traceSightLine tile right before the target (only when it
   * is not the shooter tile).
   */
  getEffectiveCover(grid: CombatGrid, shooter: TileIndex, target: TileIndex, config: CombatConfig): number;

  /** CMB-14 tick < expiresAtTick and distance(center, tile) <= radius for some area. */
  isTileInSmoke(width: number, tile: TileIndex, areas: readonly SmokeArea[], tick: number): boolean;

  /** CMB-14 shooter in smoke → 1 − fromSmoke; else target in smoke → 1 − intoSmoke; else 1. */
  getSmokeAccuracyMultiplier(
    width: number,
    shooter: TileIndex,
    target: TileIndex,
    areas: readonly SmokeArea[],
    tick: number,
    config: CombatConfig,
  ): number;

  // --- accuracy (CMB-13) ---

  /** CMB-13 1: three-band piecewise-linear base(d) of `weapon` at `distance` (no range check, no clamp). */
  getBaseHitChance(weapon: WeaponId, distance: number, config: CombatConfig): number;

  /** CMB-17 1: 'outOfRange' when distance > rangeTiles, else 'noLineOfSight' when hasLineOfSight is false, else null. */
  getShotBlocker(grid: CombatGrid, shooter: TileIndex, target: TileIndex, weapon: WeaponId, config: CombatConfig): ShotBlocker | null;

  /**
   * CMB-13 nominal hit chance p: 0 when getShotBlocker is not null; else
   * clamp01((base(d) + skill − injuryAccuracyPenalty) × (1 + standAccuracyBonus[shooter]) × smoke × (disrupted ? 1 − disruption.accuracyPenalty : 1)).
   * Overhaul R1: the pain multiplier is deleted; injuryAccuracyPenalty applies to every weapon (emergency strike too).
   */
  computeHitChance(input: HitChanceInput, config: CombatConfig): number;

  // --- PRD / rolls (CMB-15 — AST-20~23; CMB-16 deleted in overhaul R1) ---

  /**
   * AST-21 C(p): the C in [0, p] whose PRD mean hit rate 1 / E(C) equals p, by `prd.solveIterations` bisection steps
   * on [0, p] (p <= 0 → 0, p >= 1 → 1).
   */
  solvePrdConstant(p: number, config: CombatConfig): number;

  /** CMB-15 exactly one nextFloat draw: colonist + PRD → f < min(1, C(p)(m + 1)); otherwise f < p. */
  rollHitOutcome(input: HitRollInput, rng: RngState, config: CombatConfig): HitRollResult;

  // --- damage (CMB-20~22, 24) ---

  /**
   * CMB-21 (overhaul R1) defense[track] = Σ config.armor[id].defense[track] over `armor` (duplicates count);
   * slotPhysical[slot] = Σ config.armor[id].defense.physical over the pieces with that slot. [] → all 0.
   */
  computeArmorProfile(armor: readonly ArmorId[], config: CombatConfig): ArmorProfile;

  /** CMB-21 physical → 'physical', thermal → 'heat', emp → null. */
  getDefenseTrack(kind: DamageKind): DefenseTrack | null;

  /** CMB-22 physical → 'physical', thermal → 'thermal' (overhaul R1 rename of 'burn'), emp → null. */
  getHealthDamageKind(kind: DamageKind): HealthDamageKind | null;

  /** CMB-22 empShield → 'immune' > shield → 'shieldDamage' > machine → 'machineDamage' > bio → 'disrupt'; no tag → null. */
  resolveEmpEffect(tags: readonly EmpTargetTag[]): EmpEffect | null;

  /** CMB-20 damage of one hit (emp → 0 in week 3). */
  computeHitDamage(input: HitDamageInput, config: CombatConfig): number;

  /** CMB-24 'emergencyStrike' when the weapon uses ammo and ammoStock < ammoPerShot, else the weapon. */
  selectAttackWeapon(weapon: WeaponId, ammoStock: number, config: CombatConfig): WeaponId;

  /**
   * CMB-27 (PR-W3-3B) disruption ticks one hit of `weapon` loaded with `ammo` puts on a target with `tags`:
   * `config.ammo[ammo].disruptTicks` when the weapon uses ammo (ammoPerShot > 0) and `resolveEmpEffect(tags)` is
   * 'disrupt'; otherwise 0 (immune / shield / machine outcomes have no week-3 effect, CMB-22).
   */
  getAmmoHitDisruptTicks(weapon: WeaponId, ammo: AmmoKindId, tags: readonly EmpTargetTag[], config: CombatConfig): number;

  /**
   * CMB-17 one shot: blocker → no draw; else cover → p → hit roll → (hit only) one nextFloat as damage.injuryRoll →
   * damage (CMB-20 with target.armor.defense) + shotResolved draft. Overhaul R1: the health config argument and the
   * part roll are gone.
   */
  resolveShot(input: ShotInput, rng: RngState, config: CombatConfig): ShotResolution;

  /**
   * CMB-18 (overhaul R1) cycle after firing: fireRatePenalty <= 0 → weapons[weapon].cycleTicks; else
   * max(1, round(cycleTicks / (1 − fireRatePenalty))) (SSOT Q4-1 formula).
   */
  getShotCycleTicks(weapon: WeaponId, fireRatePenalty: number, config: CombatConfig): number;

  // --- morale / power / outcome (CMB-31~35) ---

  /** CMB-31 (overhaul R1) alive ? baseEhp × clamp(health.hp / healthConfig.maxHp, 0, 1) : 0 (scaled config for heavies). */
  getRemainingEhp(health: HealthState, alive: boolean, baseEhp: number, healthConfig: HealthConfig): number;

  /** CMB-32 initialPower = Σ enemies[kind].baseEhp, no kills, retreatTriggered false. */
  createWaveMorale(raidId: number, kinds: readonly EnemyKindId[], config: CombatConfig): WaveMoraleState;

  /** CMB-32 morale loss and retreat for the current wave power. */
  evaluateWaveMorale(morale: WaveMoraleState, currentPower: number, config: CombatConfig): MoraleEvaluation;

  /** CMB-33 record a dead commander once (non-commander kinds and already recorded ids: unchanged, event null). */
  recordCommanderKill(
    morale: WaveMoraleState,
    enemyId: CombatantId,
    kind: EnemyKindId,
    config: CombatConfig,
  ): { readonly morale: WaveMoraleState; readonly event: CombatEventDraft | null };

  /** CMB-34 actionable > 0 and enemyPower < actionable × colonistBaseEhp × mopUpPowerRatio. */
  shouldAutoMopUp(enemyPower: number, actionableColonists: number, config: CombatConfig): boolean;

  /** CMB-35 retreated > moppedUp > repelled, with its raidEnded draft. */
  decideRaidOutcome(
    morale: WaveMoraleState,
    mopUpTriggered: boolean,
  ): { readonly outcome: RaidOutcome; readonly event: CombatEventDraft };

  // --- pressure (CMB-36) ---

  /** CMB-36 true when some target tile has getShotBlocker(...) === null for this shooter tile and weapon. */
  hasShootableTarget(
    grid: CombatGrid,
    shooter: TileIndex,
    weapon: WeaponId,
    targets: readonly TileIndex[],
    config: CombatConfig,
  ): boolean;

  /** CMB-36 target → reset, no advance; else +1 and at noTargetTicks → advance + reset. */
  stepEnemyPressure(state: EnemyPressureState, hasTarget: boolean, config: CombatConfig): PressureStep;

  /** CMB-36 follow field.nextTile from `from` up to pressure.advanceTiles times (stop at -1). */
  planPressureAdvance(field: FlowField, from: TileIndex, config: CombatConfig): readonly TileIndex[];

  // --- PR-R structure attack · enemy break-through grid (CMB-45~48; CMB-40~42 🗑) ---

  /**
   * CMB-46 enemy path grid (PTH-12): passable[i] = (enemyBreakMaxHp[i] === 0 && grid.passable[i]) ||
   * enemyBreakMaxHp[i] > 0; moveCost[i] = openCost[i] on a walk-through tile, 1 + enemyBreakMaxHp[i] ×
   * breach.costPerHp on a breakable tile (any value on a blocked tile); no exitBlocked (S2). openCost = world nav
   * moveCost (1 / tileSpeed) or 1 in the arena. Max HP, not current HP (interpretation c). Pure; new arrays.
   */
  buildEnemyPathGrid(grid: CombatGrid, openCost: ArrayLike<number>, config: CombatConfig): PathGrid;

  /**
   * CMB-47 attack beat: tick >= nextShotTick => { fired: true, damage: shotsPerCycle × structureDamage,
   * nextShotTick: tick + cycleTicks }; else { fired: false, damage: 0, nextShotTick }. No rng, no hit roll.
   */
  planStructureAttack(weapon: WeaponId, tick: number, nextShotTick: number, config: CombatConfig): StructureAttackCycle;

  /**
   * CMB-47 / CMB-70 drafts of one attack: structureAttacked { enemyId, tile, damage: applied, hpLeft }, then
   * structureDestroyed { enemyId, kind, tiles } when destroyed. applied 0 and not destroyed => [].
   */
  createStructureAttackEvents(outcome: StructureAttackOutcome): readonly CombatEventDraft[];

  /** CMB-44 lastHitTick !== null and tick − lastHitTick < repairLock.ticks. */
  isRepairLockedByCombat(lastHitTick: number | null, tick: number, config: CombatConfig): boolean;

  /** CMB-44 repairBlockedByCombat draft with unlockAtTick = lastHitTick + repairLock.ticks. */
  createRepairBlockedEvent(
    tile: TileIndex,
    buildingId: BuildingId | null,
    lastHitTick: number,
    config: CombatConfig,
  ): CombatEventDraft;

  // --- base support / personal smoke (CMB-50~53) ---

  /** CMB-51 cooldown → PWR-35 discharge → disruption of enemies in range. */
  activateDischargePulse(input: PulseActivationInput, deps: CombatPowerDeps): PulseActivationResult;

  /** 개편 R6 CMB-80~86 cooldown → PWR-35 discharge → spell effect (emp / rampart / emergency reinforce). */
  activateSpell(input: SpellActivationInput, deps: CombatPowerDeps): SpellActivationResult;

  /** CMB-52 max(disruptedUntilTick, tick + disruption.durationTicks). */
  applyDisruption(disruptedUntilTick: number, tick: number, config: CombatConfig): number;

  /**
   * CMB-52 / CMB-27 (PR-W3-3B) max(disruptedUntilTick, tick + durationTicks); durationTicks <= 0 returns
   * disruptedUntilTick unchanged. applyDisruption = extendDisruption(…, config.support.disruption.durationTicks).
   */
  extendDisruption(disruptedUntilTick: number, tick: number, durationTicks: number): number;

  /** CMB-53 all conditions of the personal smoke auto-reflex. */
  shouldAutoDeploySmoke(input: AutoSmokeInput): boolean;

  /** CMB-53 { center, radius: personalSmoke.radius, expiresAtTick: tick + personalSmoke.durationTicks }. */
  createSmokeArea(center: TileIndex, tick: number, config: CombatConfig): SmokeArea;

  // --- arena (CMB-71) ---

  /** CMB-71 2nd-layer arena entry point (throws RangeError on bad energy / duplicate ids). */
  createCombatArenaWorld(setup: CombatArenaSetup, deps: CombatArenaDeps): CombatArenaWorld;

  // --- PR-W3-2A: grid · FSM · target · shot cycle · arena run ---

  /**
   * CMB-05 derive the combat grid from the map (input unchanged, deterministic). Per tile the single feature is the
   * building-layer structure, else the completed building covering it, else the object; its row of config.grid gives
   * blocksSight / cover / standCover / standAccuracyBonus. passable[i] = isTilePassable (MAP-30). PR-R:
   * enemyBreakMaxHp[i] = the feature's maxHp (BuildConfig) when getTileTraversal(…, 'enemy') is 'breakable', else 0.
   */
  buildCombatGrid(map: MapState, mapConfig: MapConfig, buildConfig: BuildConfig, config: CombatConfig): CombatGrid;

  /** CMB-37 FSM step: retreat (terminal) > skirmish (target) > assault (path left) > approach > pressure. */
  decideEnemyState(input: EnemyDecisionInput, config: CombatConfig): EnemyDecision;

  /**
   * CMB-38 hostile · alive · not incapacitated · getShotBlocker null; 'nearest' = min tileDistance, ties = input order;
   * 'prioritizeCommander' = nearest commander when one qualifies; 'ignoreCommander' drops commanders. null = none.
   */
  selectTarget(
    shooter: TargetShooter,
    candidates: readonly TargetCandidate[],
    grid: CombatGrid,
    config: CombatConfig,
    policy?: TargetPolicy,
  ): TargetCandidate | null;

  /**
   * CMB-18 one shooter's cycle: tick < nextShotTick => nothing. Else up to shotsPerCycle resolveShot calls on the same
   * target, applying each hit at once (applyDamage with HealthHit { amount, kind: healthKind, armor:
   * target.armor.slotPhysical, injuryRoll } — overhaul R1; emp = no damage) and stopping before a shot when the target
   * is dead or incapacitated (evaluateHealth with target.context), or when a shot is blocked (no draw).
   */
  resolveShotCycle(input: ShotCycleInput, rng: RngState, config: CombatConfig): ShotCycleResult;

  /** CMB-72 run state of a fresh arena (enemies 'approach', colonists null, nextShotTick 0, structureHp {}, outcome null). */
  createCombatArenaRunState(world: CombatArenaWorld, options: CombatArenaRunOptions, deps: CombatArenaDeps): CombatArenaRunState;

  /** CMB-72 one tick (pulse → grid → FSM → shots → smoke → bleed → morale → end). Unchanged once outcome is set. */
  stepCombatArena(
    state: CombatArenaRunState,
    options: CombatArenaRunOptions,
    deps: CombatArenaDeps,
  ): { readonly state: CombatArenaRunState; readonly timeline: readonly CombatArenaTimelineEntry[] };

  /** CMB-72 create + step until an outcome. */
  runCombatArena(setup: CombatArenaSetup, options: CombatArenaRunOptions, deps: CombatArenaDeps): CombatArenaRun;

  /** CMB-73 pure timeline aggregate. */
  summarizeCombatArenaRun(run: CombatArenaRun, config: CombatConfig): CombatArenaSummary;
}
