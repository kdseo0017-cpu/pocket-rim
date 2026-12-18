/**
 * PR-W3-3A combat juice (render / host only, ARCH-04 / ARCH-16). Pure functions: SimEvents + the frame clock in,
 * a new JuiceState out (inputs never mutated, no Math.random / Date.now — details come from event ids). The juice
 * never feeds back into the simulation: the only outputs are drawings, a camera offset, a hitstop length for the host
 * clock and haptic cues for the platform port.
 *
 * Event -> reaction table (JuiceConfig values):
 * - shotResolved: tracer + muzzle flash (+ impact sparks on a hit / dust beside the target on a miss), white hit flash
 *   on the target, trauma >= gunfire; a colonist hit -> 'impactLight'.
 * - structureDestroyed (PR-R CMB-47 — replaces the abolished breachDetonated): one breach burst per destroyed tile,
 *   trauma >= breach, hitstop breach, 'impactHeavy'.
 * - baseSupportUsed: cyan EMP shockwave to the pulse radius, trauma >= weak / strong pulse, the strong pulse adds the
 *   hitstop; 'impactHeavy' (strong) / 'impactLight' (weak).
 * - enemyKilled: kill pop at the body. commanderKilled: commander pop, trauma, hitstop, 'impactHeavy'.
 * - raidWarning / raidStarted -> 'warning'; raidEnded -> 'success'.
 */

import type { JuiceConfig } from '../data/juiceConfig';
import type { CombatConfig } from '../sim/combat/types';
import type { SimEvent, Vec2, WorldState } from '../sim/world/types';
import { enemyPositions } from './interpolate';
import { PALETTE } from './visuals/palette';
import type { DrawEnv, JuiceEffect, JuiceHaptic, JuiceReaction, JuiceState, VisualRegistry } from './types';

const TAU = Math.PI * 2;
const HAPTIC_ORDER: readonly JuiceHaptic[] = ['impactHeavy', 'warning', 'success', 'impactLight'];

export function createJuiceState(): JuiceState {
  return { effects: [], trauma: 0, traumaAtMs: 0 };
}

/** Trauma at `timeMs` (linear decay from the last raise, never below 0). */
export function traumaAt(state: JuiceState, timeMs: number, config: JuiceConfig): number {
  const elapsed = Math.max(0, timeMs - state.traumaAtMs) / 1000;
  return Math.max(0, state.trauma - elapsed * config.shake.decayPerSecond);
}

/**
 * Camera shake offset (screen px) at `timeMs`: maxOffsetPx × trauma² × a deterministic two-wave pattern of the clock
 * (each component in [-1, 1]). 0 when there is no trauma.
 */
export function cameraShake(state: JuiceState, timeMs: number, config: JuiceConfig): { readonly dx: number; readonly dy: number } {
  const trauma = traumaAt(state, timeMs, config);
  if (trauma <= 0) return { dx: 0, dy: 0 };
  const amp = config.shake.maxOffsetPx * trauma * trauma;
  const w = TAU * config.shake.frequencyHz * (timeMs / 1000);
  return {
    dx: amp * Math.sin(w) * Math.cos(w * 0.61 + 0.7),
    dy: amp * Math.sin(w * 0.83 + 1.9) * Math.cos(w * 0.47),
  };
}

/** Lifetime (ms) of one effect. */
export function effectLifetime(effect: JuiceEffect, config: JuiceConfig): number {
  const d = config.durationsMs;
  switch (effect.kind) {
    case 'shot':
      return Math.max(d.tracer, d.muzzleFlash, d.tracer * 0.5 + d.impact);
    case 'hitFlash':
      return d.hitFlash;
    case 'empRing':
      return d.empRing;
    case 'burst':
      return effect.burst === 'breach' ? d.breachBurst : effect.burst === 'commander' ? d.killBurst * 2 : d.killBurst;
    case 'blackout':
      return d.blackout;
  }
}

