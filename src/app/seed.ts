/** New-game seed helpers (app layer; the random source is injected). */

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
