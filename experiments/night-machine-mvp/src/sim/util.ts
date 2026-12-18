import type { GameState, LogLine } from './types';

export function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx, dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

export function clamp(v: number, lo: number, hi: number): number { return v < lo ? lo : v > hi ? hi : v; }

/** Distance from a point to the deck's outer rectangle (0 when inside). */
export function distToDeck(s: GameState, x: number, y: number): number {
  const dx = Math.max(0 - x, 0, x - s.W);
  const dy = Math.max(0 - y, 0, y - s.H);
  return Math.sqrt(dx * dx + dy * dy);
}

export function insideDeck(s: GameState, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x <= s.W && y <= s.H;
}

export function log(s: GameState, text: string, tone: LogLine['tone'] = 'info'): void {
  s.log.push({ t: s.time, text, tone });
  if (s.log.length > 200) s.log.splice(0, s.log.length - 200);
}

export function float(s: GameState, x: number, y: number, text: string, color: string): void {
  s.floats.push({ x, y, text, t: 1.2, color });
}

/** Move (x,y) toward (tx,ty) by at most step. Returns the new position and whether it arrived. */
export function stepToward(x: number, y: number, tx: number, ty: number, step: number): { x: number; y: number; arrived: boolean } {
  const d = dist(x, y, tx, ty);
  if (d <= step || d < 1e-6) return { x: tx, y: ty, arrived: true };
  return { x: x + ((tx - x) / d) * step, y: y + ((ty - y) / d) * step, arrived: false };
}

export function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}
