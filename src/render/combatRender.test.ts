/**
 * PR-W3-3A battlefield render + combat juice (render / host only, ARCH-04 / ARCH-16):
 * - juice.ts: SimEvents -> effects / trauma / hitstop / haptics (pure, deterministic, inputs untouched), the trauma²
 *   camera shake bounds of the director order (gunfire 1~2 px, breach / pulse 5~7 px, hitstop 0.08~0.1 s,
 *   muzzle flash 0.08 s, white hit flash 2 frames), pruning and the draw schedule;
 * - look.ts / interpolate.ts: the raider snapshots and draw positions;
 * - visuals: raider art (4 lines + commander), the simple LOD marker and the battlefield drawers.
 * Values come from JUICE_CONFIG / SIM_CONFIG; only the director's [F] numbers are pinned.
 */

import { describe, expect, it } from 'vitest';
import { HOST_CONFIG } from '../data/hostConfig';
import { JUICE_CONFIG } from '../data/juiceConfig';
import { RAID_PRESET_CONFIG } from '../data/raidPresetConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { ENEMY_KIND_IDS } from '../sim/combat/types';
import type { EnemyKindId } from '../sim/combat/types';
import { createRaidPresetWorld, stepWorld } from '../sim/world';
import type { SimEvent, Vec2, WorldState } from '../sim/world/types';
import { enemyPositions, interpolateEnemyPositions } from './interpolate';
import {
  applyJuiceEvents,
  cameraShake,
  createJuiceState,
  drawJuice,
  effectLifetime,
  pruneJuice,
  traumaAt,
} from './juice';
import type { JuiceContext } from './juice';
import { enemyLooks, enemyNextTile } from './look';
import {
  expectArtInvariants,
  expectInsideBox,
  fullSignature,
  geometrySignature,
  OFFSET_X,
  OFFSET_Y,
  paintedColours,
  paintedShapes,
  record,
} from './testHelpers';
import type { Box, CtxCall } from './testHelpers';
import type { DrawEnv, EnemyLook, JuiceState, VisualRegistry } from './types';
import { VISUALS, VISUALS_SIMPLE } from './visuals';
import { PALETTE } from './visuals/palette';

const cfg = SIM_CONFIG;
const J = JUICE_CONFIG;

function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error('missing value');
  return value;
}

/** The raid preset stepped until its raiders are on the map (one shared fixture; stepWorld is test-only here). */
const { before: W_PREV, after: W } = (() => {
  let world = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
  for (let i = 0; i < 2000 && world.combat.enemies.length === 0; i++) world = stepWorld(world, [], cfg).world;
  const before = world;
  for (let i = 0; i < 3; i++) world = stepWorld(world, [], cfg).world;
  return { before, after: world };
})();
const E0 = must(W.combat.enemies[0]);
const COMMANDER = must(W.combat.enemies.find((e) => cfg.combat.enemies[e.kind].commander));
const C0 = must(W.colonistIds[0]);

const CTX = (timeMs = 1000, prev: WorldState = W, curr: WorldState = W): JuiceContext => ({
  prev,
  curr,
  timeMs,
  combat: cfg.combat,
  config: J,
});

let nextId = 9000;
function ev(event: Omit<SimEvent, 'id' | 'tick'> & { readonly id?: number }): SimEvent {
  return { id: nextId++, tick: W.tick, ...event } as SimEvent;
}
const shot = (shooterId: string, targetId: string, hit: boolean): SimEvent =>
  ev({
    kind: 'shotResolved',
    causeKey: 'combat',
    payload: { shooterId, targetId, weapon: 'carbine', p: 0.5, hit, part: hit ? 'torso' : null, damage: hit ? 5 : 0, prdStreak: null },
  } as Omit<SimEvent, 'id' | 'tick'>);
/** PR-R CMB-70: the blast effect now plays on structureDestroyed (breachDetonated 🗑). */
const breach = (tiles: readonly number[]): SimEvent =>
  ev({ kind: 'structureDestroyed', causeKey: 'combat', payload: { enemyId: E0.id, kind: 'wall', tiles } } as Omit<SimEvent, 'id' | 'tick'>);
const pulse = (supportKind: 'weakPulse' | 'strongPulse', centerTile: number): SimEvent =>
  ev({
    kind: 'baseSupportUsed',
    causeKey: 'combat',
    payload: { supportKind, spent: 10, remainingAvailable: 50, centerTile, affectedIds: [] },
  } as Omit<SimEvent, 'id' | 'tick'>);
