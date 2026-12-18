import { CONFIG } from '../sim/config';
import { applyCommand } from '../sim/commands';
import { createState } from '../sim/create';
import { CREW, SKILL_TEXT, TRAIT_TEXT } from '../sim/crew';
import { moduleCenter, generator, roomAt, tileAt } from '../sim/deck';
import { step } from '../sim/step';
import type { Command, DriveMode, GameEvent, GameState, ModuleKind, Priority, WorkType } from '../sim/types';
import { dist, fmtTime } from '../sim/util';
import { HELP_HTML, journeyInfo, nextPriority, otterActivity, resHtml, survivorHtml, tabHtml, wireTabs, type Tab } from './hud';
import { render, toWorld, type Camera, type View } from './render';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || (Date.now() % 1000000);
let s: GameState = createState(seed);
let paused = true;
let speedMult = 1;
let tab: Tab = 'crew';
let lastEventId = 0;
let targetingFlare: number | null = null;
const queue: Command[] = [];
const cmdLog: { tick: number; c: Command }[] = [];
const view: View = { selected: null, hoverTile: null, hoverModule: null, t: 0 };
let zoom = 1;
let pan = { x: 0, y: 0 };
let alarmUntil = -1;
let lastHtml = '';
let overShown = false;

const canvas = $<HTMLCanvasElement>('#view');
const ctx = canvas.getContext('2d')!;
const lcanvas = document.createElement('canvas');
const lctx = lcanvas.getContext('2d')!;

function send(c: Command): void {
  cmdLog.push({ tick: s.tick, c });
  if (paused) applyCommand(s, c); else queue.push(c);
  refreshHud(true);
}

// ---------- camera ----------
let autoZoom = 1.15;
function camera(): Camera {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const fit = Math.min(w / (s.W + 16), h / (s.H + 9));
  return { cx: s.W / 2 + pan.x, cy: s.H / 2 + 0.5 + pan.y, tile: Math.max(12, fit * zoom * autoZoom), w, h };
}

function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  lcanvas.width = canvas.width; lcanvas.height = canvas.height;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);

// ---------- pause / speed ----------
function setPaused(p: boolean): void {
  paused = p;
  $('#paused').classList.toggle('hidden', !p || !$('#modal').classList.contains('hidden'));
  document.querySelectorAll<HTMLButtonElement>('.speed button[data-speed]').forEach((b) => {
    const sp = Number(b.dataset.speed);
    b.classList.toggle('on', p ? sp === 0 : sp === speedMult);
  });
}
document.querySelectorAll<HTMLButtonElement>('.speed button[data-speed]').forEach((b) => {
  b.onclick = () => {
    const sp = Number(b.dataset.speed);
    if (sp === 0) setPaused(!paused);
    else { speedMult = sp; setPaused(false); }
  };
});

// ---------- modal / banner ----------
function showModal(html: string): void {
  const m = $('#modal');
  m.innerHTML = html; m.classList.remove('hidden');
  setPaused(true);
}
function hideModal(): void { $('#modal').classList.add('hidden'); }
function showHelp(): void {
  showModal(HELP_HTML);
  $('#help-close').onclick = () => { hideModal(); setPaused(false); };
}
$('#help-btn').onclick = showHelp;

