import { COMBAT_WORK, CONFIG, WORK_ORDER } from './config';
import { conscious, currentRaid, isLit } from './combat';
import { CREW } from './crew';
import { beds, expandDeck, generator, modulesOf, moduleCenter, roomAt, tileAt, wallMaxHp } from './deck';
import { chillMult, toggleLever } from './power';
import { rand } from './rng';
import type { GameState, Job, Module, Otter, WorkType } from './types';
import { clamp, dist, float, log, stepToward } from './util';

export function moodMult(o: Otter): number {
  return clamp(0.75 + (o.mood - 20) * 0.0067, 0.75, 1.15);
}

function workSpeed(s: GameState, o: Otter, w: WorkType): number {
  let k = moodMult(o);
  k *= chillMult(s);
  if (w === 'craft' || w === 'build' || w === 'repair') {
    k *= 0.8 + 0.1 * o.crafting;
    if (o.trait === 'tinker') k *= 1.3;
  } else if (w === 'treat') {
    k *= 0.8 + 0.1 * o.medicine;
    if (o.trait === 'medic') k *= 1.5;
    if (s.research.done.includes('medicine')) k *= 2;
  }
  return k;
}

function reservedKeys(s: GameState, except: Otter): Set<string> {
  const set = new Set<string>();
  for (const o of s.otters) if (o !== except && o.job && !o.dead) set.add(o.job.key);
  return set;
}

function wallWorkSpot(s: GameState, x: number, y: number): { x: number; y: number } {
  const ix = clamp(x, 1, s.W - 2), iy = clamp(y, 1, s.H - 2);
  return { x: ix + 0.5, y: iy + 0.5 };
}

export function salvageWreck(s: GameState) {
  if (s.drive !== 'stop' || s.speed > 0.05) return null;
  let best = null as null | (typeof s.wrecks)[number], bd = Infinity;
  for (const w of s.wrecks) {
    if (w.scrap <= 0) continue;
    const d = Math.abs(w.y - s.H / 2);
    if (d < CONFIG.wrecks.salvageRange && d < bd) { bd = d; best = w; }
  }
  return best;
}

export function researchAvailable(s: GameState, id: string): boolean {
  const node = CONFIG.research.find((n) => n.id === id);
  if (!node || s.research.done.includes(id)) return false;
  if (node.requires && !s.research.done.includes(node.requires)) return false;
  return true;
}

function researchReady(s: GameState): boolean {
  const id = s.research.active;
  if (!id) return false;
  const node = CONFIG.research.find((n) => n.id === id)!;
  return (s.research.progress[id] ?? 0) < node.rp;
}

