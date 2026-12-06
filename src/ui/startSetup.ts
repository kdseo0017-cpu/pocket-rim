/**
 * W2-6 start screen [해치 개방] view model (docs/spec/ai.md AI-37).
 * Pure mapping from StartDraft to StartSetupModel; never mutates the draft.
 */
import { SKILL_IDS } from '../sim/ai';
import type { StartDraft } from '../sim/world/types';
import type { StartCardModel, StartSetupModel } from './types';

export function startSetupModel(draft: StartDraft, canCancel: boolean): StartSetupModel {
  const cards: StartCardModel[] = draft.colonists.map((colonist, index) => ({
    index,
    occupationKey: colonist.profile.occupationKey,
    age: colonist.profile.age,
    locked: index === draft.lockedIndex,
    hasPendingFlaw: colonist.profile.flawTraitId !== null,
    skills: SKILL_IDS.map((skill) => ({ skill, level: colonist.skills[skill], talent: colonist.talents[skill] })),
  }));
  return { cards, canCancel };
}