function showAlarm(ev: Extract<GameEvent, { kind: 'alarm' }>): void {
  const where = ev.dir === 'front' ? 'AHEAD' : ev.dir === 'back' ? 'BEHIND' : ev.dir === 'left' ? 'TO PORT (LEFT)' : 'TO STARBOARD (RIGHT)';
  const units = Object.entries(ev.units).map(([k, n]) => `${n} ${k}${n! > 1 ? 's' : ''}`).join(', ');
  const ghosts = (ev.units.shade ?? 0) + (ev.units.wraith ?? 0) > 0;
  const tip = ev.dir === 'back' ? 'They are behind you. At FLANK speed you may outrun the slow ones.'
    : ev.dir === 'front' ? 'They are ahead — you are driving into them.'
    : 'They are coming from the side.';
  const b = $('#banner');
  b.innerHTML = `<h2>${ev.surge ? 'SURGE — ' : ''}PROXIMITY ALARM · ${where}</h2>
    <div class="info">${units}. Contact in about <b>${ev.eta} s</b>.<br>${tip}${ghosts ? '<br><b>Ghosts</b> pass through walls and burn in light — keep some rooms lit or use searchlights.' : ''}</div>
    <div class="btns">
      <button class="main" id="al-lever">PULL LEVER + BATTLE STATIONS</button>
      <button id="al-run">RUN (FLANK)</button>
      <button id="al-hold">STOP & HOLD</button>
      <button id="al-ok">Resume</button>
    </div>`;
  b.classList.remove('hidden');
  alarmUntil = s.time + ev.eta + 10;
  const go = () => { setPaused(false); b.classList.add('hidden'); };
  $('#al-lever').onclick = () => { send({ t: 'lever', down: true }); send({ t: 'battleStations' }); go(); };
  $('#al-run').onclick = () => { send({ t: 'drive', mode: 'flank' }); go(); };
  $('#al-hold').onclick = () => { send({ t: 'drive', mode: 'stop' }); go(); };
  $('#al-ok').onclick = go;
  setPaused(true);
}

function handleEvents(): void {
  for (const ev of s.events) {
    if (ev.id <= lastEventId) continue;
    lastEventId = ev.id;
    if (ev.kind === 'alarm') showAlarm(ev);
    if (ev.kind === 'survivor' && !ev.answered) {
      showModal(survivorHtml(ev.otterTemplate));
      $('#sv-yes').onclick = () => { send({ t: 'event', eventId: ev.id, accept: true }); hideModal(); setPaused(false); };
      $('#sv-no').onclick = () => { send({ t: 'event', eventId: ev.id, accept: false }); hideModal(); setPaused(false); };
    }
  }
  if (s.over && !overShown) {
    overShown = true;
    const raids = s.stats.raids;
    const alive = s.otters.filter((o) => !o.dead);
    showModal(`<div class="box"><h1>${s.over === 'win' ? 'ARRIVED' : 'THE LIGHTS GO OUT'}</h1>
      <p>${s.overReason}</p>
      <p>Time ${fmtTime(s.time)} · distance ${Math.floor(s.distance)} / ${CONFIG.journey.length} · raids ${raids.length} (escaped ${raids.filter((r) => r.outcome === 'escaped').length})</p>
      <p>Crew left: ${alive.map((o) => o.name).join(', ') || 'none'}${s.stats.deaths ? ` · lost ${s.stats.deaths}` : ''} · survivors taken in ${s.stats.survivorsJoined}</p>
      <p>Research ${s.research.done.length}/${CONFIG.research.length} · built ${s.stats.built.length} · seed ${seed}</p>
      <div class="btns"><button id="again">New journey</button></div></div>`);
    $('#again').onclick = () => restart(Date.now() % 1000000);
  }
}

function restart(newSeed: number): void {
  seed = newSeed; s = createState(seed); lastEventId = 0; overShown = false; view.selected = null;
  cmdLog.length = 0; queue.length = 0; hideModal(); $('#banner').classList.add('hidden');
  showHelp();
}

// ---------- side panel ----------
document.querySelectorAll<HTMLButtonElement>('.row.drive button').forEach((b) => { b.onclick = () => send({ t: 'drive', mode: b.dataset.drive as DriveMode }); });
$('#od-btn').onclick = () => send({ t: 'overdrive', on: !s.gen.overdrive });
$('#lever-btn').onclick = () => send({ t: 'lever', down: s.lever.pending !== null ? !s.lever.pending : !s.lever.down });
$('#bs-btn').onclick = () => send({ t: 'battleStations' });
$('#sd-btn').onclick = () => send({ t: 'standDown' });
$<HTMLInputElement>('#hvac-cb').onchange = (e) => send({ t: 'hvac', on: (e.target as HTMLInputElement).checked });
wireTabs((t) => { tab = t; lastHtml = ''; refreshHud(true); });

