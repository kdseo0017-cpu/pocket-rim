import type { AiConfig, GeneratedColonist } from '../../ai/types';
import type { RngState } from '../../rng/types';
import type { SimConfig } from './config';
import type { WorldState } from './state';

// ---------------------------------------------------------------------------
// W2-6 start-screen colonist reroll ([해치 개방]). SSOT: docs/spec/ai.md AI-35 (pure model), AI-36 (app entry).
// Implemented in ./start.ts (phase 2), re-exported from ./index.ts.
// ---------------------------------------------------------------------------

/**
 * AI-35 start-screen draft: the starting colonists before the world exists.
 * App session state only — never saved (Save v9 unchanged), no SimCommand, stepWorld untouched.
 */
export interface StartDraft {
  /** `seed >>> 0` (WLD-20). The map is regenerated from it at confirm, so it never changes with rerolls. */
  readonly seed: number;
  /** `config.world.colonistCount` colonists in slot order (slot i becomes `c{i+1}` at confirm). */
  readonly colonists: readonly GeneratedColonist[];
  /** AI-35 team lock: at most one slot index in `[0, colonists.length)`; null = no lock. */
  readonly lockedIndex: number | null;
  /** mapGen stream state after generateMap and every colonist drawn so far (initial draws + every reroll). */
  readonly mapGen: RngState;
}

export interface StartDraftApi {
  /**
   * AI-35 ① initial draft. streams = createRngStreams(seed); generated = generateMap(streams.mapGen, config.map);
   * then, continuing generated.rng, `config.world.colonistCount` times in slot order (0, 1, 2 …):
   * generateColonistProfile(stream, config.ai) (the WLD-20 draw order). Returns
   * `{ seed: seed >>> 0, colonists, lockedIndex: null, mapGen: <stream after the last draw> }` — the same colonists
   * (profile / skills / talents) createWorld gives c1, c2, c3 and the same state as createWorld's `world.rng.mapGen`.
   */
  createStartDraft(seed: number, config: SimConfig): StartDraft;

  /**
   * AI-35 ② one reroll ([다시 뽑기], unlimited). Continuing from `draft.mapGen`, every slot except `lockedIndex`, in
   * ascending index order, becomes generateColonistProfile(stream, ai).value (one call per slot). The locked slot keeps
   * the same object; seed and lockedIndex are unchanged; mapGen = the stream after the last draw. When no slot is
   * redrawn (one colonist, locked) the input object itself is returned (no draw). Input never mutated.
   */
  rerollStartDraft(draft: StartDraft, ai: AiConfig): StartDraft;

  /**
   * AI-35 ③ lock tap. `index === lockedIndex` -> lockedIndex null (unlock); another valid slot -> lockedIndex = index
   * (the lock moves: never two locked slots). An invalid index (not an integer in `[0, colonists.length)`) returns the
   * input object itself. No random draw; seed / colonists / mapGen unchanged. Input never mutated.
   */
  toggleStartLock(draft: StartDraft, index: number): StartDraft;

  /**
   * AI-35 ④ / AI-36 [해치 개방]. The world createWorld(draft.seed, config) builds (WLD-20/21: generateMap from the
   * seed, rooms / nav / power / climate, storage, tables, tick 0 = day 1 06:00, not paused, speed = speedOptions[0]),
   * except that ① the starting colonists are `draft.colonists` (slot i -> `c{i+1}` with its skills / talents /
   * profile; position, health, priorities, needs, mood, XP 0 … as in WLD-20/21) and ② `world.rng.mapGen =
   * draft.mapGen` (every other stream = createRngStreams(seed)). So the map never depends on the rerolls, and a draft
   * with 0 rerolls gives exactly `createWorld(seed, config)` (toEqual). Input never mutated.
   */
  confirmStartDraft(draft: StartDraft, config: SimConfig): WorldState;
}
