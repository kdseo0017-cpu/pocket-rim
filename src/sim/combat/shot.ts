/**
 * CMB-17 one resolved shot (PR-W3-1).
 *
 * Pure functions: the only randomness is the injected `RngState` (one hit roll in `./prd`, one injury roll on a hit), inputs are never mutated and every number comes from the injected `CombatConfig`.
 */

import { nextFloat } from '../rng';
import type { RngState } from '../rng/types';
import { computeHitChance, getShotBlocker } from './accuracy';
import { computeHitDamage, getHealthDamageKind } from './damage';
import { rollHitOutcome } from './prd';
import { getEffectiveCover, tileDistance } from './sight';
import type { CombatConfig, ShotInput, ShotResolution } from './types';

/**
 * CMB-17 one shot in order: blocker (no draw) → distance / effective cover → p → hit roll → injury roll (hit only) →
 * damage, plus the CMB-70 `shotResolved` draft.
 */
export function resolveShot(
  input: ShotInput,
  rng: RngState,
  config: CombatConfig,
): ShotResolution {
  const { shooter, target } = input;

  const blocker = getShotBlocker(input.grid, shooter.tile, target.tile, shooter.weapon, config);
  if (blocker !== null) return { fired: false, blocker, rng, prdStreak: shooter.prdStreak };

  const distance = tileDistance(input.grid.width, shooter.tile, target.tile);
  const effectiveCover = getEffectiveCover(input.grid, shooter.tile, target.tile, config);
  const p = computeHitChance(
    { shooter, targetTile: target.tile, grid: input.grid, smokeAreas: input.smokeAreas, tick: input.tick },
    config,
  );
  const roll = rollHitOutcome(
    { p, faction: shooter.faction, prdEnabled: input.prdEnabled, prdStreak: shooter.prdStreak },
    rng,
    config,
  );

  /** CMB-70 payload `m`: the input streak for colonists, null for enemies. */
  const eventStreak = shooter.faction === 'colonist' ? shooter.prdStreak : null;

  if (!roll.hit) {
    return {
      fired: true,
      distance,
      effectiveCover,
      p,
      hit: false,
      damage: null,
      prdStreak: roll.prdStreak,
      rng: roll.rng,
      event: {
        kind: 'shotResolved',
        payload: {
          shooterId: shooter.id,
          targetId: target.id,
          weapon: shooter.weapon,
          p,
          hit: false,
          damage: 0,
          prdStreak: eventStreak,
        },
      },
    };
  }

  const injury = nextFloat(roll.rng);
  const amount = computeHitDamage(
    { weapon: shooter.weapon, ammo: shooter.ammo, effectiveCover, target },
    config,
  );
  const damageKind = config.weapons[shooter.weapon].damageKind;

  return {
    fired: true,
    distance,
    effectiveCover,
    p,
    hit: true,
    damage: { amount, damageKind, healthKind: getHealthDamageKind(damageKind), injuryRoll: injury.value },
    prdStreak: roll.prdStreak,
    rng: injury.rng,
    event: {
      kind: 'shotResolved',
      payload: {
        shooterId: shooter.id,
        targetId: target.id,
        weapon: shooter.weapon,
        p,
        hit: true,
        damage: amount,
        prdStreak: eventStreak,
      },
    },
  };
}