$('#tab-body').addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest('[data-skill],[data-prio],[data-build],[data-research],[data-section],[data-otter]') as HTMLElement | null;
  if (!el) return;
  if (el.dataset.skill) {
    e.stopPropagation();
    const o = s.otters.find((x) => x.id === Number(el.dataset.skill))!;
    if (o.skill === 'flare') { targetingFlare = o.id; $('#targeting').classList.remove('hidden'); }
    else send({ t: 'skill', otterId: o.id });
    return;
  }
  if (el.dataset.prio) {
    const [id, w] = el.dataset.prio.split(':');
    const o = s.otters.find((x) => x.id === Number(id))!;
    send({ t: 'priority', otterId: o.id, work: w as WorkType, level: nextPriority(o.priorities[w as WorkType]) as Priority });
    return;
  }
  if (el.dataset.build) { const [sl, k] = el.dataset.build.split(':'); send({ t: 'build', slotId: Number(sl), kind: k as ModuleKind }); return; }
  if (el.dataset.section) { send({ t: 'addSection' }); return; }
  if (el.dataset.research) { send({ t: 'research', id: el.dataset.research }); return; }
  if (el.dataset.otter) { view.selected = Number(el.dataset.otter); refreshHud(true); }
});

let hudTimer = 0;
function refreshHud(force = false): void {
  if (!force && hudTimer > 0) return;
  hudTimer = 0.2;
  $('#res').innerHTML = resHtml(s);
  const p = s.power;
  const sup = Math.max(0.001, p.supply);
  const segs = document.querySelectorAll<HTMLElement>('#pw-bar .seg');
  segs[0].style.width = (p.engineGot / sup * 100) + '%';
  segs[1].style.width = (p.domesticGot / sup * 100) + '%';
  segs[2].style.width = (p.defenseGot / sup * 100) + '%';
  const used = p.engineGot + p.domesticGot + p.defenseGot;
  $('#pw-num').textContent = s.gen.stalled ? 'GENERATOR STALLED' : `${used.toFixed(1)} / ${p.supply.toFixed(1)} used`;
  const engPct = p.engineDemand > 0 ? Math.round(p.engineGot / p.engineDemand * 100) : 0;
  $('#pw-eng').innerHTML = p.engineDemand > 0 ? `${p.engineGot.toFixed(1)}${engPct < 99 ? ` <span style="color:#ffb08a">(${engPct}%)</span>` : ''}` : 'off';
  $('#pw-dom').textContent = p.domesticGot.toFixed(1) + (p.domesticGot + 0.01 < p.domesticDemand ? ' (short)' : '');
  $('#pw-def').textContent = p.defenseGot.toFixed(1) + (p.defenseGot + 0.01 < p.defenseDemand ? ' (short)' : '');
  ($('#heat').firstElementChild as HTMLElement).style.width = s.gen.heat + '%';
  $('#od-btn').classList.toggle('on', s.gen.overdrive);
  document.querySelectorAll<HTMLButtonElement>('.row.drive button').forEach((b) => b.classList.toggle('on', b.dataset.drive === s.drive));
  $('#speed-num').textContent = `${(s.speed * 10).toFixed(1)} km/h`;
  $<HTMLInputElement>('#hvac-cb').checked = s.hvacCombat;
  const lb = $('#lever-btn');
  const op = s.otters.find((o) => o.id === s.lever.operatorId);
  lb.classList.toggle('down', s.lever.down);
  lb.classList.toggle('pending', s.lever.pending !== null);
  lb.textContent = s.lever.pending !== null ? `${op ? op.name : 'Someone'} is running to the lever…` : s.lever.down ? 'RAISE THE LEVER' : 'PULL THE LEVER';
  // top bar
  const track = $('#journey-track');
  const L = CONFIG.journey.length;
  const marks = s.wrecks.filter((w) => w.scrap > 0).map((w) => s.distance + (s.H / 2 - w.y)).filter((d) => d > 0 && d < L)
    .map((d) => `<div class="mark" style="left:${(d / L * 100).toFixed(2)}%" title="wreck"></div>`).join('');
  track.innerHTML = `<div class="zone" style="left:0;width:33.3%;background:#1d2230"></div><div class="zone" style="left:33.3%;width:33.3%;background:#1b1f2c"></div><div class="zone" style="left:66.6%;width:33.4%;background:#1a1b28"></div>
    <div class="fill" style="width:${(s.distance / L * 100).toFixed(2)}%"></div>${marks}<div class="me" style="left:${(s.distance / L * 100).toFixed(2)}%"></div><div class="goal" title="${CONFIG.journey.destination}"></div>`;
  const ji = journeyInfo(s);
  $('#journey-label').textContent = `${ji.zone} · ${Math.floor(s.distance)} / ${L} · ${ji.next}`;
  const day = Math.floor(s.dayTime / CONFIG.dayLength) + 1;
  const hrs = (s.dayTime % CONFIG.dayLength) / CONFIG.dayLength * 24;
  $('#clock').textContent = `Day ${day} · ${String(Math.floor(hrs)).padStart(2, '0')}:${String(Math.floor((hrs % 1) * 60)).padStart(2, '0')}${s.combat ? ' ⏸' : ''}`;
  const pill = $('#status-pill');
  const ph = s.story.phase;
  pill.className = s.combat ? 'combat' : ph === 'alarm' ? 'alarm' : '';
  pill.textContent = s.combat ? 'COMBAT' : ph === 'alarm' ? 'ALARM' : 'QUIET';
  // tab
  const html = tabHtml(s, tab, view.selected);
  if (html !== lastHtml) { $('#tab-body').innerHTML = html; lastHtml = html; }
  // ticker
  const now = s.time;
  $('#ticker').innerHTML = s.log.slice(-5).map((l) => {
    const age = now - l.t;
    const op = age > 14 ? 0 : age > 9 ? 1 - (age - 9) / 5 : 1;
    return `<div class="tone-${l.tone}" style="opacity:${op.toFixed(2)}">${l.text.replace(/</g, '&lt;')}</div>`;
  }).join('');
}

