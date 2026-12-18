import { CONFIG } from '../sim/config';
import { roomAt, modulesOf } from '../sim/deck';
import { distToDeck, dist } from '../sim/util';
import type { Command, GameState, ModuleKind } from '../sim/types';

export interface Bot { name: string; think(s: GameState): Command[] }

/** Does nothing at all. If this bot wins, the game is too easy. */
export function idleBot(): Bot {
  return { name: 'idle', think: (s) => {
    const out: Command[] = [];
    for (const e of s.events) if (e.kind === 'survivor' && !e.answered) out.push({ t: 'event', eventId: e.id, accept: true });
    return out;
  } };
}

/** Only pulls the lever and mans towers. No salvage, no building. */
export function leverOnlyBot(): Bot {
  const h = heuristicBot({ salvage: false, build: false, skills: false });
  return { name: 'lever-only', think: h.think };
}

/** Plays like the heuristic bot but never pulls the lever: measures how much the lever matters. */
export function noLeverBot(): Bot {
  const h = heuristicBot({ lever: false });
  return { name: 'no-lever', think: h.think };
}

/** Pulls the lever the moment the alarm sounds instead of waiting: towers ready, but the home goes cold sooner. */
export function earlyLeverBot(): Bot {
  const h = heuristicBot({ early: true });
  return { name: 'early-lever', think: h.think };
}

/** Waits until the monsters touch the hull before pulling: towers are still spinning up at contact. */
export function lateLeverBot(): Bot {
  const h = heuristicBot({ leverAt: 1 });
  return { name: 'late-lever', think: h.think };
}

/** A reasonable player: salvage when calm, build towers, pull the lever in time, run from raids behind. */
export function heuristicBot(opts: { salvage?: boolean; build?: boolean; skills?: boolean; early?: boolean; lever?: boolean; leverAt?: number } = {}): Bot {
  const o = { salvage: true, build: true, skills: true, early: false, lever: true, leverAt: 16, ...opts };
  let seenAlarm = 0;
  let raidDir: string | null = null;
  return {
    name: 'heuristic',
    think(s) {
      const out: Command[] = [];
      for (const e of s.events) {
        if (e.kind === 'survivor' && !e.answered) out.push({ t: 'event', eventId: e.id, accept: true });
        if (e.kind === 'alarm' && e.id > seenAlarm) {
          seenAlarm = e.id;
          raidDir = e.dir;
          out.push({ t: 'battleStations' });
          if (e.dir === 'back') out.push({ t: 'drive', mode: 'flank' });
          else if (s.drive === 'stop') out.push({ t: 'drive', mode: 'cruise' });
        }
      }
      const threat = s.story.phase === 'alarm' || s.story.phase === 'combat';
      const nearest = s.enemies.reduce((m, e) => Math.min(m, distToDeck(s, e.x, e.y)), Infinity);
      // lever timing
      if (o.lever && threat && !s.lever.down && s.lever.pending === null && (o.early || nearest < o.leverAt)) out.push({ t: 'lever', down: true });
      if (!threat && !s.combat) {
        if (s.lever.down && s.lever.pending === null) out.push({ t: 'lever', down: false });
        if (s.otters.some((x) => x.towerId !== null)) out.push({ t: 'standDown' });
        if (s.gen.overdrive) out.push({ t: 'overdrive', on: false });
        if (s.drive === 'flank') out.push({ t: 'drive', mode: 'cruise' });
      }
      if (threat && s.lever.down) {
        // re-man empty towers
        const idleTowers = modulesOf(s, 'tower').filter((t) => !s.otters.some((x) => x.towerId === t.id && !x.dead && !x.downed));
        if (idleTowers.length && s.tick % 60 === 0) out.push({ t: 'battleStations' });
        // overdrive if the engine is starved while running
        const starved = s.power.engineDemand > 0 && s.power.engineGot < s.power.engineDemand * 0.9;
        if (starved && !s.gen.overdrive && s.gen.heat < 50) out.push({ t: 'overdrive', on: true });
        if (s.gen.overdrive && s.gen.heat > 80) out.push({ t: 'overdrive', on: false });
        // lights against ghosts on deck
        const ghostsAboard = s.enemies.some((e) => e.ghost && e.state === 'deck');
        if (ghostsAboard) for (const r of s.rooms) if (!r.lit && r.override !== true) out.push({ t: 'roomLight', roomId: r.id, on: true });
        // relight any room a monster is prowling in, so the towers can see it
        for (const e of s.enemies) {
          if (e.ghost || e.state !== 'deck') continue;
          const r = roomAt(s, e.x, e.y);
          if (r && !r.lit && r.override !== true) out.push({ t: 'roomLight', roomId: r.id, on: true });
        }
        if (raidDir === 'back' && s.drive !== 'flank') out.push({ t: 'drive', mode: 'flank' });
      }
      if (o.skills && s.combat) skills(s, out);
      // salvage when calm
      if (o.salvage && !threat) {
        const wreckNear = s.wrecks.some((w) => w.scrap > 0 && Math.abs(w.y - s.H / 2) < CONFIG.wrecks.salvageRange - 2);
        if (wreckNear && s.drive !== 'stop' && s.story.phase !== 'build') out.push({ t: 'drive', mode: 'stop' });
        else if (wreckNear && s.drive !== 'stop' && s.story.tension < 20) out.push({ t: 'drive', mode: 'stop' });
        if (!wreckNear && s.drive === 'stop') out.push({ t: 'drive', mode: 'cruise' });
      }
      if (!threat && s.drive === 'stop' && !o.salvage) out.push({ t: 'drive', mode: 'cruise' });
      if (o.build && s.tick % 30 === 0) build(s, out);
      return out;
    },
  };
}