/** Every job an otter could take right now, before priorities are applied. */
function candidates(s: GameState, o: Otter): Job[] {
  const out: Job[] = [];
  const taken = reservedKeys(s, o);
  const add = (work: WorkType, key: string, x: number, y: number, duration: number, targetId?: number) => {
    if (taken.has(key)) return;
    if (s.combat && !COMBAT_WORK.includes(work)) return;
    out.push({ kind: 'work', work, key, x, y, progress: 0, duration, targetId });
  };
  // treat
  for (const t of s.otters) {
    if (t === o || t.dead) continue;
    if (t.bleed > 0 || (t.downed && t.hp < 0)) add('treat', 'treat:' + t.id, t.x, t.y, CONFIG.work.treat, t.id);
  }
  // repair
  if (s.gen.stalled) {
    const g = generator(s);
    add('repair', 'repair:gen', g.x - 0.3, g.y + 1, CONFIG.generator.repairWork, g.id);
  }
  if (s.res.scrap >= 1) {
    for (let y = 0; y < s.H; y++) for (let x = 0; x < s.W; x++) {
      const t = s.tiles[y * s.W + x];
      if ((t.kind === 'wall' && t.hp < t.maxHp) || t.kind === 'breach') {
        const blocked = t.kind === 'breach' && s.enemies.some((e) => e.state === 'deck' && dist(e.x, e.y, x + 0.5, y + 0.5) < 1.2);
        if (blocked) continue;
        const spot = wallWorkSpot(s, x, y);
        add('repair', `repair:${x},${y}`, spot.x, spot.y, 0);
      }
    }
    for (const m of s.modules) {
      if (m.built && m.hp < m.maxHp && m.kind !== 'generator') add('repair', 'repair:m' + m.id, m.x + 0.5, m.y + 0.5, 0, m.id);
    }
    const g = generator(s);
    if (g.hp < g.maxHp) add('repair', 'repair:genhp', g.x + 2.4, g.y + 1, 0, g.id);
  }
  // cook
  const crew = s.otters.filter((x) => !x.dead).length;
  const stove = modulesOf(s, 'stove')[0];
  if (stove && stove.powered && s.res.produce >= 1 && s.res.meals < crew * CONFIG.food.mealBuffer + 2) {
    add('cook', 'cook', stove.x + 0.5, stove.y + 0.5, CONFIG.work.cook);
  }
  // farm
  for (const f of modulesOf(s, 'farm')) {
    if (f.growth >= 1) add('farm', 'farm:' + f.id, f.x + 0.5, f.y + 0.5, CONFIG.work.harvest, f.id);
    else if (f.cooldown <= CONFIG.food.tendAt && f.powered) add('farm', 'tend:' + f.id, f.x + 0.5, f.y + 0.9, CONFIG.work.tend, f.id);
  }
  // build
  for (const m of s.modules) if (!m.built) add('build', 'build:' + m.id, m.x + 0.5, m.y + 0.5, 0, m.id);
  if (s.sectionPending) add('build', 'build:section', 7.5, s.H - 1.5, 0);
  // craft
  const wb = modulesOf(s, 'workbench')[0];
  if (wb && wb.powered && s.res.scrap >= CONFIG.work.craftScrap) add('craft', 'craft', wb.x + 0.5, wb.y + 0.5, CONFIG.work.craft);
  // salvage
  if (salvageWreck(s)) {
    const crane = modulesOf(s, 'crane')[0];
    if (crane) {
      add('salvage', 'salvage:0', crane.x + 0.5, crane.y + 0.5, CONFIG.work.salvage);
      add('salvage', 'salvage:1', crane.x + 1.5, crane.y + 0.5, CONFIG.work.salvage);
    }
  }
  // research
  const rb = modulesOf(s, 'research')[0];
  if (rb && rb.powered && researchReady(s)) {
    add('research', 'research:0', rb.x + 0.5, rb.y + 0.5, CONFIG.work.researchChunk);
    add('research', 'research:1', rb.x + 0.5, rb.y + 1.25, CONFIG.work.researchChunk);
  }
  return out;
}

function pickWork(s: GameState, o: Otter): Job | null {
  let best: Job | null = null;
  let bestKey: [number, number, number] = [9, 99, 1e9];
  for (const j of candidates(s, o)) {
    const pr = o.priorities[j.work!];
    if (pr === 0) continue;
    const key: [number, number, number] = [pr, WORK_ORDER.indexOf(j.work!), dist(o.x, o.y, j.x, j.y)];
    if (key[0] < bestKey[0] || (key[0] === bestKey[0] && (key[1] < bestKey[1] || (key[1] === bestKey[1] && key[2] < bestKey[2])))) {
      best = j; bestKey = key;
    }
  }
  return best;
}

