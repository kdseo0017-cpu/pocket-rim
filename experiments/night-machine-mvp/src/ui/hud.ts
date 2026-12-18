import { CONFIG, WORK_ORDER } from '../sim/config';
import { CREW, SKILL_TEXT, TRAIT_TEXT } from '../sim/crew';
import { bedCount, hvacDemand, weight } from '../sim/deck';
import { researchAvailable, salvageWreck } from '../sim/otters';
import type { Command, GameState, ModuleKind, Otter, Priority, WorkType } from '../sim/types';
import { fmtTime } from '../sim/util';

export type Tab = 'crew' | 'work' | 'build' | 'research' | 'log';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const PSYM: Record<Priority, string> = { 1: '★', 2: '○', 3: '▽', 0: '✕' };
const WORK_LABEL: Record<WorkType, string> = { treat: 'Aid', repair: 'Fix', cook: 'Cook', farm: 'Farm', build: 'Build', craft: 'Craft', salvage: 'Salv.', research: 'Lab' };

export function otterActivity(s: GameState, o: Otter): string {
  if (o.dead) return 'dead';
  if (o.downed) return o.bleed > 0 ? 'DOWN — bleeding out' : 'down — recovering';
  if (s.lever.operatorId === o.id) return 'running to the lever';
  if (o.towerId !== null) {
    const t = s.modules.find((m) => m.id === o.towerId);
    return t && t.operatorId === o.id ? 'manning a tower' : 'heading to a tower';
  }
  if (o.sleeping) return o.bedId === null ? 'sleeping on the floor' : 'sleeping';
  const j = o.job;
  if (!j) return 'idle';
  if (j.kind === 'eat') return 'eating';
  if (j.kind === 'sleep') return 'going to bed';
  if (j.kind === 'idle') return s.lever.down ? 'taking cover' : 'unwinding in the galley';
  if (j.work === 'farm' && j.key.startsWith('tend:')) return 'tending the greenhouse';
  const names: Record<WorkType, string> = { treat: 'giving first aid', repair: 'repairing', cook: 'cooking', farm: 'harvesting', build: 'building', craft: 'crafting parts', salvage: 'salvaging', research: 'researching' };
  return names[j.work!];
}

function bar(v: number, color: string): string {
  return `<div class="bar"><div style="width:${Math.max(0, Math.min(100, v)).toFixed(0)}%;background:${color}"></div></div>`;
}

export function crewHtml(s: GameState, selected: number | null): string {
  return s.otters.map((o) => {
    const cls = ['card', o.id === selected ? 'sel' : '', o.downed ? 'down' : '', o.dead ? 'dead' : ''].join(' ');
    const cd = o.skillCd > 0 ? ` (${Math.ceil(o.skillCd)} s)` : '';
    const sib = o.sibling !== null ? s.otters.find((x) => x.id === o.sibling) : null;
    return `<div class="${cls}" data-otter="${o.id}">
      <div class="top"><span class="name">${esc(o.name)}</span><span class="job">${esc(otterActivity(s, o))}${o.furyT > 0 ? ' · FURY' : ''}${o.bleed > 0 && !o.downed ? ' · bleeding' : ''}</span></div>
      <div class="trait">${esc(TRAIT_TEXT[o.trait])}<br>Aim ${o.shooting} · Hands ${o.crafting} · Medic ${o.medicine}${sib ? ` · sibling of ${esc(sib.name)}` : ''}</div>
      <div class="bars">
        <span>Health</span>${bar(o.hp, o.hp > 50 ? '#7bed9f' : '#ff6b6b')}
        <span>Food</span>${bar(o.hunger, '#e8a64b')}
        <span>Rest</span>${bar(o.rest, '#9f8cff')}
        <span>Mood</span>${bar(o.mood, '#4fd2e8')}
      </div>
      ${o.dead ? '' : `<button class="skill" data-skill="${o.id}" ${o.skillCd > 0 || o.downed ? 'disabled' : ''} title="${esc(SKILL_TEXT[o.skill])}">${esc(SKILL_TEXT[o.skill].split(':')[0])}${cd}</button>`}
      <div class="trait" style="margin-top:4px;font-style:italic">${esc(o.bio)}</div>
    </div>`;
  }).join('');
}

export function workHtml(s: GameState): string {
  const head = WORK_ORDER.map((w) => `<th title="${w}">${WORK_LABEL[w]}</th>`).join('');
  const rows = s.otters.filter((o) => !o.dead).map((o) => `<tr><td class="n">${esc(o.name)}</td>${WORK_ORDER.map((w) => {
    const p = o.priorities[w];
    return `<td><button class="p${p}" data-prio="${o.id}:${w}" title="${w}: click to change">${PSYM[p]}</button></td>`;
  }).join('')}</tr>`).join('');
  return `<div class="hint">Each otter takes the highest-priority job (★ high, ○ normal, ▽ low, ✕ never). Ties go left to right, then the nearest. During combat only Aid and Fix happen. Lever and towers are orders, not jobs.</div>
    <table class="prio"><tr><th></th>${head}</tr>${rows}</table>`;
}

