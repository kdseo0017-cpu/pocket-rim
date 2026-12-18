/**
 * W2-3 skill XP (AI-33; the AI-34 decay is deleted by overhaul R0). The pure rules live in `src/sim/ai`; this module only reads and writes the
 * world skill tables (ARCH-01, ARCH-03 keeps unchanged tables by reference where easy).
 */
import { gainSkillXp, getWorkTickXp } from '../ai';
import type { SkillId, SkillTalent } from '../ai/types';
import type { ColonistId, SimConfig, WorldState } from './types';

/** AI-33: one work-stage progress tick of `skill` for one colonist. */
export function trainSkill(
  world: WorldState,
  colonistId: ColonistId,
  skill: SkillId,
  config: SimConfig,
  baseXp?: number,
): WorldState {
  const skills = world.skillsById[colonistId];
  const xpTable = world.skillXpById[colonistId];
  if (skills === undefined || xpTable === undefined) return world;

  const talent: SkillTalent = world.skillTalentsById[colonistId]?.[skill] ?? 'none';
  const runtime = {
    ai: config.ai,
    needs: config.needs,
    ticksPerGameHour: config.world.ticksPerGameHour,
  };
  const progress = gainSkillXp(
    { level: skills[skill], xp: xpTable[skill] ?? 0 },
    talent,
    baseXp === undefined ? getWorkTickXp(talent, runtime) : baseXp * config.ai.skill.talents[talent].xpMultiplier,
    config.ai,
  );
  const worked = { ...world.workedSkillsById[colonistId], [skill]: world.tick };

  return {
    ...world,
    skillsById: { ...world.skillsById, [colonistId]: { ...skills, [skill]: progress.level } },
    skillXpById: { ...world.skillXpById, [colonistId]: { ...xpTable, [skill]: progress.xp } },
    workedSkillsById: { ...world.workedSkillsById, [colonistId]: worked },
  };
}

/** R4-05: award once on completion, including the R6 combat self-tend action. */
export function trainMedicine(
  world: WorldState,
  id: ColonistId,
  action: 'selfTend' | 'tend' | 'rescue' | 'feed',
  config: SimConfig,
): WorldState {
  return trainSkill(world, id, 'medicine', config, config.ai.training[action]);
}