/** Drops the effects whose lifetime has passed at `timeMs` (same object when nothing changed). */
export function pruneJuice(state: JuiceState, timeMs: number, config: JuiceConfig): JuiceState {
  const effects = state.effects.filter((e) => timeMs - e.startMs < effectLifetime(e, config));
  return effects.length === state.effects.length ? state : { ...state, effects };
}

/** Integer hash of an event id -> [0, 1). */
function hash01(seed: number, k: number): number {
  let h = (seed * 374761393 + k * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) % 10000) / 10000;
}

export interface JuiceContext {
  /** The worlds of the frame the events arrived in (a unit removed this tick is looked up in `prev`). */
  readonly prev: WorldState;
  readonly curr: WorldState;
  readonly timeMs: number;
  readonly combat: Pick<CombatConfig, 'support' | 'spells'>;
  readonly config: JuiceConfig;
}

/** Applies one batch of SimEvents (runtime.onEvents). */
export function applyJuiceEvents(state: JuiceState, events: readonly SimEvent[], ctx: JuiceContext): JuiceReaction {
  const { curr, prev, timeMs, config } = ctx;
  const enemiesNow = enemyPositions(curr);
  let enemiesBefore: Readonly<Record<string, Vec2>> | null = null;
  const positionOf = (id: string): Vec2 | null => {
    const colonist = curr.positionById[id] ?? prev.positionById[id];
    if (colonist !== undefined) return colonist;
    const enemy = enemiesNow[id];
    if (enemy !== undefined) return enemy;
    enemiesBefore ??= enemyPositions(prev);
    return enemiesBefore[id] ?? null;
  };
  const tileCentre = (tile: number): Vec2 => ({ x: (tile % curr.map.width) + 0.5, y: Math.floor(tile / curr.map.width) + 0.5 });

  const added: JuiceEffect[] = [];
  let trauma = traumaAt(state, timeMs, config);
  let raised = false;
  let hitStopMs = 0;
  const haptics = new Set<JuiceHaptic>();
  const raise = (value: number): void => {
    if (value > trauma) trauma = value;
    raised = true;
  };

  for (const event of events) {
    switch (event.kind) {
      case 'shotResolved': {
        const from = positionOf(event.payload.shooterId);
        const target = positionOf(event.payload.targetId);
        if (from === null || target === null) break;
        const side = curr.positionById[event.payload.shooterId] !== undefined ? 'colonist' : 'enemy';
        let to = target;
        if (!event.payload.hit) {
          const a = hash01(event.id, 1) * TAU;
          to = { x: target.x + Math.cos(a) * config.missOffsetTiles, y: target.y + Math.sin(a) * config.missOffsetTiles };
        }
        added.push({ kind: 'shot', startMs: timeMs, from, to, side, hit: event.payload.hit, seed: event.id });
        if (event.payload.hit) {
          added.push({ kind: 'hitFlash', startMs: timeMs, targetId: event.payload.targetId });
          if (curr.positionById[event.payload.targetId] !== undefined) haptics.add('impactLight');
        }
        raise(config.shake.trauma.gunfire);
        break;
      }
      // PR-R CMB-70: the contact-breach blast (breachDetonated 🗑) now plays when a structure reaches 0 HP.
      case 'structureDestroyed': {
        event.payload.tiles.forEach((tile, k) =>
          added.push({ kind: 'burst', startMs: timeMs, at: tileCentre(tile), burst: 'breach', seed: event.id * 31 + k }),
        );
        raise(config.shake.trauma.breach);
        hitStopMs = Math.max(hitStopMs, config.hitStopMs.breach);
        haptics.add('impactHeavy');
        break;
      }
      case 'baseSupportUsed': {
        const kind = event.payload.supportKind;
        const strong = kind === 'strongPulse' || kind === 'rampartPulse';
        const radius =
          kind === 'empPulse'
            ? ctx.combat.spells.empPulse.radius
            : kind === 'rampartPulse' || kind === 'emergencyReinforce'
              ? ctx.combat.spells.rampartPulse.effectRadius
              : ctx.combat.support.pulses[kind].radius;
        added.push({
          kind: 'empRing',
          startMs: timeMs,
          center: tileCentre(event.payload.centerTile),
          radius,
          strong,
        });
        raise(strong ? config.shake.trauma.strongPulse : config.shake.trauma.weakPulse);
        if (strong) hitStopMs = Math.max(hitStopMs, config.hitStopMs.strongPulse);
        haptics.add(strong ? 'impactHeavy' : 'impactLight');
        break;
      }
      case 'enemyKilled':
        added.push({
          kind: 'burst',
          startMs: timeMs,
          at: { x: event.payload.x + 0.5, y: event.payload.y + 0.5 },
          burst: 'kill',
          seed: event.id,
        });
        break;
      case 'commanderKilled': {
        const at = positionOf(event.payload.enemyId);
        if (at !== null) added.push({ kind: 'burst', startMs: timeMs, at, burst: 'commander', seed: event.id });
        raise(config.shake.trauma.commanderKill);
        hitStopMs = Math.max(hitStopMs, config.hitStopMs.commanderKill);
        haptics.add('impactHeavy');
        break;
      }
      case 'raidWarning':
      case 'raidStarted':
        haptics.add('warning');
        break;
      case 'raidEnded':
        haptics.add('success');
        break;
      // 개편 R8 WRP-21: the lever pulled into combat power mode → the whole base goes dark for a moment.
      case 'combatPowerSwitched':
        if (event.payload.on) added.push({ kind: 'blackout', startMs: timeMs });
        break;
      default:
        break;
    }
  }

  if (added.length === 0 && !raised) return { state, hitStopMs, haptics: HAPTIC_ORDER.filter((h) => haptics.has(h)) };
  const all = [...state.effects, ...added];
  const effects = all.length > config.maxEffects ? all.slice(all.length - config.maxEffects) : all;
  const next: JuiceState = raised ? { effects, trauma, traumaAtMs: timeMs } : { ...state, effects };
  return { state: next, hitStopMs, haptics: HAPTIC_ORDER.filter((h) => haptics.has(h)) };
}