const commanderKilled = (enemyId: string): SimEvent =>
  ev({ kind: 'commanderKilled', causeKey: 'combat', payload: { raidId: 2, enemyId, moraleLossAdded: 10 } } as Omit<
    SimEvent,
    'id' | 'tick'
  >);

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
const shakeAmp = (trauma: number): number => J.shake.maxOffsetPx * trauma * trauma;

// ---------------------------------------------------------------------------------------------------------------------
// Director [F] numbers
// ---------------------------------------------------------------------------------------------------------------------

describe('PR-W3-3A juice config: the director [F] numbers', () => {
  it('muzzle flash 0.08 s, white hit flash 2 frames, hitstop 0.08~0.1 s within the host cap', () => {
    expect(J.durationsMs.muzzleFlash).toBe(80);
    expect(J.durationsMs.hitFlash).toBeLessThanOrEqual(Math.ceil((2 * 1000) / 60));
    expect(J.durationsMs.hitFlash).toBeGreaterThan(1000 / 60);
    for (const ms of Object.values(J.hitStopMs)) {
      expect(ms).toBeGreaterThanOrEqual(80);
      expect(ms).toBeLessThanOrEqual(100);
      expect(ms).toBeLessThanOrEqual(HOST_CONFIG.hitStop.maxMs);
    }
  });

  it('shake amplitude (maxOffsetPx × trauma²): gunfire 1~2 px, breach / pulses / commander 5~7 px', () => {
    const t = J.shake.trauma;
    expect(shakeAmp(t.gunfire)).toBeGreaterThanOrEqual(1);
    expect(shakeAmp(t.gunfire)).toBeLessThanOrEqual(2);
    for (const value of [t.breach, t.weakPulse, t.strongPulse]) {
      expect(shakeAmp(value)).toBeGreaterThanOrEqual(5);
      expect(shakeAmp(value)).toBeLessThanOrEqual(7);
    }
    expect(J.shake.maxOffsetPx).toBeLessThanOrEqual(7);
    for (const value of Object.values(t)) expect(value).toBeLessThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// applyJuiceEvents
// ---------------------------------------------------------------------------------------------------------------------

describe('PR-W3-3A applyJuiceEvents', () => {
  const enemyPos = enemyPositions(W);

  it('fixture: the preset raiders are on the map and a commander is among them', () => {
    expect(W.combat.enemies.length).toBe(RAID_PRESET_CONFIG.enemyKinds.length);
    expect(COMMANDER.kind).toBe('raiderCommander');
  });

  it('a colonist hit on a raider: tracer from the colonist to the raider + a white hit flash, gunfire trauma, no hitstop / haptic', () => {
    const r = applyJuiceEvents(createJuiceState(), [shot(C0, E0.id, true)], CTX(1000));
    const [s, flash] = r.state.effects;
    expect(r.state.effects).toHaveLength(2);
    expect(s).toMatchObject({ kind: 'shot', startMs: 1000, side: 'colonist', hit: true });
    if (s?.kind !== 'shot') throw new Error('shot');
    expect(s.from).toEqual(W.positionById[C0]);
    expect(s.to).toEqual(enemyPos[E0.id]);
    expect(flash).toEqual({ kind: 'hitFlash', startMs: 1000, targetId: E0.id });
    expect(r.state.trauma).toBe(J.shake.trauma.gunfire);
    expect(r.state.traumaAtMs).toBe(1000);
    expect(r.hitStopMs).toBe(0);
    expect(r.haptics).toEqual([]);
  });

  it('a raider hit on a colonist: enemy tracer + impactLight; a miss lands missOffsetTiles beside the target, no flash', () => {
    const hit = applyJuiceEvents(createJuiceState(), [shot(E0.id, C0, true)], CTX());
    expect(hit.state.effects[0]).toMatchObject({ kind: 'shot', side: 'enemy' });
    expect(hit.haptics).toEqual(['impactLight']);

    const miss = applyJuiceEvents(createJuiceState(), [shot(C0, E0.id, false)], CTX());
    expect(miss.state.effects).toHaveLength(1);
    const s = must(miss.state.effects[0]);
    if (s.kind !== 'shot') throw new Error('shot');
    expect(s.hit).toBe(false);
    expect(dist(s.to, must(enemyPos[E0.id]))).toBeCloseTo(J.missOffsetTiles, 6);
    expect(miss.haptics).toEqual([]);
  });

  it('a shot whose shooter or target is unknown changes nothing (same state object, no shake)', () => {
    const state = createJuiceState();
    const r = applyJuiceEvents(state, [shot('ghost', E0.id, true), shot(C0, 'ghost', false)], CTX());
    expect(r.state).toBe(state);
    expect(r.hitStopMs).toBe(0);
  });

  it('structureDestroyed (PR-R, was breachDetonated): one breach burst per debris tile at the tile centre, breach trauma + hitstop, impactHeavy', () => {
    const width = W.map.width;
    const tiles = [W.map.hatchIndex + 3, W.map.hatchIndex + 4];
    const r = applyJuiceEvents(createJuiceState(), [breach(tiles)], CTX());
    expect(r.state.effects.map((e) => e.kind)).toEqual(['burst', 'burst']);
    tiles.forEach((tile, k) => {
      const e = must(r.state.effects[k]);
      if (e.kind !== 'burst') throw new Error('burst');
      expect(e.burst).toBe('breach');
      expect(e.at).toEqual({ x: (tile % width) + 0.5, y: Math.floor(tile / width) + 0.5 });
    });
    expect(r.state.trauma).toBe(J.shake.trauma.breach);
    expect(r.hitStopMs).toBe(J.hitStopMs.breach);
    expect(r.haptics).toEqual(['impactHeavy']);
  });

  it('baseSupportUsed: a cyan ring of the pulse radius; only the strong pulse adds the hitstop', () => {
    const tile = W.map.hatchIndex;
    const strong = applyJuiceEvents(createJuiceState(), [pulse('strongPulse', tile)], CTX());
    expect(strong.state.effects[0]).toMatchObject({
      kind: 'empRing',
      radius: cfg.combat.support.pulses.strongPulse.radius,
      strong: true,
    });
    expect(strong.hitStopMs).toBe(J.hitStopMs.strongPulse);
    expect(strong.state.trauma).toBe(J.shake.trauma.strongPulse);
    expect(strong.haptics).toEqual(['impactHeavy']);

    const weak = applyJuiceEvents(createJuiceState(), [pulse('weakPulse', tile)], CTX());
    expect(weak.state.effects[0]).toMatchObject({ kind: 'empRing', radius: cfg.combat.support.pulses.weakPulse.radius, strong: false });
    expect(weak.hitStopMs).toBe(0);
    expect(weak.state.trauma).toBe(J.shake.trauma.weakPulse);
    expect(weak.haptics).toEqual(['impactLight']);
  });

  it('commanderKilled: a commander pop at the body (looked up in prev once it is gone), hitstop, impactHeavy', () => {
    const gone: WorldState = { ...W, combat: { ...W.combat, enemies: W.combat.enemies.filter((e) => e.id !== COMMANDER.id) } };
    const r = applyJuiceEvents(createJuiceState(), [commanderKilled(COMMANDER.id)], CTX(1000, W, gone));
    expect(r.state.effects[0]).toMatchObject({ kind: 'burst', burst: 'commander', at: enemyPos[COMMANDER.id] });
    expect(r.hitStopMs).toBe(J.hitStopMs.commanderKill);
    expect(r.state.trauma).toBe(J.shake.trauma.commanderKill);
    expect(r.haptics).toEqual(['impactHeavy']);
  });

  it('several hitstop events in one batch: the longest wins; haptics are deduplicated in a fixed order', () => {
    const r = applyJuiceEvents(
      createJuiceState(),
      [breach([W.map.hatchIndex]), commanderKilled(COMMANDER.id), pulse('weakPulse', W.map.hatchIndex), shot(E0.id, C0, true)],
      CTX(),
    );
    expect(r.hitStopMs).toBe(Math.max(J.hitStopMs.breach, J.hitStopMs.commanderKill));
    expect(r.haptics).toEqual(['impactHeavy', 'impactLight']);
  });

  it('raid milestones: warning / start -> warning haptic, end -> success; other events change nothing (same object)', () => {
    const state = createJuiceState();
    const warn = applyJuiceEvents(
      state,
      [ev({ kind: 'raidWarning', causeKey: 'combat', payload: { raidId: 2, source: 'radar', arrivalTick: 0, enemyCount: 6 } } as Omit<SimEvent, 'id' | 'tick'>)],
      CTX(),
    );
    expect(warn.haptics).toEqual(['warning']);
    expect(warn.state).toBe(state);
    const end = applyJuiceEvents(
      state,
      [ev({ kind: 'raidEnded', causeKey: 'combat', payload: { raidId: 2, outcome: 'repelled' } } as Omit<SimEvent, 'id' | 'tick'>)],
      CTX(),
    );
    expect(end.haptics).toEqual(['success']);
    expect(end.state).toBe(state);
    expect(applyJuiceEvents(state, [], CTX())).toEqual({ state, hitStopMs: 0, haptics: [] });
  });

  it('trauma raises to the max (never adds): repeated gunfire stays at gunfire; a breach raises it; later gunfire does not lower it', () => {
    let s: JuiceState = createJuiceState();
    for (let k = 0; k < 10; k++) s = applyJuiceEvents(s, [shot(C0, E0.id, true), shot(E0.id, C0, false)], CTX(1000)).state;
    expect(s.trauma).toBe(J.shake.trauma.gunfire);
    s = applyJuiceEvents(s, [breach([W.map.hatchIndex])], CTX(1000)).state;
    expect(s.trauma).toBe(J.shake.trauma.breach);
    s = applyJuiceEvents(s, [shot(C0, E0.id, true)], CTX(1000)).state;
    expect(s.trauma).toBe(J.shake.trauma.breach);
  });

  it('pure: inputs untouched, the same inputs give the same reaction; the effect list is capped at maxEffects (newest kept)', () => {
    const state = createJuiceState();
    const events = [shot(C0, E0.id, true), breach([W.map.hatchIndex]), commanderKilled(COMMANDER.id)];
    const snapshot = JSON.stringify({ state, events });
    const a = applyJuiceEvents(state, events, CTX());
    const b = applyJuiceEvents(state, events, CTX());
    expect(JSON.stringify({ state, events })).toBe(snapshot);
    expect(a).toEqual(b);

    const many = Array.from({ length: J.maxEffects + 20 }, () => shot(C0, E0.id, false));
    const capped = applyJuiceEvents(state, many, CTX());
    expect(capped.state.effects).toHaveLength(J.maxEffects);
    const last = must(capped.state.effects[J.maxEffects - 1]);
    if (last.kind !== 'shot') throw new Error('shot');
    expect(last.seed).toBe(must(many[many.length - 1]).id);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Shake / prune / draw schedule
// ---------------------------------------------------------------------------------------------------------------------

describe('PR-W3-3A camera shake, pruning and the draw schedule', () => {
  it('cameraShake: 0 without trauma; each axis within maxOffsetPx × trauma²; trauma decays linearly to 0', () => {
    expect(cameraShake(createJuiceState(), 500, J)).toEqual({ dx: 0, dy: 0 });
    for (const trauma of [J.shake.trauma.gunfire, J.shake.trauma.breach, J.shake.trauma.strongPulse]) {
      const s: JuiceState = { effects: [], trauma, traumaAtMs: 1000 };
      let peak = 0;
      for (let t = 1000; t < 1100; t += 4) {
        const { dx, dy } = cameraShake(s, t, J);
        const amp = shakeAmp(traumaAt(s, t, J));
        expect(Math.abs(dx)).toBeLessThanOrEqual(amp + 1e-9);
        expect(Math.abs(dy)).toBeLessThanOrEqual(amp + 1e-9);
        peak = Math.max(peak, Math.abs(dx), Math.abs(dy));
      }
      expect(peak).toBeGreaterThan(0);
      const endMs = 1000 + (trauma / J.shake.decayPerSecond) * 1000;
      expect(traumaAt(s, endMs + 1, J)).toBe(0);
      expect(cameraShake(s, endMs + 1, J)).toEqual({ dx: 0, dy: 0 });
      expect(cameraShake(s, 1037, J)).toEqual(cameraShake(s, 1037, J));
    }
  });

  it('pruneJuice drops expired effects only, and returns the same object when nothing expired', () => {
    const r = applyJuiceEvents(createJuiceState(), [shot(C0, E0.id, true), pulse('strongPulse', W.map.hatchIndex)], CTX(0));
    expect(pruneJuice(r.state, 1, J)).toBe(r.state);
    const flashGone = pruneJuice(r.state, J.durationsMs.hitFlash, J);
    expect(flashGone.effects.map((e) => e.kind)).toEqual(['shot', 'empRing']);
    const allGone = pruneJuice(r.state, Math.max(...r.state.effects.map((e) => effectLifetime(e, J))), J);
    expect(allGone.effects).toEqual([]);
    expect(allGone.trauma).toBe(r.state.trauma);
  });

  /** A registry whose juice drawers only log their calls. */
  function juiceLog(): { registry: Pick<VisualRegistry, 'juice'>; log: string[] } {
    const log: string[] = [];
    const registry: Pick<VisualRegistry, 'juice'> = {
      juice: {
        tracer: (_e, _f, _t, side) => log.push(`tracer:${side}`),
        muzzleFlash: () => log.push('muzzle'),
        impact: (_e, _a, hit) => log.push(`impact:${hit}`),
        hitFlash: () => log.push('hitFlash'),
        empRing: (_e, _c, _r, strong) => log.push(`empRing:${strong}`),
        burst: (_e, _a, kind) => log.push(`burst:${kind}`),
      },
    };
    return { registry, log };
  }
  const envAt = (timeMs: number): DrawEnv => ({ ctx: {} as CanvasRenderingContext2D, projection: undefined as never, timeMs });

  it('drawJuice: tracer + muzzle flash at once, the muzzle flash only for 0.08 s, the white flash only for its 2 frames and only on a unit still drawn', () => {
    const state = applyJuiceEvents(createJuiceState(), [shot(C0, E0.id, true)], CTX(0)).state;
    const units = { [E0.id]: { x: 1, y: 1 } };
    const at = (t: number, positions: Readonly<Record<string, Vec2>> = units): string[] => {
      const { registry, log } = juiceLog();
      drawJuice(envAt(t), state, registry, positions, J);
      return log;
    };
    expect(at(0)).toEqual(['tracer:colonist', 'muzzle', 'hitFlash']);
    expect(at(J.durationsMs.muzzleFlash - 1)).toContain('muzzle');
    expect(at(J.durationsMs.muzzleFlash)).not.toContain('muzzle');
    expect(at(J.durationsMs.hitFlash)).not.toContain('hitFlash');
    expect(at(0, {})).not.toContain('hitFlash');
    expect(at(J.durationsMs.tracer * 0.5)).toContain('impact:true');
    expect(at(J.durationsMs.tracer)).not.toContain('tracer:colonist');
  });

  it('drawJuice: rings and bursts run for their durations; future effects are skipped', () => {
    const state = applyJuiceEvents(
      createJuiceState(),
      [pulse('weakPulse', W.map.hatchIndex), breach([W.map.hatchIndex]), commanderKilled(COMMANDER.id)],
      CTX(100),
    ).state;
    const at = (t: number): string[] => {
      const { registry, log } = juiceLog();
      drawJuice(envAt(t), state, registry, {}, J);
      return log;
    };
    expect(at(50)).toEqual([]);
    expect(at(100)).toEqual(['empRing:false', 'burst:breach', 'burst:commander']);
    expect(at(100 + J.durationsMs.empRing)).not.toContain('empRing:false');
    expect(at(100 + J.durationsMs.breachBurst)).not.toContain('burst:breach');
    expect(at(100 + J.durationsMs.killBurst)).toContain('burst:commander');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Raider snapshots and positions
// ---------------------------------------------------------------------------------------------------------------------

describe('PR-W3-3A raider looks and positions', () => {
  it('enemyLooks: one look per raider in order, line / commander from the roster, full HP at spawn, pure', () => {
    const snapshot = JSON.stringify(W.combat.enemies);
    const looks = enemyLooks(W, cfg);
    expect(JSON.stringify(W.combat.enemies)).toBe(snapshot);
    expect(looks.map((l) => l.id)).toEqual(W.combat.enemies.map((e) => e.id));
    for (const [k, l] of looks.entries()) {
      const e = must(W.combat.enemies[k]);
      expect(l.kind).toBe(e.kind);
      expect(l.line).toBe(cfg.combat.enemies[e.kind].line);
      expect(l.commander).toBe(cfg.combat.enemies[e.kind].commander);
      expect(l.hpRatio).toBeCloseTo(1, 6);
      expect(l.disrupted).toBe(false);
      expect([-1, 1]).toContain(l.facing);
    }
    expect(looks.filter((l) => l.commander)).toHaveLength(1);
    expect(enemyLooks(W, cfg)).toEqual(looks);
  });

  it('enemyLooks: disrupted while tick < disruptedUntilTick; retreating in the retreat state', () => {
    const patched: WorldState = {
      ...W,
      combat: {
        ...W.combat,
        enemies: W.combat.enemies.map((e, k) =>
          k === 0 ? { ...e, disruptedUntilTick: W.tick + 1 } : k === 1 ? { ...e, aiState: 'retreat' as const } : e,
        ),
      },
    };
    const looks = enemyLooks(patched, cfg);
    expect(must(looks[0]).disrupted).toBe(true);
    expect(must(looks[1]).retreating).toBe(true);
    const expired: WorldState = { ...patched, tick: W.tick + 1 };
    expect(must(enemyLooks(expired, cfg)[0]).disrupted).toBe(false);
  });

  it('enemyNextTile: approach raiders step along the flow field; a skirmisher stands', () => {
    const approaching = W.combat.enemies.filter((e) => e.aiState === 'approach');
    expect(approaching.length).toBeGreaterThan(0);
    for (const e of approaching) {
      const next = enemyNextTile(W, e);
      expect(next).not.toBeNull();
      const width = W.map.width;
      const dx = Math.abs((must(next) % width) - (e.tile % width));
      const dy = Math.abs(Math.floor(must(next) / width) - Math.floor(e.tile / width));
      expect(Math.max(dx, dy)).toBe(1);
    }
    expect(enemyNextTile(W, { ...E0, aiState: 'skirmish' })).toBeNull();
  });

  it('enemyPositions: the tile centre moved by moveProgress toward the next tile', () => {
    const width = W.map.width;
    const positions = enemyPositions(W);
    for (const e of W.combat.enemies) {
      const pos = must(positions[e.id]);
      const centre = { x: (e.tile % width) + 0.5, y: Math.floor(e.tile / width) + 0.5 };
      const next = enemyNextTile(W, e);
      if (next === null || e.moveProgress <= 0) expect(pos).toEqual(centre);
      else expect(dist(pos, centre)).toBeLessThanOrEqual(Math.SQRT2 * e.moveProgress + 1e-9);
    }
  });

  it('interpolateEnemyPositions: alpha 0 -> previous position, 1 -> current; a raider new this tick is drawn where it is', () => {
    const snap = 3;
    const prev = enemyPositions(W_PREV);
    const curr = enemyPositions(W);
    const a0 = interpolateEnemyPositions(W_PREV, W, 0, snap);
    const a1 = interpolateEnemyPositions(W_PREV, W, 1, snap);
    for (const e of W.combat.enemies) {
      const was = prev[e.id];
      expect(a0[e.id]).toEqual(was !== undefined && dist(was, must(curr[e.id])) <= snap ? was : curr[e.id]);
      expect(must(a1[e.id]).x).toBeCloseTo(must(curr[e.id]).x, 9);
      expect(must(a1[e.id]).y).toBeCloseTo(must(curr[e.id]).y, 9);
    }
    const empty: WorldState = { ...W_PREV, combat: { ...W_PREV.combat, enemies: [] } };
    expect(interpolateEnemyPositions(empty, W, 0, snap)).toEqual(curr);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Raider art
// ---------------------------------------------------------------------------------------------------------------------

const POS = { x: 10.5, y: 20.5 };
const PX = 32;

function lookOf(kind: EnemyKindId, over: Partial<EnemyLook> = {}): EnemyLook {
  const roster = cfg.combat.enemies[kind];
  return {
    id: `e-${kind}`,
    kind,
    line: roster.line,
    commander: roster.commander,
    hpRatio: 1,
    disrupted: false,
    retreating: false,
    moving: false,
    facing: 1,
    ...over,
  };
}

/** The raider box: [p.x - 0.8s, p.x + 0.8s] x [p.y - 1.3s, p.y + 0.7s] (the colonist unit box). */
function unitBox(px: number): Box {
  const x = POS.x * px + OFFSET_X;
  const y = POS.y * px + OFFSET_Y;
  return { x0: x - 0.8 * px, y0: y - 1.3 * px, x1: x + 0.8 * px, y1: y + 0.7 * px };
}

const drawEnemy = (look: EnemyLook, timeMs = 0, px = PX, registry: VisualRegistry = VISUALS): CtxCall[] =>
  record(px, (env) => registry.enemy(env, POS, look), timeMs);

describe('PR-W3-3A raider art (4 lines + commander)', () => {
  it('every kind × facing × state: palette colours only, no text / transform / gradient, inside the unit box', () => {
    for (const kind of ENEMY_KIND_IDS) {
      for (const facing of [-1, 1] as const) {
        for (const over of [{}, { moving: true }, { disrupted: true }, { hpRatio: 0.3 }, { retreating: true }]) {
          for (const px of [16, PX]) {
            for (const timeMs of [0, 333]) {
              const calls = drawEnemy(lookOf(kind, { facing, ...over }), timeMs, px);
              const label = `${kind} f${facing} ${JSON.stringify(over)} px${px} t${timeMs}`;
              expectArtInvariants(calls, label);
              expectInsideBox(calls, unitBox(px), label);
            }
          }
        }
      }
    }
  });

  it('outlined units: every raider strokes the unit outline and paints the hostile armband + dot eyes', () => {
    for (const kind of ENEMY_KIND_IDS) {
      const colours = paintedColours(drawEnemy(lookOf(kind)));
      for (const token of [PALETTE.unitOutline, PALETTE.raiderBand, PALETTE.raiderMask]) {
        expect(colours.has(token), `${kind} paints ${token}`).toBe(true);
      }
    }
  });

  it('the kinds are told apart by shape (distinct geometry), the commander by its antenna beacon', () => {
    const signatures = new Set(ENEMY_KIND_IDS.map((kind) => geometrySignature(drawEnemy(lookOf(kind)))));
    expect(signatures.size).toBe(ENEMY_KIND_IDS.length);
    const commander = ENEMY_KIND_IDS.find((k) => cfg.combat.enemies[k].commander);
    expect(commander).toBeDefined();
    const pictures = [0, 100, 200, 400, 500, 600].map((t) => paintedColours(drawEnemy(lookOf(must(commander)), t)));
    expect(pictures.some((c) => c.has(PALETTE.raiderBeacon))).toBe(true);
    expect(pictures.every((c) => c.has(PALETTE.raiderAntenna))).toBe(true);
    for (const kind of ENEMY_KIND_IDS.filter((k) => k !== commander)) {
      expect(paintedColours(drawEnemy(lookOf(kind))).has(PALETTE.raiderBeacon), kind).toBe(false);
    }
  });

  it('facing mirrors the picture; moving animates the legs with env.timeMs', () => {
    for (const kind of ENEMY_KIND_IDS) {
      expect(fullSignature(drawEnemy(lookOf(kind, { facing: -1 })))).not.toBe(fullSignature(drawEnemy(lookOf(kind, { facing: 1 }))));
      const walking = [0, 170, 340].map((t) => fullSignature(drawEnemy(lookOf(kind, { moving: true }), t)));
      expect(new Set(walking).size, kind).toBeGreaterThan(1);
    }
  });

  it('HP bar: the fill shrinks with hpRatio (none at 0); EMP-disrupted raiders crackle with sparks', () => {
    const fillWidth = (hpRatio: number): number =>
      paintedShapes(drawEnemy(lookOf('raiderShooter', { hpRatio })))
        .filter((s) => s.colour === PALETTE.enemyHpFill)
        .flatMap((s) => s.prims)
        .reduce((w, p) => w + (p.kind === 'rect' ? p.w : 0), 0);
    expect(fillWidth(1)).toBeGreaterThan(fillWidth(0.5));
    expect(fillWidth(0.5)).toBeGreaterThan(0);
    expect(fillWidth(0)).toBe(0);
    expect(paintedColours(drawEnemy(lookOf('raiderAssault', { disrupted: true }))).has(PALETTE.empSpark)).toBe(true);
    expect(paintedColours(drawEnemy(lookOf('raiderAssault'))).has(PALETTE.empSpark)).toBe(false);
  });

  it('the raider shadow is one ellipse in the shadow token; the detailed raider never paints it', () => {
    const shadow = record(PX, (env) => VISUALS.shadow.enemy(env, POS, lookOf('raiderShooter')));
    expect([...paintedColours(shadow)]).toEqual([PALETTE.shadow]);
    for (const kind of ENEMY_KIND_IDS) expect(paintedColours(drawEnemy(lookOf(kind))).has(PALETTE.shadow)).toBe(false);
  });

  it('simple LOD: one marker + HP bar, the commander told apart by colour', () => {
    for (const kind of ENEMY_KIND_IDS) {
      const calls = drawEnemy(lookOf(kind), 0, 8, VISUALS_SIMPLE);
      expectArtInvariants(calls, `${kind} simple`);
    }
    const normal = paintedColours(drawEnemy(lookOf('raiderShooter'), 0, 8, VISUALS_SIMPLE));
    const boss = paintedColours(drawEnemy(lookOf('raiderCommander'), 0, 8, VISUALS_SIMPLE));
    expect(normal.has(PALETTE.enemySimple)).toBe(true);
    expect(boss.has(PALETTE.enemyCommanderSimple)).toBe(true);
    expect(record(8, (env) => VISUALS_SIMPLE.shadow.enemy(env, POS, lookOf('raiderShooter')))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Battlefield drawers
// ---------------------------------------------------------------------------------------------------------------------

describe('PR-W3-3A battlefield drawers (smoke / blood / formation slot / support aim / juice primitives)', () => {
  const env0 = (draw: (env: DrawEnv) => void, timeMs = 0): CtxCall[] => record(PX, draw, timeMs);

  it('every drawer keeps the art invariants in both LOD registries', () => {
    for (const registry of [VISUALS, VISUALS_SIMPLE]) {
      const drawers: Array<[string, (env: DrawEnv) => void]> = [
        ['smoke', (env) => registry.smoke(env, POS, 2.5, 1)],
        ['formationSlot', (env) => registry.formationSlot(env, 3, 4, false)],
        ['formationSlotOccupied', (env) => registry.formationSlot(env, 3, 4, true)],
        ['supportAim', (env) => registry.supportAim(env, POS, 3, 'strongPulse', true)],
        ['supportAimInvalid', (env) => registry.supportAim(env, POS, 3, 'weakPulse', false)],
        ['tracer', (env) => registry.juice.tracer(env, POS, { x: 14, y: 18 }, 'colonist', 0.3)],
        ['tracerEnemy', (env) => registry.juice.tracer(env, POS, { x: 14, y: 18 }, 'enemy', 0.3)],
        ['muzzleFlash', (env) => registry.juice.muzzleFlash(env, POS, { x: 14, y: 18 }, 0.2)],
        ['impactHit', (env) => registry.juice.impact(env, POS, true, 7, 0.2)],
        ['impactMiss', (env) => registry.juice.impact(env, POS, false, 7, 0.2)],
        ['hitFlash', (env) => registry.juice.hitFlash(env, POS, 0.2)],
        ['empRing', (env) => registry.juice.empRing(env, POS, 4, true, 0.4)],
        ['burstBreach', (env) => registry.juice.burst(env, POS, 'breach', 3, 0.3)],
        ['burstKill', (env) => registry.juice.burst(env, POS, 'kill', 3, 0.3)],
        ['burstCommander', (env) => registry.juice.burst(env, POS, 'commander', 3, 0.3)],
      ];
      for (const [name, draw] of drawers) expectArtInvariants(env0(draw), name);
    }
    expectArtInvariants(env0((env) => VISUALS.bleed(env, POS, 0.7, 5)), 'bleed');
  });

  it('formation slot: inside its tile, occupied vs free differ; support aim: invalid uses the invalid colour', () => {
    for (const occupied of [false, true]) {
      const calls = env0((env) => VISUALS.formationSlot(env, 3, 4, occupied));
      const { x0, y0 } = { x0: 3 * PX + OFFSET_X, y0: 4 * PX + OFFSET_Y };
      expectInsideBox(calls, { x0, y0, x1: x0 + PX, y1: y0 + PX }, `slot ${occupied}`);
    }
    expect(fullSignature(env0((env) => VISUALS.formationSlot(env, 3, 4, true)))).not.toBe(
      fullSignature(env0((env) => VISUALS.formationSlot(env, 3, 4, false))),
    );
    const invalid = paintedColours(env0((env) => VISUALS.supportAim(env, POS, 3, 'weakPulse', false)));
    expect(invalid.has(PALETTE.aimInvalid)).toBe(true);
    expect(invalid.has(PALETTE.aimRing)).toBe(false);
    const valid = paintedColours(env0((env) => VISUALS.supportAim(env, POS, 3, 'weakPulse', true)));
    expect(valid.has(PALETTE.aimRing)).toBe(true);
  });

  it('smoke fades with `fade`; blood dots grow in number with the intensity; the EMP ring is cyan; the hit flash white', () => {
    const alphaOf = (fade: number): number =>
      Math.max(...paintedShapes(env0((env) => VISUALS.smoke(env, POS, 2, fade))).map((s) => s.alpha));
    expect(alphaOf(1)).toBeGreaterThan(alphaOf(0.3));
    const dots = (intensity: number): number => paintedShapes(env0((env) => VISUALS.bleed(env, POS, intensity, 5))).length;
    expect(dots(1)).toBeGreaterThan(dots(0));
    expect(paintedColours(env0((env) => VISUALS.juice.empRing(env, POS, 4, false, 0.3))).has(PALETTE.empRing)).toBe(true);
    expect(paintedColours(env0((env) => VISUALS.juice.hitFlash(env, POS, 0))).has(PALETTE.hitFlash)).toBe(true);
  });

  it('juice primitives are deterministic (same seed + t -> same picture) and animate with t', () => {
    const at = (t: number): string => fullSignature(env0((env) => VISUALS.juice.burst(env, POS, 'breach', 11, t)));
    expect(at(0.4)).toBe(at(0.4));
    expect(at(0.1)).not.toBe(at(0.6));
    const ring = (t: number): string => fullSignature(env0((env) => VISUALS.juice.empRing(env, POS, 4, true, t)));
    expect(ring(0.1)).not.toBe(ring(0.7));
  });
});