export function buildHtml(s: GameState): string {
  const parts = Math.floor(s.res.parts);
  const opts = (kinds: ModuleKind[], slotId: number) => kinds.map((k) => {
    const cost = CONFIG.modules[k].cost ?? 0;
    return `<button data-build="${slotId}:${k}" ${parts < cost ? 'disabled' : ''}>${k} · ${cost}</button>`;
  }).join(' ');
  const empty = s.slots.filter((sl) => sl.moduleId === null);
  const pending = s.modules.filter((m) => !m.built);
  const plating = s.research.done.includes('plating');
  const sec = s.sectionPending ? `<div class="item"><span>Deck section under construction</span><span class="d">${(s.sectionProgress * 100).toFixed(0)}%</span></div>`
    : s.sections >= CONFIG.section.max ? '<div class="hint">The machine cannot take more sections.</div>'
    : `<div class="item"><div>Add a deck section<div class="d">+3 rows, 5 new slots. Weight +, HVAC +.${plating ? '' : ' Needs Deck Plating research.'}</div></div><button data-section="1" ${!plating || parts < CONFIG.section.cost ? 'disabled' : ''}>${CONFIG.section.cost} parts</button></div>`;
  return `<div class="hint">Parts come from the workbench (3 scrap → 1 part). Scrap only comes from wrecks, while the machine is stopped. Weight ${weight(s)} · beds ${bedCount(s)} for ${s.otters.filter((o) => !o.dead).length} crew · HVAC ${hvacDemand(s)} power.</div>
    ${pending.map((m) => `<div class="item"><span>Building ${m.kind}</span><span class="d">${(m.progress * 100).toFixed(0)}%</span></div>`).join('')}
    ${empty.map((sl) => `<div class="item"><div>${esc(sl.label)}<div class="d">empty slot</div></div><div>${opts(sl.accepts, sl.id)}</div></div>`).join('')}
    ${sec}`;
}

export function researchHtml(s: GameState): string {
  return `<div class="hint">One otter at the lab produces about 1 point per second (only while the lab has power and there is no fight). Some projects also need parts.</div>` +
    CONFIG.research.map((n) => {
      const done = s.research.done.includes(n.id);
      const avail = researchAvailable(s, n.id);
      const p = s.research.progress[n.id] ?? 0;
      const active = s.research.active === n.id;
      const cls = ['item', done ? 'done' : '', active ? 'active' : ''].join(' ');
      const status = done ? 'done' : active ? (p >= n.rp && s.res.parts < n.parts ? `waiting for ${n.parts} parts` : 'researching') : avail ? '' : `needs ${CONFIG.research.find((x) => x.id === n.requires)?.name}`;
      return `<div class="${cls}"><div style="flex:1">${esc(n.name)} <span class="d">${n.rp} pts${n.parts ? ` + ${n.parts} parts` : ''}</span><div class="d">${esc(n.desc)}</div>
        <div class="prog"><div style="width:${(Math.min(1, p / n.rp) * 100).toFixed(0)}%"></div></div></div>
        ${done ? '<span class="d">✓</span>' : avail && !active ? `<button data-research="${n.id}">Focus</button>` : `<span class="d">${status}</span>`}</div>`;
    }).join('');
}

export function logHtml(s: GameState): string {
  return s.log.slice(-120).reverse().map((l) => `<div class="logline tone-${l.tone}"><span class="t">${fmtTime(l.t)}</span>${esc(l.text)}</div>`).join('');
}

export function resHtml(s: GameState): string {
  const f = (k: string, v: number, tip: string) => `<div title="${tip}">${k}<b>${Math.floor(v)}</b></div>`;
  return f('Scrap', s.res.scrap, 'From wrecks. Turned into parts at the workbench.') + f('Parts', s.res.parts, 'Build towers, lights, farms, bunks, sections.') +
    f('Food', s.res.produce, 'Raw food from the greenhouse. Cooked into meals.') + f('Meals', s.res.meals, 'Otters eat these.') +
    f('Lab', s.research.active ? (s.research.progress[s.research.active] ?? 0) : 0, 'Points in the current research project.');
}

