import { CONFIG } from './config';
import { updateCombatFlag, updateEnemies, updateTowers } from './combat';
import { applyCommand } from './commands';
import { generator } from './deck';
import { moodMult, tryCompleteResearch, updateOtters } from './otters';
import { updateLeverCascade, updatePower } from './power';
import { updateJourney, updateStory } from './story';
import type { Command, GameState } from './types';
import { log } from './util';

/** Advance the simulation by one fixed tick. Deterministic: same seed + same commands = same result. */
export function step(s: GameState, cmds: readonly Command[] = []): void {
  if (s.over) return;
  const dt = CONFIG.dt;
  for (const c of cmds) applyCommand(s, c);

  updateLeverCascade(s, dt);
  updatePower(s, dt);
  updateJourney(s, dt);
  updateStory(s, dt);
  updateEnemies(s, dt);
  updateTowers(s, dt, moodMult);
  updateCombatFlag(s, dt);
  updateOtters(s, dt);
  if (s.tick % 30 === 0) tryCompleteResearch(s);

  // slow: crops
  if (!s.combat) {
    const rate = (s.research.done.includes('hydro') ? 1.5 : 1) / CONFIG.food.farmGrowTime;
    for (const m of s.modules) {
      if (m.kind !== 'farm' || !m.built) continue;
      m.cooldown = Math.max(0, m.cooldown - dt);
      if (m.powered && m.growth < 1) m.growth = Math.min(1, m.growth + rate * (m.cooldown > 0 ? 1 : CONFIG.food.untendedMult) * dt);
    }
    s.dayTime += dt;
  }
  // fx
  s.rallyT = Math.max(0, s.rallyT - dt);
  for (const f of s.flares) f.t -= dt;
  s.flares = s.flares.filter((f) => f.t > 0);
  for (const t of s.tracers) t.t -= dt;
  s.tracers = s.tracers.filter((t) => t.t > 0);
  for (const f of s.floats) { f.t -= dt; f.y -= 0.6 * dt; }
  s.floats = s.floats.filter((f) => f.t > 0);
  for (const r of s.rooms) r.flicker = Math.max(0, r.flicker - dt);

  // game over
  if (generator(s).hp <= 0 && !s.over) {
    s.over = 'lose';
    s.overReason = 'The generator was torn apart. The machine goes dark and does not wake.';
    log(s, s.overReason, 'bad');
  }
  const alive = s.otters.filter((o) => !o.dead);
  if (!s.over && alive.length === 0) {
    s.over = 'lose';
    s.overReason = 'No one is left to keep the lights on.';
    log(s, s.overReason, 'bad');
  }
  // all down only ends the run while the fight is still on; otherwise they wake up on their own
  if (!s.over && s.combat && alive.length > 0 && alive.every((o) => o.downed)) {
    s.allDownedT += dt;
    if (s.allDownedT >= CONFIG.otter.allDownedLoseAfter) {
      s.over = 'lose';
      s.overReason = 'The whole crew is down. The machine rolls on, empty.';
      log(s, s.overReason, 'bad');
    }
  } else s.allDownedT = 0;

  s.tick += 1;
  s.time += dt;
}
