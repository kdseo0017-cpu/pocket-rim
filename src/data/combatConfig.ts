import type { CombatConfig, CombatTileTraits } from '../sim/combat/types';

/**
 * Combat core values (CMB, PR-W3-1). SSOT: `docs/spec/combat.md` §6.
 *
 * [F] fixed by the GDD / director decisions:
 * - shooting skill baseline level 5 (OQ-301); wave retreat at 60% morale loss (OQ-305); auto mop-up below 30% of the
 *   ally power (UX-12); pressure advance after 6 s (60 ticks) without a target, 2 flow-field steps (OQ-328)
 * - anti-cheese B: minimum passage width 3, contact breach 3 tiles (OQ-317)
 * - personal smoke radius 2.5 tiles for 6 s (60 ticks) (director PR-W3-1); gate half-disc radius 9 (OQ-306)
 * - PRD C(p) bisection 64 steps (AST-21, mathematical constant)
 *
 * [T] tunable initial values (v0.6 table — PR #3 `data/combat_constants.json` — and PR-W3-1 1B candidates, OQ-333):
 * - point blank <= 2 tiles, +2%p per shooting level, armour K 100, penetration cap 0.60, smoke −50% / −15%
 * - cover: sandbag 0.45, barricade 0.60, platform 0.25 (+15% accuracy), debris 0.40, furniture 0.25, tree 0.30,
 *   ruin 0.45
 * - weapons pistol / carbine / hunting rifle (v0.6), enemy smg and emergency strike (1B candidates)
 * - armour: light armour / helmet physical 25, heat 10; enemy base eHP 95 (GDD §2-4)
 * - commander kill −20%p (OQ-330 0.20~0.25); repair lock 40 ticks (OQ-317 3~5 s)
 * - pulses: weak 25 🔋 r3 cooldown 150 ticks, strong 70 🔋 r6 cooldown 450 ticks (OQ-320); disruption −30% for 3 s
 */
/**
 * 가속 W2 시험 (director 2026-12-13, "전투를 길게 — 적이 더 오래 버티는 임시 기본값", not a balance pass): every raider
 * kind's `healthScale` is multiplied by this one value (CMB-71 scaleHealthConfig: part max HP and pain thresholds).
 * [T] 3.5 — `?preset=raid` 1x, muster only (BALANCE_BENCH M5 method, headless seed 1): first shot -> raid end 17.6 s at
 * 1 -> 118.6 s (target 90~120 s). Side effect: with muster only, the 4 defenders are all down 57~101 s after start
 * (gunfire ~56 s, then the "아군 전멸" card while the raiders bleed / retreat); 3.0 -> 39.8 s with 2 down (a win).
 * Applies to real raids too (intended). Set back to 1 to restore the pre-W2 fights.
 */
export const W2_LONG_FIGHT_ENEMY_HEALTH = 3.5;

/** CMB-05 shared rows (PR-W3-2A): impassable player furniture / wall-embedded building / impassable natural object. */
const FURNITURE: CombatTileTraits = { blocksSight: false, cover: 'furniture', standPlatform: false, breachable: true };
const WALL_EMBEDDED: CombatTileTraits = { blocksSight: true, cover: null, standPlatform: false, breachable: true };
const NATURAL_SIGHT_BLOCK: CombatTileTraits = { blocksSight: true, cover: null, standPlatform: false, breachable: false };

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
    sandbag: 0.45,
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
    workwear: { covers: ['torso', 'arm', 'leg'], defense: { physical: 0, heat: 0 } },
    lightArmor: { covers: ['torso', 'arm', 'leg'], defense: { physical: 25, heat: 10 } },
    lightHelmet: { covers: ['head', 'eye'], defense: { physical: 25, heat: 10 } },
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
  breach: {
    minPassageWidth: 3,
    detonationWidth: 3,
  },
  repairLock: {
    ticks: 40,
  },
  support: {
    pulses: {
      weakPulse: { cost: 25, radius: 3, cooldownTicks: 150 },
      strongPulse: { cost: 70, radius: 6, cooldownTicks: 450 },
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
  gate: {
    halfDiscRadius: 9,
    // PR-W3-2A CMB-61 (OQ-306): open ratio >= 40% and >= 45 open tiles of the eligible half disc.
    minOpenRatio: 0.4,
    minOpenTiles: 45,
  },
  // PR-W3-2A CMB-05 grid table (1B classification — OQ-334). Rows absent = empty tile.
  // - sight: walls, doors, wall-embedded buildings (cooler / vent), impassable natural objects (rock, steel vein,
  //   bedrock). Passable objects (orbital beam node, hatch) and ruins do not block sight.
  // - cover: sandbag / barricade / debris / tree / ruin; impassable non-embedded buildings = furniture.
  // - platform: firing platform. breachable: player-built impassable features (walls, doors, barricade, buildings).
  grid: {
    structures: {
      wall: { blocksSight: true, cover: null, standPlatform: false, breachable: true },
      door: { blocksSight: true, cover: null, standPlatform: false, breachable: true },
      // Director 2026-12-09 (CMB-05 / CMB-42): sandbags stay walkable but are breachable — a wall / barricade blast
      // whose 3 tiles cross a sandbag destroys it too (it becomes debris). Being passable it is never a contact tile.
      sandbag: { blocksSight: false, cover: 'sandbag', standPlatform: false, breachable: true },
      barricade: { blocksSight: false, cover: 'barricade', standPlatform: false, breachable: true },
      firingPlatform: { blocksSight: false, cover: null, standPlatform: true, breachable: false },
    },
    buildings: {
      powerPanel: FURNITURE,
      woodGenerator: FURNITURE,
      solarPanel: FURNITURE,
      battery: FURNITURE,
      cooler: WALL_EMBEDDED,
      heater: FURNITURE,
      vent: WALL_EMBEDDED,
      electricStove: FURNITURE,
      researchBench: FURNITURE,
      lamp: FURNITURE,
      table: FURNITURE,
      combatLocker: FURNITURE,
      alarmRadar: FURNITURE,
    },
    objects: {
      rockHill: NATURAL_SIGHT_BLOCK,
      steelVein: NATURAL_SIGHT_BLOCK,
      bedrock: NATURAL_SIGHT_BLOCK,
      tree: { blocksSight: false, cover: 'tree', standPlatform: false, breachable: false },
      ruin: { blocksSight: false, cover: 'ruin', standPlatform: false, breachable: false },
      debris: { blocksSight: false, cover: 'debris', standPlatform: false, breachable: false },
    },
  },
};