function jobStillValid(s: GameState, o: Otter, j: Job): boolean {
  if (j.kind !== 'work') return true;
  const w = j.work!;
  if (s.combat && !COMBAT_WORK.includes(w)) return false;
  switch (w) {
    case 'treat': {
      const t = s.otters.find((x) => x.id === j.targetId);
      if (!t || t.dead || (t.bleed <= 0 && !(t.downed && t.hp < 0))) return false;
      j.x = t.x; j.y = t.y;
      return true;
    }
    case 'repair': {
      if (j.key === 'repair:gen') return s.gen.stalled;
      if (j.key === 'repair:genhp') { const g = generator(s); return g.hp < g.maxHp && s.res.scrap > 0; }
      if (j.key.startsWith('repair:m')) { const m = s.modules.find((x) => x.id === j.targetId); return !!m && m.hp < m.maxHp && s.res.scrap > 0; }
      const [x, y] = j.key.slice(7).split(',').map(Number);
      const t = tileAt(s, x, y);
      return !!t && (t.kind === 'breach' || t.hp < t.maxHp) && s.res.scrap > 0;
    }
    case 'cook': { const st = modulesOf(s, 'stove')[0]; return !!st && st.powered && s.res.produce >= 1; }
    case 'farm': {
      const f = s.modules.find((m) => m.id === j.targetId);
      if (!f) return false;
      return j.key.startsWith('tend:') ? f.growth < 1 : f.growth >= 1;
    }
    case 'build': return j.key === 'build:section' ? s.sectionPending : !!s.modules.find((m) => m.id === j.targetId && !m.built);
    case 'craft': { const wb = modulesOf(s, 'workbench')[0]; return !!wb && wb.powered && s.res.scrap >= CONFIG.work.craftScrap; }
    case 'salvage': return !!salvageWreck(s);
    case 'research': { const rb = modulesOf(s, 'research')[0]; return !!rb && rb.powered && researchReady(s); }
  }
  return true;
}

function memory(o: Otter, s: GameState, kind: string, mood: number, secs: number): void {
  o.memories = o.memories.filter((m) => m.kind !== kind);
  o.memories.push({ kind, mood, until: s.time + secs });
}

function moodTarget(s: GameState, o: Otter): number {
  let t: number = CONFIG.otter.moodBase;
  if (o.trait === 'cheerful') t += 10;
  for (const m of o.memories) t += m.mood;
  if (o.hunger <= 0) t -= 20; else if (o.hunger < 25) t -= 8;
  if (o.rest < 15) t -= 8;
  if (o.hp < 60) t -= 8;
  const r = roomAt(s, o.x, o.y);
  if (o.trait !== 'brave' && !isLit(s, o.x, o.y) && (r !== null)) t -= 6;
  if (o.sibling !== null) {
    const sib = s.otters.find((x) => x.id === o.sibling);
    if (sib && !sib.dead && !sib.downed) t += 4;
  }
  if (o.trait === 'steady') t = Math.max(40, t);
  return clamp(t, 0, 100);
}

function freeBed(s: GameState, o: Otter): { id: number; x: number; y: number } | null {
  const used = new Set(s.otters.filter((x) => x !== o && !x.dead && x.bedId !== null).map((x) => x.bedId));
  let best: { id: number; x: number; y: number } | null = null, bd = Infinity;
  for (const b of beds(s)) {
    const id = b.moduleId * 2 + b.seat;
    if (used.has(id)) continue;
    const d = dist(o.x, o.y, b.x, b.y);
    if (d < bd) { bd = d; best = { id, x: b.x, y: b.y }; }
  }
  return best;
}

function idleJob(s: GameState, o: Otter): Job {
  // In combat, hide in a lit room near the generator; otherwise mill about.
  if (s.combat || s.lever.down) {
    const g = moduleCenter(generator(s));
    return { kind: 'idle', key: 'idle:' + o.id, x: g.x + (rand(s) - 0.5) * 3, y: g.y + 1.6 + rand(s) * 0.8, progress: 0, duration: 2 };
  }
  // nothing to do: go sit in the galley and unwind
  const g = s.rooms.find((r) => r.name === 'Galley');
  const cx = g ? g.x + 0.4 + rand(s) * (g.w - 0.8) : clamp(o.x + (rand(s) - 0.5) * 3, 1.5, s.W - 1.5);
  const cy = g ? g.y + 1.6 + rand(s) * (g.h - 1.9) : clamp(o.y + (rand(s) - 0.5) * 3, 1.5, s.H - 1.5);
  return { kind: 'idle', key: 'idle:' + o.id, x: cx, y: cy, progress: 0, duration: 3 + rand(s) * 3 };
}

