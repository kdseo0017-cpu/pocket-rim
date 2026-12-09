// ---------------------------------------------------------------------------
// W2-6 app entry (docs/spec/ai.md AI-36). Implemented in ./seed.ts (phase 2). App layer: the random source is
// injected (ARCH-05 keeps Math.random out of src/sim; the app passes Math.random).
// ---------------------------------------------------------------------------

/**
 * AI-36 what the app opens first.
 * - `setup`: the [해치 개방] start screen with a draft for `seed` (createStartDraft).
 * - `field`: straight into the field HUD with createWorld(seed) (legacy `?seed=<int>` audit / dev entry).
 */
export type AppEntry =
  | { readonly kind: 'setup'; readonly seed: number }
  | { readonly kind: 'field'; readonly seed: number }
  /** PR-W3-3A `?preset=raid`: the WLD-140 raid-imminent complete base (seed = the preset's own seed). */
  | { readonly kind: 'raid'; readonly seed: number };

export interface AppEntryApi {
  /** AI-36 the `setup` parameter of a location.search string is exactly `'1'` (`0`, empty, `true`, missing -> false). */
  setupFromQuery(search: string): boolean;

  /**
   * AI-36 entry from location.search. seed = seedFromQuery(search) (PR-D D-6 rules):
   *   seed !== null && !setupFromQuery(search) -> { kind: 'field', seed }
   *   seed !== null &&  setupFromQuery(search) -> { kind: 'setup', seed }
   *   seed === null (missing or invalid)       -> { kind: 'setup', seed: randomSeed(random) }
   * `random` is called exactly once, and only when the query has no valid seed.
   */
  appEntry(search: string, random: () => number): AppEntry;
}
