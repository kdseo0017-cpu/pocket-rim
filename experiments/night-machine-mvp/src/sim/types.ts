export type WorkType = 'treat' | 'repair' | 'cook' | 'farm' | 'build' | 'craft' | 'salvage' | 'research';
export type ModuleKind =
  | 'generator' | 'panel' | 'hvac' | 'farm' | 'workbench' | 'research' | 'stove'
  | 'bunk' | 'crane' | 'tower' | 'searchlight' | 'storage' | 'table';
export type DriveMode = 'stop' | 'cruise' | 'flank';
export type EnemyKind = 'skitter' | 'gnawer' | 'brute' | 'shade' | 'wraith';
export type TileKind = 'floor' | 'wall' | 'breach';
export type Priority = 0 | 1 | 2 | 3; // 0 = off, 1 = high (★), 2 = normal (○), 3 = low (▽)
export type Trait = 'brave' | 'medic' | 'tinker' | 'nighteyed' | 'glutton' | 'sleepy' | 'cheerful' | 'steady';
export type SkillKind = 'rally' | 'triage' | 'patch' | 'flare' | 'vent';
export type Dir = 'front' | 'left' | 'right' | 'back';

export interface Tile { kind: TileKind; hp: number; maxHp: number; room: number }

export interface Room {
  id: number; name: string; x: number; y: number; w: number; h: number;
  lit: boolean;              // desired/actual light state (before power)
  override: boolean | null;  // player choice while the lever is down
  flicker: number;           // seconds of flicker left (render only)
}

export interface Slot { id: number; x: number; y: number; accepts: ModuleKind[]; moduleId: number | null; label: string }

export interface Module {
  id: number; kind: ModuleKind; x: number; y: number; w: number; h: number;
  hp: number; maxHp: number; built: boolean; progress: number; // construction 0..1
  growth: number;            // farm 0..1
  operatorId: number | null; // tower
  cooldown: number; aim: number; spin: number; // tower / searchlight
  powered: boolean;
}

export interface Job {
  kind: 'work' | 'eat' | 'sleep' | 'lever' | 'idle';
  work?: WorkType;
  key: string;
  x: number; y: number;
  progress: number; // 0..1
  duration: number; // seconds of work at speed 1 (0 = continuous)
  targetId?: number;
}

export interface Memory { kind: string; mood: number; until: number }

export interface Otter {
  id: number; name: string; trait: Trait; skill: SkillKind; bio: string;
  x: number; y: number;
  hp: number; bleed: number; downed: boolean; dead: boolean; downedTime: number;
  hunger: number; rest: number; mood: number; sleeping: boolean; bedId: number | null;
  shooting: number; crafting: number; medicine: number;
  priorities: Record<WorkType, Priority>;
  job: Job | null;
  towerId: number | null;
  skillCd: number;
  memories: Memory[];
  sibling: number | null;
  furyT: number;
}

export interface Enemy {
  id: number; kind: EnemyKind; x: number; y: number;
  hp: number; maxHp: number;
  state: 'approach' | 'cling' | 'deck';
  wallX: number; wallY: number; // wall tile being attacked while clinging
  atkCd: number; ghost: boolean; lit: boolean; raidId: number; hitT: number;
}

export interface Wreck { id: number; x: number; y: number; scrap: number; maxScrap: number; survivor: boolean; relic: boolean; touched: boolean }
export interface Flare { x: number; y: number; t: number }
export interface Tracer { x1: number; y1: number; x2: number; y2: number; t: number; hit: boolean }
export interface FloatText { x: number; y: number; text: string; t: number; color: string }

export interface Resources { scrap: number; parts: number; produce: number; meals: number; rp: number }

export interface PowerInfo {
  supply: number;
  engineDemand: number; engineGot: number;
  domesticDemand: number; domesticGot: number;
  defenseDemand: number; defenseGot: number;
  hvacOn: boolean;
  powered: Record<string, boolean>;
}

export interface RaidRecord {
  id: number; t: number; dir: Dir; budget: number; surge: boolean; units: Partial<Record<EnemyKind, number>>;
  warn: number; contactT: number | null; endT: number | null; outcome: 'fought' | 'escaped' | 'ongoing';
  hpLost: number; wallLost: number; genLost: number; downed: number; deaths: number; kills: number;
  driveChanges: number; leverAtContact: boolean; distanceAtStart: number; darkHint?: boolean;
}

export type GameEvent =
  | { id: number; kind: 'alarm'; raidId: number; dir: Dir; eta: number; units: Partial<Record<EnemyKind, number>>; surge: boolean }
  | { id: number; kind: 'survivor'; otterTemplate: number; answered: boolean }
  | { id: number; kind: 'notice'; text: string };

export interface LogLine { t: number; text: string; tone: 'info' | 'good' | 'bad' | 'alarm' }

export interface Stats {
  firstAlarmT: number | null;
  raids: RaidRecord[];
  leverPulls: number;
  overdriveSeconds: number;
  stopsSeconds: number;
  scrapGained: number;
  partsMade: number;
  researchDone: string[];
  built: string[];
  survivorsJoined: number;
  deaths: number;
  peakEnemies: number;
}

export interface GameState {
  seed: number; rng: number; tick: number; time: number; dayTime: number;
  W: number; H: number; tiles: Tile[];
  rooms: Room[]; slots: Slot[]; modules: Module[];
  otters: Otter[]; enemies: Enemy[]; wrecks: Wreck[];
  flares: Flare[]; tracers: Tracer[]; floats: FloatText[];
  res: Resources;
  gen: { tier: number; heat: number; overdrive: boolean; stalled: boolean; repair: number };
  power: PowerInfo;
  drive: DriveMode; speed: number; distance: number; zone: number;
  lever: { down: boolean; pending: boolean | null; operatorId: number | null; work: number; cascadeT: number; cascadeDir: 'off' | 'on' | null; spin: number };
  hvacCombat: boolean; // player's HVAC choice while the lever is down
  chillT: number; rallyT: number;
  combat: boolean; combatClearT: number;
  story: { phase: 'calm' | 'build' | 'alarm' | 'combat' | 'aftermath'; t: number; dur: number; tension: number; raidCount: number; activeRaid: number | null; lastLoss: number };
  research: { active: string | null; progress: Record<string, number>; done: string[] };
  sections: number; sectionPending: boolean; sectionProgress: number;
  nextWreckAt: number;
  survivorPool: number[];
  events: GameEvent[];
  log: LogLine[];
  stats: Stats;
  over: null | 'win' | 'lose';
  overReason: string;
  nextId: number;
  allDownedT: number;
}

export type Command =
  | { t: 'drive'; mode: DriveMode }
  | { t: 'overdrive'; on: boolean }
  | { t: 'lever'; down: boolean }
  | { t: 'assignTower'; otterId: number; towerId: number | null }
  | { t: 'battleStations' }
  | { t: 'standDown' }
  | { t: 'priority'; otterId: number; work: WorkType; level: Priority }
  | { t: 'roomLight'; roomId: number; on: boolean }
  | { t: 'hvac'; on: boolean }
  | { t: 'skill'; otterId: number; x?: number; y?: number }
  | { t: 'build'; slotId: number; kind: ModuleKind }
  | { t: 'addSection' }
  | { t: 'research'; id: string }
  | { t: 'event'; eventId: number; accept: boolean };
