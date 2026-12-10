/**
 * CMB-20~22 / 24 damage, defence tracks, EMP tags and the emergency strike (PR-W3-1).
 *
 * Pure functions: every number comes from the injected `CombatConfig` (`src/data/combatConfig.ts`), inputs are never
 * mutated and the only randomness lives in the caller's `RngState` (none is drawn here).
 */

import type { BodyPartId } from '../health/types';
import type {
  AmmoKindId,
  ArmorByPart,
  ArmorId,
  CombatConfig,
  DamageKind,
  DefenseTrack,
  EmpEffect,
  EmpTargetTag,
  HealthDamageKind,
  HitDamageInput,
  WeaponId,
} from './types';

/** CMB-21 damage kind → defence track ('emp' has no track). */
const DEFENSE_TRACK: Readonly<Record<DamageKind, DefenseTrack | null>> = {
  physical: 'physical',
  thermal: 'heat',
  emp: null,
};

/** CMB-22 damage kind → health damage kind ('emp' deals no HP damage in week 3). */
const HEALTH_DAMAGE_KIND: Readonly<Record<DamageKind, HealthDamageKind | null>> = {
  physical: 'physical',
  thermal: 'burn',
  emp: null,
};

/** CMB-22 tag precedence, highest first: empShield > shield > machine > bio. */
const EMP_PRECEDENCE: readonly (readonly [EmpTargetTag, EmpEffect])[] = [
  ['empShield', 'immune'],
  ['shield', 'shieldDamage'],
  ['machine', 'machineDamage'],
  ['bio', 'disrupt'],
];

/** CMB-21 per-part defence: Σ over every listed piece whose `covers` include the part, per track. */
export function computeArmorByPart(armor: readonly ArmorId[], config: CombatConfig): ArmorByPart {
  const byPart: Record<BodyPartId, { physical: number; heat: number }> = {
    eye: { physical: 0, heat: 0 },
    head: { physical: 0, heat: 0 },
    torso: { physical: 0, heat: 0 },
    arm: { physical: 0, heat: 0 },
    leg: { physical: 0, heat: 0 },
  };

  for (const id of armor) {
    const spec = config.armor[id];
    for (const part of spec.covers) {
      const defense = byPart[part];
      defense.physical += spec.defense.physical;
      defense.heat += spec.defense.heat;
    }
  }
  return byPart;
}

/** CMB-21 physical → physical armour, thermal → heat shielding, emp → no defence track. */
export function getDefenseTrack(kind: DamageKind): DefenseTrack | null {
  return DEFENSE_TRACK[kind];
}

/** CMB-22 physical → physical, thermal → burn, emp → no HP damage kind. */
export function getHealthDamageKind(kind: DamageKind): HealthDamageKind | null {
  return HEALTH_DAMAGE_KIND[kind];
}

/** CMB-22 EMP outcome by tag precedence (empShield > shield > machine > bio); no matching tag → null. */
export function resolveEmpEffect(tags: readonly EmpTargetTag[]): EmpEffect | null {
  for (const [tag, effect] of EMP_PRECEDENCE) {
    if (tags.includes(tag)) return effect;
  }
  return null;
}

/**
 * CMB-20 damage of one hit: base × ammo × (1 − c(1 − coverIgnore)) × K / (K + max(0, def(1 − pen))) × giant.
 * Ammo-less weapons (emergency strike) ignore the ammo kind; emp deals 0 HP damage in week 3.
 */
export function computeHitDamage(input: HitDamageInput, config: CombatConfig): number {
  const weapon = config.weapons[input.weapon];
  const usesAmmo = weapon.ammoPerShot > 0;
  const ammoMult = usesAmmo ? config.ammo[input.ammo].damageMultiplier : 1;
  const ammoPenetration = usesAmmo ? config.ammo[input.ammo].penetrationBonus : 0;

  const pen = Math.min(config.damage.penetrationCap, weapon.penetration + ammoPenetration);
  const track = getDefenseTrack(weapon.damageKind);
  if (track === null) return 0;

  const defence = input.target.armorByPart[input.part][track];
  const k = config.damage.armorConstant;
  const armorFactor = k / (k + Math.max(0, defence * (1 - pen)));
  const coverFactor = 1 - input.effectiveCover * (1 - weapon.coverIgnore);
  const giant = input.target.giant ? weapon.giantMultiplier : 1;

  return weapon.damage * ammoMult * coverFactor * armorFactor * giant;
}

/**
 * CMB-27 (PR-W3-3B) on-hit disruption ticks of (weapon, ammo) against a target with `tags`: the ammo's disruptTicks when
 * the weapon uses ammo and the CMB-22 outcome is 'disrupt', else 0.
 */
export function getAmmoHitDisruptTicks(
  weapon: WeaponId,
  ammo: AmmoKindId,
  tags: readonly EmpTargetTag[],
  config: CombatConfig,
): number {
  if (config.weapons[weapon].ammoPerShot <= 0) return 0;
  return resolveEmpEffect(tags) === 'disrupt' ? config.ammo[ammo].disruptTicks : 0;
}

/** CMB-24 'emergencyStrike' when the weapon needs ammo and the stock is too low, else the weapon. */
export function selectAttackWeapon(weapon: WeaponId, ammoStock: number, config: CombatConfig): WeaponId {
  const spec = config.weapons[weapon];
  if (spec.ammoPerShot > 0 && ammoStock < spec.ammoPerShot) return 'emergencyStrike';
  return weapon;
}