export function journeyInfo(s: GameState): { zone: string; next: string } {
  const w = s.wrecks.filter((x) => x.scrap > 0).map((x) => s.H / 2 - x.y).filter((d) => d > -CONFIG.wrecks.salvageRange).sort((a, b) => a - b)[0];
  const salv = salvageWreck(s);
  return {
    zone: CONFIG.journey.zoneNames[s.zone],
    next: salv ? 'SALVAGING the wreck alongside' : w !== undefined ? (Math.abs(w) < CONFIG.wrecks.salvageRange ? 'wreck alongside — STOP to salvage' : `wreck ahead in ${Math.round(w)}`) : 'no wreck in sight',
  };
}

export function wireTabs(onTab: (t: Tab) => void): void {
  document.querySelectorAll<HTMLButtonElement>('#tabs button').forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll('#tabs button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      onTab(b.dataset.tab as Tab);
    };
  });
}

export function nextPriority(p: Priority): Priority { return p === 1 ? 2 : p === 2 ? 3 : p === 3 ? 0 : 1; }

export function tabHtml(s: GameState, tab: Tab, selected: number | null): string {
  switch (tab) {
    case 'crew': return crewHtml(s, selected);
    case 'work': return workHtml(s);
    case 'build': return buildHtml(s);
    case 'research': return researchHtml(s);
    case 'log': return logHtml(s);
  }
}

export function survivorHtml(tpl: number): string {
  const t = CREW[tpl];
  return `<div class="box"><h1>A SURVIVOR</h1>
    <p>Someone is waving from the wreck. <b>${esc(t.name)}</b> — ${esc(TRAIT_TEXT[t.trait])}.</p>
    <p><i>${esc(t.bio)}</i></p>
    <p>Skill: ${esc(SKILL_TEXT[t.skill])}</p>
    <p class="hint">Another mouth to feed and a bed to find. Another pair of hands — and another gunner.</p>
    <div class="btns"><button id="sv-yes">Take them aboard</button><button id="sv-no">Leave them</button></div></div>`;
}

export const HELP_HTML = `<div class="box"><h1>NIGHT MACHINE</h1>
<p>The light has gone out of the world. Your otters live on a huge machine with a generator at its heart, crawling through the endless night toward <b>${CONFIG.journey.destination}</b>. Outside is never safe.</p>
<h3>Peace</h3>
<ul>
<li>Your otters work on their own, in priority order (<b>Work</b> tab): first aid, repairs, cooking, farming, building, crafting, salvage, research. You can watch them do it.</li>
<li><b>Scrap</b> only comes from wrecks. <b>STOP</b> the machine next to a wreck and the crane hauls it in. Standing still draws trouble faster.</li>
<li>Scrap → parts at the workbench. Parts build towers, searchlights, farms, bunks and new deck sections (<b>Build</b> tab, or click a <b>+</b> slot on deck).</li>
<li>The generator powers three things: the <b>engine</b>, the <b>home</b> (lights, HVAC, farm, kitchen, workbench, lab) and the <b>defenses</b>.</li>
</ul>
<h3>Alarm</h3>
<ul>
<li>Every raid is announced by the proximity alarm, and the game pauses. Read where they come from.</li>
<li><b>Pull the lever</b>: an otter runs to the panel. The rooms go dark one by one and all power flows to the towers and searchlights. Work stops while the lever is down.</li>
<li><b>Timing matters.</b> Towers need a few seconds to spin up. But with the lever down the heating is off too: the longer you wait in the dark, the colder and slower your crew gets. Pull it when they are close, not the moment the alarm sounds.</li>
<li><b>Battle stations</b> sends gunners to the towers. A tower only fires with an otter in it. Click an otter, then a tower, to choose yourself.</li>
<li>Raid from behind? <b>FLANK</b> and you may outrun it. Raid ahead? You are driving into it.</li>
<li>While enemies are close the clock stops: hunger, crops and research freeze. Bleeding, repairs and the machine do not.</li>
</ul>
<h3>Combat</h3>
<ul>
<li>Monsters are stopped by the hull and must break through it. Ghosts drift through walls but burn in the light. Towers only see far in light.</li>
<li>Dark rooms save power, but anything that gets aboard hides there: towers can't see far into the dark, and ghosts hunt unseen. Click a dark room to relight it.</li>
<li>Overdrive gives +40% power but heats the generator. At 100% it stalls and everything goes dark.</li>
<li>Downed otters bleed out. Someone has to reach them. Each otter has one skill (Crew tab).</li>
<li>When it is quiet again, raise the lever.</li>
</ul>
<p><kbd>Space</kbd> pause · <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> speed · <kbd>L</kbd> lever · <kbd>B</kbd> battle stations · <kbd>S</kbd>/<kbd>C</kbd>/<kbd>F</kbd> stop/cruise/flank · <kbd>O</kbd> overdrive · <kbd>H</kbd> this help · mouse wheel zoom</p>
<div class="btns"><button id="help-close">Roll out</button></div></div>`;

export type { Command };
