/**
 * CMB-16 / 17 / 20~22 / 24 / 25 — part roll, damage formula, defence tracks, EMP tags, emergency strike, resolveShot
 * (PR-W3-1 1B RED).
 */
import { describe, expect, it } from 'vitest';
import { BODY_PART_IDS } from '../health/types';
import { createRng, nextFloat, nextWeighted } from '../rng';
import {
  computeArmorByPart,
  computeHitChance,
  computeHitDamage,
  getDefenseTrack,
  getEffectiveCover,
  getHealthDamageKind,
  resolveEmpEffect,
  resolveShot,
  rollHitOutcome,
  rollHitPart,
  selectAttackWeapon,
} from './index';
import type { ArmorByPart, CombatConfig, HitDamageInput, ShotInput } from './types';
import { cfg, gridFingerprint, hcfg, makeGrid, NO_ARMOR, seeds, shooter, target, tileAt } from './testHelpers';

const K = cfg.damage.armorConstant;
const exposedWeights = BODY_PART_IDS.map((p) => hcfg.parts[p].hitWeight.exposed);
const coveredWeights = BODY_PART_IDS.map((p) => hcfg.parts[p].hitWeight.covered);

describe('CMB-16 rollHitPart — one nextWeighted over BODY_PART_IDS, exposed / covered column', () => {
  it('cover 0 → exposed column, cover > 0 → covered column; exactly one draw', () => {
    for (const rng of seeds(200)) {
      const e = nextWeighted(rng, exposedWeights);
      const c = nextWeighted(rng, coveredWeights);
      expect(rollHitPart(0, rng, hcfg)).toEqual({ part: BODY_PART_IDS[e.value], rng: e.rng });
      expect(rollHitPart(cfg.cover.barricade, rng, hcfg)).toEqual({ part: BODY_PART_IDS[c.value], rng: c.rng });
      expect(rollHitPart(0.01, rng, hcfg)).toEqual({ part: BODY_PART_IDS[c.value], rng: c.rng });
    }
  });
});

describe('CMB-21 computeArmorByPart / getDefenseTrack', () => {
  it('sums the pieces covering each part, per track', () => {
    expect(computeArmorByPart([], cfg)).toEqual(NO_ARMOR);
    expect(computeArmorByPart(['workwear'], cfg)).toEqual(NO_ARMOR);
    const body = cfg.armor.lightArmor.defense;
    const helm = cfg.armor.lightHelmet.defense;
    expect(computeArmorByPart(['lightArmor', 'lightHelmet'], cfg)).toEqual({
      eye: helm,
      head: helm,
      torso: body,
      arm: body,
      leg: body,
    });
    const doubled = computeArmorByPart(['lightArmor', 'workwear', 'lightArmor'], cfg);
    expect(doubled.torso).toEqual({ physical: 2 * body.physical, heat: 2 * body.heat });
    expect(doubled.head).toEqual({ physical: 0, heat: 0 });
  });

  it('physical → physical armour, thermal → heat shielding, emp → no track', () => {
    expect(getDefenseTrack('physical')).toBe('physical');
    expect(getDefenseTrack('thermal')).toBe('heat');
    expect(getDefenseTrack('emp')).toBeNull();
  });
});