export function dropJob(o: Otter): void { o.job = null; }

export function updateOtters(s: GameState, dt: number): void {
  const oc = CONFIG.otter;
  const slow = !s.combat;
  for (const o of s.otters) {
    if (o.dead) continue;
    // --- slow needs (frozen in combat) ---
    if (slow) {
      o.hunger = Math.max(0, o.hunger - oc.hungerDrain * (o.trait === 'glutton' ? 1.4 : 1) * dt);
      if (!o.sleeping) o.rest = Math.max(0, o.rest - oc.restDrain * (o.trait === 'sleepy' ? 1.3 : 1) * dt);
      else o.rest = Math.min(100, o.rest + (o.bedId !== null ? oc.restGainBed : oc.restGainFloor) * dt);
      if (o.hunger <= 0) o.hp -= oc.starveHpLoss * dt;
      o.memories = o.memories.filter((m) => m.until > s.time);
      const target = moodTarget(s, o);
      o.mood += (target > o.mood ? oc.moodUp : -oc.moodDown) * dt;
      if (Math.abs(target - o.mood) < 0.3) o.mood = target;
    }
    // --- fast: bleeding ---
    if (o.bleed > 0) {
      o.hp -= o.bleed * (s.research.done.includes('medicine') ? 0.7 : 1) * dt;
      const raid = currentRaid(s);
      if (raid) raid.hpLost += o.bleed * dt;
    }
    o.skillCd = Math.max(0, o.skillCd - dt);
    o.furyT = Math.max(0, o.furyT - dt);

    if (!o.downed && o.hp <= 0) goDown(s, o);
    if (o.downed) {
      o.downedTime += dt;
      if (o.hp <= oc.downedDeathHp) { die(s, o); continue; }
      if (o.bleed <= 0 && slow) {
        o.hp += oc.downedHealRate * dt;
        if (o.hp >= oc.getUpHp) {
          o.downed = false; o.downedTime = 0;
          log(s, `${o.name} is back on their feet.`, 'good');
        }
      }
      continue;
    }
    if (slow && o.bleed <= 0 && o.hp < oc.hp) o.hp = Math.min(oc.hp, o.hp + oc.healRate * dt);

    think(s, o, slow);
    act(s, o, dt, slow);
  }
}

function goDown(s: GameState, o: Otter): void {
  o.downed = true; o.downedTime = 0;
  o.job = null; o.sleeping = false; o.bedId = null;
  if (o.towerId !== null) o.towerId = null;
  if (s.lever.operatorId === o.id) s.lever.operatorId = null;
  log(s, `${o.name} is DOWN! They are bleeding out — someone needs to help.`, 'bad');
  float(s, o.x, o.y - 0.6, 'DOWN', '#ff4d4d');
  const raid = currentRaid(s);
  if (raid) raid.downed += 1;
  if (o.sibling !== null) {
    const sib = s.otters.find((x) => x.id === o.sibling);
    if (sib && conscious(sib)) {
      sib.furyT = 30;
      log(s, `${sib.name} sees ${o.name} fall. FURY: ${sib.name} fights harder.`, 'alarm');
      memory(sib, s, 'sibling-down', -15, 300);
    }
  }
}

function die(s: GameState, o: Otter): void {
  o.dead = true; o.downed = false; o.job = null; o.towerId = null; o.bleed = 0;
  s.stats.deaths += 1;
  const raid = currentRaid(s);
  if (raid) raid.deaths += 1;
  log(s, `${o.name} has died. The machine feels bigger now.`, 'bad');
  for (const x of s.otters) if (!x.dead && x !== o) memory(x, s, 'death:' + o.id, x.sibling === o.id ? -35 : -15, 900);
}

