/**
 * CMB-20~22 / 24 damage, defence tracks, EMP tags and the emergency strike (PR-W3-1).
 *
 * PHASE-1 COMPILE STUB (PR-W3-1 1단계): placeholder bodies so that `npm run typecheck` stays at 0 errors while the RED
 * tests describe the contract (`docs/spec/combat.md`). The phase-2 worker replaces every body.
 */

import type {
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

const ZERO_DEFENSE = { physical: 0, heat: 0 } as const;

/** CMB-21 (stub: 0 on every part). */
export function computeArmorByPart(_armor: readonly ArmorId[], _config: CombatConfig): ArmorByPart {
  return { eye: ZERO_DEFENSE, head: ZERO_DEFENSE, torso: ZERO_DEFENSE, arm: ZERO_DEFENSE, leg: ZERO_DEFENSE };
}

/** CMB-21 (stub: null). */
export function getDefenseTrack(_kind: DamageKind): DefenseTrack | null {
  return null;
}

/** CMB-22 (stub: null). */
export function getHealthDamageKind(_kind: DamageKind): HealthDamageKind | null {
  return null;
}

/** CMB-22 (stub: null). */
export function resolveEmpEffect(_tags: readonly EmpTargetTag[]): EmpEffect | null {
  return null;
}

/** CMB-20 (stub: 0). */
export function computeHitDamage(_input: HitDamageInput, _config: CombatConfig): number {
  return 0;
}

/** CMB-24 (stub: the weapon unchanged). */
export function selectAttackWeapon(weapon: WeaponId, _ammoStock: number, _config: CombatConfig): WeaponId {
  return weapon;
}
