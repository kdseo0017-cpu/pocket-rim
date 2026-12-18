import type { CombatConfig, CombatTileTraits } from '../sim/combat/types';

/**
 * Combat core values (CMB, PR-W3-1). SSOT: `docs/spec/combat.md` §6.
 *
 * [F] fixed by the GDD / director decisions:
 * - shooting skill baseline level 5 (OQ-301); wave retreat at 60% morale loss (OQ-305); auto mop-up below 30% of the
 *   ally power (UX-12); pressure advance after 6 s (60 ticks) without a target, 2 flow-field steps (OQ-328)
 * - ~~anti-cheese B: minimum passage width 3, contact breach 3 tiles (OQ-317)~~ PR-R: abolished (CMB-40~42 🗑)
 * - personal smoke radius 2.5 tiles for 6 s (60 ticks) (director PR-W3-1); ~~gate half-disc radius 9~~ PR-R 🗑
 * - PRD C(p) bisection 64 steps (AST-21, mathematical constant)
 *
 * [T] tunable initial values (v0.6 table — PR #3 `data/combat_constants.json` — and PR-W3-1 1B candidates, OQ-333):
 * - point blank <= 2 tiles, +2%p per shooting level, armour K 100, penetration cap 0.60, smoke −50% / −15%
 * - cover: barricade 0.60 (overhaul R0 deletes the sandbag 0.45), platform 0.25 (+15% accuracy — PR-S S2: now the RAMPART TOP's stand cover,
 *   inherited from the removed firing platform as a temporary value; S3 re-decides the rampart bonus bundle),
 *   debris 0.40, furniture 0.25, tree 0.30,
 *   ruin 0.45
 * - weapons pistol / carbine / hunting rifle (v0.6), enemy smg and emergency strike (1B candidates)
 * - armour: light armour / helmet physical 25, heat 10; enemy base eHP 95 (GDD §2-4)
 * - commander kill −20%p (OQ-330 0.20~0.25); repair lock 40 ticks (OQ-317 3~5 s)
 * - pulses: weak 25 🔋 r3 cooldown 150 ticks, strong 70 🔋 r6 cooldown 450 ticks (OQ-320); disruption −30% for 3 s
 * - PR-R (CMB-46 / 47): break-through cost 0.1 per max HP; structure damage per shot = the weapon's base damage
 *   (pistol 10 · carbine 9 · smg 6 · hunting rifle 32 · emergency strike 5) — siege engines (S3) hit harder.
 */
/**
 * 가속 W2 시험 (director 2026-12-13, "전투를 길게 — 적이 더 오래 버티는 임시 기본값", not a balance pass): every raider
 * kind's `healthScale` is multiplied by this one value (CMB-71 scaleHealthConfig: maxHp only since overhaul R1 — HLT-49).
 * [T] 3.5 — `?preset=raid` 1x, muster only (BALANCE_BENCH M5 method, headless seed 1): first shot -> raid end 17.6 s at
 * 1 -> 118.6 s (target 90~120 s). Side effect: with muster only, the 4 defenders are all down 57~101 s after start
 * (gunfire ~56 s, then the "아군 전멸" card while the raiders bleed / retreat); 3.0 -> 39.8 s with 2 down (a win).
 * Applies to real raids too (intended). Set back to 1 to restore the pre-W2 fights.
 */
export const W2_LONG_FIGHT_ENEMY_HEALTH = 3.5;

/** CMB-05 shared rows (PR-W3-2A): impassable player furniture / wall-embedded building / impassable natural object. */
const FURNITURE: CombatTileTraits = { blocksSight: false, cover: 'furniture', standPlatform: false };
const NATURAL_SIGHT_BLOCK: CombatTileTraits = { blocksSight: true, cover: null, standPlatform: false };
/** PR-S S2 CMB-05 rampart: blocks sight, and whoever stands on it gets the stand cover / accuracy bonus (cover.platform). */
const RAMPART: CombatTileTraits = { blocksSight: true, cover: null, standPlatform: true };
/** PR-S S2 CMB-05 gate: blocks sight (open leaves are drawing only, MAP-81). */
const GATE: CombatTileTraits = { blocksSight: true, cover: null, standPlatform: false };

