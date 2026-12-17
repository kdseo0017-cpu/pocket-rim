/**
 * W2-6 start-screen colonist reroll [해치 개방] — docs/spec/ai.md AI-35 (pure model).
 * Phase 1: src/sim/world/start.ts is a placeholder, so every test below is RED until phase 2.
 * Oracles are built from the implemented pieces (createRngStreams · generateMap · generateColonistProfile ·
 * createWorld); numbers come from config (colonistCount, startHour, speedOptions, geniusFlawTraitId).
 */
import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../../data/worldConfig';
import { generateColonistProfile } from '../ai';
import type { GeneratedColonist } from '../ai/types';
import { SKILL_IDS, SKILL_TALENTS } from '../ai/types';
import { generateMap } from '../map';
import { createRngStreams } from '../rng';
import type { RngState } from '../rng/types';
import { createWorld, deserializeSave, getGameTime, serializeWorld } from './index';
import * as startModule from './start';
import { CURRENT_SCHEMA_VERSION } from './types';
import type { SimConfig, StartDraft, StartDraftApi, WorldState } from './types';

/** W2-6 phase-1 contract: src/sim/world/start.ts is a placeholder until phase 2. */
const api = startModule as unknown as StartDraftApi;
const cfg = SIM_CONFIG;
const N = cfg.world.colonistCount;
const SEED = 20261206;

/** Oracle: generateColonistProfile for `slots`, in the given order, continuing `rng`; other slots keep `base`. */
function drawSlots(
  rng: RngState,
  slots: readonly number[],
  base: readonly GeneratedColonist[],
): { readonly colonists: readonly GeneratedColonist[]; readonly rng: RngState } {
  const colonists = [...base];
  let state = rng;
  for (const slot of slots) {
    const draw = generateColonistProfile(state, cfg.ai);
    colonists[slot] = draw.value;
    state = draw.rng;
  }
  return { colonists, rng: state };
}

const allSlots = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const unlockedSlots = (n: number, locked: number | null): number[] => allSlots(n).filter((i) => i !== locked);

/** Oracle of toggleStartLock's lockedIndex. */
function expectedLock(prev: number | null, index: number, n: number): number | null {
  if (!Number.isInteger(index) || index < 0 || index >= n) return prev;
  return prev === index ? null : index;
}

/** Brings the draft's lock to `target` with toggle taps only (unlock = tap the locked slot, move = tap the target). */
function lockTo(draft: StartDraft, target: number | null): StartDraft {
  if (draft.lockedIndex === target) return draft;
  if (target === null) return api.toggleStartLock(draft, draft.lockedIndex as number);
  return api.toggleStartLock(draft, target);
}

/** createWorld(seed) with the starting colonists / mapGen of a draft swapped in (AI-35 ④ oracle). */
function expectedConfirm(draft: StartDraft, config: SimConfig): WorldState {
  const base = createWorld(draft.seed, config);
  const ids = base.colonistIds;
  const pick = <T>(f: (c: GeneratedColonist) => T): Record<string, T> =>
    Object.fromEntries(ids.map((id, i) => [id, f(draft.colonists[i] as GeneratedColonist)]));
  return {
    ...base,
    skillsById: pick((c) => c.skills),
    skillTalentsById: pick((c) => c.talents),
    profileById: pick((c) => c.profile),
    rng: { ...base.rng, mapGen: draft.mapGen },
  };
}

const snapshot = (value: unknown): string => JSON.stringify(value);

describe('AI-35 createStartDraft', () => {
  it('AI-35 createStartDraft: seed >>> 0, no lock, colonistCount colonists, pure and deterministic', () => {
    for (const seed of [1, 42, SEED, -5, 2 ** 32 + 9]) {
      const draft = api.createStartDraft(seed, cfg);
      expect(draft.seed, String(seed)).toBe(seed >>> 0);
      expect(draft.lockedIndex).toBeNull();
      expect(draft.colonists).toHaveLength(N);
      expect(api.createStartDraft(seed, cfg)).toEqual(draft);
      expect(api.createStartDraft(seed >>> 0, cfg)).toEqual(draft);
    }
  });

  it('AI-35 createStartDraft = generateMap, then generateColonistProfile per slot on the same mapGen stream (= createWorld c1, c2, c3 and rng.mapGen)', () => {
    for (const seed of [1, SEED]) {
      const draft = api.createStartDraft(seed, cfg);
      const generated = generateMap(createRngStreams(seed).mapGen, cfg.map);
      const oracle = drawSlots(generated.rng, allSlots(N), []);
      expect(draft.colonists).toEqual(oracle.colonists);
      expect(draft.mapGen).toEqual(oracle.rng);

      const world = createWorld(seed, cfg);
      expect(world.colonistIds).toHaveLength(N);
      world.colonistIds.forEach((id, i) => {
        const colonist = draft.colonists[i] as GeneratedColonist;
        expect(world.profileById[id], id).toEqual(colonist.profile);
        expect(world.skillsById[id], id).toEqual(colonist.skills);
        expect(world.skillTalentsById[id], id).toEqual(colonist.talents);
      });
      expect(draft.mapGen).toEqual(world.rng.mapGen);
    }
  });
});

