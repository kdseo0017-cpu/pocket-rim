/**
 * CMB-43 · CMB-44 combat debris / repair lock (PR-W3-1) and the PR-R structure attack (CMB-45~48).
 * SSOT: docs/spec/combat.md. PR-R: the CMB-40~42 contact breach (wide-route test, bait pillar, 3-tile detonation) is
 * abolished — enemies break structures one attack cycle at a time (CMB-47) along the CMB-46 enemy path grid.
 */

import type { BuildingId } from '../map/types';
import type { PathGrid } from '../pathfinding/types';
import type {
  CombatConfig,
  CombatEventDraft,
  CombatGrid,
  StructureAttackCycle,
  StructureAttackOutcome,
  TileIndex,
  WeaponId,
} from './types';

/** CMB-46: enemy path grid — breakable tiles are passable at entry cost 1 + maxHp × costPerHp (new arrays). */
export function buildEnemyPathGrid(grid: CombatGrid, openCost: ArrayLike<number>, config: CombatConfig): PathGrid {
  const size = grid.width * grid.height;
  const passable = new Uint8Array(size);
  const moveCost = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    const breakHp = grid.enemyBreakMaxHp[i] ?? 0;
    if (breakHp > 0) {
      passable[i] = 1;
      moveCost[i] = 1 + breakHp * config.breach.costPerHp;
    } else {
      passable[i] = grid.passable[i] ? 1 : 0;
      moveCost[i] = openCost[i] ?? 1;
    }
  }
  return { width: grid.width, height: grid.height, passable, moveCost };
}

/** CMB-47: one attack beat on the CMB-18 firing cycle (no hit roll, no rng). */
export function planStructureAttack(
  weapon: WeaponId,
  tick: number,
  nextShotTick: number,
  config: CombatConfig,
): StructureAttackCycle {
  if (tick < nextShotTick) return { fired: false, damage: 0, nextShotTick };
  const spec = config.weapons[weapon];
  return { fired: true, damage: spec.shotsPerCycle * spec.structureDamage, nextShotTick: tick + spec.cycleTicks };
}

/** CMB-47 / CMB-70: structureAttacked, then structureDestroyed when the feature broke. */
export function createStructureAttackEvents(outcome: StructureAttackOutcome): readonly CombatEventDraft[] {
  if (outcome.applied === 0 && outcome.destroyed === null) return [];
  const events: CombatEventDraft[] = [
    {
      kind: 'structureAttacked',
      payload: { enemyId: outcome.enemyId, tile: outcome.tile, damage: outcome.applied, hpLeft: outcome.hpLeft },
    },
  ];
  if (outcome.destroyed !== null) {
    events.push({
      kind: 'structureDestroyed',
      payload: { enemyId: outcome.enemyId, kind: outcome.destroyed.kind, tiles: outcome.destroyed.tiles },
    });
  }
  return events;
}

/** CMB-44: a structure hit recently enough is not repairable. */
export function isRepairLockedByCombat(lastHitTick: number | null, tick: number, config: CombatConfig): boolean {
  return lastHitTick !== null && tick - lastHitTick < config.repairLock.ticks;
}

/** CMB-44: repairBlockedByCombat draft with unlockAtTick = lastHitTick + repairLock.ticks. */
export function createRepairBlockedEvent(
  tile: TileIndex,
  buildingId: BuildingId | null,
  lastHitTick: number,
  config: CombatConfig,
): CombatEventDraft {
  return {
    kind: 'repairBlockedByCombat',
    payload: { tile, buildingId, unlockAtTick: lastHitTick + config.repairLock.ticks },
  };
}
