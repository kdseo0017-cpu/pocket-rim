import { describe, expect, it } from 'vitest';
import combat from '../../data/combat_constants.json';
import { HEALTH_CONFIG } from './healthConfig';
import { BODY_PART_IDS } from '../sim/health/types';

/**
 * SSOT guard: `data/combat_constants.json` is the single source of truth for combat & health numbers.
 * These tests make sure the typed configs and the JSON never drift apart, and that the JSON itself
 * stays internally consistent (the Python balance simulator relies on the same invariants).
 */
describe('combat_constants.json ↔ HEALTH_CONFIG', () => {
  it('body part numbers come from the JSON', () => {
    for (const id of BODY_PART_IDS) {
      const j = combat.bodyParts[id];
      const c = HEALTH_CONFIG.parts[id];
      expect(c.maxHp).toBe(j.maxHp);
      expect(c.bleedWeight).toBe(j.bleedWeight);
      expect(c.painPerLostHp).toBe(j.painPerLostHp);
    }
  });

  it('structural values kept in TS agree with the JSON', () => {
    for (const id of BODY_PART_IDS) {
      const j: { destroyedEffect: string; incapacitatesWhenDestroyed?: boolean } = combat.bodyParts[id];
      expect(HEALTH_CONFIG.parts[id].destroyedEffect).toBe(j.destroyedEffect);
      expect(HEALTH_CONFIG.parts[id].incapacitatesWhenDestroyed).toBe(j.incapacitatesWhenDestroyed ?? false);
    }
  });

  it('blood and pain numbers come from the JSON', () => {
    expect(HEALTH_CONFIG.blood.maxBloodLoss).toBe(combat.blood.maxBloodLoss);
    expect(HEALTH_CONFIG.blood.incapacitationRatio).toBe(combat.blood.incapacitationRatio);
    expect(HEALTH_CONFIG.blood.naturalRecoveryPerHour).toBe(combat.blood.naturalRecoveryPerHour);
    expect(HEALTH_CONFIG.blood.bedRestRecoveryMultiplier).toBe(combat.blood.bedRestRecoveryMultiplier);
    expect(HEALTH_CONFIG.pain.thresholds).toEqual(combat.pain.thresholds);
  });
});

describe('combat_constants.json internal consistency', () => {
  it('hit shares sum to 1 for both exposed and cover profiles', () => {
    const parts = Object.values(combat.bodyParts);
    const sum = (k: 'exposed' | 'cover') => parts.reduce((a, p) => a + p.hitShare[k], 0);
    expect(sum('exposed')).toBeCloseTo(1, 9);
    expect(sum('cover')).toBeCloseTo(1, 9);
  });

  it('colonistEhp matches the value derived from pain weights and cover hit shares (±1)', () => {
    const parts = Object.values(combat.bodyParts);
    const painPerDamage = parts.reduce((a, p) => a + p.hitShare.cover * p.painPerLostHp, 0);
    const derived = combat.pain.thresholds.extreme / painPerDamage;
    expect(Math.abs(derived - combat.simulation.colonistEhp)).toBeLessThan(1);
  });

  it('pain thresholds are strictly increasing', () => {
    const t = combat.pain.thresholds;
    expect(t.minor).toBeLessThan(t.moderate);
    expect(t.moderate).toBeLessThan(t.extreme);
  });

  it('every weapon has a known role and every upgrade kit points at an existing weapon', () => {
    const roles = Object.keys(combat.roles);
    for (const w of Object.values(combat.weapons)) {
      expect(roles).toContain(w.role);
      expect(w.penetration).toBeLessThanOrEqual(combat.damageFormula.penetrationCap);
    }
    for (const kit of Object.values(combat.upgradeKits)) {
      expect(Object.keys(combat.weapons)).toContain(kit.base);
    }
  });

  it('armor has exactly 7 pieces (4 body + 3 helmets) with non-decreasing defense by tier', () => {
    const pieces = Object.values(combat.armor);
    expect(pieces).toHaveLength(7);
    for (const slot of ['body', 'helmet'] as const) {
      const bySlot = pieces.filter((p) => p.slot === slot).sort((a, b) => a.tier - b.tier);
      for (let i = 1; i < bySlot.length; i++) {
        expect(bySlot[i]!.physical).toBeGreaterThanOrEqual(bySlot[i - 1]!.physical);
        expect(bySlot[i]!.energy).toBeGreaterThanOrEqual(bySlot[i - 1]!.energy);
      }
    }
  });

  it('ammo grades raise penetration monotonically and stay under the cap', () => {
    const a = combat.ammo;
    expect(a.standard.penetrationBonus).toBeLessThan(a.armor_piercing.penetrationBonus);
    expect(a.armor_piercing.penetrationBonus).toBeLessThan(a.alloy.penetrationBonus);
    expect(a.alloy.penetrationBonus).toBeLessThanOrEqual(combat.damageFormula.penetrationCap);
  });

  it('weapon count is 7 plus 2 upgrade kits', () => {
    expect(Object.keys(combat.weapons)).toHaveLength(7);
    expect(Object.keys(combat.upgradeKits)).toHaveLength(2);
  });
});