// ---------- canvas input ----------
function pick(sx: number, sy: number) {
  const cam = camera();
  const [x, y] = toWorld(cam, sx, sy);
  const tx = Math.floor(x), ty = Math.floor(y);
  const otter = s.otters.filter((o) => !o.dead).find((o) => dist(o.x, o.y, x, y) < 0.42) ?? null;
  const enemy = s.enemies.find((e) => dist(e.x, e.y, x, y) < 0.5 && (!e.ghost || e.lit)) ?? null;
  const mod = s.modules.find((m) => tx >= m.x && tx < m.x + m.w && ty >= m.y && ty < m.y + m.h) ?? null;
  const slot = s.slots.find((sl) => sl.x === tx && sl.y === ty && sl.moduleId === null) ?? null;
  const wreck = s.wrecks.find((w) => dist(w.x, w.y, x, y) < 1.8) ?? null;
  return { x, y, tx, ty, otter, enemy, mod, slot, wreck };
}

canvas.addEventListener('mousemove', (e) => {
  const r = canvas.getBoundingClientRect();
  const p = pick(e.clientX - r.left, e.clientY - r.top);
  view.hoverTile = tileAt(s, p.tx, p.ty) ? { x: p.tx, y: p.ty } : null;
  view.hoverModule = p.mod ? p.mod.id : null;
  const tip = $('#tooltip');
  let html = '';
  if (p.otter) {
    const o = p.otter;
    html = `<b>${o.name}</b> — ${otterActivity(s, o)}<br>${TRAIT_TEXT[o.trait]}<br>${SKILL_TEXT[o.skill]}<br>HP ${Math.round(o.hp)} · food ${Math.round(o.hunger)} · rest ${Math.round(o.rest)} · mood ${Math.round(o.mood)}`;
  } else if (p.enemy) {
    const e = p.enemy;
    const desc: Record<string, string> = { skitter: 'fast and weak', gnawer: 'chews through hull plates', brute: 'smashes walls, goes for the generator', shade: 'drifts through walls, burns in light', wraith: 'a strong ghost, burns in light' };
    html = `<b>${e.kind}</b> — ${desc[e.kind]}<br>HP ${Math.round(e.hp)}/${e.maxHp}${e.lit ? '' : ' · in darkness'}`;
  } else if (p.mod) {
    const m = p.mod;
    const info: Record<string, string> = {
      generator: `Generator Mk ${s.gen.tier + 1}: ${CONFIG.generator.output[s.gen.tier]} power. HP ${Math.round(m.hp)}/${m.maxHp}. If it dies, the run ends.`,
      panel: 'The power panel and its lever. An otter must be here to pull it.',
      hvac: 'HVAC keeps the deck livable. Without it the crew turn sluggish.',
      farm: `Greenhouse bed: ${(m.growth * 100).toFixed(0)}% grown.`, workbench: 'Workbench: 3 scrap → 1 part.', research: 'Lab: research happens here.',
      stove: 'Stove: food → meals.', table: 'Mess table: otters eat here.', bunk: 'Bunk: two beds.', crane: 'Crane: hauls scrap from a wreck while the machine is stopped.',
      tower: `Tower: needs the lever down and an otter inside. ${m.operatorId ? 'Crewed.' : 'No crew.'} Select an otter, then click to assign.`,
      searchlight: 'Searchlight: lights the ground when the lever is down. Towers see far in light; ghosts burn.', storage: 'Storage.',
    };
    html = m.built ? info[m.kind] ?? m.kind : `Under construction: ${m.kind} (${(m.progress * 100).toFixed(0)}%)`;
  } else if (p.slot) {
    html = `<b>${p.slot.label}</b> — empty slot. Click to build: ${p.slot.accepts.join(' / ')}.`;
  } else if (p.wreck) {
    html = p.wreck.scrap > 0 ? `Wreck with ${p.wreck.scrap} scrap. STOP alongside it and the crane hauls it in.` : 'Picked clean.';
  } else {
    const room = roomAt(s, p.x, p.y);
    if (room) html = `${room.name}${s.lever.down ? (room.lit ? ' — lit (click to darken)' : ' — dark (click to relight, 0.5 power)') : ''}`;
  }
  if (html) {
    tip.innerHTML = html; tip.classList.remove('hidden');
    tip.style.left = Math.min(e.clientX - r.left + 14, r.width - 270) + 'px';
    tip.style.top = Math.min(e.clientY - r.top + 14, r.height - 90) + 'px';
  } else tip.classList.add('hidden');
});
canvas.addEventListener('mouseleave', () => { $('#tooltip').classList.add('hidden'); view.hoverTile = null; });

