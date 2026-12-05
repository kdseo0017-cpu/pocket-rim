/**
 * W2-3 skill XP / decay (AI-33 / AI-34). The pure rules live in `src/sim/ai`; this module only reads and writes the
 * world skill tables (ARCH-01, ARCH-03 keeps unchanged tables by reference where easy).
 */
import { addWorkedSkill, decaySkillHour, gainSkillXp, getWorkTickXp, SKILL_IDS } from '../ai';
import type { SkillId, SkillTalent, SkillXp } from '../ai/types';
import type { ColonistId, SimConfig, Skills, WorldState } from './types';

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

/** AI-34: one needsMood bucket of skill decay, then empty every colonist's worked-skill list. */
export function decaySkillsHour(world: WorldState, config: SimConfig): WorldState {
  let skillsById = world.skillsById;
  let skillXpById = world.skillXpById;
  let skillsChanged = false;
  let xpChanged = false;

  for (const colonistId of world.colonistIds) {
    if ((world.lifeById[colonistId] ?? 'active') === 'dead') continue;
    const skills = skillsById[colonistId];
    const xpTable = skillXpById[colonistId];
    if (skills === undefined || xpTable === undefined) continue;

    const talents = world.skillTalentsById[colonistId];
    const worked = world.workedSkillsById[colonistId] ?? [];
    let skillCopy: Record<SkillId, number> | null = null;
    let xpCopy: Record<SkillId, number> | null = null;

    for (const skill of SKILL_IDS) {
      const level = skills[skill];
      const xp = xpTable[skill] ?? 0;
      const talent: SkillTalent = talents?.[skill] ?? 'none';
      const progress = decaySkillHour({ level, xp }, talent, worked.includes(skill), config.ai);
      if (progress.level !== level) {
        skillCopy ??= { ...skills };
        skillCopy[skill] = progress.level;
      }
      if (progress.xp !== xp) {
        xpCopy ??= { ...xpTable };
        xpCopy[skill] = progress.xp;
      }
    }

    if (skillCopy !== null) {
      skillsById = { ...skillsById, [colonistId]: skillCopy as Skills };
      skillsChanged = true;
    }
    if (xpCopy !== null) {
      skillXpById = { ...skillXpById, [colonistId]: xpCopy as SkillXp };
      xpChanged = true;
    }
  }

  let workedSkillsById: Record<ColonistId, readonly SkillId[]> = { ...world.workedSkillsById };
  let workedChanged = false;
  for (const colonistId of world.colonistIds) {
    const worked = world.workedSkillsById[colonistId] ?? [];
    if (worked.length === 0) continue;
    workedSkillsById[colonistId] = [];
    workedChanged = true;
  }

  if (!skillsChanged && !xpChanged && !workedChanged) return world;
  return {
    ...world,
    skillsById: skillsChanged ? skillsById : world.skillsById,
    skillXpById: xpChanged ? skillXpById : world.skillXpById,
    workedSkillsById: workedChanged ? workedSkillsById : world.workedSkillsById,
  };
}