function think(s: GameState, o: Otter, slow: boolean): void {
  // Lever duty beats everything.
  if (s.lever.operatorId === o.id) {
    const panel = modulesOf(s, 'panel', false)[0];
    if (!o.job || o.job.kind !== 'lever') o.job = { kind: 'lever', key: 'lever', x: panel.x + 0.5, y: panel.y + 0.5, progress: 0, duration: CONFIG.lever.pullWork };
    o.sleeping = false;
    return;
  }
  if (o.towerId !== null) {
    const t = s.modules.find((m) => m.id === o.towerId);
    if (!t || !t.built) { o.towerId = null; }
    else { o.job = null; o.sleeping = false; o.bedId = null; return; }
  }
  if (o.sleeping) {
    if (!slow || o.rest >= CONFIG.otter.wakeAt || s.story.phase === 'alarm' && s.lever.pending !== null) { o.sleeping = false; o.bedId = null; }
    else return;
  }
  if (o.job && !jobStillValid(s, o, o.job)) o.job = null;

  if (slow) {
    const canInterrupt = !o.job || o.job.kind === 'idle' || (o.job.kind === 'work' && o.job.progress < 0.5);
    const foodAvail = s.res.meals > 0 || s.res.produce > 0;
    if (canInterrupt && o.hunger < CONFIG.otter.eatAt && foodAvail && (!o.job || o.job.kind !== 'eat')) {
      const table = modulesOf(s, 'table')[0];
      o.job = { kind: 'eat', key: 'eat:' + o.id, x: table ? table.x + 0.2 + rand(s) * 0.6 : o.x, y: table ? table.y + 0.9 : o.y, progress: 0, duration: CONFIG.otter.eatWork };
      return;
    }
    if (canInterrupt && o.rest < CONFIG.otter.sleepAt && (!o.job || o.job.kind !== 'sleep') && !s.lever.down) {
      const bed = freeBed(s, o);
      o.bedId = bed ? bed.id : null;
      o.job = { kind: 'sleep', key: 'sleep:' + o.id, x: bed ? bed.x : o.x, y: bed ? bed.y : o.y, progress: 0, duration: 0 };
      return;
    }
  }
  if (!o.job || (o.job.kind === 'idle' && o.job.progress >= 1)) {
    o.job = pickWork(s, o) ?? idleJob(s, o);
  } else if (o.job.kind === 'idle' && s.tick % 15 === o.id % 15) {
    const w = pickWork(s, o);
    if (w) o.job = w;
  }
}