canvas.addEventListener('click', (e) => {
  const r = canvas.getBoundingClientRect();
  const p = pick(e.clientX - r.left, e.clientY - r.top);
  $('#menu').classList.add('hidden');
  if (targetingFlare !== null) {
    send({ t: 'skill', otterId: targetingFlare, x: p.x, y: p.y });
    targetingFlare = null; $('#targeting').classList.add('hidden');
    return;
  }
  if (p.otter) { view.selected = p.otter.id; tab = 'crew'; document.querySelector<HTMLButtonElement>('#tabs [data-tab=crew]')!.click(); return; }
  if (p.mod && p.mod.kind === 'tower' && p.mod.built && view.selected !== null) {
    send({ t: 'assignTower', otterId: view.selected, towerId: p.mod.id });
    return;
  }
  if (p.mod && p.mod.kind === 'panel') { send({ t: 'lever', down: !s.lever.down }); return; }
  if (p.slot) {
    const m = $('#menu');
    const parts = Math.floor(s.res.parts);
    m.innerHTML = `<div class="t">${p.slot.label} — you have ${parts} parts</div>` + p.slot.accepts.map((k) => {
      const cost = CONFIG.modules[k].cost ?? 0;
      return `<button data-k="${k}" ${parts < cost ? 'disabled' : ''}>Build ${k} — ${cost} parts</button>`;
    }).join('');
    m.style.left = Math.min(e.clientX - r.left, r.width - 210) + 'px';
    m.style.top = Math.min(e.clientY - r.top, r.height - 120) + 'px';
    m.classList.remove('hidden');
    const slotId = p.slot.id;
    m.querySelectorAll<HTMLButtonElement>('button[data-k]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); send({ t: 'build', slotId, kind: b.dataset.k as ModuleKind }); m.classList.add('hidden'); }; });
    return;
  }
  const room = roomAt(s, p.x, p.y);
  if (room && s.lever.down && !p.mod) { send({ t: 'roomLight', roomId: room.id, on: !room.lit }); return; }
  view.selected = null;
  refreshHud(true);
});
canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); view.selected = null; targetingFlare = null; $('#targeting').classList.add('hidden'); $('#menu').classList.add('hidden'); });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom = Math.max(0.55, Math.min(2.2, zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))); }, { passive: false });

