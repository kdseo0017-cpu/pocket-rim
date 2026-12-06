/**
 * W2-6 start screen [해치 개방] view model — docs/spec/ai.md AI-37.
 * Phase 1: src/ui/startSetup.ts is a placeholder, so these tests are RED until phase 2.
 * Drafts are built here from the implemented generator (the AI-35 ① oracle), so this file does not depend on the
 * src/sim/world/start.ts implementation. Rendering / touch targets are checked by viewport-audit in phase 2.
 */
import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../data/worldConfig';
import { generateColonistProfile } from '../sim/ai';
import type { GeneratedColonist, SkillId, SkillTalent } from '../sim/ai/types';
import { SKILL_IDS } from '../sim/ai/types';
import { generateMap } from '../sim/map';
import { createRngStreams } from '../sim/rng';
import type { StartDraft } from '../sim/world/types';
import * as startSetupModule from './startSetup';
import type { StartSetupUiApi } from './types';

/** W2-6 phase-1 contract: src/ui/startSetup.ts is a placeholder until phase 2. */
const ui = startSetupModule as unknown as StartSetupUiApi;
const cfg = SIM_CONFIG;
const N = cfg.world.colonistCount;

/** AI-35 ① oracle: generateMap, then one generateColonistProfile per slot on the same mapGen stream. */
function draftOf(seed: number, lockedIndex: number | null = null): StartDraft {
  let rng = generateMap(createRngStreams(seed).mapGen, cfg.map).rng;
  const colonists: GeneratedColonist[] = [];
  for (let i = 0; i < N; i++) {
    const draw = generateColonistProfile(rng, cfg.ai);
    colonists.push(draw.value);
    rng = draw.rng;
  }
  return { seed: seed >>> 0, colonists, lockedIndex, mapGen: rng };
}

const talentsWith = (genius: readonly SkillId[], passion: readonly SkillId[]): Record<SkillId, SkillTalent> => {
  const talents = {} as Record<SkillId, SkillTalent>;
  for (const skill of SKILL_IDS) talents[skill] = genius.includes(skill) ? 'genius' : passion.includes(skill) ? 'passion' : 'none';
  return talents;
};

describe('AI-37 start setup view model', () => {
  it('AI-37 one card per slot in slot order with occupation, age, skills (SKILL_IDS order) and talents from the draft', () => {
    for (const seed of [1, 20261206]) {
      const draft = draftOf(seed);
      const model = ui.startSetupModel(draft, false);
      expect(model.canCancel).toBe(false);
      expect(model.cards).toHaveLength(N);
      model.cards.forEach((card, i) => {
        const colonist = draft.colonists[i] as GeneratedColonist;
        expect(card.index).toBe(i);
        expect(card.occupationKey).toBe(colonist.profile.occupationKey);
        expect(card.age).toBe(colonist.profile.age);
        expect(card.locked).toBe(false);
        expect(card.hasPendingFlaw).toBe(colonist.profile.flawTraitId !== null);
        expect(card.skills).toEqual(
          SKILL_IDS.map((skill) => ({ skill, level: colonist.skills[skill], talent: colonist.talents[skill] })),
        );
      });
    }
  });

  it('AI-37 locked marks exactly the lockedIndex card; canCancel is passed through', () => {
    for (let locked = 0; locked < N; locked++) {
      const model = ui.startSetupModel(draftOf(1, locked), true);
      expect(model.canCancel).toBe(true);
      expect(model.cards.map((card) => card.locked)).toEqual(Array.from({ length: N }, (_, i) => i === locked));
    }
    expect(ui.startSetupModel(draftOf(1, null), true).cards.filter((card) => card.locked)).toEqual([]);
  });

  it('AI-37 hasPendingFlaw follows profile.flawTraitId (a genius flaw slot is shown at once, talents unchanged)', () => {
    const base = draftOf(42);
    const first = base.colonists[0] as GeneratedColonist;
    const doubleGenius: GeneratedColonist = {
      profile: { ...first.profile, bucketId: 'prodigy', occupationKey: 'autodidact', flawTraitId: cfg.ai.generation.geniusFlawTraitId },
      skills: first.skills,
      talents: talentsWith(['research', 'medicine'], ['cooking']),
    };
    const noFlaw: GeneratedColonist = {
      ...first,
      profile: { ...first.profile, flawTraitId: null },
      talents: talentsWith([], ['construction']),
    };
    const draft: StartDraft = { ...base, colonists: [doubleGenius, noFlaw, ...base.colonists.slice(2)] };
    const model = ui.startSetupModel(draft, false);
    const [card0, card1] = model.cards;
    expect(card0?.hasPendingFlaw).toBe(true);
    expect(card0?.occupationKey).toBe('autodidact');
    expect(card0?.skills.filter((s) => s.talent === 'genius').map((s) => s.skill)).toEqual(['medicine', 'research']);
    expect(card0?.skills.filter((s) => s.talent === 'passion').map((s) => s.skill)).toEqual(['cooking']);
    expect(card1?.hasPendingFlaw).toBe(false);
    expect(card1?.skills.filter((s) => s.talent !== 'none').map((s) => s.skill)).toEqual(['construction']);
  });

  it('AI-37 pure: the draft is not mutated and equal inputs give equal models', () => {
    const draft = draftOf(7, 1);
    const before = JSON.stringify(draft);
    const a = ui.startSetupModel(draft, false);
    const b = ui.startSetupModel(draftOf(7, 1), false);
    expect(JSON.stringify(draft)).toBe(before);
    expect(a).toEqual(b);
  });
});
