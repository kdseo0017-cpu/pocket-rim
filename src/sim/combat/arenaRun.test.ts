/**
 * CMB-72 arena tick progression (createCombatArenaRunState / stepCombatArena / runCombatArena) and CMB-73 run summary
 * (summarizeCombatArenaRun) — PR-W3-2A 1B RED. The summary is pinned on a hand-made timeline; the tick runner is pinned
 * through contract invariants (purity, determinism, termination, outcome ↔ final state, timeline marks).
 */
import { describe, expect, it } from 'vitest';
import { WORLD_CONFIG } from '../../data/worldConfig';
import { evaluateHealth, scaleHealthConfig } from '../health';
import type { HealthContext } from '../health/types';
import {
  createCombatArenaRunState,
  createCombatArenaWorld,
  runCombatArena,
  stepCombatArena,
  summarizeCombatArenaRun,
} from './index';
import { BASE_SUPPORT_KINDS } from './types';
import type {
  ArenaCombatant,
  CombatArenaRun,
  CombatArenaRunOptions,
  CombatArenaRunState,
  CombatArenaSetup,
  CombatArenaTimelineEntry,
  DefenderPreset,
  WaveMember,
} from './types';
import { arenaDeps, battery, blankMap, cfg, hcfg, makeGrid, openGrid, structureMaxHp, tileAt, withBatteries } from './testHelpers';

const W = 24;
const H = 9;
const at = (x: number, y: number): number => tileAt(W, x, y);
const column = (x: number): number[] => Array.from({ length: H }, (_, y) => at(x, y));

const loadout: readonly DefenderPreset[] = [
  { id: 'c1', tile: at(3, 3), weapon: 'carbine', ammo: 'standard', armor: ['workwear'], shootingLevel: 6, smokeCharges: 1 },
  { id: 'c2', tile: at(3, 5), weapon: 'carbine', ammo: 'standard', armor: ['workwear'], shootingLevel: 6, smokeCharges: 1 },
  { id: 'c3', tile: at(2, 4), weapon: 'huntingRifle', ammo: 'standard', armor: ['workwear'], shootingLevel: 6, smokeCharges: 0 },
];
const wave: readonly WaveMember[] = [
  { id: 'e1', kind: 'raiderShooter', tile: at(20, 3) },
  { id: 'e2', kind: 'raiderAssault', tile: at(21, 5) },
];

const setup = (patch: Partial<CombatArenaSetup> = {}): CombatArenaSetup => ({
  seed: 20261208,
  raidId: 1,
  map: withBatteries(blankMap(W, H), [{ x: 0, y: 0 }]),
  grid: openGrid(W, H),
  startingEnergy: battery.capacity,
  loadout,
  wave,
  ...patch,
});

const options = (patch: Partial<CombatArenaRunOptions> = {}): CombatArenaRunOptions => ({
  maxTicks: 3000,
  targetPolicy: 'nearest',
  prdEnabled: true,
  autoSmokeEnabled: true,
  pulsePlan: [],
  goalTiles: [at(4, 4)],
  exitTiles: column(W - 1),
  tilesPerTick: 0.25,
  ticksPerGameHour: WORLD_CONFIG.ticksPerGameHour,
  ...patch,
});

// Overhaul R1: the arena has no life latch — downed false (no tending, so a downed colonist stays at hp <= 0 while bleeding).
const contextOf = (c: ArenaCombatant): HealthContext => ({ faction: c.faction, activity: 'combat', hoursSinceCombatEnded: null, downed: false });
const statusOf = (c: ArenaCombatant) =>
  evaluateHealth(c.health, [], contextOf(c), c.healthScale === 1 ? hcfg : scaleHealthConfig(hcfg, c.healthScale));
const isDown = (c: ArenaCombatant): boolean => {
  const s = statusOf(c);
  return !s.alive || s.incapacitated;
};
/** JSON snapshot with typed arrays expanded (purity checks — sim tsconfig has no structuredClone). */
const snapshot = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) => (ArrayBuffer.isView(v) ? Array.from(v as unknown as ArrayLike<number>) : v));
const fresh = (s = setup(), o = options()): CombatArenaRunState => createCombatArenaRunState(createCombatArenaWorld(s, arenaDeps), o, arenaDeps);

