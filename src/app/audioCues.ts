import type { AudioCueId } from '../platform';
import type { SupportKind } from '../sim/combat/types';
import type { SimEvent, WorldState } from '../sim/world/types';

const SUPPORT_CUES: Readonly<Record<SupportKind, AudioCueId>> = {
  weakPulse: 'empWeak',
  strongPulse: 'empStrong',
  empPulse: 'empWeak',
  rampartPulse: 'empStrong',
  emergencyReinforce: 'empWeak',
};

/**
 * PR-W3-3B combat SFX (ARCH-12 — sound follows the runtime's SimEvents; the simulation never plays audio): the cues one
 * batch of events asks for, each at most once, in first-occurrence order.
 * - raidWarning -> raidAlarm; raidEnded (repelled / retreated / mopped up — every outcome is a defence win) -> victory
 * - shotResolved -> allyShot (shooter is a colonist of `world`) / enemyShot, plus impact when it hit
 * - enemyKilled -> kill (pairs with the PR-W3-3A juice kill pop); structureDestroyed (PR-R CMB-47) -> breach
 * - baseSupportUsed -> empWeak / empStrong by pulse kind
 * Pure: `world` is the frame's current world (only its colonist ids are read).
 */
export function audioCuesForEvents(events: readonly SimEvent[], world: Pick<WorldState, 'colonistIds'>): readonly AudioCueId[] {
  const colonists = new Set<string>(world.colonistIds);
  const cues: AudioCueId[] = [];
  const add = (cue: AudioCueId): void => {
    if (!cues.includes(cue)) cues.push(cue);
  };
  for (const event of events) {
    switch (event.kind) {
      case 'raidWarning':
        add('raidAlarm');
        break;
      case 'shotResolved':
        add(colonists.has(event.payload.shooterId) ? 'allyShot' : 'enemyShot');
        if (event.payload.hit) add('impact');
        break;
      case 'enemyKilled':
        add('kill');
        break;
      // PR-R CMB-70: breachDetonated 🗑 — the same cue on a structure destroyed at 0 HP.
      case 'structureDestroyed':
        add('breach');
        break;
      case 'baseSupportUsed':
        add(SUPPORT_CUES[event.payload.supportKind]);
        break;
      case 'raidEnded':
        add('victory');
        break;
      default:
        break;
    }
  }
  return cues;
}
