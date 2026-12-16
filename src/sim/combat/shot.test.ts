/**
 * CMB-17 / 18 / 20~22 / 24 / 25 — armour profile, damage formula, defence tracks, EMP tags, emergency strike,
 * resolveShot with the injury roll, shot cycle ticks (PR-W3-1 1B RED; overhaul R1: CMB-16 part roll deleted).
 */
import { describe, expect, it } from 'vitest';
import { createRng, nextFloat } from '../rng';
import {
  computeArmorProfile,
  computeHitChance,
  computeHitDamage,
  getDefenseTrack,
  getEffectiveCover,
  getHealthDamageKind,
  getShotCycleTicks,
  resolveEmpEffect,
  resolveShot,
  rollHitOutcome,
  selectAttackWeapon,
} from './index';
import { WEAPON_IDS } from './types';
import type { CombatConfig, HitDamageInput, ShotInput } from './types';
import { armorProfile, cfg, gridFingerprint, hcfg, makeGrid, NO_ARMOR, seeds, shooter, target, tileAt } from './testHelpers';

const K = cfg.damage.armorConstant;

describe('CMB-21 computeArmorProfile / getDefenseTrack (overhaul R1 — simple sum)', () => {
  it('defense = Σ every worn piece per track; slotPhysical = physical Σ per slot', () => {
    expect(computeArmorProfile([], cfg)).toEqual(NO_ARMOR);
    expect(computeArmorProfile(['workwear'], cfg)).toEqual(NO_ARMOR);
    const body = cfg.armor.lightArmor.defense;
    const helm = cfg.armor.lightHelmet.defense;
    expect(computeArmorProfile(['lightArmor', 'lightHelmet'], cfg)).toEqual({
      defense: { physical: body.physical + helm.physical, heat: body.heat + helm.heat },
      slotPhysical: { body: body.physical, helmet: helm.physical },
    });
    expect(computeArmorProfile(['lightHelmet'], cfg)).toEqual({
      defense: helm,
      slotPhysical: { body: 0, helmet: helm.physical },
    });
    const doubled = computeArmorProfile(['lightArmor', 'workwear', 'lightArmor'], cfg);
    expect(doubled).toEqual({
      defense: { physical: 2 * body.physical, heat: 2 * body.heat },
      slotPhysical: { body: 2 * body.physical, helmet: 0 },
    });
  });

  it('physical → physical armour, thermal → heat shielding, emp → no track', () => {
    expect(getDefenseTrack('physical')).toBe('physical');
    expect(getDefenseTrack('thermal')).toBe('heat');
    expect(getDefenseTrack('emp')).toBeNull();
  });
});

describe('CMB-18 getShotCycleTicks (overhaul R1 — arm fracture fire-rate penalty)', () => {
  it('no penalty → the weapon cycleTicks', () => {
    for (const w of WEAPON_IDS) expect(getShotCycleTicks(w, 0, cfg), w).toBe(cfg.weapons[w].cycleTicks);
  });

  it('penalty → max(1, round(cycleTicks / (1 − penalty)))', () => {
    const pen = hcfg.severeInjury.effect.arm.fireRate;
    for (const w of WEAPON_IDS) {
      const c = cfg.weapons[w].cycleTicks;
      expect(getShotCycleTicks(w, pen, cfg), w).toBe(Math.max(1, Math.round(c / (1 - pen))));
    }
  });

  it('a penalty never shortens the cycle', () => {
    for (const w of WEAPON_IDS) {
      expect(getShotCycleTicks(w, hcfg.severeInjury.effect.arm.fireRate, cfg), w).toBeGreaterThanOrEqual(cfg.weapons[w].cycleTicks);
    }
  });
});

