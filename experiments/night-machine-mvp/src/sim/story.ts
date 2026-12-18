import { CONFIG } from './config';
import { currentRaid, spawnEnemy } from './combat';
import { deckTileCount } from './deck';
import { pickWeighted, rand, randRange } from './rng';
import type { Dir, EnemyKind, GameState, RaidRecord } from './types';
import { clamp, dist, log } from './util';

const BASE_TILES = 15 * 11;

export function raidBudget(s: GameState): { budget: number; surge: boolean } {
  const c = CONFIG.story;
  const crew = s.otters.filter((o) => !o.dead).length;
  let b = c.budgetBase + crew * c.budgetPerCrew + s.distance * c.budgetPerDepth + Math.max(0, deckTileCount(s) - BASE_TILES) * c.budgetPerExtraTile;
  b *= c.zoneMult[s.zone];
  const n = s.story.raidCount + 1;
  const surge = n > 1 && n % c.surgeEvery === 0;
  if (surge) b *= c.surgeMult;
  if (n === 1) b *= c.firstRaidMult;
  b -= Math.min(c.mercyMax, s.story.lastLoss * c.mercyPerLoss);
  return { budget: Math.max(3, Math.round(b * 10) / 10), surge };
}

function buyUnits(s: GameState, budget: number): EnemyKind[] {
  const table = CONFIG.story.zoneTables[s.zone];
  const units: EnemyKind[] = [];
  let left = budget;
  for (let guard = 0; guard < 200 && left >= 1; guard++) {
    const affordable: Partial<Record<EnemyKind, number>> = {};
    let any = false;
    for (const k of Object.keys(table) as EnemyKind[]) {
      if (CONFIG.enemies[k].cost <= left) { affordable[k] = table[k]; any = true; }
    }
    if (!any) break;
    const k = pickWeighted(s, affordable);
    units.push(k);
    left -= CONFIG.enemies[k].cost;
  }
  return units;
}

export function startRaid(s: GameState): void {
  const c = CONFIG.story;
  const { budget, surge } = raidBudget(s);
  const units = buyUnits(s, budget);
  const dir = pickWeighted(s, c.dirWeights) as Dir;
  const warn = randRange(s, c.warn) + (s.research.done.includes('radar') ? c.radarBonus : 0);
  s.story.raidCount += 1;
  const id = s.story.raidCount;
  const base = dir === 'front' ? -Math.PI / 2 : dir === 'back' ? Math.PI / 2 : dir === 'left' ? Math.PI : 0;
  const half = dir === 'front' || dir === 'back' ? s.H / 2 : s.W / 2;
  const v = s.speed;
  let eta = Infinity;
  const counts: Partial<Record<EnemyKind, number>> = {};
  for (const k of units) {
    counts[k] = (counts[k] ?? 0) + 1;
    const sp = CONFIG.enemies[k].speed;
    const closing = dir === 'front' ? sp + v : dir === 'back' ? sp - v : sp;
    let d: number;
    if (closing > 0.2) { d = clamp(closing * warn * (0.9 + 0.25 * rand(s)), 10, 55); eta = Math.min(eta, d / closing); }
    else d = 12 + rand(s) * 5;
    const a = base + (rand(s) - 0.5) * 0.9;
    const r = d + half;
    spawnEnemy(s, k, s.W / 2 + Math.cos(a) * r, s.H / 2 + Math.sin(a) * r, id);
  }
  if (!isFinite(eta)) eta = 999;
  const rec: RaidRecord = {
    id, t: s.time, dir, budget, surge, units: counts, warn, contactT: null, endT: null, outcome: 'ongoing',
    hpLost: 0, wallLost: 0, genLost: 0, downed: 0, deaths: 0, kills: 0, driveChanges: 0, leverAtContact: false, distanceAtStart: s.distance,
  };
  s.stats.raids.push(rec);
  if (s.stats.firstAlarmT === null) s.stats.firstAlarmT = s.time;
  s.story.activeRaid = id;
  s.story.phase = 'alarm';
  s.story.t = 0;
  const desc = (Object.keys(counts) as EnemyKind[]).map((k) => `${counts[k]} ${k}${counts[k]! > 1 ? 's' : ''}`).join(', ');
  s.events.push({ id: s.nextId++, kind: 'alarm', raidId: id, dir, eta: Math.round(eta), units: counts, surge });
  log(s, `${surge ? 'SURGE ' : ''}ALARM — movement ${dir === 'front' ? 'AHEAD' : dir === 'back' ? 'BEHIND' : 'to the ' + dir.toUpperCase()}. ${desc}. Contact in ~${Math.round(eta)} s.`, 'alarm');
}