describe('AI-35 rerollStartDraft', () => {
  const D0 = (): StartDraft => api.createStartDraft(SEED, cfg);

  it('AI-35 reroll without a lock redraws every slot in index order from draft.mapGen', () => {
    const draft = D0();
    const rerolled = api.rerollStartDraft(draft, cfg.ai);
    const oracle = drawSlots(draft.mapGen, allSlots(N), draft.colonists);
    expect(rerolled).not.toBe(draft);
    expect(rerolled.colonists).toEqual(oracle.colonists);
    expect(rerolled.mapGen).toEqual(oracle.rng);
    expect(rerolled.seed).toBe(draft.seed);
    expect(rerolled.lockedIndex).toBeNull();
    expect(rerolled.colonists).not.toEqual(draft.colonists);
  });

  it('AI-35 reroll keeps the locked slot (same object) and redraws only the others in ascending order', () => {
    for (let locked = 0; locked < N; locked++) {
      const draft = api.toggleStartLock(D0(), locked);
      expect(draft.lockedIndex).toBe(locked);
      const rerolled = api.rerollStartDraft(draft, cfg.ai);
      const oracle = drawSlots(draft.mapGen, unlockedSlots(N, locked), draft.colonists);
      expect(rerolled.colonists[locked], `slot ${locked}`).toBe(draft.colonists[locked]);
      expect(rerolled.colonists).toEqual(oracle.colonists);
      expect(rerolled.mapGen).toEqual(oracle.rng);
      expect(rerolled.lockedIndex).toBe(locked);
      expect(rerolled.seed).toBe(draft.seed);
    }
  });

  it('AI-35 unlimited rerolls: 60 rerolls with lock changes follow the stream oracle and replay identically', () => {
    const LOCK_PLAN: readonly (number | null)[] = [null, 0, 1, 2 % N, 1 % N, null];
    const run = (): { readonly draft: StartDraft; readonly seen: Set<string> } => {
      let draft = D0();
      const seen = new Set<string>(draft.colonists.map((c) => snapshot(c)));
      for (let k = 0; k < 60; k++) {
        draft = lockTo(draft, LOCK_PLAN[k % LOCK_PLAN.length] ?? null);
        const oracle = drawSlots(draft.mapGen, unlockedSlots(N, draft.lockedIndex), draft.colonists);
        const next = api.rerollStartDraft(draft, cfg.ai);
        expect(next.colonists, `reroll ${k}`).toEqual(oracle.colonists);
        expect(next.mapGen, `reroll ${k}`).toEqual(oracle.rng);
        expect(next.lockedIndex).toBe(draft.lockedIndex);
        for (const c of next.colonists) seen.add(snapshot(c));
        draft = next;
      }
      return { draft, seen };
    };
    const first = run();
    expect(run().draft).toEqual(first.draft);
    // 60 rerolls x at least N - 1 fresh colonists each: no counter, no cooldown, always new draws.
    expect(first.seen.size).toBeGreaterThan(60 * (N - 1));
  });

  it('AI-35 reroll and lock taps never mutate their input', () => {
    const draft = api.toggleStartLock(D0(), 1 % N);
    const before = snapshot(draft);
    api.rerollStartDraft(draft, cfg.ai);
    api.toggleStartLock(draft, 0);
    api.toggleStartLock(draft, 1 % N);
    api.confirmStartDraft(draft, cfg);
    expect(snapshot(draft)).toBe(before);
  });

  it('AI-35 edge: nothing to redraw (one colonist, locked) returns the input itself', () => {
    const one: SimConfig = { ...cfg, world: { ...cfg.world, colonistCount: 1 } };
    const draft = api.createStartDraft(SEED, one);
    expect(draft.colonists).toHaveLength(1);
    const locked = api.toggleStartLock(draft, 0);
    expect(api.rerollStartDraft(locked, one.ai)).toBe(locked);
    const unlocked = api.rerollStartDraft(draft, one.ai);
    expect(unlocked.colonists).toEqual(drawSlots(draft.mapGen, [0], draft.colonists).colonists);
  });
});

