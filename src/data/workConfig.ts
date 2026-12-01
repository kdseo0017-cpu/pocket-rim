import type { WorkConfig } from '../sim/world/types';

/**
 * Work / job data. SSOT: `docs/spec/world.md` §6 (WLD-41~46).
 *
 * [F] Confirmed spec values:
 * - work type order (GDD §2-5): firefighting → patient → doctor → cooking → hunting → construction →
 *   growing → crafting → hauling → cleaning → research (OQ-111: firefighting slot kept, no fire jobs)
 * - mining / ruin deconstruction / demolition use construction; chopping uses plants (GDD §2-1)
 *
 * [T] Tunable initial values:
 * - OQ-105 (2026-11-30): work speed table = 0.20 + 0.16 × level (0 → 0.20, 5 → 1.00, 10 → 1.80),
 *   lower clamp 0.1
 * - Claude proposal (pending): default priority 3, carry capacity 75, starting skill level 3~6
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
  skillSpeedByLevel: [0.2, 0.36, 0.52, 0.68, 0.84, 1.0, 1.16, 1.32, 1.48, 1.64, 1.8],
  minWorkSpeed: 0.1,
  carryCapacity: 75,
  startingSkillLevel: { min: 3, max: 6 },
  designationWork: {
    mine: { workType: 'construction', skill: 'construction' },
    deconstruct: { workType: 'construction', skill: 'construction' },
    demolish: { workType: 'construction', skill: 'construction' },
    chop: { workType: 'growing', skill: 'plants' },
  },
  construction: { workType: 'construction', skill: 'construction' },
  hauling: { workType: 'hauling' },
};