function act(s: GameState, o: Otter, dt: number, slow: boolean): void {
  let tx: number, ty: number;
  if (o.towerId !== null) {
    const t = s.modules.find((m) => m.id === o.towerId)!;
    tx = t.x + 0.5; ty = t.y + 0.5;
  } else if (o.job) { tx = o.job.x; ty = o.job.y; }
  else return;
  if (o.sleeping) return;
  let spd = CONFIG.otter.speed;
  if (o.hunger <= 0) spd *= 0.8;
  spd *= chillMult(s);
  const np = stepToward(o.x, o.y, tx, ty, spd * dt);
  o.x = np.x; o.y = np.y;
  if (!np.arrived || !o.job) return;
  const j = o.job;

  if (j.kind === 'idle') {
    j.progress += dt / j.duration;
    if (j.progress >= 1 && slow && !s.lever.down) { const r = roomAt(s, o.x, o.y); if (r && r.name === 'Galley') memory(o, s, 'unwound', 4, 150); }
    return;
  }
  if (j.kind === 'lever') {
    j.progress += dt / j.duration;
    if (j.progress >= 1) {
      const wanted = s.lever.pending;
      o.job = null;
      if (wanted !== null && wanted !== s.lever.down) toggleLever(s);
      else { s.lever.pending = null; s.lever.operatorId = null; }
    }
    return;
  }
  if (j.kind === 'eat') {
    if (!slow) return;
    j.progress += dt / j.duration;
    if (j.progress >= 1) {
      if (s.res.meals >= 1) {
        s.res.meals -= 1; o.hunger = Math.min(100, o.hunger + CONFIG.otter.mealHunger);
        memory(o, s, 'meal', o.trait === 'glutton' ? 10 : 6, 300);
      } else if (s.res.produce >= 1) {
        s.res.produce -= 1; o.hunger = Math.min(100, o.hunger + CONFIG.otter.rawHunger);
        memory(o, s, 'raw', -4, 300);
      }
      o.job = null;
    }
    return;
  }
  if (j.kind === 'sleep') {
    o.sleeping = true;
    o.job = null;
    if (o.bedId === null) memory(o, s, 'floor', -6, 400);
    return;
  }
  if (j.kind !== 'work') return;
  const w = j.work!;
  if (!slow && !COMBAT_WORK.includes(w)) return;
  const k = workSpeed(s, o, w);
  if (w === 'repair' && j.duration === 0) { repairTick(s, o, j, k, dt); return; }
  if (w === 'build') { buildTick(s, j, k, dt); if (j.progress >= 1) o.job = null; return; }
  j.progress += (k * dt) / j.duration;
  if (j.progress >= 1) { completeWork(s, o, j, k); o.job = null; }
}

function repairTick(s: GameState, o: Otter, j: Job, k: number, dt: number): void {
  const amount = CONFIG.work.repairRate * k * dt;
  const scrapCost = amount / CONFIG.work.repairHpPerScrap;
  if (s.res.scrap < scrapCost) { o.job = null; return; }
  if (j.key === 'repair:genhp' || j.key.startsWith('repair:m')) {
    const m = s.modules.find((x) => x.id === j.targetId);
    if (!m) { o.job = null; return; }
    m.hp = Math.min(m.maxHp, m.hp + amount);
    s.res.scrap -= scrapCost;
    if (m.hp >= m.maxHp) o.job = null;
    return;
  }
  const [x, y] = j.key.slice(7).split(',').map(Number);
  const t = tileAt(s, x, y);
  if (!t) { o.job = null; return; }
  if (t.kind === 'breach') { t.kind = 'wall'; t.hp = 1; t.maxHp = wallMaxHp(s); float(s, x + 0.5, y + 0.5, 'sealed', '#9be29b'); }
  t.hp = Math.min(t.maxHp, t.hp + amount);
  s.res.scrap -= scrapCost;
  j.progress = t.hp / t.maxHp;
  if (t.hp >= t.maxHp) o.job = null;
}

function buildTick(s: GameState, j: Job, k: number, dt: number): void {
  if (j.key === 'build:section') {
    s.sectionProgress += (k * dt) / CONFIG.work.sectionBuild;
    j.progress = s.sectionProgress;
    if (s.sectionProgress >= 1) {
      s.sectionPending = false; s.sectionProgress = 0;
      expandDeck(s);
      s.stats.built.push('section');
      log(s, 'A new deck section is bolted on. More room — and more weight to haul.', 'good');
    }
    return;
  }
  const m = s.modules.find((x) => x.id === j.targetId);
  if (!m) { j.progress = 1; return; }
  m.progress += (k * dt) / CONFIG.work.build;
  j.progress = m.progress;
  if (m.progress >= 1) {
    m.built = true; m.progress = 1; m.hp = m.maxHp;
    s.stats.built.push(m.kind);
    log(s, `New ${m.kind} finished.`, 'good');
  }
}

