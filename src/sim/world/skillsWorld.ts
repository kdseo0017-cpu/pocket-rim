/**
 * W2-3 skill XP (AI-33; the AI-34 decay is deleted by overhaul R0). The pure rules live in `src/sim/ai`; this module only reads and writes the
 * world skill tables (ARCH-01, ARCH-03 keeps unchanged tables by reference where easy).
 */
import { addWorkedSkill, gainSkillXp, getWorkTickXp } from '../ai';
import type { SkillId, SkillTalent } from '../ai/types';
import type { ColonistId, SimConfig, WorldState } from './types';

/** AI-33: one work-stage progress tick of `skill` for one colonist. */
export function trainSkill(
  world: WorldState,
  colonistId: ColonistId,
  skill: SkillId,
  config: SimConfig,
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
    getWorkTickXp(talent, runtime),
    config.ai,
  );
  const worked = addWorkedSkill(world.workedSkillsById[colonistId] ?? [], skill);

  return {
    ...world,
    skillsById: { ...world.skillsById, [colonistId]: { ...skills, [skill]: progress.level } },
    skillXpById: { ...world.skillXpById, [colonistId]: { ...xpTable, [skill]: progress.xp } },
    workedSkillsById: { ...world.workedSkillsById, [colonistId]: worked },
  };
}

/**
 * Overhaul R0 (AI-34 decay deleted): at the needsMood bucket every colonist's worked-skill list is emptied, so it keeps
 * meaning "skills worked during the last game hour" (kept for the R4 talent mood). Same object when nothing changes.
 */
export function clearWorkedSkillsHour(world: WorldState): WorldState {
  let workedSkillsById: Record<ColonistId, readonly SkillId[]> | null = null;
  for (const colonistId of world.colonistIds) {
    const worked = world.workedSkillsById[colonistId] ?? [];
    if (worked.length === 0) continue;
    workedSkillsById ??= { ...world.workedSkillsById };
    workedSkillsById[colonistId] = [];
  }
  return workedSkillsById === null ? world : { ...world, workedSkillsById };
}
