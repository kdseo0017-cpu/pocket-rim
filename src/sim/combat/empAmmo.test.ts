/**
 * PR-W3-3B CMB-27 EMP round (combat domain): damage multiplier through CMB-20, on-hit disruption ticks through the
 * CMB-22 EMP outcome, extendDisruption (CMB-52) and the arena (CMB-72) applying it to hit targets. Values are derived
 * from COMBAT_CONFIG (pinned only in combatConfig.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { WORLD_CONFIG } from '../../data/worldConfig';
import {
  applyDisruption,
  computeArmorByPart,
  computeHitDamage,
  createCombatArenaRunState,
  createCombatArenaWorld,
  extendDisruption,
  getAmmoHitDisruptTicks,
  stepCombatArena,
} from './index';
import type { CombatArenaRunOptions, CombatArenaRunState, CombatArenaSetup, DefenderPreset, HitDamageInput } from './types';
import { arenaDeps, blankMap, cfg, openGrid, tileAt, withBatteries } from './testHelpers';

const EMP = cfg.ammo.emp;

describe('CMB-27 EMP round damage (CMB-20)', () => {
  const hit = (ammo: HitDamageInput['ammo'], weapon: HitDamageInput['weapon'] = 'carbine'): number =>
    computeHitDamage(
      {
        weapon,
        ammo,
        effectiveCover: 0.25,
        part: 'torso',
        target: { id: 't', tile: 0, tags: ['bio'], armorByPart: computeArmorByPart(['lightArmor'], cfg), giant: false },
      },
      cfg,
    );

  it('a hit deals damageMultiplier x the standard round (same penetration bonus 0)', () => {
    expect(hit('emp')).toBeCloseTo(hit('standard') * EMP.damageMultiplier, 12);
    expect(hit('emp')).toBeLessThan(hit('standard'));
  });

  it('the emergency strike ignores the ammo kind (no EMP multiplier)', () => {
    expect(hit('emp', 'emergencyStrike')).toBeCloseTo(hit('standard', 'emergencyStrike'), 12);
  });
});

describe('CMB-27 getAmmoHitDisruptTicks', () => {
  it("EMP vs a 'disrupt' target (bio) = disruptTicks; standard / armour-piercing = 0", () => {
    expect(EMP.disruptTicks).toBeGreaterThan(0);
    expect(getAmmoHitDisruptTicks('carbine', 'emp', ['bio'], cfg)).toBe(EMP.disruptTicks);
    expect(getAmmoHitDisruptTicks('pistol', 'emp', ['bio'], cfg)).toBe(EMP.disruptTicks);
    expect(getAmmoHitDisruptTicks('carbine', 'standard', ['bio'], cfg)).toBe(cfg.ammo.standard.disruptTicks);
    expect(getAmmoHitDisruptTicks('carbine', 'armorPiercing', ['bio'], cfg)).toBe(0);
  });

  it('CMB-22 precedence: machine / shield / empShield outcomes are not a disruption; no tag = 0', () => {
    expect(getAmmoHitDisruptTicks('carbine', 'emp', ['machine'], cfg)).toBe(0);
    expect(getAmmoHitDisruptTicks('carbine', 'emp', ['bio', 'shield'], cfg)).toBe(0);
    expect(getAmmoHitDisruptTicks('carbine', 'emp', ['bio', 'empShield'], cfg)).toBe(0);
    expect(getAmmoHitDisruptTicks('carbine', 'emp', [], cfg)).toBe(0);
  });

  it('an ammo-less weapon (emergency strike) never disrupts', () => {
    expect(getAmmoHitDisruptTicks('emergencyStrike', 'emp', ['bio'], cfg)).toBe(0);
  });
});

describe('CMB-52 extendDisruption', () => {
  it('max(current, tick + duration) without stacking; a non-positive duration changes nothing', () => {
    expect(extendDisruption(0, 100, 15)).toBe(115);
    expect(extendDisruption(130, 100, 15)).toBe(130);
    expect(extendDisruption(110, 100, 15)).toBe(115);
    expect(extendDisruption(42, 100, 0)).toBe(42);
    expect(extendDisruption(42, 100, -5)).toBe(42);
  });

  it('applyDisruption = extendDisruption with the pulse duration', () => {
    for (const [until, tick] of [
      [0, 10],
      [500, 10],
      [35, 10],
    ] as const) {
      expect(applyDisruption(until, tick, cfg)).toBe(extendDisruption(until, tick, cfg.support.disruption.durationTicks));
    }
  });
});

describe('CMB-27 / CMB-72 arena: a hit with EMP rounds disrupts the hit enemy', () => {
  const W = 24;
  const H = 9;
  const at = (x: number, y: number): number => tileAt(W, x, y);
  const column = (x: number): number[] => Array.from({ length: H }, (_, y) => at(x, y));
  const defenders = (ammo: DefenderPreset['ammo']): DefenderPreset[] => [
    { id: 'c1', tile: at(3, 4), weapon: 'carbine', ammo, armor: ['workwear'], shootingLevel: 8, smokeCharges: 0 },
  ];
  const setup = (ammo: DefenderPreset['ammo']): CombatArenaSetup => ({
    seed: 20261210,
    raidId: 1,
    map: withBatteries(blankMap(W, H), [{ x: 0, y: 0 }]),
    grid: openGrid(W, H),
    startingEnergy: 0,
    loadout: defenders(ammo),
    wave: [{ id: 'e1', kind: 'raiderShooter', tile: at(12, 4) }],
  });
  const options: CombatArenaRunOptions = {
    maxTicks: 400,
    targetPolicy: 'nearest',
    prdEnabled: true,
    autoSmokeEnabled: false,
    pulsePlan: [],
    goalTiles: [at(4, 4)],
    entranceTiles: column(W - 1),
    exitTiles: column(W - 1),
    tilesPerTick: 0.25,
    ticksPerGameHour: WORLD_CONFIG.ticksPerGameHour,
  };
  const fresh = (ammo: DefenderPreset['ammo']): CombatArenaRunState =>
    createCombatArenaRunState(createCombatArenaWorld(setup(ammo), arenaDeps), options, arenaDeps);
  const enemyUntil = (s: CombatArenaRunState): number => s.world.combatants.find((c) => c.id === 'e1')?.disruptedUntilTick ?? -1;

  /** Steps until the colonist lands a hit on e1; returns the tick of that hit and the state after the step. */
  function firstHit(ammo: DefenderPreset['ammo']): { tick: number; before: number; after: number } {
    let state = fresh(ammo);
    for (let i = 0; i < options.maxTicks; i++) {
      const before = enemyUntil(state);
      const r = stepCombatArena(state, options, arenaDeps);
      const hit = r.timeline.find(
        (e) => e.event.kind === 'shotResolved' && e.event.payload.shooterId === 'c1' && e.event.payload.targetId === 'e1' && e.event.payload.hit,
      );
      state = r.state;
      if (hit !== undefined) return { tick: hit.tick, before, after: enemyUntil(state) };
    }
    throw new Error('no hit');
  }

  it('EMP: disruptedUntilTick = max(before, hit tick + disruptTicks)', () => {
    const r = firstHit('emp');
    expect(r.after).toBe(Math.max(r.before, r.tick + EMP.disruptTicks));
  });

  it('standard rounds never disrupt on hit', () => {
    const r = firstHit('standard');
    expect(r.after).toBe(r.before);
  });
});
