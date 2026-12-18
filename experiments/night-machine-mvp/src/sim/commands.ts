import { CONFIG } from './config';
import { conscious, currentRaid } from './combat';
import { CREW } from './crew';
import { addModule, generator, modulesOf, moduleCenter, tileAt } from './deck';
import { makeOtter } from './create';
import { researchAvailable, tryCompleteResearch } from './otters';
import type { Command, GameState, Otter } from './types';
import { dist, float, log } from './util';

function otter(s: GameState, id: number): Otter | undefined { return s.otters.find((o) => o.id === id); }

export function requestLever(s: GameState, down: boolean): void {
  if (s.lever.down === down && s.lever.pending === null) return;
  if (s.lever.pending === down) return;
  s.lever.pending = down;
  s.lever.work = 0;
  const panel = modulesOf(s, 'panel', false)[0];
  const c = moduleCenter(panel);
  const pool = s.otters.filter((o) => conscious(o));
  const free = pool.filter((o) => o.towerId === null);
  const cands = free.length ? free : pool;
  let best: Otter | null = null, bd = Infinity;
  for (const o of cands) {
    const d = dist(o.x, o.y, c.x, c.y) - (o.sleeping ? -3 : 0);
    if (d < bd) { bd = d; best = o; }
  }
  s.lever.operatorId = best ? best.id : null;
  if (best) {
    best.towerId = null; best.sleeping = false; best.bedId = null; best.job = null;
    log(s, `${best.name} runs for the lever.`, down ? 'alarm' : 'info');
  }
}

export function battleStations(s: GameState): void {
  const towers = modulesOf(s, 'tower');
  if (!towers.length) return;
  // threat centre = mean of active raid enemies, else the bow
  let tx = s.W / 2, ty = -10;
  if (s.enemies.length) {
    tx = 0; ty = 0;
    for (const e of s.enemies) { tx += e.x; ty += e.y; }
    tx /= s.enemies.length; ty /= s.enemies.length;
  }
  const order = [...towers].sort((a, b) => dist(a.x, a.y, tx, ty) - dist(b.x, b.y, tx, ty));
  const avail = s.otters.filter((o) => conscious(o) && s.lever.operatorId !== o.id);
  // keep the best medic free when we have more crew than towers
  const someoneDown = s.otters.some((o) => !o.dead && (o.downed || o.bleed > 0));
  if (avail.length > towers.length || avail.length >= 3 || (avail.length >= 2 && someoneDown)) {
    let medic: Otter | null = null;
    for (const o of avail) if (!medic || o.medicine + (o.trait === 'medic' ? 2 : 0) > medic.medicine + (medic.trait === 'medic' ? 2 : 0)) medic = o;
    if (medic && avail.length > 1) avail.splice(avail.indexOf(medic), 1);
  }
  for (const o of s.otters) if (o.towerId !== null && !avail.includes(o)) o.towerId = null;
  const before = s.otters.map((o) => o.towerId).join(',');
  const used = new Set<number>();
  for (const t of order) {
    const already = avail.find((o) => o.towerId === t.id && !used.has(o.id));
    if (already) { used.add(already.id); continue; }
    let best: Otter | null = null, bs = -Infinity;
    for (const o of avail) {
      if (used.has(o.id) || (o.towerId !== null && o.towerId !== t.id && order.some((x) => x.id === o.towerId))) continue;
      const sc = o.shooting * 2 - dist(o.x, o.y, t.x, t.y) * 0.3;
      if (sc > bs) { bs = sc; best = o; }
    }
    if (best) { best.towerId = t.id; best.job = null; best.sleeping = false; best.bedId = null; used.add(best.id); }
  }
  if (s.otters.map((o) => o.towerId).join(',') !== before) log(s, 'Battle stations! Gunners to the towers.', 'alarm');
}

