/**
 * CMB config spec (PR-W3-1 1B) — the ONLY place the combat.md §6 values are pinned. Every other combat test derives its
 * numbers from COMBAT_CONFIG. GREEN before phase 2 (config only).
 */
import { describe, expect, it } from 'vitest';
import { W2_LONG_FIGHT_ENEMY_HEALTH } from '../../data/combatConfig';
import { COMBAT_WORLD_CONFIG } from '../../data/combatWorldConfig';
import { POWER_CONFIG } from '../../data/powerConfig';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { AMMO_KIND_IDS, ARMOR_IDS, ARMOR_SLOTS, BASE_SUPPORT_KINDS, ENEMY_KIND_IDS, WEAPON_IDS } from './types';
import type { WeaponId } from './types';
import { cfg } from './testHelpers';

describe('[F]/[T] combat.md §6 values', () => {
  it('point blank, skill, smoke, PRD, damage constants', () => {
    expect(cfg.pointBlankMaxTiles).toBe(2);
    expect(cfg.accuracy).toEqual({ skillBaselineLevel: 5, skillAccuracyPerLevel: 0.02 });
    expect(cfg.smoke).toEqual({ intoSmokeAccuracyPenalty: 0.5, fromSmokeAccuracyPenalty: 0.15 });
    expect(cfg.prd).toEqual({ solveIterations: 64 });
    expect(cfg.damage).toEqual({ armorConstant: 100, penetrationCap: 0.6 });
  });

  it('CMB-12 cover table', () => {
    // overhaul R0 (MAP-92): the sandbag row is deleted.
    expect(cfg.cover).toEqual({
      barricade: 0.6,
      platform: 0.25,
      platformAccuracyBonus: 0.15,
      debris: 0.4,
      furniture: 0.25,
      tree: 0.3,
      ruin: 0.45,
    });
  });

  it('CMB-24 week-3 weapons', () => {
    const row = (w: WeaponId) => {
      const s = cfg.weapons[w];
      return [s.damage, s.shotsPerCycle, s.cycleTicks, s.rangeTiles, s.penetration, s.ammoPerShot, s.accuracy, s.usesShootingSkill, s.coverIgnore, s.giantMultiplier];
    };
    expect(row('pistol')).toEqual([10, 1, 14, 12, 0, 1, { pointBlank: 0.85, near: 0.85, nearTiles: 5, far: 0.7 }, true, 0, 1]);
    expect(row('carbine')).toEqual([9, 3, 22, 18, 0, 1, { pointBlank: 0.9, near: 0.9, nearTiles: 5, far: 0.7 }, true, 0, 1]);
    expect(row('huntingRifle')).toEqual([32, 1, 40, 30, 0.35, 2, { pointBlank: 0.375, near: 0.75, nearTiles: 6, far: 0.75 }, true, 0.5, 2]);
    expect(row('smg')).toEqual([6, 3, 15, 8, 0, 1, { pointBlank: 0.85, near: 0.75, nearTiles: 4, far: 0.45 }, true, 0, 1]);
    expect(row('emergencyStrike')).toEqual([5, 1, 15, 1.5, 0, 0, { pointBlank: 0.85, near: 0.85, nearTiles: 1.5, far: 0.85 }, false, 0, 1]);
    // Week 3: every weapon is physical (thermal / EMP weapons are 4th week / act 2 — CMB-23).
    for (const w of WEAPON_IDS) expect(cfg.weapons[w].damageKind, w).toBe('physical');
  });

  it('PR-R CMB-47 [T] structureDamage per shot = the weapon base damage (pistol 10 · carbine 9 · rifle 32 · smg 6 · strike 5)', () => {
    expect(Object.fromEntries(WEAPON_IDS.map((w) => [w, cfg.weapons[w].structureDamage]))).toEqual({
      pistol: 10,
      carbine: 9,
      huntingRifle: 32,
      smg: 6,
      emergencyStrike: 5,
      // 개편 R7 CMB-101 [T] the siege ram's contact strike (≈ 4× a carbine cycle).
      ramStrike: 60,
    });
  });

  it('CMB-25 ammo and CMB-26 armour', () => {
    expect(cfg.ammo).toEqual({
      standard: { penetrationBonus: 0, damageMultiplier: 1, disruptTicks: 0, stocked: false },
      armorPiercing: { penetrationBonus: 0.2, damageMultiplier: 1, disruptTicks: 0, stocked: false },
      // PR-W3-3B CMB-27 EMP round (director option A, 2026-12-10).
      emp: { penetrationBonus: 0, damageMultiplier: 0.55, disruptTicks: 15, stocked: true },
    });
    expect(cfg.armor).toEqual({
      workwear: { slot: 'body', defense: { physical: 0, heat: 0 } },
      lightArmor: { slot: 'body', defense: { physical: 25, heat: 10 } },
      lightHelmet: { slot: 'helmet', defense: { physical: 25, heat: 10 } },
    });
  });

  it('CMB-30 act-1 roster', () => {
    const rows = Object.fromEntries(
      ENEMY_KIND_IDS.map((k) => {
        const e = cfg.enemies[k];
        return [k, [e.line, e.weapon, e.shootingLevel, e.threatRank, e.retreat, e.commander]];
      }),
    );
    expect(rows).toEqual({
      vagrantRaider: ['shooter', 'pistol', 2, 1, 'vagrantIndividual', false],
      raiderAssault: ['assault', 'smg', 4, 4, 'wave', false],
      raiderShooter: ['shooter', 'carbine', 4, 3, 'wave', false],
      raiderSupport: ['support', 'pistol', 3, 1, 'wave', false],
      raiderCommander: ['support', 'pistol', 4, 2, 'wave', true],
      // 개편 R7 CMB-100 [T] the siege ram.
      siegeRam: ['siege', 'ramStrike', 0, 3, 'wave', false],
    });
    expect([
      cfg.enemies.siegeRam.ammo,
      cfg.enemies.siegeRam.armor,
      cfg.enemies.siegeRam.baseEhp,
      cfg.enemies.siegeRam.healthScale,
      cfg.enemies.siegeRam.tags,
      cfg.enemies.siegeRam.giant,
    ]).toEqual(['standard', ['lightArmor', 'lightHelmet'], 180, 2.5 * W2_LONG_FIGHT_ENEMY_HEALTH, ['siegeEngine'], true]);
    // 가속 W2 시험 (director 2026-12-13): the temporary long-fight multiplier [T 3.5] on every raider kind's healthScale.
    expect(W2_LONG_FIGHT_ENEMY_HEALTH).toBe(3.5);
    for (const k of ENEMY_KIND_IDS) {
      if (k === 'raiderCommander' || k === 'siegeRam') continue;
      const e = cfg.enemies[k];
      expect([e.ammo, e.armor, e.baseEhp, e.healthScale, e.tags, e.giant], k).toEqual([
        'standard',
        ['workwear'],
        95,
        W2_LONG_FIGHT_ENEMY_HEALTH,
        ['bio'],
        false,
      ]);
    }
    // PR-W3-3B OQ-334 1st tuning: the commander wears light armour + helmet and is 1.6x as tough (commander Δ KPI band).
    const c = cfg.enemies.raiderCommander;
    expect([c.ammo, c.armor, c.baseEhp, c.healthScale, c.tags, c.giant]).toEqual([
      'standard',
      ['lightArmor', 'lightHelmet'],
      95,
      1.6 * W2_LONG_FIGHT_ENEMY_HEALTH,
      ['bio'],
      false,
    ]);
  });

  it('morale / pressure / breach (PR-R costPerHp) / repair lock / support / personal smoke; no gate (PR-R 🗑)', () => {
    expect(cfg.morale).toEqual({ colonistBaseEhp: 95, retreatMoraleLoss: 0.6, commanderKillMoraleLoss: 0.2, mopUpPowerRatio: 0.3 });
    expect(cfg.pressure).toEqual({ noTargetTicks: 60, advanceTiles: 2 });
    // PR-R CMB-46 [T 0.1]: the CMB-40~42 widths are gone (contact breach abolished).
    expect(cfg.breach).toEqual({ costPerHp: 0.1 });
    expect(cfg.repairLock).toEqual({ ticks: 40 });
    expect(cfg.support).toEqual({
      pulses: {
        weakPulse: { cost: 250, radius: 3, cooldownTicks: 150 },
        strongPulse: { cost: 700, radius: 6, cooldownTicks: 450 },
      },
      disruption: { accuracyPenalty: 0.3, durationTicks: 30 },
    });
    expect(cfg.personalSmoke).toEqual({ radius: 2.5, durationTicks: 60 });
    // PR-R CMB-60·61 abolished: no gate block.
    expect('gate' in cfg).toBe(false);
  });
});

