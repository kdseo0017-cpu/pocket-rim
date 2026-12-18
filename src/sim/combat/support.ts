/**
 * CMB-50~53 base-support discharge pulses (PWR-35) and the personal smoke auto-reflex (PR-W3-1).
 *
 * Pure functions over the PWR-35 discharge: inputs are never mutated, every number comes from the injected
 * `CombatConfig` / `PowerConfig` and `docs/spec/combat.md` is the SSOT.
 */

import { dischargeBatteriesForSupport } from '../power';
import { resolveEmpEffect } from './damage';
import { isTileInSmoke, tileDistance } from './sight';
import type {
  AutoSmokeInput,
  CombatantId,
  CombatConfig,
  CombatPowerDeps,
  PulseActivationInput,
  PulseActivationResult,
  SpellActivationInput,
  SpellActivationResult,
  SmokeArea,
  SupportCooldowns,
  TileIndex,
} from './types';

/** CMB-51 cooldown → PWR-35 discharge → disruption of alive enemies in range (input order). */
export function activateDischargePulse(input: PulseActivationInput, deps: CombatPowerDeps): PulseActivationResult {
  const spec = deps.config.support.pulses[input.kind];

  if (input.tick < input.cooldowns[input.kind]) {
    return { ok: false, reason: 'coolingDown', buildingsById: input.map.buildingsById, cooldowns: input.cooldowns };
  }

  const discharge = dischargeBatteriesForSupport(input.map, spec.cost, deps.powerConfig, deps.buildConfig);
  if (!discharge.ok) {
    return { ok: false, reason: discharge.reason, buildingsById: input.map.buildingsById, cooldowns: input.cooldowns };
  }

  const affectedIds: CombatantId[] = [];
  const disrupted: { id: CombatantId; disruptedUntilTick: number }[] = [];
  for (const target of input.targets) {
    if (target.faction !== 'enemy' || !target.alive) continue;
    if (tileDistance(input.width, input.centerTile, target.tile) > spec.radius) continue;
    affectedIds.push(target.id);
    if (resolveEmpEffect(target.tags) === 'disrupt') {
      disrupted.push({
        id: target.id,
        disruptedUntilTick: applyDisruption(target.disruptedUntilTick, input.tick, deps.config),
      });
    }
  }

  const cooldowns: SupportCooldowns = { ...input.cooldowns, [input.kind]: input.tick + spec.cooldownTicks };

  return {
    ok: true,
    buildingsById: discharge.buildingsById,
    cooldowns,
    disrupted,
    spent: discharge.spent,
    remainingAvailable: discharge.remainingAvailable,
    event: {
      kind: 'baseSupportUsed',
      payload: {
        supportKind: input.kind,
        spent: discharge.spent,
        remainingAvailable: discharge.remainingAvailable,
        centerTile: input.centerTile,
        affectedIds,
      },
    },
  };
}

/** CMB-52 refreshed, never stacked: max(disruptedUntilTick, tick + disruption.durationTicks). */
export function applyDisruption(disruptedUntilTick: number, tick: number, config: CombatConfig): number {
  return extendDisruption(disruptedUntilTick, tick, config.support.disruption.durationTicks);
}

/** CMB-52 / CMB-27 (PR-W3-3B) max(disruptedUntilTick, tick + durationTicks); a non-positive duration changes nothing. */
export function extendDisruption(disruptedUntilTick: number, tick: number, durationTicks: number): number {
  if (durationTicks <= 0) return disruptedUntilTick;
  return Math.max(disruptedUntilTick, tick + durationTicks);
}

/** CMB-53 personal smoke auto-reflex: hit, able, stocked, enabled and not already in active smoke. */
export function shouldAutoDeploySmoke(input: AutoSmokeInput): boolean {
  return (
    input.hitThisTick &&
    !input.incapacitated &&
    input.smokeCharges >= 1 &&
    input.autoReflexEnabled &&
    !isTileInSmoke(input.width, input.tile, input.smokeAreas, input.tick)
  );
}

/** CMB-53 personal smoke area centred on the tile with the config radius and duration. */
export function createSmokeArea(center: TileIndex, tick: number, config: CombatConfig): SmokeArea {
  return {
    center,
    radius: config.personalSmoke.radius,
    expiresAtTick: tick + config.personalSmoke.durationTicks,
  };
}

/**
 * 개편 R6 CMB-80~86 three act-1 spells. Stub in 1A — implemented in stage 2.
 */
export function activateSpell(input: SpellActivationInput, _deps: CombatPowerDeps): SpellActivationResult {
  return {
    ok: false,
    reason: 'noPoweredFortification',
    buildingsById: input.map.buildingsById,
    cooldowns: input.cooldowns,
  };
}