describe('CMB-72 createCombatArenaRunState', () => {
  it('runtime per combatant (same order): enemies approach, colonists null, nextShotTick 0, no path, not exited', () => {
    const state = fresh();
    expect(state.outcome).toBeNull();
    expect(state.mopUpTriggered).toBe(false);
    expect(state.runtime.map((r) => r.id)).toEqual(state.world.combatants.map((c) => c.id));
    state.world.combatants.forEach((c, i) => {
      expect(state.runtime[i]).toEqual({
        id: c.id,
        aiState: c.faction === 'enemy' ? 'approach' : null,
        nextShotTick: 0,
        advancePath: [],
        moveProgress: 0,
        exited: false,
      });
    });
  });

  it('PR-R: no damaged structure at the start (structureHp = {}); breachRequired is gone', () => {
    const walled = makeGrid(Array.from({ length: H }, () => '.'.repeat(12) + 'W' + '.'.repeat(W - 13)));
    for (const state of [fresh(), fresh(setup({ grid: walled }))]) {
      expect(state.structureHp).toEqual({});
      expect('breachRequired' in state).toBe(false);
    }
  });
});

describe('CMB-72 stepCombatArena / runCombatArena', () => {
  it('one step: tick + 1, timeline entries carry the stepped tick, input untouched', () => {
    const state = fresh();
    const before = snapshot(state);
    const step = stepCombatArena(state, options(), arenaDeps);
    expect(snapshot(state)).toBe(before);
    expect(step.state.world.tick).toBe(state.world.tick + 1);
    for (const entry of step.timeline) expect(entry.tick).toBe(state.world.tick);
  });

  it('timeout: no contact within maxTicks → outcome timeout after exactly maxTicks steps', () => {
    // a sight-blocking wall column between the sides: nobody can shoot
    const walled = makeGrid(Array.from({ length: H }, () => '.'.repeat(12) + 'W' + '.'.repeat(W - 13)));
    const run = runCombatArena(setup({ grid: walled }), options({ maxTicks: 5 }), arenaDeps);
    expect(run.outcome).toBe('timeout');
    expect(run.ticks).toBe(5);
    expect(run.final.world.tick).toBe(5);
    expect(run.timeline.some((e) => e.event.kind === 'shotResolved')).toBe(false);
  });

  it('a finished run state is a fixed point (no tick, empty timeline)', () => {
    const run = runCombatArena(setup(), options({ maxTicks: 5 }), arenaDeps);
    const again = stepCombatArena(run.final, options({ maxTicks: 5 }), arenaDeps);
    expect(again.state).toEqual(run.final);
    expect(again.timeline).toEqual([]);
  });

  it('deterministic: same setup and options → the same run', () => {
    expect(runCombatArena(setup(), options(), arenaDeps)).toEqual(runCombatArena(setup(), options(), arenaDeps));
  });

  it('a real fight ends before maxTicks and its outcome matches the final state', () => {
    for (const seed of [1, 2, 3, 20261208]) {
      const run = runCombatArena(setup({ seed }), options(), arenaDeps);
      const { world, runtime } = run.final;
      expect(run.outcome, `seed ${seed}`).not.toBe('timeout');
      expect(run.final.outcome).toBe(run.outcome);
      expect(run.ticks).toBe(world.tick);
      expect(run.ticks).toBeLessThanOrEqual(options().maxTicks);
      const enemies = world.combatants.map((c, i) => [c, runtime[i]!] as const).filter(([c]) => c.faction === 'enemy');
      const colonists = world.combatants.filter((c) => c.faction === 'colonist');
      if (run.outcome === 'defeated') {
        expect(colonists.every(isDown)).toBe(true);
      } else {
        expect(enemies.every(([c, r]) => r.exited || !statusOf(c).alive), `seed ${seed} enemies gone`).toBe(true);
      }
      // colonists hold their tiles (CMB-72 3)
      for (const preset of loadout) expect(world.combatants.find((c) => c.id === preset.id)!.tile).toBe(preset.tile);
    }
  });

  it('timeline: ordered by tick, marks consistent with the final state, shots only between hostile factions', () => {
    const run = runCombatArena(setup(), options(), arenaDeps);
    const { world, runtime } = run.final;
    const byId = new Map(world.combatants.map((c) => [c.id, c] as const));
    let last = -1;
    const downs = new Set<string>();
    const exits = new Set<string>();
    for (const { tick, event } of run.timeline) {
      expect(tick).toBeGreaterThanOrEqual(last);
      expect(tick).toBeLessThan(run.ticks);
      last = tick;
      if (event.kind === 'combatantDown') {
        expect(downs.has(event.payload.id)).toBe(false);
        downs.add(event.payload.id);
        const c = byId.get(event.payload.id)!;
        expect(c.faction).toBe(event.payload.faction);
        expect(isDown(c)).toBe(true);
      } else if (event.kind === 'enemyExited') {
        exits.add(event.payload.id);
      } else if (event.kind === 'shotResolved') {
        const shooter = byId.get(event.payload.shooterId)!;
        const target = byId.get(event.payload.targetId)!;
        expect(shooter.faction).not.toBe(target.faction);
      }
    }
    expect(run.timeline.filter((e) => e.event.kind === 'shotResolved').length).toBeGreaterThan(0);
    for (const r of runtime) expect(exits.has(r.id), r.id).toBe(r.exited);
    for (const c of world.combatants) if (c.faction === 'enemy' && !statusOf(c).alive) expect(downs.has(c.id), c.id).toBe(true);
  });

  it('pulse plan: a scripted pulse fires on its tick (baseSupportUsed); without energy it is skipped', () => {
    const plan = [{ tick: 0, kind: 'weakPulse' as const, center: at(20, 4) }];
    const fired = stepCombatArena(fresh(setup(), options({ pulsePlan: plan })), options({ pulsePlan: plan }), arenaDeps);
    const used = fired.timeline.filter((e) => e.event.kind === 'baseSupportUsed');
    expect(used).toHaveLength(1);
    expect(used[0]!.tick).toBe(0);
    expect(used[0]!.event).toMatchObject({ kind: 'baseSupportUsed', payload: { supportKind: 'weakPulse', centerTile: at(20, 4) } });
    const empty = stepCombatArena(fresh(setup({ startingEnergy: 0 }), options({ pulsePlan: plan })), options({ pulsePlan: plan }), arenaDeps);
    expect(empty.timeline.some((e) => e.event.kind === 'baseSupportUsed')).toBe(false);
  });
});

