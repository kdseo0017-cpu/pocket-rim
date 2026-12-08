/**
 * CMB-72 arena tick stepping · CMB-73 run summary (PR-W3-2A). SSOT: docs/spec/combat.md, BALANCE_BENCH §4-1.
 *
 * PHASE-1 COMPILE STUB (PR-W3-2A 1B): the run state is created with every enemy 'approach'; stepping ends at once
 * with 'timeout'; the summary is all zero. Implemented in stage 2 (worker).
 */

import { BASE_SUPPORT_KINDS } from './types';
import type {
  CombatArenaDeps,
  CombatArenaRun,
  CombatArenaRunOptions,
  CombatArenaRunState,
  CombatArenaSetup,
  CombatArenaSummary,
  CombatArenaTimelineEntry,
  CombatArenaWorld,
  CombatConfig,
} from './types';
import { createCombatArenaWorld } from './arena';

export function createCombatArenaRunState(
  world: CombatArenaWorld,
  _options: CombatArenaRunOptions,
  _deps: CombatArenaDeps,
): CombatArenaRunState {
  return {
    world,
    runtime: world.combatants.map((c) => ({
      id: c.id,
      aiState: c.faction === 'enemy' ? 'approach' : null,
      nextShotTick: 0,
      advancePath: [],
      moveProgress: 0,
      exited: false,
    })),
    breachRequired: false,
    mopUpTriggered: false,
    outcome: null,
  };
}

export function stepCombatArena(
  state: CombatArenaRunState,
  _options: CombatArenaRunOptions,
  _deps: CombatArenaDeps,
): { readonly state: CombatArenaRunState; readonly timeline: readonly CombatArenaTimelineEntry[] } {
  return { state: { ...state, outcome: 'timeout' }, timeline: [] };
}

export function runCombatArena(
  setup: CombatArenaSetup,
  options: CombatArenaRunOptions,
  deps: CombatArenaDeps,
): CombatArenaRun {
  const state = createCombatArenaRunState(createCombatArenaWorld(setup, deps), options, deps);
  const step = stepCombatArena(state, options, deps);
  return { final: step.state, timeline: step.timeline, outcome: 'timeout', ticks: 0 };
}

export function summarizeCombatArenaRun(run: CombatArenaRun, _config: CombatConfig): CombatArenaSummary {
  return {
    outcome: run.outcome,
    ticks: run.ticks,
    engagementTicks: 0,
    meanTtkTicks: null,
    allyDamageTaken: 0,
    alliesDowned: 0,
    enemiesKilled: 0,
    enemiesExited: 0,
    energySpent: 0,
    pulseEfficiency: Object.fromEntries(BASE_SUPPORT_KINDS.map((k) => [k, null])) as CombatArenaSummary['pulseEfficiency'],
    breaches: 0,
  };
}
