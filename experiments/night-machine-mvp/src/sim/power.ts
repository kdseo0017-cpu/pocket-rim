import { CONFIG } from './config';
import { engineDemand, hvacDemand, modulesOf } from './deck';
import type { GameState, Module } from './types';
import { log } from './util';

interface Consumer { key: string; group: 'engine' | 'domestic' | 'defense'; demand: number; partial?: boolean; module?: Module }

export function generatorOutput(s: GameState): number {
  if (s.gen.stalled) return 0;
  const base = CONFIG.generator.output[s.gen.tier];
  return s.gen.overdrive ? base * CONFIG.generator.overdriveMult : base;
}

/** Rooms go dark in this order; the Engine Room is always last (and comes back first). */
export function cascadeOrder(s: GameState): number[] {
  const pref = ['Bunks', 'Galley', 'Workshop', 'Greenhouse'];
  const ids = s.rooms.map((r) => r.id);
  ids.sort((a, b) => rank(s.rooms[a].name) - rank(s.rooms[b].name));
  return ids;
  function rank(n: string): number {
    if (n === 'Engine Room') return 100;
    const i = pref.indexOf(n);
    return i >= 0 ? i : 10;
  }
}

export function toggleLever(s: GameState): void {
  const down = !s.lever.down;
  s.lever.down = down;
  s.lever.pending = null;
  s.lever.operatorId = null;
  s.lever.work = 0;
  s.lever.cascadeDir = down ? 'off' : 'on';
  s.lever.cascadeT = 0;
  if (down) {
    s.stats.leverPulls += 1;
    for (const r of s.rooms) r.override = null;
    log(s, 'LEVER DOWN — domestic power cut. All power to the defenses.', 'alarm');
  } else {
    for (const r of s.rooms) r.override = null;
    log(s, 'Lever up — the lights come back, room by room.', 'good');
  }
}

export function updateLeverCascade(s: GameState, dt: number): void {
  const lv = s.lever;
  if (!lv.cascadeDir) return;
  lv.cascadeT += dt;
  const order = cascadeOrder(s);
  if (lv.cascadeDir === 'on') order.reverse();
  const n = Math.floor(lv.cascadeT / CONFIG.lever.cascadeStep);
  for (let i = 0; i < Math.min(n, order.length); i++) {
    const r = s.rooms[order[i]];
    const want = lv.cascadeDir === 'on' ? true : r.override === true;
    if (r.lit !== want) { r.lit = want; r.flicker = 0.35; }
  }
  if (n > order.length) {
    s.power.hvacOn = lv.cascadeDir === 'on' ? true : s.hvacCombat;
    lv.cascadeDir = null;
  }
}