describe('PR-R CMB-72 3 arena structure attack (CMB-46 · 47 · 43, per-tile structureHp)', () => {
  /** Column x = 12 of `wall`, with optional replacements per row (e.g. { 1: 'G' } = a door on row 1). */
  const barrier = (rows: Readonly<Record<number, string>> = {}): ReturnType<typeof makeGrid> =>
    makeGrid(Array.from({ length: H }, (_, y) => '.'.repeat(12) + (rows[y] ?? 'W') + '.'.repeat(W - 13)));
  const cellOf = (grid: ReturnType<typeof makeGrid>, i: number) => ({
    passable: grid.passable[i],
    blocksSight: grid.blocksSight[i],
    cover: grid.cover[i],
    standCover: grid.standCover[i],
    standAccuracyBonus: grid.standAccuracyBonus[i],
    enemyBreakMaxHp: grid.enemyBreakMaxHp[i],
  });
  const debrisCell = cellOf(makeGrid(['D']), 0);
  type Attack = Extract<CombatArenaTimelineEntry['event'], { kind: 'structureAttacked' }>;
  type Destroyed = Extract<CombatArenaTimelineEntry['event'], { kind: 'structureDestroyed' }>;
  const attacksOf = (run: CombatArenaRun): Attack[] =>
    run.timeline.map((e) => e.event).filter((e): e is Attack => e.kind === 'structureAttacked');
  const destroyedOf = (run: CombatArenaRun): Destroyed[] =>
    run.timeline.map((e) => e.event).filter((e): e is Destroyed => e.kind === 'structureDestroyed');

  it('sealed wall: enemies stop next to it and break one tile per beat; 0 HP → debris row, record cleared, they walk in', () => {
    const grid = barrier();
    const o = options({ maxTicks: 3000 });
    let state = fresh(setup({ grid }), o);
    const timeline: CombatArenaTimelineEntry[] = [];
    while (state.outcome === null) {
      const step = stepCombatArena(state, o, arenaDeps);
      const prev = state;
      state = step.state;
      timeline.push(...step.timeline);
      const g = state.world.grid;
      // HP as the tick goes on: two attackers on one tile in the same tick see each other's damage (id order)
      const hpNow = new Map<number, number>();
      for (const { event } of step.timeline) {
        if (event.kind !== 'structureAttacked') continue;
        const { enemyId, tile, damage, hpLeft } = event.payload;
        const attacker = prev.world.combatants.find((c) => c.id === enemyId)!;
        const beat = cfg.weapons[attacker.weapon].shotsPerCycle * cfg.weapons[attacker.weapon].structureDamage;
        const before = hpNow.get(tile) ?? prev.structureHp[String(tile)] ?? prev.world.grid.enemyBreakMaxHp[tile]!;
        // CMB-47: stands 4-adjacent, applies one cycle (clamped at the HP left), never enters the tile that tick
        expect(Math.abs((tile % W) - (attacker.tile % W)) + Math.abs(Math.floor(tile / W) - Math.floor(attacker.tile / W))).toBe(1);
        expect(prev.world.grid.enemyBreakMaxHp[tile]).toBeGreaterThan(0);
        expect(damage).toBe(Math.min(beat, before));
        expect(hpLeft).toBe(Math.max(0, before - beat));
        expect(state.world.combatants.find((c) => c.id === enemyId)!.tile).toBe(attacker.tile);
        hpNow.set(tile, hpLeft);
      }
      for (const [tile, hp] of hpNow) {
        if (hp > 0) {
          expect(state.structureHp[String(tile)]).toBe(hp);
        } else {
          expect(String(tile) in state.structureHp).toBe(false);
          expect(cellOf(g, tile)).toEqual(debrisCell);
        }
      }
      // invariants every tick: no live enemy on an intact breakable tile; the record holds only 0 < hp < maxHp
      state.world.combatants.forEach((c, i) => {
        if (c.faction === 'enemy' && !state.runtime[i]!.exited) expect(g.enemyBreakMaxHp[c.tile], c.id).toBe(0);
      });
      for (const [key, hp] of Object.entries(state.structureHp)) {
        expect(hp).toBeGreaterThan(0);
        expect(hp).toBeLessThan(g.enemyBreakMaxHp[Number(key)]!);
      }
    }
    const run: CombatArenaRun = { final: state, timeline, outcome: state.outcome, ticks: state.world.tick };
    const destroyed = destroyedOf(run);
    expect(destroyed.length).toBeGreaterThanOrEqual(1);
    for (const d of destroyed) {
      // the arena counts every tile on its own; it knows no map structures → kind 'wall' (PR-R 1B interpretation)
      expect(d.payload.tiles).toHaveLength(1);
      expect(d.payload.tiles[0]! % W).toBe(12);
      expect(d.payload.kind).toBe('wall');
    }
    // attacked → destroyed order: the 0-HP attack is followed by its destroyed event on the same tick
    run.timeline.forEach((entry, k) => {
      if (entry.event.kind === 'structureAttacked' && entry.event.payload.hpLeft === 0) {
        expect(run.timeline[k + 1]).toEqual({
          tick: entry.tick,
          event: { kind: 'structureDestroyed', payload: { enemyId: entry.event.payload.enemyId, kind: 'wall', tiles: [entry.event.payload.tile] } },
        });
      }
    });
    // untouched barrier tiles stay walls; the fight reached the colonists through the gap
    const broken = new Set(destroyed.map((d) => d.payload.tiles[0]!));
    for (const t of column(12)) if (!broken.has(t)) expect(state.world.grid.enemyBreakMaxHp[t]).toBe(structureMaxHp('wall'));
    expect(run.timeline.some((e) => e.event.kind === 'shotResolved')).toBe(true);
    expect(summarizeCombatArenaRun(run, cfg).structuresDestroyed).toBe(destroyed.length);
    expect(runCombatArena(setup({ grid }), o, arenaDeps)).toEqual(run);
  });

  it('door vs wall: the cheaper door (CMB-46 1 + maxHp × costPerHp) is the only thing attacked', () => {
    const doorTile = at(12, 1);
    const run = runCombatArena(setup({ grid: barrier({ 1: 'G' }) }), options(), arenaDeps);
    const attacks = attacksOf(run);
    expect(attacks.length).toBeGreaterThan(0);
    for (const a of attacks) expect(a.payload.tile).toBe(doorTile);
    expect(destroyedOf(run).map((d) => d.payload.tiles)).toEqual([[doorTile]]);
  });

  it('an open detour (+8 steps) is cheaper than any break-through → no structure is attacked', () => {
    const run = runCombatArena(setup({ grid: barrier({ 8: '.' }) }), options(), arenaDeps);
    expect(attacksOf(run)).toEqual([]);
    expect(destroyedOf(run)).toEqual([]);
    expect(run.final.structureHp).toEqual({});
    expect(run.timeline.some((e) => e.event.kind === 'shotResolved')).toBe(true);
  });
});

