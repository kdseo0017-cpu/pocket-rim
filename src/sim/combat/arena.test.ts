/** CMB-70 / 71 — measurement-hook events and the 2nd-layer combat arena entry point (PR-W3-1 1B RED). */
import { describe, expect, it } from 'vitest';
import { POWER_CONFIG } from '../../data/powerConfig';
import { createHealthState, scaleHealthConfig } from '../health';
import type { MapState } from '../map/types';
import { readPowerSlots } from '../power';
import { createRngStreams } from '../rng';
import * as combat from './index';
import { createCombatArenaWorld } from './index';
import type { CombatApi, CombatArenaDeps, CombatArenaSetup, DefenderPreset, WaveMember } from './types';
import { COMBAT_EVENT_KINDS } from './types';
import { arenaDeps, battery, blankMap, cfg, gridFingerprint, hcfg, mapFingerprint, openGrid, tileAt, withBatteries } from './testHelpers';

const W = 16;
const H = 12;
const at = (x: number, y: number): number => tileAt(W, x, y);

const loadout: readonly DefenderPreset[] = [
  { id: 'c1', tile: at(2, 5), weapon: 'carbine', ammo: 'standard', armor: ['lightArmor', 'lightHelmet'], shootingLevel: 6, smokeCharges: 1 },
  { id: 'c2', tile: at(2, 7), weapon: 'huntingRifle', ammo: 'armorPiercing', armor: ['workwear'], shootingLevel: 8, smokeCharges: 0 },
];
const wave: readonly WaveMember[] = [
  { id: 'e1', kind: 'raiderAssault', tile: at(14, 4) },
  { id: 'e2', kind: 'raiderCommander', tile: at(14, 6) },
  { id: 'e3', kind: 'raiderShooter', tile: at(15, 8) },
];

function batteryMap(): MapState {
  return withBatteries(blankMap(W, H), [
    { x: 5, y: 0 },
    { x: 7, y: 0, enabled: false },
    { x: 9, y: 0, broken: true },
    { x: 11, y: 0, stored: 50 },
  ]);
}

const setup = (patch: Partial<CombatArenaSetup> = {}): CombatArenaSetup => ({
  seed: 20261208,
  raidId: 3,
  map: batteryMap(),
  grid: openGrid(W, H),
  startingEnergy: battery.capacity * 1.25,
  loadout,
  wave,
  ...patch,
});

const stored = (map: MapState, id: number): number => readPowerSlots(map.buildingsById[id]!, POWER_CONFIG).stored;

describe('CMB-70 event kinds (BALANCE_BENCH §5 — 6 hooks, raidStarted / raidEnded counted as one)', () => {
  it('the eight draft kinds (PR-R: breachDetonated 🗑 → structureAttacked · structureDestroyed)', () => {
    expect(COMBAT_EVENT_KINDS).toEqual([
      'raidStarted',
      'raidEnded',
      'commanderKilled',
      'baseSupportUsed',
      'structureAttacked',
      'structureDestroyed',
      'shotResolved',
      'repairBlockedByCombat',
    ]);
    // PR-R regression: the contact-breach event never comes back.
    expect(COMBAT_EVENT_KINDS as readonly string[]).not.toContain('breachDetonated');
  });

  it('the module implements the CombatApi contract', () => {
    const api: CombatApi = combat;
    expect(typeof api.createCombatArenaWorld).toBe('function');
  });
});