describe('AI-35 toggleStartLock', () => {
  it('AI-35 toggle: lock, unlock the same slot, move the lock to another slot (at most one lock)', () => {
    const draft = api.createStartDraft(SEED, cfg);
    const locked1 = api.toggleStartLock(draft, 1);
    expect(locked1.lockedIndex).toBe(1);
    expect(api.toggleStartLock(locked1, 1).lockedIndex).toBeNull();
    const moved = api.toggleStartLock(locked1, 2);
    expect(moved.lockedIndex).toBe(2);
    expect(api.toggleStartLock(moved, 0).lockedIndex).toBe(0);
    for (const next of [locked1, moved]) {
      expect(next.colonists).toEqual(draft.colonists);
      expect(next.mapGen).toEqual(draft.mapGen);
      expect(next.seed).toBe(draft.seed);
    }

    // A long tap sequence (valid and invalid indices) keeps lockedIndex = null or exactly one valid slot.
    let current = draft;
    for (let k = 0; k < 200; k++) {
      const index = ((k * 7 + 3) % (N + 2)) - 1; // -1 .. N
      const next = api.toggleStartLock(current, index);
      expect(next.lockedIndex, `tap ${k} on ${index}`).toBe(expectedLock(current.lockedIndex, index, N));
      const lock = next.lockedIndex;
      expect(lock === null || (Number.isInteger(lock) && lock >= 0 && lock < N)).toBe(true);
      current = next;
    }
  });

  it('AI-35 toggle: an invalid index returns the input itself; no random draw, colonists / mapGen unchanged', () => {
    const draft = api.createStartDraft(SEED, cfg);
    const locked = api.toggleStartLock(draft, 0);
    for (const index of [-1, N, N + 1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(api.toggleStartLock(draft, index), String(index)).toBe(draft);
      expect(api.toggleStartLock(locked, index), String(index)).toBe(locked);
    }
    expect(locked.mapGen).toEqual(draft.mapGen);
    expect(locked.colonists).toEqual(draft.colonists);
  });
});

describe('AI-35 confirmStartDraft', () => {
  it('AI-35 a draft with 0 rerolls confirms to exactly createWorld(seed, config) (backward compatible)', () => {
    for (const seed of [1, 42, SEED]) {
      expect(api.confirmStartDraft(api.createStartDraft(seed, cfg), cfg), String(seed)).toEqual(createWorld(seed, cfg));
    }
    // A lock without a reroll changes nothing in the world either.
    const lockedOnly = api.toggleStartLock(api.createStartDraft(SEED, cfg), 1);
    expect(api.confirmStartDraft(lockedOnly, cfg)).toEqual(createWorld(SEED, cfg));
  });

  it('AI-35 after rerolls the map never changes; colonists, talents, flaw slots and rng.mapGen come from the draft', () => {
    let draft = api.createStartDraft(SEED, cfg);
    draft = api.toggleStartLock(draft, 1);
    for (let k = 0; k < 5; k++) draft = api.rerollStartDraft(draft, cfg.ai);
    draft = api.toggleStartLock(draft, 0);
    for (let k = 0; k < 3; k++) draft = api.rerollStartDraft(draft, cfg.ai);
    expect(draft.colonists).not.toEqual(api.createStartDraft(SEED, cfg).colonists);

    const world = api.confirmStartDraft(draft, cfg);
    const base = createWorld(SEED, cfg);
    expect(world.map).toEqual(base.map);
    expect(world.nav).toEqual(base.nav);
    expect(world.powerGrid).toEqual(base.powerGrid);
    expect(world.climate).toEqual(base.climate);
    expect(world.storage).toEqual(base.storage);
    expect(world.colonistIds).toEqual(base.colonistIds);
    const { workPrioritiesById, ...other } = world;
    expect({ ...other, workPrioritiesById: base.workPrioritiesById }).toEqual(expectedConfirm(draft, cfg));
    const columns = { shooting: 'construction', construction: 'construction', medicine: 'doctor',
      plants: 'growing', research: 'research', crafting: 'crafting', cooking: 'cooking' } as const;
    world.colonistIds.forEach((id, i) => {
      const c = draft.colonists[i]!;
      const bucket = cfg.ai.generation.buckets[c.profile.bucketId];
      const ranked = [...SKILL_IDS].sort((a, b) => c.skills[b] - c.skills[a]);
      const main = bucket.kind === 'general' ? bucket.main : ranked[0]!;
      const sub = bucket.kind === 'general' ? bucket.sub : ranked[1]!;
      const expected = { doctor: 3, cooking: 3, construction: 3, growing: 3, crafting: 3, hauling: 2, research: 3 };
      expected[columns[sub]] = 2;
      expected[columns[main]] = main === 'shooting' ? 2 : 1;
      expect(workPrioritiesById[id]).toEqual(expected);
    });
  });

  it('AI-35 / AI-36 the confirmed world starts at day 1 06:00, unpaused at 1x', () => {
    let draft = api.createStartDraft(SEED, cfg);
    for (let k = 0; k < 3; k++) draft = api.rerollStartDraft(draft, cfg.ai);
    const world = api.confirmStartDraft(draft, cfg);
    expect(world.tick).toBe(0);
    expect(getGameTime(world.tick, cfg.world)).toEqual({ day: 1, hour: cfg.world.startHour, minute: 0 });
    expect(world.paused).toBe(false);
    expect(world.speed).toBe(cfg.world.speedOptions[0]);
    expect(world.eventLog).toEqual([]);
    expect(world.seed).toBe(SEED >>> 0);
  });

  it('AI-35 talents and flaw slots are public on the draft (no hidden roll at confirm): every tier and a double-genius flaw appear within 400 rerolls', () => {
    let draft = api.createStartDraft(SEED, cfg);
    let passion = false;
    let genius = false;
    let doubleGeniusDraft: StartDraft | null = null;
    let flawDraft: StartDraft | null = null;
    for (let k = 0; k < 400 && (doubleGeniusDraft === null || !passion); k++) {
      draft = api.rerollStartDraft(draft, cfg.ai);
      for (const c of draft.colonists) {
        expect(Object.keys(c.talents).sort()).toEqual([...SKILL_IDS].sort());
        for (const skill of SKILL_IDS) expect(SKILL_TALENTS).toContain(c.talents[skill]);
        expect([null, cfg.ai.generation.geniusFlawTraitId]).toContain(c.profile.flawTraitId);
        const geniusCount = SKILL_IDS.filter((s) => c.talents[s] === 'genius').length;
        passion ||= SKILL_IDS.some((s) => c.talents[s] === 'passion');
        genius ||= geniusCount > 0;
        if (c.profile.flawTraitId !== null && flawDraft === null) flawDraft = draft;
        if (geniusCount === 2 && doubleGeniusDraft === null) doubleGeniusDraft = draft;
      }
    }
    expect(passion).toBe(true);
    expect(genius).toBe(true);
    expect(flawDraft).not.toBeNull();
    expect(doubleGeniusDraft).not.toBeNull();

    for (const shown of [flawDraft, doubleGeniusDraft] as StartDraft[]) {
      const world = api.confirmStartDraft(shown, cfg);
      world.colonistIds.forEach((id, i) => {
        const c = shown.colonists[i] as GeneratedColonist;
        expect(world.skillTalentsById[id], id).toEqual(c.talents);
        expect(world.skillsById[id], id).toEqual(c.skills);
        expect(world.profileById[id]?.flawTraitId, id).toBe(c.profile.flawTraitId);
      });
    }
  });

  it('AI-35 the confirmed world round-trips through the save (Save v9 unchanged, nothing extra stored)', () => {
    let draft = api.toggleStartLock(api.createStartDraft(SEED, cfg), 2 % N);
    for (let k = 0; k < 4; k++) draft = api.rerollStartDraft(draft, cfg.ai);
    const world = api.confirmStartDraft(draft, cfg);
    const text = JSON.stringify(serializeWorld(world));
    expect(deserializeSave(JSON.parse(text), cfg)).toEqual(world);
    expect(serializeWorld(world).schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });
});