export const COMBAT_CONFIG: CombatConfig = {
  pointBlankMaxTiles: 2,
  accuracy: {
    skillBaselineLevel: 5,
    skillAccuracyPerLevel: 0.02,
  },
  smoke: {
    intoSmokeAccuracyPenalty: 0.5,
    fromSmokeAccuracyPenalty: 0.15,
  },
  cover: {
    barricade: 0.6,
    platform: 0.25,
    platformAccuracyBonus: 0.15,
    debris: 0.4,
    furniture: 0.25,
    tree: 0.3,
    ruin: 0.45,
  },
  prd: {
    solveIterations: 64,
  },
  damage: {
    armorConstant: 100,
    penetrationCap: 0.6,
  },
  weapons: {
    pistol: {
      damage: 10,
      shotsPerCycle: 1,
      cycleTicks: 14,
      rangeTiles: 12,
      penetration: 0,
      damageKind: 'physical',
      ammoPerShot: 1,
      accuracy: { pointBlank: 0.85, near: 0.85, nearTiles: 5, far: 0.7 },
      usesShootingSkill: true,
      coverIgnore: 0,
      giantMultiplier: 1,
      structureDamage: 10,
    },
    carbine: {
      damage: 9,
      shotsPerCycle: 3,
      cycleTicks: 22,
      rangeTiles: 18,
      penetration: 0,
      damageKind: 'physical',
      ammoPerShot: 1,
      accuracy: { pointBlank: 0.9, near: 0.9, nearTiles: 5, far: 0.7 },
      usesShootingSkill: true,
      coverIgnore: 0,
      giantMultiplier: 1,
      structureDamage: 9,
    },
    huntingRifle: {
      damage: 32,
      shotsPerCycle: 1,
      cycleTicks: 40,
      rangeTiles: 30,
      penetration: 0.35,
      damageKind: 'physical',
      ammoPerShot: 2,
      accuracy: { pointBlank: 0.375, near: 0.75, nearTiles: 6, far: 0.75 },
      usesShootingSkill: true,
      coverIgnore: 0.5,
      giantMultiplier: 2,
      structureDamage: 32,
    },
    smg: {
      damage: 6,
      shotsPerCycle: 3,
      cycleTicks: 15,
      rangeTiles: 8,
      penetration: 0,
      damageKind: 'physical',
      ammoPerShot: 1,
      accuracy: { pointBlank: 0.85, near: 0.75, nearTiles: 4, far: 0.45 },
      usesShootingSkill: true,
      coverIgnore: 0,
      giantMultiplier: 1,
      structureDamage: 6,
    },
    emergencyStrike: {
      damage: 5,
      shotsPerCycle: 1,
      cycleTicks: 15,
      rangeTiles: 1.5,
      penetration: 0,
      damageKind: 'physical',
      ammoPerShot: 0,
      accuracy: { pointBlank: 0.85, near: 0.85, nearTiles: 1.5, far: 0.85 },
      usesShootingSkill: false,
      coverIgnore: 0,
      giantMultiplier: 1,
      structureDamage: 5,
    },
    // 개편 R7 CMB-101 [T] the siege ram's contact strike: short reach, heavy structure damage (≈ 4× a carbine cycle).
    ramStrike: {
      damage: 10,
      shotsPerCycle: 1,
      cycleTicks: 30,
      rangeTiles: 1.5,
      penetration: 0,
      damageKind: 'physical',
      ammoPerShot: 0,
      accuracy: { pointBlank: 0.8, near: 0.8, nearTiles: 1.5, far: 0.8 },
      usesShootingSkill: false,
      coverIgnore: 0,
      giantMultiplier: 1,
      structureDamage: 60,
    },
  },
  ammo: {
    standard: { penetrationBonus: 0, damageMultiplier: 1, disruptTicks: 0, stocked: false },
    armorPiercing: { penetrationBonus: 0.2, damageMultiplier: 1, disruptTicks: 0, stocked: false },
    // PR-W3-3B CMB-27 EMP round (director option A, 2026-12-10): damage x0.55, no penetration bonus, a hit disrupts a
    // bio target's gear for 1.5 real seconds = Math.round(1.5 x ticksPerRealSecond1x 10) = 15 ticks (pinned against
    // SIM_CONFIG in combatConfig.test.ts — this file cannot import worldConfig). Drawn from the shared stock.
    emp: { penetrationBonus: 0, damageMultiplier: 0.55, disruptTicks: 15, stocked: true },
  },
  armor: {
    workwear: { slot: 'body', defense: { physical: 0, heat: 0 } },
    lightArmor: { slot: 'body', defense: { physical: 25, heat: 10 } },
    lightHelmet: { slot: 'helmet', defense: { physical: 25, heat: 10 } },
  },
  enemies: {
    vagrantRaider: {
      line: 'shooter',
      weapon: 'pistol',
      ammo: 'standard',
      armor: ['workwear'],
      shootingLevel: 2,
      baseEhp: 95,
      healthScale: W2_LONG_FIGHT_ENEMY_HEALTH,
      tags: ['bio'],
      giant: false,
      retreat: 'vagrantIndividual',
      commander: false,
      threatRank: 1,
    },
    raiderAssault: {
      line: 'assault',
      weapon: 'smg',
      ammo: 'standard',
      armor: ['workwear'],
      shootingLevel: 4,
      baseEhp: 95,
      healthScale: W2_LONG_FIGHT_ENEMY_HEALTH,
      tags: ['bio'],
      giant: false,
      retreat: 'wave',
      commander: false,
      threatRank: 4,
    },
    raiderShooter: {
      line: 'shooter',
      weapon: 'carbine',
      ammo: 'standard',
      armor: ['workwear'],
      shootingLevel: 4,
      baseEhp: 95,
      healthScale: W2_LONG_FIGHT_ENEMY_HEALTH,
      tags: ['bio'],
      giant: false,
      retreat: 'wave',
      commander: false,
      threatRank: 3,
    },
    raiderSupport: {
      line: 'support',
      weapon: 'pistol',
      ammo: 'standard',
      armor: ['workwear'],
      shootingLevel: 3,
      baseEhp: 95,
      healthScale: W2_LONG_FIGHT_ENEMY_HEALTH,
      tags: ['bio'],
      giant: false,
      retreat: 'wave',
      commander: false,
      threatRank: 1,
    },
    // PR-W3-3B OQ-334 1st tuning (sim:combat with carbine defenders): light armour + helmet and 1.6x health put the
    // commander-kill benefit at Δ ≈ −0.19 (BNC-21 band −0.25 ~ −0.10; workwear x1 gave −0.49 — focusing him won alone).
    raiderCommander: {
      line: 'support',
      weapon: 'pistol',
      ammo: 'standard',
      armor: ['lightArmor', 'lightHelmet'],
      shootingLevel: 4,
      baseEhp: 95,
      healthScale: 1.6 * W2_LONG_FIGHT_ENEMY_HEALTH,
      tags: ['bio'],
      giant: false,
      retreat: 'wave',
      commander: true,
      threatRank: 2,
    },
    // 개편 R7 CMB-100 [T] siege ram (파성추): siege line, siegeEngine tag (R6 spells: EMP stun-immune, rampart pulse long
    // stun), giant, heavy (health scale), no shooting skill. Only relay waves bring it (STY-79 siegeShare).
    siegeRam: {
      line: 'siege',
      weapon: 'ramStrike',
      ammo: 'standard',
      armor: ['lightArmor', 'lightHelmet'],
      shootingLevel: 0,
      baseEhp: 180,
      healthScale: 2.5 * W2_LONG_FIGHT_ENEMY_HEALTH,
      tags: ['siegeEngine'],
      giant: true,
      retreat: 'wave',
      commander: false,
      threatRank: 3,
    },
  },
  morale: {
    colonistBaseEhp: 95,
    retreatMoraleLoss: 0.6,
    commanderKillMoraleLoss: 0.2,
    mopUpPowerRatio: 0.3,
  },
  pressure: {
    noTargetTicks: 60,
    advanceTiles: 2,
  },
  // PR-R CMB-46: breakable tile entry cost = 1 + maxHp × costPerHp (CMB-40~42 contact breach 🗑).
  breach: {
    costPerHp: 0.1,
  },
  repairLock: {
    ticks: 40,
  },
  support: {
    pulses: {
      weakPulse: { cost: 250, radius: 3, cooldownTicks: 150 },
      strongPulse: { cost: 700, radius: 6, cooldownTicks: 450 },
    },
    disruption: {
      accuracyPenalty: 0.3,
      durationTicks: 30,
    },
  },
  personalSmoke: {
    radius: 2.5,
    durationTicks: 60,
  },
  // 개편 R6 CMB-80~86 1막 3종 [기지 지원] spells (SSOT Q8-2; [T] initial values within the lock ranges).
  spells: {
    empPulse: {
      kind: 'empPulse',
      cost: 250,
      cooldownTicks: 150,
      rangeTiles: 12,
      radius: 3,
      damage: 12,
      stunTicks: 9,
      slowTicks: 35,
      slowPenalty: 0.3,
    },
    rampartPulse: {
      kind: 'rampartPulse',
      cost: 700,
      cooldownTicks: 450,
      segmentLength: 8,
      effectRadius: 3,
      damage: 52,
      knockbackTiles: 2,
      infantryStunTicks: 20,
      siegeStunTicks: 45,
      slowTicks: 35,
      slowPenalty: 0.3,
    },
    emergencyReinforce: {
      kind: 'emergencyReinforce',
      cost: 350,
      cooldownTicks: 270,
      segmentLength: 8,
      durationTicks: 70,
      structureDamageMultiplier: 0.35,
    },
  },
  // 개편 R6 CMB-93~95 self-tend: 4.5 s -> 2.0 s by medicine skill (SSOT Q5-3).
  selfTend: { maxTicks: 45, minTicks: 20 },
  // PR-W3-2A CMB-05 grid table (1B classification — OQ-334). Rows absent = empty tile.
  // - sight: walls, doors, impassable natural objects (rock, steel vein,
  //   bedrock). Passable objects (orbital beam node, hatch) and ruins do not block sight.
  // - cover: barricade / debris / tree / ruin (overhaul R0 deletes the sandbag); impassable non-embedded buildings = furniture.
  // - platform: PR-S S2 the rampart top (standPlatform — the firing platform row is removed, OQ-336 decision 8). Ramparts
  //   and gates block sight, so only a shooter standing ON the outer row sees outside (CMB-10 excludes both ends).
  //   PR-R: no breachable column — enemy break HP comes from BuildConfig maxHp (CMB-05).
  grid: {
    structures: {
      wall: { blocksSight: true, cover: null, standPlatform: false },
      door: { blocksSight: true, cover: null, standPlatform: false },
      barricade: { blocksSight: false, cover: 'barricade', standPlatform: false },
      // PR-S S2 CMB-05: rampart = sight blocker you stand on (firing step), gate = sight blocker (closed leaves).
      rampartWood: RAMPART,
      rampartStone: RAMPART,
      rampartSteel: RAMPART,
      gateWood: GATE,
      gateStone: GATE,
      gateSteel: GATE,
    },
    buildings: {
      powerPanel: FURNITURE,
      woodGenerator: FURNITURE,
      solarPanel: FURNITURE,
      battery: FURNITURE,
      hvac: FURNITURE,
      electricStove: FURNITURE,
      researchBench: FURNITURE,
      combatLocker: FURNITURE,
      alarmRadar: FURNITURE,
      // 개편 R7 MAP-127: the relay is impassable furniture cover like every solid building (CMB-05).
      oldWorldRelay: FURNITURE,
    },
    objects: {
      rockHill: NATURAL_SIGHT_BLOCK,
      steelVein: NATURAL_SIGHT_BLOCK,
      bedrock: NATURAL_SIGHT_BLOCK,
      tree: { blocksSight: false, cover: 'tree', standPlatform: false },
      ruin: { blocksSight: false, cover: 'ruin', standPlatform: false },
      debris: { blocksSight: false, cover: 'debris', standPlatform: false },
    },
  },
};