describe('CMB-71 createCombatArenaWorld', () => {
  it('rng = the combat stream of the seed; tick 0; raidStarted with the wave kinds in order', () => {
    const world = createCombatArenaWorld(setup(), arenaDeps);
    expect(world.rng).toEqual(createRngStreams(20261208).combat);
    expect(world.tick).toBe(0);
    expect(world.raidId).toBe(3);
    expect(world.events).toEqual([
      { kind: 'raidStarted', payload: { raidId: 3, enemyKinds: ['raiderAssault', 'raiderCommander', 'raiderShooter'] } },
    ]);
    expect(world.supportReadyAtTick).toEqual({ weakPulse: 0, strongPulse: 0 });
    expect(world.smokeAreas).toEqual([]);
  });

  it('starting 🔋 fills the working batteries in id order (min(capacity, rest)); others keep their state', () => {
    const base = batteryMap();
    const world = createCombatArenaWorld(setup(), arenaDeps);
    expect(stored(world.map, 1)).toBe(battery.capacity);
    expect(stored(world.map, 4)).toBe(battery.capacity / 4);
    expect(world.map.buildingsById[2]).toEqual(base.buildingsById[2]);
    expect(world.map.buildingsById[3]).toEqual(base.buildingsById[3]);
    const zero = createCombatArenaWorld(setup({ startingEnergy: 0 }), arenaDeps);
    expect(stored(zero.map, 1)).toBe(0);
    expect(stored(zero.map, 4)).toBe(0);
    const full = createCombatArenaWorld(setup({ startingEnergy: 2 * battery.capacity }), arenaDeps);
    expect(stored(full.map, 1)).toBe(battery.capacity);
    expect(stored(full.map, 4)).toBe(battery.capacity);
    const { buildingsById: _b, ...rest } = world.map;
    const { buildingsById: _c, ...baseRest } = base;
    expect(mapFingerprint(rest as MapState)).toBe(mapFingerprint(baseRest as MapState));
  });

  it('RangeError on non-finite, negative or above-capacity starting energy, and on duplicate ids', () => {
    for (const startingEnergy of [Number.NaN, Number.POSITIVE_INFINITY, -1, 2 * battery.capacity + 1]) {
      expect(() => createCombatArenaWorld(setup({ startingEnergy }), arenaDeps), String(startingEnergy)).toThrow(RangeError);
    }
    const dupe = [...wave, { id: 'c1', kind: 'raiderSupport', tile: at(15, 2) } as const];
    expect(() => createCombatArenaWorld(setup({ wave: dupe }), arenaDeps)).toThrow(RangeError);
    const dupeEnemies = [...wave, { id: 'e1', kind: 'raiderSupport', tile: at(15, 2) } as const];
    expect(() => createCombatArenaWorld(setup({ wave: dupeEnemies }), arenaDeps)).toThrow(RangeError);
  });

  it('combatants: colonists (loadout order) then enemies (wave order) with full health and fresh counters', () => {
    const world = createCombatArenaWorld(setup(), arenaDeps);
    const full = createHealthState(hcfg);
    expect(world.combatants.map((c) => c.id)).toEqual(['c1', 'c2', 'e1', 'e2', 'e3']);
    expect(world.combatants[0]).toEqual({
      id: 'c1',
      faction: 'colonist',
      kind: null,
      tile: at(2, 5),
      weapon: 'carbine',
      ammo: 'standard',
      armor: ['lightArmor', 'lightHelmet'],
      shootingLevel: 6,
      healthScale: 1,
      health: full,
      prdStreak: 0,
      smokeCharges: 1,
      disruptedUntilTick: 0,
      pressure: { noTargetTicks: 0 },
    });
    const commander = cfg.enemies.raiderCommander;
    expect(world.combatants[3]).toEqual({
      id: 'e2',
      faction: 'enemy',
      kind: 'raiderCommander',
      tile: at(14, 6),
      weapon: commander.weapon,
      ammo: commander.ammo,
      armor: commander.armor,
      shootingLevel: commander.shootingLevel,
      healthScale: commander.healthScale,
      // PR-W3-3B: the commander row is no longer x1 (OQ-334 1st tuning) — full health of the scaled config (HLT-21).
      health: createHealthState(commander.healthScale === 1 ? hcfg : scaleHealthConfig(hcfg, commander.healthScale)),
      prdStreak: 0,
      smokeCharges: 0,
      disruptedUntilTick: 0,
      pressure: { noTargetTicks: 0 },
    });
  });

  it('a roster healthScale ≠ 1 gives the enemy a scaled full health (HLT-21)', () => {
    const scale = hcfg.enemyScaling.heavyRaider;
    const heavy: CombatArenaDeps = {
      ...arenaDeps,
      config: { ...cfg, enemies: { ...cfg.enemies, raiderAssault: { ...cfg.enemies.raiderAssault, healthScale: scale } } },
    };
    const world = createCombatArenaWorld(setup(), heavy);
    const e1 = world.combatants.find((c) => c.id === 'e1')!;
    expect(e1.healthScale).toBe(scale);
    expect(e1.health).toEqual(createHealthState(scaleHealthConfig(hcfg, scale)));
  });

  it('morale starts from Σ baseEhp of the wave', () => {
    const world = createCombatArenaWorld(setup(), arenaDeps);
    expect(world.morale).toEqual({
      raidId: 3,
      initialPower: wave.reduce((sum, m) => sum + cfg.enemies[m.kind].baseEhp, 0),
      commanderKillIds: [],
      retreatTriggered: false,
    });
  });

  it('deterministic, keeps the grid, never mutates the setup', () => {
    const s = setup();
    const before = mapFingerprint(s.map) + gridFingerprint(s.grid) + JSON.stringify({ ...s, map: null, grid: null });
    const a = createCombatArenaWorld(s, arenaDeps);
    const b = createCombatArenaWorld(s, arenaDeps);
    expect(mapFingerprint(a.map)).toBe(mapFingerprint(b.map));
    expect({ ...a, map: null }).toEqual({ ...b, map: null });
    expect(a.grid).toBe(s.grid);
    expect(mapFingerprint(s.map) + gridFingerprint(s.grid) + JSON.stringify({ ...s, map: null, grid: null })).toBe(before);
  });
});