/**
 * Draws every live effect through the registry's juice drawers. `unitPositions` = the interpolated colonist + raider
 * positions of this frame (the white hit flash follows its unit; a unit gone this frame shows none).
 */
export function drawJuice(
  env: DrawEnv,
  state: JuiceState,
  registry: Pick<VisualRegistry, 'juice'>,
  unitPositions: Readonly<Record<string, Vec2>>,
  config: JuiceConfig,
): void {
  const d = config.durationsMs;
  const now = env.timeMs;
  for (const effect of state.effects) {
    const age = now - effect.startMs;
    if (age < 0) continue;
    switch (effect.kind) {
      case 'shot': {
        if (age < d.tracer) registry.juice.tracer(env, effect.from, effect.to, effect.side, age / d.tracer);
        if (age < d.muzzleFlash) registry.juice.muzzleFlash(env, effect.from, effect.to, age / d.muzzleFlash);
        const impactAge = age - d.tracer * 0.5;
        if (impactAge >= 0 && impactAge < d.impact) {
          registry.juice.impact(env, effect.to, effect.hit, effect.seed, impactAge / d.impact);
        }
        break;
      }
      case 'hitFlash': {
        const at = unitPositions[effect.targetId];
        if (at !== undefined && age < d.hitFlash) registry.juice.hitFlash(env, at, age / d.hitFlash);
        break;
      }
      case 'empRing':
        if (age < d.empRing) registry.juice.empRing(env, effect.center, effect.radius, effect.strong, age / d.empRing);
        break;
      case 'burst': {
        const life = effectLifetime(effect, config);
        if (age < life) registry.juice.burst(env, effect.at, effect.burst, effect.seed, age / life);
        break;
      }
      case 'blackout': {
        // 개편 R8 WRP-21: snap dark, then lift (alpha × (1 − t)²) — a plain screen tint, no new art.
        if (age >= d.blackout) break;
        const t = age / d.blackout;
        const { ctx } = env;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = config.blackoutAlpha * (1 - t) * (1 - t);
        ctx.fillStyle = PALETTE.blackoutTint;
        ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        ctx.restore();
        break;
      }
    }
  }
}
