import type { WorkConfig } from '../sim/world/types';

/**
 * Work / job data. SSOT: `docs/spec/world.md` §6 (WLD-41~46).
 *
 * [F] Confirmed spec values:
 * - work type order (GDD §2-5): firefighting → patient → doctor → cooking → hunting → construction →
 *   growing → crafting → hauling → cleaning → research (OQ-111: firefighting slot kept, no fire jobs)
 * - mining / ruin deconstruction / demolition use construction; chopping uses plants (GDD §2-1)
 * - W2-2: foraging / sowing / crop harvest use growing + plants, cooking uses cooking + cooking (GDD §2-5);
 *   needs activities (NDS-04): mine / deconstruct -> mine, demolish -> construct, chop -> chop, forage -> forage
 *
 * - W2-3 (GDD §2-5, AI-10): work priority range 0..4 (0 = disabled, 1 = first)
 * - W2-4 (RES-31, WLD-114): research jobs use the research work type + research skill (director W2-4)
 *
 * [T] Tunable initial values:
 * - OQ-105 (2026-11-30, W2-3 13-entry extension): work speed table = 0.20 + 0.16 × level for levels 0..12
 *   (0 → 0.20, 5 → 1.00, 10 → 1.80, 12 → 2.12), lower clamp 0.1
 * - Claude proposal (pending): default priority 3, carry capacity 75
 * - W2-3: starting skills come from the AI-31/32 generation (aiConfig.generation); startingSkillLevel removed
 */
export const WORK_CONFIG: WorkConfig = {
  workTypeOrder: [
    'firefighting',
    'patient',
    'doctor',
    'cooking',
    'hunting',
    'construction',
    'growing',
    'crafting',
    'hauling',
    'cleaning',
    'research',
  ],
  defaultPriority: 3,
  priorityRange: { min: 0, max: 4 },
  skillSpeedByLevel: [0.2, 0.36, 0.52, 0.68, 0.84, 1.0, 1.16, 1.32, 1.48, 1.64, 1.8, 1.96, 2.12],
  minWorkSpeed: 0.1,
  carryCapacity: 75,
  designationWork: {
    mine: { workType: 'construction', skill: 'construction', activity: 'mine' },
    deconstruct: { workType: 'construction', skill: 'construction', activity: 'mine' },
    demolish: { workType: 'construction', skill: 'construction', activity: 'construct' },
    chop: { workType: 'growing', skill: 'plants', activity: 'chop' },
    forage: { workType: 'growing', skill: 'plants', activity: 'forage' },
  },
  construction: { workType: 'construction', skill: 'construction' },
  hauling: { workType: 'hauling' },
  growing: { workType: 'growing', skill: 'plants' },
  cooking: { workType: 'cooking', skill: 'cooking' },
  research: { workType: 'research', skill: 'research' },
};
