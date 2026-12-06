/**
 * W2-6 start-screen colonist reroll ([해치 개방]) — docs/spec/ai.md AI-35.
 * Pure model of the start draft before the world exists: createStartDraft, rerollStartDraft, toggleStartLock and
 * confirmStartDraft. App session state only — never saved. Random draws come solely from the mapGen stream (ARCH-05).
 */
import { generateColonistProfile } from '../ai';
import type { AiConfig, GeneratedColonist } from '../ai/types';
import { generateMap } from '../map';
import { createRngStreams } from '../rng';
import { assembleStartWorld, drawStartingColonists } from './create';
import type { SimConfig, StartDraft, WorldState } from './types';

/** AI-35 ① initial draft: generateMap, then colonistCount colonists in slot order on the same mapGen stream. */
export function createStartDraft(seed: number, config: SimConfig): StartDraft {
  const streams = createRngStreams(seed);
  const generated = generateMap(streams.mapGen, config.map);
  const drawn = drawStartingColonists(generated.rng, config.world.colonistCount, config.ai);
  return { seed: seed >>> 0, colonists: drawn.colonists, lockedIndex: null, mapGen: drawn.rng };
}

/** AI-35 ② one unlimited reroll: redraw every unlocked slot in ascending order, continuing from draft.mapGen. */
export function rerollStartDraft(draft: StartDraft, ai: AiConfig): StartDraft {
  if (draft.colonists.every((_, i) => i === draft.lockedIndex)) return draft;
  const next: GeneratedColonist[] = [...draft.colonists];
  let state = draft.mapGen;
  for (let i = 0; i < draft.colonists.length; i++) {
    if (i === draft.lockedIndex) continue;
    const draw = generateColonistProfile(state, ai);
    next[i] = draw.value;
    state = draw.rng;
  }
  return { ...draft, colonists: next, mapGen: state };
}

/** AI-35 ③ lock tap: at most one locked slot; an invalid index returns the input itself. */
export function toggleStartLock(draft: StartDraft, index: number): StartDraft {
  if (!Number.isInteger(index) || index < 0 || index >= draft.colonists.length) return draft;
  if (index === draft.lockedIndex) return { ...draft, lockedIndex: null };
  return { ...draft, lockedIndex: index };
}

/** AI-35 ④ [해치 개방]: build the same world createWorld would, with the draft colonists and rng.mapGen. */
export function confirmStartDraft(draft: StartDraft, config: SimConfig): WorldState {
  const streams = createRngStreams(draft.seed);
  const generated = generateMap(streams.mapGen, config.map);
  return assembleStartWorld(draft.seed, config, streams, generated.map, draft.colonists, draft.mapGen);
}
