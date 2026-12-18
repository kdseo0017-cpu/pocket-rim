import { CONFIG, WORK_ORDER } from './config';
import { CREW, STARTING_CREW } from './crew';
import { addModule, addRoom, addSlot, BASE_H, buildTiles, DECK_W } from './deck';
import { rand } from './rng';
import type { GameState, Otter, Priority, WorkType } from './types';

export function defaultPriorities(t: { trait: string; shooting: number; crafting: number; medicine: number }): Record<WorkType, Priority> {
  const p = {} as Record<WorkType, Priority>;
  for (const w of WORK_ORDER) p[w] = 2;
  p.research = 3;
  p.treat = 1;
  if (t.medicine >= 3) p.treat = 1;
  if (t.crafting >= 3) { p.craft = 1; p.repair = 1; p.build = 1; }
  if (t.trait === 'tinker') { p.craft = 1; p.repair = 1; }
  return p;
}

export function makeOtter(s: GameState, templateIdx: number, x: number, y: number): Otter {
  const t = CREW[templateIdx];
  return {
    id: s.nextId++, name: t.name, trait: t.trait, skill: t.skill, bio: t.bio,
    x, y, hp: CONFIG.otter.hp, bleed: 0, downed: false, dead: false, downedTime: 0,
    hunger: 55 + rand(s) * 40, rest: 45 + rand(s) * 50, mood: 60, sleeping: false, bedId: null,
    shooting: t.shooting, crafting: t.crafting, medicine: t.medicine,
    priorities: defaultPriorities(t),
    job: null, towerId: null, skillCd: 0, memories: [], sibling: null, furyT: 0,
  };
}

export function createState(seed: number): GameState {
  const s: GameState = {
    seed, rng: seed | 0, tick: 0, time: 0, dayTime: 0,
    W: DECK_W, H: BASE_H, tiles: [],
    rooms: [], slots: [], modules: [], otters: [], enemies: [], wrecks: [],
    flares: [], tracers: [], floats: [],
    res: { ...CONFIG.start },
    gen: { tier: 0, heat: 0, overdrive: false, stalled: false, repair: 0 },
    power: { supply: 0, engineDemand: 0, engineGot: 0, domesticDemand: 0, domesticGot: 0, defenseDemand: 0, defenseGot: 0, hvacOn: true, powered: {} },
    drive: 'cruise', speed: CONFIG.machine.cruiseSpeed, distance: 0, zone: 0,
    lever: { down: false, pending: null, operatorId: null, work: 0, cascadeT: 0, cascadeDir: null, spin: 0 },
    hvacCombat: false, chillT: 0, rallyT: 0,
    combat: false, combatClearT: 0,
    story: { phase: 'calm', t: 0, dur: 0, tension: 0, raidCount: 0, activeRaid: null, lastLoss: 0 },
    research: { active: 'radar', progress: {}, done: [] },
    sections: 0, sectionPending: false, sectionProgress: 0,
    nextWreckAt: CONFIG.wrecks.firstAt,
    survivorPool: [],
    events: [], log: [],
    stats: { firstAlarmT: null, raids: [], leverPulls: 0, overdriveSeconds: 0, stopsSeconds: 0, scrapGained: 0, partsMade: 0, researchDone: [], built: [], survivorsJoined: 0, deaths: 0, peakEnemies: 0 },
    over: null, overReason: '', nextId: 1, allDownedT: 0,
  };
  // warm up the RNG so nearby seeds diverge
  s.rng = (Math.imul(seed ^ 0x9e3779b9, 2654435761) >>> 0) | 0;

  s.tiles = buildTiles(s, s.W, s.H);

  // Rooms (inner area is x 1..13, y 1..9)
  addRoom(s, 'Engine Room', 6, 5, 3, 2);
  addRoom(s, 'Greenhouse', 2, 2, 4, 3);
  addRoom(s, 'Bunks', 9, 2, 4, 3);
  addRoom(s, 'Workshop', 2, 6, 4, 3);
  addRoom(s, 'Galley', 9, 6, 4, 3);

  addModule(s, 'generator', 6, 5, true, 2, 2);
  addModule(s, 'panel', 8, 5);
  addModule(s, 'hvac', 8, 6);
  const farm = addModule(s, 'farm', 2, 3);
  farm.growth = 0.55;
  addSlot(s, 2, 3, ['farm'], 'Greenhouse A', farm.id);
  addSlot(s, 4, 3, ['farm'], 'Greenhouse B');
  const b1 = addModule(s, 'bunk', 9, 2);
  const b2 = addModule(s, 'bunk', 11, 2);
  addSlot(s, 9, 2, ['bunk'], 'Bunk A', b1.id);
  addSlot(s, 11, 2, ['bunk'], 'Bunk B', b2.id);
  addSlot(s, 9, 4, ['bunk'], 'Bunk C');
  addSlot(s, 11, 4, ['bunk'], 'Bunk D');
  addModule(s, 'workbench', 2, 7);
  addModule(s, 'research', 4, 7);
  addModule(s, 'storage', 5, 8);
  addModule(s, 'stove', 10, 7);
  addModule(s, 'table', 12, 7);
  addModule(s, 'crane', 1, 7);

  const t1 = addModule(s, 'tower', 1, 1);
  const t2 = addModule(s, 'tower', 13, 1);
  const sl = addModule(s, 'searchlight', 7, 1);
  addSlot(s, 1, 1, ['tower', 'searchlight'], 'Bow port', t1.id);
  addSlot(s, 7, 1, ['tower', 'searchlight'], 'Bow', sl.id);
  addSlot(s, 13, 1, ['tower', 'searchlight'], 'Bow starboard', t2.id);
  addSlot(s, 1, 4, ['tower', 'searchlight'], 'Port');
  addSlot(s, 13, 4, ['tower', 'searchlight'], 'Starboard');
  addSlot(s, 1, 9, ['tower', 'searchlight'], 'Stern port');
  addSlot(s, 7, 9, ['tower', 'searchlight'], 'Stern');
  addSlot(s, 13, 9, ['tower', 'searchlight'], 'Stern starboard');

  const starts = [[3.5, 7.5], [11.5, 3.5], [3.5, 3.5], [10.5, 7.5]];
  STARTING_CREW.forEach((ti, i) => {
    s.otters.push(makeOtter(s, ti, starts[i][0], starts[i][1]));
  });
  // Pip and Moss are siblings
  s.otters[0].sibling = s.otters[1].id;
  s.otters[1].sibling = s.otters[0].id;

  s.survivorPool = CREW.map((_, i) => i).filter((i) => !STARTING_CREW.includes(i));
  // shuffle survivor order deterministically
  for (let i = s.survivorPool.length - 1; i > 0; i--) {
    s.rng = (s.rng + 0x6d2b79f5) | 0;
    const j = ((s.rng >>> 0) % (i + 1));
    [s.survivorPool[i], s.survivorPool[j]] = [s.survivorPool[j], s.survivorPool[i]];
  }

  s.story.phase = 'calm';
  s.story.t = 0;
  s.story.dur = CONFIG.story.firstCalm[0] + ((s.rng >>> 0) % 1000) / 1000 * (CONFIG.story.firstCalm[1] - CONFIG.story.firstCalm[0]);

  s.log.push({ t: 0, text: 'The machine rolls out into the dark. Destination: ' + CONFIG.journey.destination + '.', tone: 'info' });
  return s;
}