function skills(s: GameState, out: Command[]): void {
  for (const x of s.otters) {
    if (x.dead || x.downed || x.skillCd > 0) continue;
    switch (x.skill) {
      case 'rally':
        if (s.enemies.filter((e) => distToDeck(s, e.x, e.y) < 6).length >= 3) out.push({ t: 'skill', otterId: x.id });
        break;
      case 'triage':
        if (s.otters.some((t) => !t.dead && t.bleed > 0 && dist(t.x, t.y, x.x, x.y) < 4)) out.push({ t: 'skill', otterId: x.id });
        break;
      case 'patch':
        for (const t of s.tiles) if (t.kind === 'breach' || (t.kind === 'wall' && t.hp < t.maxHp * 0.35)) { out.push({ t: 'skill', otterId: x.id }); break; }
        break;
      case 'flare': {
        const g = s.enemies.find((e) => e.ghost && !e.lit) ?? s.enemies.find((e) => !e.lit && distToDeck(s, e.x, e.y) < 6);
        if (g) out.push({ t: 'skill', otterId: x.id, x: g.x, y: g.y });
        break;
      }
      case 'vent':
        if (s.gen.heat > 70) out.push({ t: 'skill', otterId: x.id });
        break;
    }
  }
}

function build(s: GameState, out: Command[]): void {
  const crew = s.otters.filter((x) => !x.dead).length;
  const towers = s.modules.filter((m) => m.kind === 'tower').length;
  const lights = s.modules.filter((m) => m.kind === 'searchlight').length;
  const farms = s.modules.filter((m) => m.kind === 'farm').length;
  const bunks = s.modules.filter((m) => m.kind === 'bunk').length;
  const want = (kind: ModuleKind) => {
    const cost = CONFIG.modules[kind].cost ?? 0;
    if (s.res.parts < cost) return false;
    const slot = s.slots.find((sl) => sl.moduleId === null && sl.accepts.includes(kind));
    if (!slot) return false;
    out.push({ t: 'build', slotId: slot.id, kind });
    return true;
  };
  if (bunks * 2 < crew && want('bunk')) return;
  if (farms < Math.ceil(crew / 4) && want('farm')) return;
  if (towers < 4 && want('tower')) return;
  if (towers >= 4 && s.zone >= 1 && lights < 2 && want('searchlight')) return;
  if (s.research.done.includes('plating') && s.sections < CONFIG.section.max && !s.sectionPending && towers >= 4 && s.res.parts >= CONFIG.section.cost) {
    out.push({ t: 'addSection' });
    return;
  }
  if (towers < 6 && want('tower')) return;
  if (towers >= 4 && lights < 3 && want('searchlight')) return;
}