export function applyCommand(s: GameState, c: Command): void {
  switch (c.t) {
    case 'drive': {
      if (s.drive !== c.mode) {
        s.drive = c.mode;
        const raid = currentRaid(s);
        if (raid) raid.driveChanges += 1;
      }
      break;
    }
    case 'overdrive':
      if (!s.gen.stalled) s.gen.overdrive = c.on;
      break;
    case 'lever':
      requestLever(s, c.down);
      break;
    case 'assignTower': {
      const o = otter(s, c.otterId);
      if (!o || !conscious(o)) break;
      if (c.towerId !== null) {
        const t = s.modules.find((m) => m.id === c.towerId && m.kind === 'tower' && m.built);
        if (!t) break;
        for (const x of s.otters) if (x.towerId === t.id) x.towerId = null;
        if (s.lever.operatorId === o.id) { s.lever.operatorId = null; const p = s.lever.pending; s.lever.pending = null; if (p !== null) requestLever(s, p); }
      }
      o.towerId = c.towerId; o.job = null; o.sleeping = false; o.bedId = null;
      break;
    }
    case 'battleStations': battleStations(s); break;
    case 'standDown':
      for (const o of s.otters) o.towerId = null;
      break;
    case 'priority': {
      const o = otter(s, c.otterId);
      if (o) o.priorities[c.work] = c.level;
      break;
    }
    case 'roomLight': {
      const r = s.rooms[c.roomId];
      if (!r || !s.lever.down) break;
      r.override = c.on;
      if (!s.lever.cascadeDir) { r.lit = c.on; r.flicker = 0.3; }
      break;
    }
    case 'hvac':
      s.hvacCombat = c.on;
      if (s.lever.down && !s.lever.cascadeDir) s.power.hvacOn = c.on;
      break;
    case 'skill': useSkill(s, c.otterId, c.x, c.y); break;
    case 'build': {
      const slot = s.slots[c.slotId];
      if (!slot || slot.moduleId !== null || !slot.accepts.includes(c.kind)) break;
      const cost = CONFIG.modules[c.kind].cost ?? 0;
      if (s.res.parts < cost) break;
      s.res.parts -= cost;
      const m = addModule(s, c.kind, slot.x, slot.y, false);
      slot.moduleId = m.id;
      log(s, `Ordered: ${c.kind} at ${slot.label} (${cost} parts).`, 'info');
      break;
    }
    case 'addSection': {
      if (!s.research.done.includes('plating') || s.sectionPending || s.sections >= CONFIG.section.max) break;
      if (s.res.parts < CONFIG.section.cost) break;
      s.res.parts -= CONFIG.section.cost;
      s.sectionPending = true;
      s.sectionProgress = 0;
      log(s, 'Ordered: a new deck section.', 'info');
      break;
    }
    case 'research':
      if (researchAvailable(s, c.id)) { s.research.active = c.id; tryCompleteResearch(s); }
      break;
    case 'event': {
      const ev = s.events.find((e) => e.id === c.eventId);
      if (!ev || ev.kind !== 'survivor' || ev.answered) break;
      ev.answered = true;
      const crane = modulesOf(s, 'crane')[0];
      if (c.accept) {
        const o = makeOtter(s, ev.otterTemplate, crane.x + 1.5, crane.y + 0.5);
        o.hunger = 40; o.rest = 50; o.mood = 50;
        s.otters.push(o);
        s.stats.survivorsJoined += 1;
        log(s, `${o.name} climbs aboard. ${o.bio}`, 'good');
      } else {
        log(s, `You leave ${CREW[ev.otterTemplate].name} to the dark.`, 'bad');
        for (const o of s.otters) if (!o.dead) o.memories.push({ kind: 'left-behind', mood: -8, until: s.time + 400 });
      }
      break;
    }
  }
}

function useSkill(s: GameState, otterId: number, x?: number, y?: number): void {
  const o = otter(s, otterId);
  if (!o || !conscious(o) || o.skillCd > 0) return;
  const k = CONFIG.skills;
  switch (o.skill) {
    case 'rally':
      s.rallyT = k.rallyTime;
      log(s, `${o.name}: "Keep firing!" Towers fire faster.`, 'good');
      break;
    case 'triage': {
      let n = 0;
      for (const t of s.otters) if (!t.dead && dist(t.x, t.y, o.x, o.y) <= k.triageRange) {
        t.bleed = 0; t.hp = Math.min(CONFIG.otter.hp, t.hp + k.triageHeal); n++;
        float(s, t.x, t.y - 0.5, '+' + k.triageHeal, '#7bed9f');
      }
      log(s, `${o.name} works fast: ${n} patched up.`, 'good');
      break;
    }
    case 'patch': {
      let best: { x: number; y: number } | null = null, miss = 0;
      for (let yy = 0; yy < s.H; yy++) for (let xx = 0; xx < s.W; xx++) {
        const t = tileAt(s, xx, yy)!;
        if (t.kind !== 'wall' && t.kind !== 'breach') continue;
        if (dist(xx + 0.5, yy + 0.5, o.x, o.y) > k.patchRange) continue;
        const max = t.kind === 'breach' ? (t.maxHp || CONFIG.walls.hp) : t.maxHp;
        const m = max - t.hp;
        if (m > miss) { miss = m; best = { x: xx, y: yy }; }
      }
      if (!best) return;
      const t = tileAt(s, best.x, best.y)!;
      if (t.kind === 'breach') { t.kind = 'wall'; t.maxHp = t.maxHp || CONFIG.walls.hp; t.hp = 0; }
      t.hp = Math.min(t.maxHp, t.hp + t.maxHp * k.patchFrac);
      float(s, best.x + 0.5, best.y + 0.5, 'patched', '#9be29b');
      log(s, `${o.name} slaps a plate over the hull.`, 'good');
      break;
    }
    case 'flare': {
      const fx = x ?? o.x, fy = y ?? o.y - 5;
      s.flares.push({ x: fx, y: fy, t: CONFIG.light.flareTime });
      log(s, `${o.name} fires a flare.`, 'good');
      break;
    }
    case 'vent':
      s.gen.heat = Math.max(0, s.gen.heat - k.ventHeat);
      float(s, moduleCenter(generator(s)).x, generator(s).y, 'vented', '#a0d8ff');
      log(s, `${o.name} vents the generator.`, 'good');
      break;
  }
  o.skillCd = k.cooldown;
}
