/**
 * CMB-71 2nd-layer combat arena entry point (BALANCE_BENCH §5, PR-W3-1). Tick stepping / KPIs / `sim:combat` are
 * PR-W3-2+.
 *
 * PHASE-1 COMPILE STUB (PR-W3-1 1단계): placeholder bodies so that `npm run typecheck` stays at 0 errors while the RED
 * tests describe the contract (`docs/spec/combat.md`). The phase-2 worker replaces every body.
 */

import type { CombatArenaDeps, CombatArenaSetup, CombatArenaWorld } from './types';

/** CMB-71 (stub: empty arena, no battery fill, no combatants, no events). */
export function createCombatArenaWorld(setup: CombatArenaSetup, _deps: CombatArenaDeps): CombatArenaWorld {
  return {
    tick: 0,
    raidId: setup.raidId,
    rng: { s: 0 },
    map: setup.map,
    grid: setup.grid,
    combatants: [],
    morale: { raidId: setup.raidId, initialPower: 0, commanderKillIds: [], retreatTriggered: false },
    supportReadyAtTick: { weakPulse: 0, strongPulse: 0 },
    smokeAreas: [],
    events: [],
  };
}