describe('CMB-73 summarizeCombatArenaRun (hand-made timeline)', () => {
  const world = createCombatArenaWorld(setup({ wave: [...wave, { id: 'e3', kind: 'raiderShooter', tile: at(22, 7) }] }), arenaDeps);
  const final: CombatArenaRunState = { world, runtime: [], structureHp: {}, mopUpTriggered: false, outcome: 'repelled' };
  const shot = (tick: number, shooterId: string, targetId: string, hit: boolean, damage: number): CombatArenaTimelineEntry => ({
    tick,
    event: {
      kind: 'shotResolved',
      payload: { shooterId, targetId, weapon: 'carbine', p: 0.5, hit, damage, prdStreak: null },
    },
  });
  const down = (tick: number, id: string, faction: 'colonist' | 'enemy', dead: boolean): CombatArenaTimelineEntry => ({
    tick,
    event: { kind: 'combatantDown', payload: { id, faction, dead } },
  });
  const pulse = (tick: number, supportKind: 'weakPulse' | 'strongPulse', spent: number, affectedIds: string[]): CombatArenaTimelineEntry => ({
    tick,
    event: { kind: 'baseSupportUsed', payload: { supportKind, spent, remainingAvailable: 0, centerTile: 0, affectedIds } },
  });
  const timeline: CombatArenaTimelineEntry[] = [
    shot(10, 'c1', 'e1', true, 9),
    shot(12, 'e3', 'c1', true, 6),
    shot(15, 'c1', 'e1', false, 0),
    shot(20, 'c3', 'e1', true, 32),
    down(20, 'e1', 'enemy', true),
    pulse(25, 'weakPulse', cfg.support.pulses.weakPulse.cost, ['e2', 'e3']),
    pulse(30, 'strongPulse', cfg.support.pulses.strongPulse.cost, ['e2']),
    shot(40, 'c3', 'e2', true, 40),
    down(44, 'e2', 'enemy', true),
    { tick: 48, event: { kind: 'structureAttacked', payload: { enemyId: 'e3', tile: 6, damage: 20, hpLeft: 10 } } },
    { tick: 50, event: { kind: 'structureAttacked', payload: { enemyId: 'e3', tile: 6, damage: 10, hpLeft: 0 } } },
    { tick: 50, event: { kind: 'structureDestroyed', payload: { enemyId: 'e3', kind: 'wall', tiles: [6] } } },
    shot(55, 'e3', 'c2', true, 7),
    down(60, 'c2', 'colonist', false),
    { tick: 70, event: { kind: 'enemyExited', payload: { id: 'e3' } } },
  ];
  const run: CombatArenaRun = { final, timeline, outcome: 'repelled', ticks: 80 };
  const D = cfg.support.disruption.durationTicks;

  it('aggregates every metric from the timeline', () => {
    expect(summarizeCombatArenaRun(run, cfg)).toEqual({
      outcome: 'repelled',
      ticks: 80,
      engagementTicks: 80 - 10,
      meanTtkTicks: ((20 - 10) + (44 - 40)) / 2,
      allyDamageTaken: 6 + 7,
      alliesDowned: 1,
      enemiesKilled: 2,
      enemiesExited: 1,
      energySpent: cfg.support.pulses.weakPulse.cost + cfg.support.pulses.strongPulse.cost,
      pulseEfficiency: { weakPulse: (2 * D) / cfg.support.pulses.weakPulse.cost, strongPulse: D / cfg.support.pulses.strongPulse.cost },
      structuresDestroyed: 1,
    });
  });

  it('an empty timeline: zeros, null TTK and null pulse efficiencies', () => {
    const quiet: CombatArenaRun = { final: { ...final, outcome: 'timeout' }, timeline: [], outcome: 'timeout', ticks: 3000 };
    expect(summarizeCombatArenaRun(quiet, cfg)).toEqual({
      outcome: 'timeout',
      ticks: 3000,
      engagementTicks: 0,
      meanTtkTicks: null,
      allyDamageTaken: 0,
      alliesDowned: 0,
      enemiesKilled: 0,
      enemiesExited: 0,
      energySpent: 0,
      pulseEfficiency: Object.fromEntries(BASE_SUPPORT_KINDS.map((k) => [k, null])),
      structuresDestroyed: 0,
    });
  });

  it('does not mutate the run', () => {
    const before = snapshot(run);
    summarizeCombatArenaRun(run, cfg);
    expect(snapshot(run)).toBe(before);
  });
});
