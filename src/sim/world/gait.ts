/**
 * PR-GAIT (OQ-335) situational gait modes — WLD-142 getGaitMode, WLD-142 ① getTravelCharacter, STY-21 / UX-14
 * isRaidWarningIssued. Pure derivations, never saved (ARCH-11). SSOT: types/api.ts GaitWorldApi, docs/spec/world.md.
 *
 * 1B MINIMAL COMPILE STUB (behaviour unchanged): every function returns the pre-PR answer — the gait is always 'walk'
 * (multiplier 1.0 = today's speed), every trip is 'work', no warning is judged here (the HUD still uses its own
 * src/ui/combatHud.ts raidWarningIssued). Stage 2 implements the contract; gait.test.ts holds the RED tests.
 */
import type { GaitMode } from '../map/types';
import type { ColonistId, Job, SimConfig, TravelCharacter, WorldState } from './types';

export function getTravelCharacter(_job: Job | null): TravelCharacter {
  return 'work';
}

export function isRaidWarningIssued(_world: WorldState, _raidId: number): boolean {
  return false;
}

export function getGaitMode(_world: WorldState, _colonistId: ColonistId, _config: SimConfig): GaitMode {
  return 'walk';
}
