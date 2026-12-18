import { formatTemplate } from './hudModel';
import { KO } from './i18n/ko';
import type { SpellCardModel, SupportAimState, SupportPopupModel } from './types/combat';

/** CoC build UI (director 2026-12-13): the `이름 · 🔋비용` label over the support-aim ring. */
export interface SupportAimLabelModel {
  readonly text: string;
  /** The aimed pulse can fire (cyan ring); false = red ring (cooldown / short energy). */
  readonly valid: boolean;
}

/**
 * The label for the pulse being aimed, null when not aiming (or the pulse is missing from the support model). `name`
 * replaces the pulse name — the combat screen (UX-12 v4) aims from its spell cards (전자기 펄스 · 방벽 펄스).
 */
export function supportAimLabel(
  aim: Pick<SupportAimState, 'kind'> | null,
  support: Pick<SupportPopupModel, 'pulses'> | null,
  name?: string,
  spells?: readonly SpellCardModel[],
): SupportAimLabelModel | null {
  if (aim === null) return null;
  if (spells !== undefined) {
    const card = spells.find((c) => c.pulse === aim.kind);
    if (card !== undefined && card.cost !== null) {
      return {
        text: formatTemplate(KO.combat.texts.aimLabel, {
          pulse: name ?? KO.combatScreen.spells[card.id].label,
          cost: card.cost,
        }),
        valid: card.state === 'ready',
      };
    }
  }
  if (support === null) return null;
  const option = support.pulses.find((p) => p.kind === aim.kind);
  if (option === undefined) return null;
  return {
    text: formatTemplate(KO.combat.texts.aimLabel, {
      pulse: name ?? (KO.combat.pulses[aim.kind as keyof typeof KO.combat.pulses]?.label ?? ''),
      cost: option.cost,
    }),
    valid: option.available,
  };
}