describe('CMB-22 health damage kind and EMP tags', () => {
  it('physical → physical, thermal → thermal (overhaul R1 rename), emp → null', () => {
    expect(getHealthDamageKind('physical')).toBe('physical');
    expect(getHealthDamageKind('thermal')).toBe('thermal');
    expect(getHealthDamageKind('emp')).toBeNull();
  });

  it('precedence empShield > shield > machine > bio; no tag → null', () => {
    expect(resolveEmpEffect(['bio'])).toBe('disrupt');
    expect(resolveEmpEffect(['machine', 'bio'])).toBe('machineDamage');
    expect(resolveEmpEffect(['bio', 'shield', 'machine'])).toBe('shieldDamage');
    expect(resolveEmpEffect(['bio', 'machine', 'shield', 'empShield'])).toBe('immune');
    expect(resolveEmpEffect(['empShield'])).toBe('immune');
    expect(resolveEmpEffect([])).toBeNull();
  });
});

describe('CMB-20 computeHitDamage', () => {
  const armor = (physical: number, heat = 0) => armorProfile(physical, heat);
  const hit = (patch: Partial<HitDamageInput> = {}): HitDamageInput => ({
    weapon: 'pistol',
    ammo: 'standard',
    effectiveCover: 0,
    target: target(),
    ...patch,
  });

  it('no cover, no armour → base damage', () => {
    expect(computeHitDamage(hit(), cfg)).toBe(cfg.weapons.pistol.damage);
  });

  it('base × ammo × (1 − c(1 − coverIgnore)) × K / (K + def(1 − pen)) × giant', () => {
    const c = cfg.cover.barricade;
    const def = cfg.armor.lightArmor.defense.physical;
    expect(computeHitDamage(hit({ effectiveCover: c, target: target({ armor: armor(def) }) }), cfg)).toBeCloseTo(
      cfg.weapons.pistol.damage * (1 - c) * (K / (K + def)),
      12,
    );
    const rifle = cfg.weapons.huntingRifle;
    const pen = Math.min(cfg.damage.penetrationCap, rifle.penetration + cfg.ammo.armorPiercing.penetrationBonus);
    expect(
      computeHitDamage(
        hit({ weapon: 'huntingRifle', ammo: 'armorPiercing', effectiveCover: c, target: target({ armor: armor(def), giant: true }) }),
        cfg,
      ),
    ).toBeCloseTo(
      rifle.damage * cfg.ammo.armorPiercing.damageMultiplier * (1 - c * (1 - rifle.coverIgnore)) * (K / (K + def * (1 - pen))) * rifle.giantMultiplier,
      12,
    );
  });

  it('overhaul R1: defence is the summed track of the whole profile (slotPhysical is not read)', () => {
    const def = 40;
    const lopsided = armorProfile(def, 0, { body: 0, helmet: 0 });
    expect(computeHitDamage(hit({ target: target({ armor: lopsided }) }), cfg)).toBeCloseTo(
      cfg.weapons.pistol.damage * (K / (K + def)),
      12,
    );
  });

  it('penetration is capped; ammo multiplier applies; giant multiplier only from the weapon', () => {
    const ammoHeavy: CombatConfig = {
      ...cfg,
      ammo: { ...cfg.ammo, armorPiercing: { penetrationBonus: 0.9, damageMultiplier: 1.5, disruptTicks: 0, stocked: false } },
    };
    const def = 50;
    const p = cfg.weapons.pistol;
    expect(computeHitDamage(hit({ ammo: 'armorPiercing', target: target({ armor: armor(def) }) }), ammoHeavy)).toBeCloseTo(
      p.damage * 1.5 * (K / (K + def * (1 - cfg.damage.penetrationCap))),
      12,
    );
    expect(computeHitDamage(hit({ target: target({ giant: true }) }), cfg)).toBe(p.damage * p.giantMultiplier);
  });

  it('weapons without ammo (emergency strike) ignore the ammo kind', () => {
    const ammoHeavy: CombatConfig = {
      ...cfg,
      ammo: { ...cfg.ammo, armorPiercing: { penetrationBonus: 0.5, damageMultiplier: 3, disruptTicks: 0, stocked: false } },
    };
    const def = 25;
    const strike = (ammo: 'standard' | 'armorPiercing') =>
      computeHitDamage(hit({ weapon: 'emergencyStrike', ammo, target: target({ armor: armor(def) }) }), ammoHeavy);
    expect(strike('armorPiercing')).toBeCloseTo(strike('standard'), 12);
    expect(strike('standard')).toBeCloseTo(cfg.weapons.emergencyStrike.damage * (K / (K + def)), 12);
  });

  it('thermal uses the heat track; emp deals 0 HP in week 3', () => {
    const thermal: CombatConfig = { ...cfg, weapons: { ...cfg.weapons, pistol: { ...cfg.weapons.pistol, damageKind: 'thermal' } } };
    const emp: CombatConfig = { ...cfg, weapons: { ...cfg.weapons, pistol: { ...cfg.weapons.pistol, damageKind: 'emp' } } };
    const a = armor(80, 10);
    expect(computeHitDamage(hit({ target: target({ armor: a }) }), thermal)).toBeCloseTo(cfg.weapons.pistol.damage * (K / (K + 10)), 12);
    expect(computeHitDamage(hit({ target: target({ armor: a }) }), emp)).toBe(0);
  });
});

