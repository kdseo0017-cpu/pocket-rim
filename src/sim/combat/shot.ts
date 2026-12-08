/**
 * CMB-16 / CMB-17 hit-part roll and one resolved shot (PR-W3-1).
 *
 * Pure functions: the only randomness is the injected `RngState` (one weighted draw for the part, one hit roll in
 * `./prd`), inputs are never mutated and every number comes from the injected `CombatConfig` / `HealthConfig`.
 */

import { BODY_PART_IDS } from '../health/types';
import type { HealthConfig } from '../health/types';
import { nextWeighted } from '../rng';
import type { RngState } from '../rng/types';
import { computeHitChance, getShotBlocker } from './accuracy';
import { computeHitDamage, getHealthDamageKind } from './damage';
import { rollHitOutcome } from './prd';
import { getEffectiveCover, tileDistance } from './sight';
import type { CombatConfig, PartRollResult, ShotInput, ShotResolution } from './types';

/** CMB-16 one nextWeighted draw over BODY_PART_IDS: exposed column at cover 0, covered column at cover > 0. */
export function rollHitPart(effectiveCover: number, rng: RngState, healthConfig: HealthConfig): PartRollResult {
  const covered = effectiveCover > 0;
  const weights = BODY_PART_IDS.map((part) =>
    covered ? healthConfig.parts[part].hitWeight.covered : healthConfig.parts[part].hitWeight.exposed,
  );

  const draw = nextWeighted(rng, weights);
  const part = BODY_PART_IDS[draw.value];
  // Unreachable: nextWeighted returns an index of the weights array.
  if (part === undefined) throw new RangeError(`part index ${draw.value} outside BODY_PART_IDS`);
  return { part, rng: draw.rng };
}

/**
 * CMB-17 one shot in order: blocker (no draw) → distance / effective cover → p → hit roll → part roll (hit only) →
 * damage, plus the CMB-70 `shotResolved` draft.
 */
export function resolveShot(
  input: ShotInput,
  rng: RngState,
  config: CombatConfig,
  healthConfig: HealthConfig,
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
      part: null,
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
          part: null,
          damage: 0,
          prdStreak: eventStreak,
        },
      },
    };
  }

  const partRoll = rollHitPart(effectiveCover, roll.rng, healthConfig);
  const part = partRoll.part;
  const amount = computeHitDamage(
    { weapon: shooter.weapon, ammo: shooter.ammo, effectiveCover, part, target },
    config,
  );
  const damageKind = config.weapons[shooter.weapon].damageKind;

  return {
    fired: true,
    distance,
    effectiveCover,
    p,
    hit: true,
    part,
    damage: { part, amount, damageKind, healthKind: getHealthDamageKind(damageKind) },
    prdStreak: roll.prdStreak,
    rng: partRoll.rng,
    event: {
      kind: 'shotResolved',
      payload: {
        shooterId: shooter.id,
        targetId: target.id,
        weapon: shooter.weapon,
        p,
        hit: true,
        part,
        damage: amount,
        prdStreak: eventStreak,
      },
    },
  };
}