export function updatePower(s: GameState, dt: number): void {
  const g = s.gen;
  const gc = CONFIG.generator;
  if (g.overdrive && !g.stalled) {
    const rate = gc.heatRate * (s.research.done.includes('cooling') ? 0.6 : 1);
    g.heat += rate * dt;
    s.stats.overdriveSeconds += dt;
  } else {
    g.heat = Math.max(0, g.heat - gc.coolRate * dt);
  }
  if (!g.stalled && g.heat >= gc.stallHeat) {
    g.stalled = true;
    g.overdrive = false;
    g.heat = gc.stallHeat;
    g.repair = 0;
    log(s, 'The generator STALLED from overheating! Everything is dark until it is repaired.', 'bad');
  }

  const supply = generatorOutput(s);
  const down = s.lever.down;
  const cons: Consumer[] = [];
  const towers = modulesOf(s, 'tower');
  const lights = modulesOf(s, 'searchlight');
  const engine: Consumer = { key: 'engine', group: 'engine', demand: engineDemand(s), partial: true };
  const hvacWanted = s.power.hvacOn;
  const hvac: Consumer = { key: 'hvac', group: 'domestic', demand: hvacWanted ? hvacDemand(s) : 0 };
  const roomLights: Consumer[] = s.rooms.filter((r) => r.lit).map((r) => ({ key: 'light:' + r.id, group: 'domestic' as const, demand: CONFIG.power.light }));
  const production: Consumer[] = [];
  if (!down) {
    for (const m of s.modules) {
      if (!m.built) continue;
      const d = m.kind === 'farm' ? CONFIG.power.farm : m.kind === 'stove' ? CONFIG.power.stove
        : m.kind === 'workbench' ? CONFIG.power.workbench : m.kind === 'research' ? CONFIG.power.research : 0;
      if (d > 0) production.push({ key: 'mod:' + m.id, group: 'domestic', demand: d, module: m });
    }
  }
  if (down) {
    const manned = towers.filter((t) => t.operatorId !== null);
    const unmanned = towers.filter((t) => t.operatorId === null);
    for (const t of [...manned, ...unmanned]) cons.push({ key: 'mod:' + t.id, group: 'defense', demand: CONFIG.power.tower, module: t });
    for (const l of lights) cons.push({ key: 'mod:' + l.id, group: 'defense', demand: CONFIG.power.searchlight, module: l });
    cons.push(engine, hvac, ...roomLights);
  } else {
    // peace: production by importance, lights, then the engine takes what is left
    const order = ['farm', 'stove', 'workbench', 'research'];
    production.sort((a, b) => order.indexOf(a.module!.kind) - order.indexOf(b.module!.kind));
    cons.push(hvac, ...production, ...roomLights, engine);
  }

  const powered: Record<string, boolean> = {};
  let left = supply;
  let engineGot = 0, domGot = 0, defGot = 0, domDem = 0, defDem = 0;
  for (const c of cons) {
    if (c.group === 'domestic') domDem += c.demand;
    if (c.group === 'defense') defDem += c.demand;
    if (c.partial) {
      const got = Math.min(left, c.demand);
      engineGot = got;
      left -= got;
      powered[c.key] = got > 0;
      continue;
    }
    if (c.demand <= 0) { powered[c.key] = false; continue; }
    if (left + 1e-9 >= c.demand) {
      powered[c.key] = true;
      left -= c.demand;
      if (c.group === 'domestic') domGot += c.demand;
      if (c.group === 'defense') defGot += c.demand;
    } else {
      powered[c.key] = false;
    }
  }
  for (const m of s.modules) {
    if (m.kind === 'hvac') m.powered = !!powered['hvac'];
    else if (m.kind === 'generator' || m.kind === 'panel') m.powered = !g.stalled;
    else m.powered = !!powered['mod:' + m.id];
    if (m.kind === 'tower' || m.kind === 'searchlight') {
      const on = down && m.powered && m.built;
      m.spin = Math.max(0, Math.min(1, m.spin + (on ? 1 : -1) * dt / CONFIG.lever.spinUp));
    }
  }
  s.lever.spin = Math.max(0, Math.min(1, s.lever.spin + (down ? 1 : -1) * dt / CONFIG.lever.spinUp));

  const p = s.power;
  p.supply = supply;
  p.engineDemand = engine.demand; p.engineGot = engineGot;
  p.domesticDemand = domDem; p.domesticGot = domGot;
  p.defenseDemand = defDem; p.defenseGot = defGot;
  p.powered = powered;

  if (powered['hvac']) s.chillT = Math.max(0, s.chillT - 2 * dt);
  else s.chillT += dt;
}

export function chilled(s: GameState): boolean { return s.chillT > CONFIG.chill.delay; }
/** 1 when warm, falling to chill.minMult as the cold sets in. */
export function chillMult(s: GameState): number {
  const c = CONFIG.chill;
  const k = Math.max(0, Math.min(1, (s.chillT - c.delay) / (c.full - c.delay)));
  return 1 - (1 - c.minMult) * k;
}

export function roomPowered(s: GameState, roomId: number): boolean {
  return !!s.power.powered['light:' + roomId];
}
