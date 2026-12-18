import { CONFIG } from './config';
import type { GameState, Module, ModuleKind, Room, Slot, Tile } from './types';

export const DECK_W = 15;
export const BASE_H = 11;

export function idx(s: GameState, x: number, y: number): number { return y * s.W + x; }
export function inDeck(s: GameState, x: number, y: number): boolean { return x >= 0 && y >= 0 && x < s.W && y < s.H; }
export function tileAt(s: GameState, x: number, y: number): Tile | null {
  return inDeck(s, x, y) ? s.tiles[idx(s, x, y)] : null;
}
export function isPerimeter(s: GameState, x: number, y: number): boolean {
  return x === 0 || y === 0 || x === s.W - 1 || y === s.H - 1;
}

export function wallMaxHp(s: GameState): number {
  return s.research.done.includes('hull') ? CONFIG.walls.reinforcedHp : CONFIG.walls.hp;
}

export function buildTiles(s: GameState, W: number, H: number, old?: Tile[], oldH?: number): Tile[] {
  const tiles: Tile[] = [];
  const maxHp = wallMaxHp(s);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const per = x === 0 || y === 0 || x === W - 1 || y === H - 1;
      if (old && oldH !== undefined && y < oldH - 1) {
        tiles.push({ ...old[y * W + x] });
        continue;
      }
      tiles.push(per ? { kind: 'wall', hp: maxHp, maxHp, room: -1 } : { kind: 'floor', hp: 0, maxHp: 0, room: -1 });
    }
  }
  return tiles;
}

export function addRoom(s: GameState, name: string, x: number, y: number, w: number, h: number): Room {
  const r: Room = { id: s.rooms.length, name, x, y, w, h, lit: true, override: null, flicker: 0 };
  s.rooms.push(r);
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
    const t = tileAt(s, xx, yy);
    if (t) t.room = r.id;
  }
  return r;
}

export function addModule(s: GameState, kind: ModuleKind, x: number, y: number, built = true, w = 1, h = 1): Module {
  const def = CONFIG.modules[kind];
  const m: Module = {
    id: s.nextId++, kind, x, y, w, h, hp: def.hp, maxHp: def.hp, built, progress: built ? 1 : 0,
    growth: 0, operatorId: null, cooldown: 0, aim: -Math.PI / 2, spin: 0, powered: false,
  };
  s.modules.push(m);
  return m;
}

export function addSlot(s: GameState, x: number, y: number, accepts: ModuleKind[], label: string, moduleId: number | null = null): Slot {
  const sl: Slot = { id: s.slots.length, x, y, accepts, moduleId, label };
  s.slots.push(sl);
  return sl;
}

export function moduleCenter(m: Module): { x: number; y: number } {
  return { x: m.x + m.w / 2, y: m.y + m.h / 2 };
}

export function modulesOf(s: GameState, kind: ModuleKind, builtOnly = true): Module[] {
  return s.modules.filter((m) => m.kind === kind && (!builtOnly || m.built));
}

export function generator(s: GameState): Module {
  return s.modules.find((m) => m.kind === 'generator')!;
}

export function deckTileCount(s: GameState): number { return s.W * s.H; }

export function weight(s: GameState): number {
  let w = deckTileCount(s) * CONFIG.machine.tileWeight;
  for (const m of s.modules) if (m.built) w += CONFIG.modules[m.kind].weight;
  return Math.round(w * 10) / 10;
}

export function engineDemand(s: GameState): number {
  if (s.drive === 'stop') return 0;
  const k = s.drive === 'cruise' ? CONFIG.machine.cruisePowerPerWeight : CONFIG.machine.flankPowerPerWeight;
  return Math.round(weight(s) * k * 10) / 10;
}

export function hvacDemand(s: GameState): number {
  return Math.round((CONFIG.power.hvacBase + deckTileCount(s) / CONFIG.power.hvacPerTiles) * 10) / 10;
}

export function roomAt(s: GameState, x: number, y: number): Room | null {
  const t = tileAt(s, Math.floor(x), Math.floor(y));
  if (!t || t.room < 0) return null;
  return s.rooms[t.room];
}

/** Add a 3-row section at the back of the machine. Existing coordinates do not move. */
export function expandDeck(s: GameState): void {
  const oldH = s.H;
  const rows = CONFIG.section.rows;
  const newH = oldH + rows;
  s.tiles = buildTiles(s, s.W, newH, s.tiles, oldH);
  s.H = newH;
  for (const r of s.rooms) for (let yy = r.y; yy < r.y + r.h; yy++) for (let xx = r.x; xx < r.x + r.w; xx++) {
    const t = tileAt(s, xx, yy);
    if (t) t.room = r.id;
  }
  s.sections += 1;
  const n = s.sections;
  addRoom(s, `Hold ${n}`, 4, oldH - 1, 7, rows);
  addSlot(s, 1, oldH, ['tower', 'searchlight'], `Port ${n}`);
  addSlot(s, s.W - 2, oldH, ['tower', 'searchlight'], `Starboard ${n}`);
  addSlot(s, 7, newH - 2, ['tower', 'searchlight'], `Stern ${n}`);
  addSlot(s, 5, oldH, ['farm', 'bunk'], `Hold ${n}a`);
  addSlot(s, 9, oldH, ['farm', 'bunk'], `Hold ${n}b`);
}

export function beds(s: GameState): { moduleId: number; seat: number; x: number; y: number }[] {
  const out: { moduleId: number; seat: number; x: number; y: number }[] = [];
  for (const m of modulesOf(s, 'bunk')) {
    out.push({ moduleId: m.id, seat: 0, x: m.x + 0.3, y: m.y + 0.5 });
    out.push({ moduleId: m.id, seat: 1, x: m.x + 0.7, y: m.y + 0.5 });
  }
  return out;
}

export function bedCount(s: GameState): number { return modulesOf(s, 'bunk').length * 2; }