function endRaid(s: GameState, outcome: 'fought' | 'escaped'): void {
  const raid = currentRaid(s);
  if (raid) {
    raid.outcome = outcome;
    raid.endT = s.time;
    s.story.lastLoss = raid.hpLost / 100 + raid.downed + raid.deaths * 2 + raid.wallLost / 300 + raid.genLost / 100;
    if (outcome === 'escaped') log(s, 'We left them behind in the dark.', 'good');
    else log(s, `Raid survived. ${raid.kills} creature${raid.kills === 1 ? '' : 's'} put down.`, 'good');
  }
  s.story.activeRaid = null;
  s.story.phase = 'aftermath';
  s.story.t = 0;
  s.story.dur = randRange(s, CONFIG.story.calm) + (raid ? raid.budget * CONFIG.story.aftermathPerBudget : 0);
  s.story.tension = 0;
}

export function updateStory(s: GameState, dt: number): void {
  const st = s.story;
  const c = CONFIG.story;
  const stopped = s.speed < 0.05;
  switch (st.phase) {
    case 'calm':
    case 'aftermath':
      if (!s.combat) st.t += dt;
      if (st.t >= st.dur) { st.phase = 'build'; st.t = 0; st.tension = 0; }
      break;
    case 'build': {
      if (s.combat) break;
      st.t += dt;
      st.tension = Math.min(100, st.tension + c.tensionRate * (stopped ? c.stoppedMult : 1) * dt);
      const p = c.raidChancePerSec * (1 + st.tension / 50) * (stopped ? c.stoppedMult : 1) * dt;
      if (rand(s) < p || st.t >= c.buildForceAfter) startRaid(s);
      break;
    }
    case 'alarm': {
      st.t += dt;
      const raidEnemies = s.enemies.filter((e) => e.raidId === st.activeRaid);
      if (s.combat) {
        st.phase = 'combat';
        const raid = currentRaid(s);
        if (raid) { raid.contactT = s.time; raid.leverAtContact = s.lever.down; }
      } else if (raidEnemies.length === 0 || st.t > c.alarmTimeout) {
        for (const e of raidEnemies) e.hp = -1e9; // they lost the scent
        endRaid(s, 'escaped');
      }
      break;
    }
    case 'combat':
      if (!s.combat) {
        const left = s.enemies.filter((e) => e.raidId === st.activeRaid);
        // anything still out there has fallen far behind
        for (const e of left) e.hp = -1e9;
        endRaid(s, 'fought');
      }
      break;
  }
}

export function updateJourney(s: GameState, dt: number): void {
  const m = CONFIG.machine;
  const modeSpeed = s.drive === 'stop' ? 0 : s.drive === 'cruise' ? m.cruiseSpeed : m.flankSpeed;
  const frac = s.power.engineDemand > 0 ? s.power.engineGot / s.power.engineDemand : 0;
  const target = modeSpeed * frac;
  if (s.speed < target) s.speed = Math.min(target, s.speed + m.accel * dt);
  else s.speed = Math.max(target, s.speed - m.decel * dt);
  if (s.speed < 0.05) s.stats.stopsSeconds += dt;
  s.distance += s.speed * dt;
  const zone = Math.min(2, Math.floor(s.distance / CONFIG.journey.zoneLength));
  if (zone !== s.zone) {
    s.zone = zone;
    log(s, `Entering ${CONFIG.journey.zoneNames[zone]}. The dark feels heavier here.`, 'alarm');
  }
  // wrecks drift past
  for (const w of s.wrecks) w.y += s.speed * dt;
  s.wrecks = s.wrecks.filter((w) => w.y < s.H + 40);
  const wc = CONFIG.wrecks;
  if (s.distance + 35 >= s.nextWreckAt && s.nextWreckAt < CONFIG.journey.length - 20) {
    const left = rand(s) < 0.5;
    const x = left ? -(4 + rand(s) * 6) : s.W + 4 + rand(s) * 6;
    const scrap = Math.round(randRange(s, wc.scrap) * wc.zoneScrapMult[s.zone]);
    s.wrecks.push({ id: s.nextId++, x, y: -30, scrap, maxScrap: scrap, survivor: rand(s) < wc.survivorChance, relic: rand(s) < wc.relicChance, touched: false });
    s.nextWreckAt += randRange(s, wc.gap);
  }
  if (s.distance >= CONFIG.journey.length && !s.over) {
    s.over = 'win';
    s.overReason = `The beam of ${CONFIG.journey.destination} cuts through the dark. You made it.`;
    log(s, s.overReason, 'good');
  }
}

export function nearestWreckDistance(s: GameState): number | null {
  let best: number | null = null;
  for (const w of s.wrecks) {
    if (w.scrap <= 0) continue;
    const d = s.H / 2 - w.y; // positive: still ahead
    if (best === null || Math.abs(d) < Math.abs(best)) best = d;
  }
  return best;
}

export { dist };