describe('CMB-22 health damage kind and EMP tags', () => {
  it('physical → physical, thermal → burn, emp → null', () => {
    expect(getHealthDamageKind('physical')).toBe('physical');
    expect(getHealthDamageKind('thermal')).toBe('burn');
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
  const armor = (physical: number, heat = 0): ArmorByPart => ({ ...NO_ARMOR, torso: { physical, heat } });
  const hit = (patch: Partial<HitDamageInput> = {}): HitDamageInput => ({
    weapon: 'pistol',
    ammo: 'standard',
    effectiveCover: 0,
    part: 'torso',
    target: target(),
    ...patch,
  });

  it('no cover, no armour → base damage', () => {
    expect(computeHitDamage(hit(), cfg)).toBe(cfg.weapons.pistol.damage);
  });

  it('base × ammo × (1 − c(1 − coverIgnore)) × K / (K + def(1 − pen)) × giant', () => {
    const c = cfg.cover.barricade;
    const def = cfg.armor.lightArmor.defense.physical;
    expect(computeHitDamage(hit({ effectiveCover: c, target: target({ armorByPart: armor(def) }) }), cfg)).toBeCloseTo(
      cfg.weapons.pistol.damage * (1 - c) * (K / (K + def)),
      12,
    );
    const rifle = cfg.weapons.huntingRifle;
    const pen = Math.min(cfg.damage.penetrationCap, rifle.penetration + cfg.ammo.armorPiercing.penetrationBonus);
    expect(
      computeHitDamage(
        hit({ weapon: 'huntingRifle', ammo: 'armorPiercing', effectiveCover: c, target: target({ armorByPart: armor(def), giant: true }) }),
        cfg,
      ),
    ).toBeCloseTo(
      rifle.damage * cfg.ammo.armorPiercing.damageMultiplier * (1 - c * (1 - rifle.coverIgnore)) * (K / (K + def * (1 - pen))) * rifle.giantMultiplier,
      12,
    );
  });

  it('defence is read for the hit part only', () => {
    const def = 40;
    expect(computeHitDamage(hit({ part: 'head', target: target({ armorByPart: armor(def) }) }), cfg)).toBe(cfg.weapons.pistol.damage);
  });

  it('penetration is capped; ammo multiplier applies; giant multiplier only from the weapon', () => {
    const ammoHeavy: CombatConfig = {
      ...cfg,
      ammo: { ...cfg.ammo, armorPiercing: { penetrationBonus: 0.9, damageMultiplier: 1.5, disruptTicks: 0, stocked: false } },
    };
    const def = 50;
    const p = cfg.weapons.pistol;
    expect(computeHitDamage(hit({ ammo: 'armorPiercing', target: target({ armorByPart: armor(def) }) }), ammoHeavy)).toBeCloseTo(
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
      computeHitDamage(hit({ weapon: 'emergencyStrike', ammo, target: target({ armorByPart: armor(def) }) }), ammoHeavy);
    expect(strike('armorPiercing')).toBeCloseTo(strike('standard'), 12);
    expect(strike('standard')).toBeCloseTo(cfg.weapons.emergencyStrike.damage * (K / (K + def)), 12);
  });

  it('thermal uses the heat track; emp deals 0 HP in week 3', () => {
    const thermal: CombatConfig = { ...cfg, weapons: { ...cfg.weapons, pistol: { ...cfg.weapons.pistol, damageKind: 'thermal' } } };
    const emp: CombatConfig = { ...cfg, weapons: { ...cfg.weapons, pistol: { ...cfg.weapons.pistol, damageKind: 'emp' } } };
    const a = armor(80, 10);
    expect(computeHitDamage(hit({ target: target({ armorByPart: a }) }), thermal)).toBeCloseTo(cfg.weapons.pistol.damage * (K / (K + 10)), 12);
    expect(computeHitDamage(hit({ target: target({ armorByPart: a }) }), emp)).toBe(0);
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
    target: target({ tile: at(9, 1), armorByPart: computeArmorByPart(['lightArmor', 'lightHelmet'], cfg) }),
    grid: makeGrid(['.'.repeat(W), '........B' + '.'.repeat(W - 9), '.'.repeat(W)]),
    smokeAreas: [],
    tick: 0,
    prdEnabled: true,
    ...patch,
  });

  it('blocked shots are not fired and draw nothing (rng and counter returned as-is)', () => {
    const rng = createRng(3);
    const out = resolveShot(shot({ target: target({ tile: at(cfg.weapons.pistol.rangeTiles + 1, 0) }) }), rng, cfg, hcfg);
    expect(out).toEqual({ fired: false, blocker: 'outOfRange', rng, prdStreak: 2 });
    expect(out.rng).toBe(rng);
    const blocked = resolveShot(shot({ grid }), rng, cfg, hcfg);
    expect(blocked).toEqual({ fired: false, blocker: 'noLineOfSight', rng, prdStreak: 2 });
  });

  it('fired: cover → p → one hit roll → one part roll on a hit → damage, with a shotResolved draft', () => {
    let hits = 0;
    let misses = 0;
    for (const rng of seeds(120)) {
      for (const faction of ['colonist', 'enemy'] as const) {
        const input = shot({ shooter: shooter({ tile: at(0, 1), prdStreak: 2, faction }) });
        const out = resolveShot(input, rng, cfg, hcfg);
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
          const part = rollHitPart(cover, roll.rng, hcfg);
          const amount = computeHitDamage(
            { weapon: 'pistol', ammo: 'standard', effectiveCover: cover, part: part.part, target: input.target },
            cfg,
          );
          expect(out.part).toBe(part.part);
          expect(out.damage).toEqual({ part: part.part, amount, damageKind: 'physical', healthKind: 'physical' });
          expect(out.rng).toEqual(part.rng);
          expect(out.event).toEqual({
            kind: 'shotResolved',
            payload: {
              shooterId: 'c1',
              targetId: 'e1',
              weapon: 'pistol',
              p: out.p,
              hit: true,
              part: part.part,
              damage: amount,
              prdStreak: faction === 'colonist' ? 2 : null,
            },
          });
        } else {
          misses++;
          expect(out.part).toBeNull();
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
              part: null,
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

  it('point blank ignores the cover for both the part column and the damage', () => {
    const input = shot({ shooter: shooter({ tile: at(7, 1) }) });
    for (const rng of seeds(60)) {
      const out = resolveShot(input, rng, cfg, hcfg);
      if (!out.fired) throw new Error('expected a fired shot');
      expect(out.effectiveCover).toBe(0);
      if (out.hit) {
        const after = nextFloat(rng).rng;
        expect(out.part).toBe(BODY_PART_IDS[nextWeighted(after, exposedWeights).value]);
      }
    }
  });

  it('PRD OFF resets the colonist counter; prdEnabled does not change an enemy shot', () => {
    for (const rng of seeds(40)) {
      const off = resolveShot(shot({ prdEnabled: false }), rng, cfg, hcfg);
      if (!off.fired) throw new Error('expected a fired shot');
      expect(off.prdStreak).toBe(0);
      const enemy = shooter({ tile: at(0, 1), faction: 'enemy', prdStreak: 0 });
      expect(resolveShot(shot({ shooter: enemy, prdEnabled: false }), rng, cfg, hcfg)).toEqual(
        resolveShot(shot({ shooter: enemy, prdEnabled: true }), rng, cfg, hcfg),
      );
    }
  });

  it('deterministic and never mutates its input', () => {
    const input = shot();
    const before = JSON.stringify({ ...input, grid: gridFingerprint(input.grid) });
    const rng = createRng(99);
    expect(resolveShot(input, rng, cfg, hcfg)).toEqual(resolveShot(input, rng, cfg, hcfg));
    expect(JSON.stringify({ ...input, grid: gridFingerprint(input.grid) })).toBe(before);
    expect(rng).toEqual(createRng(99));
  });
});
