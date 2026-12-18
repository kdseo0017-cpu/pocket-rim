/**
 * CMB-18 shot cycle · CMB-37 enemy FSM · CMB-38 target selection (PR-W3-2A). SSOT: docs/spec/combat.md.
 *
 * Pure functions: inputs are never mutated, the only randomness is the injected `RngState` (ARCH-01 / ARCH-05) and
 * every number comes from the injected configs.
 */

import { applyDamage, evaluateHealth } from '../health';
import type { HealthState } from '../health/types';
import type { RngState } from '../rng/types';
import { getShotBlocker } from './accuracy';
import { planPressureAdvance, stepEnemyPressure } from './pressure';
import { resolveShot } from './shot';
import { tileDistance } from './sight';
import type {
  CombatConfig,
  CombatEventDraft,
  CombatGrid,
  EnemyDecision,
  EnemyDecisionInput,
  ShotCycleInput,
  ShotCycleResult,
  TargetCandidate,
  TargetPolicy,
  TargetShooter,
  WeaponId,
} from './types';

/** CMB-37 enemy state transition, first matching rule wins (retreat → target → assault path → approach → pressure). */
export function decideEnemyState(input: EnemyDecisionInput, config: CombatConfig): EnemyDecision {
  // 1. Retreat is terminal and wins over everything.
  if (input.shouldRetreat || input.state === 'retreat') {
    return { state: 'retreat', pressure: input.pressure, advancePath: [] };
  }

  // 2. A shootable target → skirmish, the pressure timer resets (CMB-36).
  if (input.hasShootableTarget) {
    return { state: 'skirmish', pressure: stepEnemyPressure(input.pressure, true, config).state, advancePath: [] };
  }

  // 3. Assault keeps following its remaining advance path.
  if (input.state === 'assault' && input.advancePath.length > 0) {
    return { state: 'assault', pressure: input.pressure, advancePath: input.advancePath };
  }

  // 4. Approach keeps approaching along the flow field — while the field still has a next tile. 개편 R8 (batch-sim
  //    finding): at the end of the field (the hatch reached, or unreachable) with no target an approaching enemy used to
  //    stand forever and the raid never ended; it now falls through to the CMB-36 pressure rule (5).
  if (input.state === 'approach' && (input.field.nextTile[input.tile] ?? -1) >= 0) {
    return { state: 'approach', pressure: input.pressure, advancePath: [] };
  }

  // 5. Skirmish / finished assault: step the pressure timer; an advance fires a new path.
  const step = stepEnemyPressure(input.pressure, false, config);
  if (step.advance) {
    return { state: 'assault', pressure: step.state, advancePath: planPressureAdvance(input.field, input.tile, config) };
  }
  return { state: 'skirmish', pressure: step.state, advancePath: [] };
}

/** CMB-38 nearest shootable hostile (ties keep input order); commander policies are arena bench options (BNC-22). */
export function selectTarget(
  shooter: TargetShooter,
  candidates: readonly TargetCandidate[],
  grid: CombatGrid,
  config: CombatConfig,
  policy: TargetPolicy = 'nearest',
): TargetCandidate | null {
  const shootable: TargetCandidate[] = [];
  for (const candidate of candidates) {
    if (candidate.faction === shooter.faction) continue;
    if (!candidate.alive || candidate.incapacitated) continue;
    if (policy === 'ignoreCommander' && candidate.commander) continue;
    if (getShotBlocker(grid, shooter.tile, candidate.tile, shooter.weapon, config) !== null) continue;
    shootable.push(candidate);
  }

  const commanders = policy === 'prioritizeCommander' ? shootable.filter((candidate) => candidate.commander) : [];
  const pool = commanders.length > 0 ? commanders : shootable;

  let best: TargetCandidate | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of pool) {
    const distance = tileDistance(grid.width, shooter.tile, candidate.tile);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

/** CMB-18 (overhaul R1, SSOT Q4-1) cycle after firing: max(1, round(cycleTicks / (1 − fireRatePenalty))). */
export function getShotCycleTicks(weapon: WeaponId, fireRatePenalty: number, config: CombatConfig): number {
  return Math.max(1, Math.round(config.weapons[weapon].cycleTicks / (1 - fireRatePenalty)));
}

/** CMB-18 up to `shotsPerCycle` consecutive shots at one target, damage applied at once, stop on down / blocked. */
export function resolveShotCycle(input: ShotCycleInput, rng: RngState, config: CombatConfig): ShotCycleResult {
  const shooter = input.shot.shooter;
  const tg = input.target;
  const weapon = config.weapons[shooter.weapon];

  if (input.tick < input.nextShotTick) {
    return {
      shotsFired: 0,
      nextShotTick: input.nextShotTick,
      prdStreak: shooter.prdStreak,
      targetHealth: tg.health,
      targetHit: false,
      rng,
      events: [],
    };
  }

  let health: HealthState = tg.health;
  let currentRng = rng;
  let prdStreak = shooter.prdStreak;
  let shotsFired = 0;
  let targetHit = false;
  const events: CombatEventDraft[] = [];

  for (let shot = 0; shot < weapon.shotsPerCycle; shot++) {
    const status = evaluateHealth(health, tg.traits, tg.context, tg.healthConfig);
    if (!status.alive || status.incapacitated) break;

    const result = resolveShot(
      { ...input.shot, shooter: { ...shooter, prdStreak }, target: tg.target },
      currentRng,
      config,
    );
    if (!result.fired) break;

    shotsFired += 1;
    currentRng = result.rng;
    prdStreak = result.prdStreak;
    events.push(result.event);
    if (result.hit) targetHit = true;
    if (result.damage !== null && result.damage.healthKind !== null) {
      health = applyDamage(
        health,
        {
          amount: result.damage.amount,
          kind: result.damage.healthKind,
          armor: tg.target.armor.slotPhysical,
          injuryRoll: result.damage.injuryRoll,
        },
        tg.traits,
        tg.context,
        tg.healthConfig,
      );
    }
  }

  return {
    shotsFired,
    nextShotTick: shotsFired > 0 ? input.tick + getShotCycleTicks(shooter.weapon, shooter.fireRatePenalty, config) : input.nextShotTick,
    prdStreak,
    targetHealth: health,
    targetHit,
    rng: currentRng,
    events,
  };
}
