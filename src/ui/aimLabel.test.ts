import { describe, expect, it } from 'vitest';
import { BASE_SUPPORT_KINDS } from '../sim/combat/types';
import { supportAimLabel } from './aimLabel';
import { KO } from './i18n/ko';
import type { SupportPulseOption } from './types/combat';

const option = (kind: SupportPulseOption['kind'], cost: number, available: boolean): SupportPulseOption => ({
  kind,
  cost,
  radius: 3,
  available,
  reason: available ? null : 'coolingDown',
  cooldownSeconds: 0,
});
const FIRST = BASE_SUPPORT_KINDS[0] as SupportPulseOption['kind'];

describe('CoC build UI (director 2026-12-13) support-aim label', () => {
  it('not aiming or no support model: no label', () => {
    const pulses = BASE_SUPPORT_KINDS.map((k) => option(k, 10, true));
    expect(supportAimLabel(null, { pulses })).toBeNull();
    expect(supportAimLabel({ kind: FIRST }, null)).toBeNull();
    expect(supportAimLabel({ kind: FIRST }, { pulses: [] })).toBeNull();
  });

  it('"이름 · 🔋비용" of the aimed pulse; valid follows its availability', () => {
    for (const kind of BASE_SUPPORT_KINDS) {
      const pulses = BASE_SUPPORT_KINDS.map((k, i) => option(k, 20 + i, k !== kind));
      const label = supportAimLabel({ kind }, { pulses });
      const cost = 20 + BASE_SUPPORT_KINDS.indexOf(kind);
      expect(label).toEqual({ text: `${KO.combat.pulses[kind].label} · 🔋${cost}`, valid: false });
    }
  });

  it('the combat screen passes its spell card name (UX-12 v4): same cost and validity', () => {
    const pulses = BASE_SUPPORT_KINDS.map((k) => option(k, 25, true));
    const name = KO.combatScreen.spells.emPulse.label;
    expect(supportAimLabel({ kind: FIRST }, { pulses }, name)).toEqual({ text: `${name} · 🔋25`, valid: true });
  });
});