describe('CMB-24 selectAttackWeapon — emergency strike when out of ammo', () => {
  it('stock < ammoPerShot → emergencyStrike, otherwise the weapon; the strike itself never needs ammo', () => {
    expect(selectAttackWeapon('pistol', 0, cfg)).toBe('emergencyStrike');
    expect(selectAttackWeapon('pistol', cfg.weapons.pistol.ammoPerShot, cfg)).toBe('pistol');
    const rifle = cfg.weapons.huntingRifle.ammoPerShot;
    expect(selectAttackWeapon('huntingRifle', rifle - 1, cfg)).toBe('emergencyStrike');
    expect(selectAttackWeapon('huntingRifle', rifle, cfg)).toBe('huntingRifle');
    expect(selectAttackWeapon('emergencyStrike', 0, cfg)).toBe('emergencyStrike');
  });
});

describe('CMB-17 resolveShot', () => {
  const W = 20;
  const grid = makeGrid(['.'.repeat(W), '.....W..B' + '.'.repeat(W - 9), '.'.repeat(W)]);
  const at = (x: number, y: number): number => tileAt(W, x, y);
  const shot = (patch: Partial<ShotInput> = {}): ShotInput => ({
    shooter: shooter({ tile: at(0, 1), prdStreak: 2 }),
    target: target({ tile: at(9, 1), armor: computeArmorProfile(['lightArmor', 'lightHelmet'], cfg) }),
    grid: makeGrid(['.'.repeat(W), '........B' + '.'.repeat(W - 9), '.'.repeat(W)]),
    smokeAreas: [],
    tick: 0,
    prdEnabled: true,
    ...patch,
  });

  it('blocked shots are not fired and draw nothing (rng and counter returned as-is)', () => {
    const rng = createRng(3);
    const out = resolveShot(shot({ target: target({ tile: at(cfg.weapons.pistol.rangeTiles + 1, 0) }) }), rng, cfg);
    expect(out).toEqual({ fired: false, blocker: 'outOfRange', rng, prdStreak: 2 });
    expect(out.rng).toBe(rng);
    const blocked = resolveShot(shot({ grid }), rng, cfg);
    expect(blocked).toEqual({ fired: false, blocker: 'noLineOfSight', rng, prdStreak: 2 });
  });

  it('fired: cover → p → one hit roll → one injury-roll nextFloat on a hit → damage, with a shotResolved draft', () => {
    let hits = 0;
    let misses = 0;
    for (const rng of seeds(120)) {
      for (const faction of ['colonist', 'enemy'] as const) {
        const input = shot({ shooter: shooter({ tile: at(0, 1), prdStreak: 2, faction }) });
        const out = resolveShot(input, rng, cfg);
        if (!out.fired) throw new Error('expected a fired shot');
        const cover = getEffectiveCover(input.grid, input.shooter.tile, input.target.tile, cfg);
        const p = computeHitChance(
          { shooter: input.shooter, targetTile: input.target.tile, grid: input.grid, smokeAreas: input.smokeAreas, tick: input.tick },
          cfg,
        );
        const roll = rollHitOutcome({ p, faction, prdEnabled: true, prdStreak: 2 }, rng, cfg);
        expect(out.distance).toBe(9);
        expect(out.effectiveCover).toBe(cfg.cover.barricade);
        expect(out.effectiveCover).toBe(cover);
        expect(out.p).toBeCloseTo(p, 12);
        expect(out.hit).toBe(roll.hit);
        expect(out.prdStreak).toBe(roll.prdStreak);
        if (roll.hit) {
          hits++;
          const injury = nextFloat(roll.rng);
          const amount = computeHitDamage({ weapon: 'pistol', ammo: 'standard', effectiveCover: cover, target: input.target }, cfg);
          expect(out.damage).toEqual({ amount, damageKind: 'physical', healthKind: 'physical', injuryRoll: injury.value });
          expect(out.damage!.injuryRoll).toBeGreaterThanOrEqual(0);
          expect(out.damage!.injuryRoll).toBeLessThan(1);
          expect(out.rng).toEqual(injury.rng);
          expect(out.event).toEqual({
            kind: 'shotResolved',
            payload: {
              shooterId: 'c1',
              targetId: 'e1',
              weapon: 'pistol',
              p: out.p,
              hit: true,
              damage: amount,
              prdStreak: faction === 'colonist' ? 2 : null,
            },
          });
        } else {
          misses++;
          expect(out.damage).toBeNull();
          expect(out.rng).toEqual(roll.rng);
          expect(out.event).toEqual({
            kind: 'shotResolved',
            payload: {
              shooterId: 'c1',
              targetId: 'e1',
              weapon: 'pistol',
              p: out.p,
              hit: false,
              damage: 0,
              prdStreak: faction === 'colonist' ? 2 : null,
            },
          });
        }
      }
    }
    expect(hits).toBeGreaterThan(0);
    expect(misses).toBeGreaterThan(0);
  });

  it('point blank ignores the cover for the damage; the injury roll is still one nextFloat after the hit roll', () => {
    const input = shot({ shooter: shooter({ tile: at(7, 1) }) });
    for (const rng of seeds(60)) {
      const out = resolveShot(input, rng, cfg);
      if (!out.fired) throw new Error('expected a fired shot');
      expect(out.effectiveCover).toBe(0);
      if (out.hit) {
        const after = nextFloat(rng).rng;
        expect(out.damage!.injuryRoll).toBe(nextFloat(after).value);
        expect(out.damage!.amount).toBeCloseTo(
          computeHitDamage({ weapon: 'pistol', ammo: 'standard', effectiveCover: 0, target: input.target }, cfg),
          12,
        );
      }
    }
  });

  it('a hit consumes exactly two draws, a miss one (same per-shot consumption as the old part roll)', () => {
    for (const rng of seeds(60)) {
      const out = resolveShot(shot(), rng, cfg);
      if (!out.fired) throw new Error('expected a fired shot');
      const one = nextFloat(rng).rng;
      expect(out.rng).toEqual(out.hit ? nextFloat(one).rng : one);
    }
  });

  it('PRD OFF resets the colonist counter; prdEnabled does not change an enemy shot', () => {
    for (const rng of seeds(40)) {
      const off = resolveShot(shot({ prdEnabled: false }), rng, cfg);
      if (!off.fired) throw new Error('expected a fired shot');
      expect(off.prdStreak).toBe(0);
      const enemy = shooter({ tile: at(0, 1), faction: 'enemy', prdStreak: 0 });
      expect(resolveShot(shot({ shooter: enemy, prdEnabled: false }), rng, cfg)).toEqual(
        resolveShot(shot({ shooter: enemy, prdEnabled: true }), rng, cfg),
      );
    }
  });

  it('deterministic and never mutates its input', () => {
    const input = shot();
    const before = JSON.stringify({ ...input, grid: gridFingerprint(input.grid) });
    const rng = createRng(99);
    expect(resolveShot(input, rng, cfg)).toEqual(resolveShot(input, rng, cfg));
    expect(JSON.stringify({ ...input, grid: gridFingerprint(input.grid) })).toBe(before);
    expect(rng).toEqual(createRng(99));
  });
});