describe('PR-W3-3B CMB-27 EMP round invariants', () => {
  it('disruptTicks = 1.5 real seconds at 1x; only EMP is stocked; the world fallback is an unstocked kind', () => {
    expect(cfg.ammo.emp.disruptTicks).toBe(Math.round(1.5 * WORLD_CONFIG.ticksPerRealSecond1x));
    expect(AMMO_KIND_IDS).toEqual(['standard', 'armorPiercing', 'emp']);
    expect(AMMO_KIND_IDS.filter((k) => cfg.ammo[k].stocked)).toEqual(['emp']);
    expect(COMBAT_WORLD_CONFIG.fallbackAmmo).toBe('standard');
    expect(cfg.ammo[COMBAT_WORLD_CONFIG.fallbackAmmo].stocked).toBe(false);
  });
});

describe('config invariants (CMB-02 data-driven registries)', () => {
  it('registry keys = the id lists', () => {
    expect(Object.keys(cfg.weapons).sort()).toEqual([...WEAPON_IDS].sort());
    expect(Object.keys(cfg.ammo).sort()).toEqual([...AMMO_KIND_IDS].sort());
    expect(Object.keys(cfg.armor).sort()).toEqual([...ARMOR_IDS].sort());
    expect(Object.keys(cfg.enemies).sort()).toEqual([...ENEMY_KIND_IDS].sort());
    expect(Object.keys(cfg.support.pulses).sort()).toEqual([...BASE_SUPPORT_KINDS].sort());
  });

  it('CMB-13 anchors: probabilities in [0, 1] and D0 < nearTiles < range for every weapon that reaches past D0', () => {
    const d0 = cfg.pointBlankMaxTiles;
    for (const w of WEAPON_IDS) {
      const s = cfg.weapons[w];
      for (const v of [s.accuracy.pointBlank, s.accuracy.near, s.accuracy.far]) {
        expect(v, w).toBeGreaterThanOrEqual(0);
        expect(v, w).toBeLessThanOrEqual(1);
      }
      if (s.rangeTiles > d0) {
        expect(s.accuracy.nearTiles, w).toBeGreaterThan(d0);
        expect(s.accuracy.nearTiles, w).toBeLessThan(s.rangeTiles);
      }
      expect(s.shotsPerCycle, w).toBeGreaterThanOrEqual(1);
      expect(s.cycleTicks, w).toBeGreaterThan(0);
      expect(s.coverIgnore, w).toBeGreaterThanOrEqual(0);
      expect(s.coverIgnore, w).toBeLessThanOrEqual(1);
    }
  });

  it('CMB-24 the emergency strike: no ammo, no skill, 8-neighbour reach; every other weapon uses ammo', () => {
    const e = cfg.weapons.emergencyStrike;
    expect(e.ammoPerShot).toBe(0);
    expect(e.usesShootingSkill).toBe(false);
    expect(e.rangeTiles).toBeGreaterThanOrEqual(Math.SQRT2);
    expect(e.rangeTiles).toBeLessThan(2);
    // 개편 R7 CMB-101: the siege ram's contact strike is enemy-only and uses no ammo either.
    for (const w of WEAPON_IDS) if (w !== 'emergencyStrike' && w !== 'ramStrike') expect(cfg.weapons[w].ammoPerShot, w).toBeGreaterThan(0);
    expect(cfg.weapons.ramStrike.ammoPerShot).toBe(0);
    expect(cfg.weapons.ramStrike.usesShootingSkill).toBe(false);
  });

  it('CMB-26 overhaul R1: every armour piece sits in a body or helmet slot (no per-part coverage)', () => {
    expect(ARMOR_SLOTS).toEqual(['body', 'helmet']);
    for (const a of ARMOR_IDS) {
      expect(ARMOR_SLOTS).toContain(cfg.armor[a].slot);
      expect(Object.keys(cfg.armor[a]).sort()).toEqual(['defense', 'slot']);
    }
  });

  it('CMB-30 roster: exactly one commander kind, only the vagrant retreats individually, enemy weapons exist', () => {
    expect(ENEMY_KIND_IDS.filter((k) => cfg.enemies[k].commander)).toEqual(['raiderCommander']);
    expect(ENEMY_KIND_IDS.filter((k) => cfg.enemies[k].retreat === 'vagrantIndividual')).toEqual(['vagrantRaider']);
    for (const k of ENEMY_KIND_IDS) {
      expect(WEAPON_IDS, k).toContain(cfg.enemies[k].weapon);
      expect(cfg.enemies[k].baseEhp, k).toBeGreaterThan(0);
    }
  });

  it('PR-R CMB-46 / 47 positive break cost and structure damage; CMB-50 strong pulse costs more, reaches farther, cools longer and fits one battery', () => {
    expect(cfg.breach.costPerHp).toBeGreaterThan(0);
    for (const w of WEAPON_IDS) expect(cfg.weapons[w].structureDamage, w).toBeGreaterThan(0);
    const { weakPulse: weak, strongPulse: strong } = cfg.support.pulses;
    expect(strong.cost).toBeGreaterThan(weak.cost);
    expect(strong.radius).toBeGreaterThan(weak.radius);
    expect(strong.cooldownTicks).toBeGreaterThan(weak.cooldownTicks);
    // OQ-320: one full battery (above its 20% reserve) can pay for a strong pulse.
    const b = POWER_CONFIG.batteries.battery!;
    expect(strong.cost).toBeLessThanOrEqual(b.capacity * (1 - b.supportReserveRatio));
  });
});
