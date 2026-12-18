import { CONFIG } from './config';
import { generator, isPerimeter, modulesOf, moduleCenter, tileAt } from './deck';
import { chillMult, roomPowered } from './power';
import { rand } from './rng';
import type { Enemy, GameState, Module, Otter, RaidRecord } from './types';
import { clamp, dist, distToDeck, float, insideDeck, log, stepToward } from './util';

export function currentRaid(s: GameState): RaidRecord | null {
  if (s.story.activeRaid === null) return null;
  return s.stats.raids.find((r) => r.id === s.story.activeRaid) ?? null;
}

/** Is a point (deck-local tile coords) lit right now? */
export function isLit(s: GameState, x: number, y: number): boolean {
  for (const f of s.flares) if (dist(x, y, f.x, f.y) < CONFIG.light.flareRadius) return true;
  for (const m of s.modules) {
    if (m.kind !== 'searchlight' || !m.built || m.spin < 0.5) continue;
    const c = moduleCenter(m);
    if (dist(x, y, c.x, c.y) < CONFIG.light.searchlightRadius) return true;
  }
  const gen = generator(s);
  if (!s.gen.stalled) {
    const c = moduleCenter(gen);
    if (dist(x, y, c.x, c.y) < CONFIG.light.generatorRadius) return true;
  }
  if (x >= 0 && y >= 0 && x < s.W && y < s.H) {
    const t = tileAt(s, Math.floor(x), Math.floor(y));
    if (t && t.room >= 0 && s.rooms[t.room].lit && roomPowered(s, t.room)) return true;
  }
  return false;
}

export function conscious(o: Otter): boolean { return !o.dead && !o.downed; }

