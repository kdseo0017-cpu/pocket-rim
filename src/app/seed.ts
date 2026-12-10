/** New-game seed helpers (app layer; the random source is injected). */
import { RAID_PRESET_CONFIG } from '../data/raidPresetConfig';
import type { SimConfig } from '../sim/world/types';
import type { AppEntry } from './types';

/** `seed` parameter of a location.search string when it is a plain decimal integer within the safe-integer
 *  range -> `n >>> 0`; otherwise (missing, empty, decimals, exponents, words, spaces, unsafe size) -> null. */
export function seedFromQuery(search: string): number | null {
  const raw = new URLSearchParams(search).get('seed');
  if (raw === null) return null;
  if (!/^-?\d+$/.test(raw)) return null;
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) return null;
  return n >>> 0;
}

/** floor(random() * 2 ** 32) for a source in [0, 1). */
export function randomSeed(random: () => number): number {
  return Math.floor(random() * 2 ** 32);
}

/** The query seed when present (random is not called), otherwise randomSeed(random). */
export function initialSeed(search: string, random: () => number): number {
  const queried = seedFromQuery(search);
  if (queried !== null) return queried;
  return randomSeed(random);
}

/** AI-36: the `setup` query parameter equals exactly `'1'` -> true; otherwise false. */
export function setupFromQuery(search: string): boolean {
  return new URLSearchParams(search).get('setup') === '1';
}

/** PR-W3-3A: the `preset` query parameter equals exactly `'raid'` -> true (playtest entry; players never set it). */
export function raidPresetFromQuery(search: string): boolean {
  return new URLSearchParams(search).get('preset') === 'raid';
}

/**
 * AI-36: resolve the start-screen entry (setup vs field) from the URL query. PR-W3-3A: `preset=raid` wins over every
 * other parameter and opens the raid preset (random is not called).
 */
export function appEntry(search: string, random: () => number): AppEntry {
  if (raidPresetFromQuery(search)) return { kind: 'raid', seed: RAID_PRESET_CONFIG.seed };
  const seed = seedFromQuery(search);
  if (seed === null) return { kind: 'setup', seed: randomSeed(random) };
  return setupFromQuery(search) ? { kind: 'setup', seed } : { kind: 'field', seed };
}

/**
 * PR-W3-2A (world.md §10 scenario regression): the `raids` query parameter equals exactly `'0'` -> true. A dev /
 * audit entry for raid-free deterministic scenarios (viewport-audit `?seed=1&raids=0`); players never set it.
 */
export function raidsOffFromQuery(search: string): boolean {
  return new URLSearchParams(search).get('raids') === '0';
}

/** The session SimConfig: `base` itself, or a copy with `storyteller.raids.enabled = false` (STY-02) for `raids=0`. */
export function sessionSimConfig(search: string, base: SimConfig): SimConfig {
  if (!raidsOffFromQuery(search)) return base;
  return { ...base, storyteller: { ...base.storyteller, raids: { enabled: false } } };
}
