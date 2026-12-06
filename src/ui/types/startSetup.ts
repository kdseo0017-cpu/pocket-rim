import type { OccupationKey, SkillId, SkillTalent } from '../../sim/ai/types';
import type { StartDraft } from '../../sim/world/types';

// ---------------------------------------------------------------------------
// W2-6 start screen [해치 개방] (docs/spec/ai.md AI-37). View models only — implemented in src/ui/startSetup.ts
// (phase 2), rendered by src/ui/setup/StartSetup.tsx. Text comes from KO.startSetup / KO.occupations / KO.skills
// (ARCH-17); icons from src/ui/icons.ts (START_LOCK_ICONS, 'reroll', TALENT_GLYPHS).
// ---------------------------------------------------------------------------

/** AI-37 lock button state -> icon (START_LOCK_ICONS). */
export type StartLockState = 'locked' | 'unlocked';
export const START_LOCK_STATES: readonly StartLockState[] = ['locked', 'unlocked'];

/** AI-37 one skill row of a card (SKILL_IDS order). */
export interface StartSkillModel {
  readonly skill: SkillId;
  /** Generated level (AI-31). */
  readonly level: number;
  /** AI-30/32 talent, shown at once as TALENT_GLYPHS[talent] (no hidden talent). */
  readonly talent: SkillTalent;
}

/** AI-37 one colonist card (one draft slot). */
export interface StartCardModel {
  /** Slot index 0..n-1. Colour = PALETTE.colonist[index % length] (the roster colour of `c{index+1}` after confirm). */
  readonly index: number;
  /** KO.occupations label key. */
  readonly occupationKey: OccupationKey;
  /** Years (AI-31 [R 21~48]); shown with KO.startSetup.texts.age. */
  readonly age: number;
  /** index === draft.lockedIndex. */
  readonly locked: boolean;
  /** AI-32 flaw slot present (profile.flawTraitId !== null) -> KO.colonyHub.flawPending badge (tip flawTip). */
  readonly hasPendingFlaw: boolean;
  /** Every SkillId in SKILL_IDS order. */
  readonly skills: readonly StartSkillModel[];
}

/** AI-37 the whole start screen. */
export interface StartSetupModel {
  /** One card per draft slot, slot order. */
  readonly cards: readonly StartCardModel[];
  /** AI-36: true when opened from a running game (시스템 › 저장 › [새 게임]) — the [닫기] button shows. */
  readonly canCancel: boolean;
}

export interface StartSetupUiApi {
  /**
   * AI-37 view model of a draft: cards[i] = { index: i, occupationKey / age from colonists[i].profile, locked:
   * i === draft.lockedIndex, hasPendingFlaw: profile.flawTraitId !== null, skills: SKILL_IDS.map(skill => ({ skill,
   * level: colonists[i].skills[skill], talent: colonists[i].talents[skill] })) }; canCancel passed through.
   * Pure (the draft is never mutated).
   */
  startSetupModel(draft: StartDraft, canCancel: boolean): StartSetupModel;
}