function nearestOtter(s: GameState, x: number, y: number): Otter | null {
  let best: Otter | null = null, bd = Infinity;
  for (const o of s.otters) {
    if (!conscious(o)) continue;
    const d = dist(x, y, o.x, o.y);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

export function damageOtter(s: GameState, o: Otter, amount: number, bleed: number): void {
  if (o.dead) return;
  o.hp -= amount;
  if (bleed > 0) o.bleed = Math.min(1, o.bleed + bleed);
  const raid = currentRaid(s);
  if (raid) raid.hpLost += amount;
  float(s, o.x, o.y - 0.4, '-' + Math.round(amount), '#ff6b6b');
}

function killEnemy(s: GameState, e: Enemy): void {
  e.hp = 0;
  const raid = s.stats.raids.find((r) => r.id === e.raidId);
  if (raid) raid.kills += 1;
}

export function updateEnemies(s: GameState, dt: number): void {
  const gen = generator(s);
  const gc = moduleCenter(gen);
  for (const e of s.enemies) {
    const def = CONFIG.enemies[e.kind];
    e.lit = isLit(s, e.x, e.y);
    e.hitT = Math.max(0, e.hitT - dt);
    if (e.ghost && e.lit) e.hp -= CONFIG.light.ghostDps * dt;
    const spd = def.speed * (e.ghost && e.lit ? CONFIG.light.ghostSlow : 1);

    if (e.state === 'approach') {
      e.y += s.speed * dt; // the world slides backwards past the moving machine
      const target = e.kind === 'brute' ? gc : (nearestOtter(s, e.x, e.y) ?? gc);
      const np = stepToward(e.x, e.y, target.x, target.y, spd * dt);
      e.x = np.x; e.y = np.y;
      if (e.ghost) {
        if (insideDeck(s, e.x, e.y)) e.state = 'deck';
      } else if (distToDeck(s, e.x, e.y) <= def.radius + 0.05) {
        cling(s, e);
      }
    } else if (e.state === 'cling') {
      updateCling(s, e, dt, spd);
    } else {
      updateOnDeck(s, e, dt, spd, gc, gen);
      if (!e.ghost) darkHint(s, e);
    }
  }
  // deaths & escapes
  const before = s.enemies.length;
  s.enemies = s.enemies.filter((e) => {
    if (e.hp <= 0) {
      float(s, e.x, e.y, e.ghost ? 'banished' : 'x', e.ghost ? '#cfe8ff' : '#ffd27a');
      return false;
    }
    if (e.state === 'approach' && dist(e.x, e.y, s.W / 2, s.H / 2) > CONFIG.story.despawnRange) return false;
    return true;
  });
  void before;
  s.stats.peakEnemies = Math.max(s.stats.peakEnemies, s.enemies.length);
}

/** Once per raid: a monster aboard in a dark room is invisible to distant towers. Tell the player the counter. */
function darkHint(s: GameState, e: Enemy): void {
  const raid = currentRaid(s);
  if (!raid || raid.darkHint || isLit(s, e.x, e.y)) return;
  const t = tileAt(s, Math.floor(e.x), Math.floor(e.y));
  if (!t || t.room < 0) return;
  raid.darkHint = true;
  log(s, `Something is moving in the dark ${s.rooms[t.room].name}. Towers can't see far in the dark — click the room to relight it.`, 'alarm');
}

function cling(s: GameState, e: Enemy): void {
  const wx = clamp(Math.floor(e.x), 0, s.W - 1);
  const wy = clamp(Math.floor(e.y), 0, s.H - 1);
  let tx = wx, ty = wy;
  if (e.x < 0) tx = 0; else if (e.x > s.W) tx = s.W - 1;
  if (e.y < 0) ty = 0; else if (e.y > s.H) ty = s.H - 1;
  e.wallX = tx; e.wallY = ty;
  e.state = 'cling';
  e.atkCd = 0.5;
}

function outsideSpot(s: GameState, tx: number, ty: number): { x: number; y: number } {
  let x = tx + 0.5, y = ty + 0.5;
  if (tx === 0) x = -0.35; else if (tx === s.W - 1) x = s.W + 0.35;
  if (ty === 0) y = -0.35; else if (ty === s.H - 1) y = s.H + 0.35;
  return { x, y };
}

function updateCling(s: GameState, e: Enemy, dt: number, spd: number): void {
  const def = CONFIG.enemies[e.kind];
  const t = tileAt(s, e.wallX, e.wallY);
  if (!t || t.kind !== 'wall') {
    // walk in through the hole
    e.x = e.wallX + 0.5; e.y = e.wallY + 0.5; e.state = 'deck';
    return;
  }
  // slide to a nearby breach instead of breaking a new hole
  let bestB: { x: number; y: number } | null = null, bd = 2.6;
  for (let y = 0; y < s.H; y++) for (let x = 0; x < s.W; x++) {
    if (!isPerimeter(s, x, y)) continue;
    const tt = s.tiles[y * s.W + x];
    if (tt.kind !== 'breach') continue;
    const d = dist(x, y, e.wallX, e.wallY);
    if (d < bd) { bd = d; bestB = { x, y }; }
  }
  if (bestB) {
    const spot = outsideSpot(s, bestB.x, bestB.y);
    const np = stepToward(e.x, e.y, spot.x, spot.y, spd * dt);
    e.x = np.x; e.y = np.y;
    if (np.arrived) { e.wallX = bestB.x; e.wallY = bestB.y; }
    return;
  }
  const spot = outsideSpot(s, e.wallX, e.wallY);
  const np = stepToward(e.x, e.y, spot.x, spot.y, spd * dt);
  e.x = np.x; e.y = np.y;
  e.atkCd -= dt;
  if (e.atkCd <= 0) {
    e.atkCd = def.interval;
    t.hp -= def.wallDmg;
    const raid = currentRaid(s);
    if (raid) raid.wallLost += def.wallDmg;
    if (t.hp <= 0) {
      t.hp = 0;
      t.kind = 'breach';
      log(s, 'HULL BREACHED! Something is coming aboard.', 'bad');
      float(s, e.wallX + 0.5, e.wallY + 0.5, 'BREACH', '#ff4d4d');
    }
  }
}

function updateOnDeck(s: GameState, e: Enemy, dt: number, spd: number, gc: { x: number; y: number }, gen: Module): void {
  const def = CONFIG.enemies[e.kind];
  if (e.ghost) {
    const o = nearestOtter(s, e.x, e.y);
    const tx = o ? o.x : gc.x, ty = o ? o.y : gc.y;
    const d = dist(e.x, e.y, tx, ty);
    if (o && d < 0.8) {
      o.hp -= def.dmg * dt;
      const raid = currentRaid(s);
      if (raid) raid.hpLost += def.dmg * dt;
      if (s.tick % 20 === 0) float(s, o.x, o.y - 0.4, 'drained', '#b8c7ff');
    } else {
      const np = stepToward(e.x, e.y, tx, ty, spd * dt);
      e.x = np.x; e.y = np.y;
    }
    return;
  }
  const o = e.kind === 'brute' ? null : nearestOtter(s, e.x, e.y);
  const targetGen = !o;
  const tx = o ? o.x : gc.x, ty = o ? o.y : gc.y;
  const reach = targetGen ? 1.2 + def.radius : 0.55 + def.radius;
  const d = dist(e.x, e.y, tx, ty);
  e.atkCd -= dt;
  if (d > reach) {
    const np = stepToward(e.x, e.y, tx, ty, spd * dt);
    e.x = clamp(np.x, 1.0, s.W - 1.0); e.y = clamp(np.y, 1.0, s.H - 1.0);
  } else if (e.atkCd <= 0) {
    e.atkCd = def.interval;
    if (o) damageOtter(s, o, def.dmg, def.bleed * (s.research.done.includes('medicine') ? 0.7 : 1));
    else {
      gen.hp -= def.dmg;
      const raid = currentRaid(s);
      if (raid) raid.genLost += def.dmg;
      float(s, gc.x, gc.y - 0.6, '-' + def.dmg, '#ff9f43');
    }
  }
}

export function towerRange(s: GameState, op: Otter | null): number {
  let r: number = CONFIG.tower.range;
  if (op && op.trait === 'nighteyed') r += 1.5;
  if (s.research.done.includes('optics')) r += 1;
  return r;
}

export function updateTowers(s: GameState, dt: number, moodMult: (o: Otter) => number): void {
  const tc = CONFIG.tower;
  for (const t of modulesOf(s, 'tower')) {
    const cx = t.x + 0.5, cy = t.y + 0.5;
    const op = s.otters.find((o) => o.towerId === t.id && conscious(o) && dist(o.x, o.y, cx, cy) < 0.3) ?? null;
    t.operatorId = op ? op.id : null;
    const active = s.lever.down && t.powered && t.spin >= 1 && op !== null && !s.gen.stalled;
    if (!active || !op) { t.cooldown = Math.max(0, t.cooldown - dt); continue; }
    let rate = moodMult(op);
    if (s.rallyT > 0) rate *= tc.rallyMult;
    if (op.trait === 'brave') rate *= 1.1;
    if (op.furyT > 0) rate *= tc.furyMult;
    rate *= chillMult(s);
    t.cooldown -= dt * rate;
    if (t.cooldown > 0) continue;
    const range = towerRange(s, op);
    const lumen = s.research.done.includes('lumen');
    let best: Enemy | null = null, bestScore = Infinity;
    for (const e of s.enemies) {
      const d = dist(cx, cy, e.x, e.y);
      let ok: boolean;
      if (e.ghost) ok = (e.lit && d <= range) || (lumen && d <= 3);
      else ok = d <= (e.lit ? range : tc.darkRange + (op.trait === 'nighteyed' ? 1.5 : 0));
      if (!ok) continue;
      const score = d - (e.state === 'deck' ? 6 : e.state === 'cling' ? 3 : 0);
      if (score < bestScore) { bestScore = score; best = e; }
    }
    if (!best) continue;
    t.cooldown = tc.interval;
    const d = dist(cx, cy, best.x, best.y);
    t.aim = Math.atan2(best.y - cy, best.x - cx);
    const p = clamp(tc.hitBase - tc.hitFalloff * d + 0.02 * op.shooting, 0.2, 0.98);
    const hit = rand(s) < p;
    if (hit) {
      let dmg = tc.damage * (0.8 + 0.1 * op.shooting);
      if (s.research.done.includes('optics')) dmg *= 1.2;
      if (best.ghost && lumen) dmg *= 1.5;
      best.hp -= dmg;
      best.hitT = 0.15;
      if (best.hp <= 0) killEnemy(s, best);
      s.tracers.push({ x1: cx, y1: cy, x2: best.x, y2: best.y, t: 0.12, hit: true });
    } else {
      const ox = (rand(s) - 0.5) * 1.2, oy = (rand(s) - 0.5) * 1.2;
      s.tracers.push({ x1: cx, y1: cy, x2: best.x + ox, y2: best.y + oy, t: 0.12, hit: false });
    }
  }
}

export function updateCombatFlag(s: GameState, dt: number): void {
  const near = s.enemies.some((e) => e.state !== 'approach' || distToDeck(s, e.x, e.y) < CONFIG.story.combatRange);
  if (near) {
    if (!s.combat) {
      s.combat = true;
      log(s, 'CONTACT! The clock stops — only the fight moves now.', 'alarm');
      for (const o of s.otters) if (o.sleeping) { o.sleeping = false; o.bedId = null; }
    }
    s.combatClearT = 0;
  } else if (s.combat) {
    s.combatClearT += dt;
    if (s.combatClearT >= CONFIG.story.clearDelay) {
      s.combat = false;
      log(s, 'All clear. Time starts again.', 'good');
    }
  }
}

export function spawnEnemy(s: GameState, kind: Enemy['kind'], x: number, y: number, raidId: number): void {
  const def = CONFIG.enemies[kind];
  s.enemies.push({ id: s.nextId++, kind, x, y, hp: def.hp, maxHp: def.hp, state: 'approach', wallX: 0, wallY: 0, atkCd: 0, ghost: def.ghost, lit: false, raidId, hitT: 0 });
}
