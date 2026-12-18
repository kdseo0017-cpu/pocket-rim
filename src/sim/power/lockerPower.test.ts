/**
 * 개편 R5 power: combat locker dynamic load (docs/spec/power.md §4-4 PWR-72 / 74) and the getPowerRole hook.
 * The world-level rules (PWR-70 room lights, PWR-71 priority-4 stop, PWR-72 dispatch, PWR-73 same-tick re-dispatch) are
 * tested through stepWorld in src/sim/world/lockerHub.test.ts.
 *
 * Every expected value is read from POWER_CONFIG; nothing here pins a balance number except the config spec block.
 */
import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../../data/buildConfig';
import { POWER_CONFIG } from '../../data/powerConfig';
import type { BuildingInstance, BuildingStateValue } from '../map/types';
import * as powerApi from './index';
import { getCombatLockerLoad, getPowerRole, isCombatLockerPowered } from './index';
import type { CombatLockerPowerApi } from './types';

const LOCKER_POWER_API: CombatLockerPowerApi = powerApi;
const P = POWER_CONFIG;
const prio = P.loadShed.priority;

function locker(tier: number, slots: Partial<Record<string, BuildingStateValue>> = {}): BuildingInstance {
  return {
    id: 7,
    kind: 'combatLocker',
    anchorTile: 0,
    rotation: 0,
    enabled: true,
    state: { tier, craft0Recipe: null, craft1Recipe: null, craft0Count: 0, craft1Count: 0, craft0WorkDone: 0, craft1WorkDone: 0, ...slots },
  } as BuildingInstance;
}

describe('개편 R5 config spec — power (the only place these values are pinned)', () => {
  it('PWR-72 lockerLoad combat {1:0, 2:25, 3:45} · craft {1:0, 2:20, 3:30}; priorities combat 0 · craft 4', () => {
    expect(P.lockerLoad).toEqual({ combat: { 1: 0, 2: 25, 3: 45 }, craft: { 1: 0, 2: 20, 3: 30 } });
    expect(prio.combatLockerCombat).toBe(0);
    expect(prio.combatLockerCraft).toBe(4);
    expect(BUILD_CONFIG.buildings.combatLocker?.dynamicLoad).toBe('combatLocker');
  });

  it('CombatLockerPowerApi conformance (implemented in ./lockerLoad.ts)', () => {
    expect(typeof LOCKER_POWER_API.getCombatLockerLoad).toBe('function');
    expect(typeof LOCKER_POWER_API.isCombatLockerPowered).toBe('function');
  });
});

describe('PWR-72 getCombatLockerLoad', () => {
  it.each([1, 2, 3])('PWR-72 combatPowerMode → lockerLoad.combat[tier] at priority combatLockerCombat (tier %i)', (tier) => {
    expect(getCombatLockerLoad(tier, true, false, P)).toEqual({ demand: P.lockerLoad.combat[tier] ?? 0, priority: prio.combatLockerCombat });
  });

  it.each([1, 2, 3])('PWR-72 combatPowerMode wins over crafting (tier %i)', (tier) => {
    expect(getCombatLockerLoad(tier, true, true, P)).toEqual({ demand: P.lockerLoad.combat[tier] ?? 0, priority: prio.combatLockerCombat });
  });

  it.each([1, 2, 3])('PWR-72 peace + crafting → lockerLoad.craft[tier] at priority combatLockerCraft (tier %i)', (tier) => {
    expect(getCombatLockerLoad(tier, false, true, P)).toEqual({ demand: P.lockerLoad.craft[tier] ?? 0, priority: prio.combatLockerCraft });
  });

  it.each([1, 2, 3])('PWR-72 peace without crafting → demand 0 at priority combatLockerCraft (tier %i)', (tier) => {
    expect(getCombatLockerLoad(tier, false, false, P)).toEqual({ demand: 0, priority: prio.combatLockerCraft });
  });

  it('PWR-72 a tier missing from the table → demand 0', () => {
    expect(getCombatLockerLoad(9, true, false, P).demand).toBe(0);
    expect(getCombatLockerLoad(9, false, true, P).demand).toBe(0);
  });

  it('PWR-72 the result follows the config (a tuned table changes the demand)', () => {
    const tuned = { ...P, lockerLoad: { combat: { 2: 7 }, craft: { 2: 3 } } };
    expect(getCombatLockerLoad(2, true, false, tuned).demand).toBe(7);
    expect(getCombatLockerLoad(2, false, true, tuned).demand).toBe(3);
  });
});

describe('PWR-72 / 74 roles and slots', () => {
  it('PWR-72 getPowerRole(combatLocker) = consumer (dynamicLoad combatLocker, powerDelta 0)', () => {
    expect(BUILD_CONFIG.buildings.combatLocker?.powerDelta ?? 0).toBe(0);
    expect(getPowerRole('combatLocker', P, BUILD_CONFIG)).toBe('consumer');
  });

  it('PWR-74 isCombatLockerPowered = the powered slot of the last dispatch', () => {
    expect(isCombatLockerPowered(locker(2), P)).toBe(false);
    expect(isCombatLockerPowered(locker(2, { powered: true }), P)).toBe(true);
    expect(isCombatLockerPowered(locker(2, { powered: false, shed: true }), P)).toBe(false);
  });
});