function completeWork(s: GameState, o: Otter, j: Job, k: number): void {
  switch (j.work) {
    case 'treat': {
      const t = s.otters.find((x) => x.id === j.targetId);
      if (t && !t.dead) {
        t.bleed = 0;
        t.hp = Math.min(CONFIG.otter.hp, t.hp + 10);
        if (t.downed && t.hp < 0) t.hp = 0;
        log(s, `${o.name} stopped ${t.name}'s bleeding.`, 'good');
        float(s, t.x, t.y - 0.5, '+aid', '#7bed9f');
      }
      break;
    }
    case 'repair': // generator restart
      if (j.key === 'repair:gen') {
        s.gen.stalled = false; s.gen.heat = CONFIG.generator.heatAfterStall;
        log(s, `${o.name} got the generator running again.`, 'good');
      }
      break;
    case 'cook': s.res.produce -= 1; s.res.meals += 1; break;
    case 'farm': {
      const f = s.modules.find((m) => m.id === j.targetId);
      if (!f) break;
      if (j.key.startsWith('tend:')) { f.cooldown = CONFIG.food.tendFor; break; }
      f.growth = 0; s.res.produce += CONFIG.food.farmYield; float(s, f.x + 0.5, f.y, '+' + CONFIG.food.farmYield + ' food', '#9be29b');
      break;
    }
    case 'craft':
      s.res.scrap -= CONFIG.work.craftScrap; s.res.parts += 1; s.stats.partsMade += 1;
      break;
    case 'salvage': {
      const w = salvageWreck(s);
      if (!w) break;
      const got = Math.min(CONFIG.work.salvageLoad, w.scrap);
      w.scrap -= got; s.res.scrap += got; s.stats.scrapGained += got;
      float(s, o.x, o.y - 0.5, '+' + got + ' scrap', '#d4b483');
      if (!w.touched) {
        w.touched = true;
        if (w.relic) { s.res.rp += 0; addResearch(s, CONFIG.wrecks.relicRp); log(s, 'The crane pulls up an old instrument case. (+research)', 'good'); }
        if (w.survivor && s.survivorPool.length > 0 && s.otters.filter((x) => !x.dead).length < CONFIG.wrecks.maxCrew) {
          const tpl = s.survivorPool.shift()!;
          s.events.push({ id: s.nextId++, kind: 'survivor', otterTemplate: tpl, answered: false });
          log(s, `Someone is waving from the wreck: ${CREW[tpl].name}.`, 'alarm');
        }
      }
      break;
    }
    case 'research': addResearch(s, CONFIG.work.researchChunk * k); break;
  }
}

export function addResearch(s: GameState, amount: number): void {
  const id = s.research.active;
  if (!id) { s.res.rp += amount; return; }
  const node = CONFIG.research.find((n) => n.id === id)!;
  const cur = (s.research.progress[id] ?? 0) + amount + s.res.rp;
  s.res.rp = 0;
  s.research.progress[id] = Math.min(node.rp, cur);
  if (cur > node.rp) s.res.rp = cur - node.rp;
  tryCompleteResearch(s);
}

export function tryCompleteResearch(s: GameState): void {
  const id = s.research.active;
  if (!id) return;
  const node = CONFIG.research.find((n) => n.id === id)!;
  if ((s.research.progress[id] ?? 0) < node.rp) return;
  if (s.res.parts < node.parts) return;
  s.res.parts -= node.parts;
  s.research.done.push(id);
  s.stats.researchDone.push(id);
  log(s, `Research complete: ${node.name}. ${node.desc}`, 'good');
  if (id === 'gen2') s.gen.tier = 1;
  if (id === 'gen3') s.gen.tier = 2;
  if (id === 'hull') {
    for (const t of s.tiles) if (t.kind === 'wall') { t.hp += CONFIG.walls.reinforcedHp - t.maxHp; t.maxHp = CONFIG.walls.reinforcedHp; }
  }
  const next = CONFIG.research.find((n) => researchAvailable(s, n.id));
  s.research.active = next ? next.id : null;
}

export function moduleForTower(s: GameState, id: number): Module | undefined {
  return s.modules.find((m) => m.id === id && m.kind === 'tower');
}