window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  if (!$('#modal').classList.contains('hidden')) { if (k === 'escape' || k === 'h') { if ($('#help-close')) { hideModal(); setPaused(false); } } return; }
  if (k === ' ') { e.preventDefault(); setPaused(!paused); }
  else if (k === '1' || k === '2' || k === '3') { speedMult = Number(k); setPaused(false); }
  else if (k === 'l') send({ t: 'lever', down: s.lever.pending !== null ? !s.lever.pending : !s.lever.down });
  else if (k === 'b') send({ t: 'battleStations' });
  else if (k === 's') send({ t: 'drive', mode: 'stop' });
  else if (k === 'c') send({ t: 'drive', mode: 'cruise' });
  else if (k === 'f') send({ t: 'drive', mode: 'flank' });
  else if (k === 'o') send({ t: 'overdrive', on: !s.gen.overdrive });
  else if (k === 'h' || k === '?') showHelp();
  else if (k === 'escape') { view.selected = null; targetingFlare = null; $('#targeting').classList.add('hidden'); $('#menu').classList.add('hidden'); $('#banner').classList.add('hidden'); }
  else if (k === 'arrowleft') pan.x -= 1; else if (k === 'arrowright') pan.x += 1;
  else if (k === 'arrowup') pan.y -= 1; else if (k === 'arrowdown') pan.y += 1;
  else if (k === '0') { pan = { x: 0, y: 0 }; zoom = 1; }
});

// ---------- main loop ----------
let last = performance.now();
let acc = 0;
function frame(now: number): void {
  const realDt = Math.min(0.1, (now - last) / 1000);
  last = now;
  view.t += realDt;
  hudTimer -= realDt;
  const wantZoom = s.combat || s.story.phase === 'alarm' ? 0.72 : 1.15;
  autoZoom += (wantZoom - autoZoom) * Math.min(1, realDt * 2.5);
  if (!paused && !s.over) {
    acc += realDt * speedMult;
    let n = 0;
    while (acc >= CONFIG.dt && n < 20) {
      step(s, queue.splice(0));
      acc -= CONFIG.dt; n++;
      if (s.events.some((ev) => ev.id > lastEventId) || s.over) { acc = 0; break; }
    }
  }
  handleEvents();
  $('#paused').classList.toggle('hidden', !paused || !$('#modal').classList.contains('hidden') || !$('#banner').classList.contains('hidden'));
  if (s.combat || s.time > alarmUntil) { if (!$('#banner').classList.contains('hidden') && s.combat) $('#banner').classList.add('hidden'); }
  const cam = camera();
  render(ctx, lctx, s, cam, view);
  refreshHud();
  requestAnimationFrame(frame);
}

// expose for automated play-testing
(window as unknown as Record<string, unknown>).__game = {
  get state() { return s; }, send, setPaused, step: (n: number) => { for (let i = 0; i < n; i++) step(s, queue.splice(0)); },
  get log() { return cmdLog; }, restart,
};

resize();
setPaused(true);
showHelp();
requestAnimationFrame(frame);

// Keep the run across a page reload (artifact viewer): the whole state is plain data.
{
  const hot = (window as unknown as { claude?: { hot?: { snapshot(f: () => unknown): void; ready?(f: (d: unknown) => void): void } } }).claude?.hot;
  if (hot) {
    hot.snapshot(() => ({ seed, s }));
    hot.ready?.((d) => {
      const saved = d as { seed?: number; s?: GameState } | null;
      if (!saved?.s) return;
      seed = saved.seed ?? seed; s = saved.s;
      lastEventId = s.events.reduce((m, e) => Math.max(m, e.id), 0);
      overShown = !!s.over; queue.length = 0;
      hideModal(); setPaused(true);
    });
  }
}
void moduleCenter; void generator; void CREW;
