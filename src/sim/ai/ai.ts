import { wantsToEat } from '../needs';
import { nextChance, nextFloat, nextInt, nextWeighted } from '../rng';
import type { RngDraw, RngState } from '../rng/types';
import { NEED_LAYER_IDS, OCCUPATION_BUCKET_IDS, SKILL_IDS } from './types';
import type {
  AiConfig,
  AiRuntimeConfig,
  EmergencyWakeInput,
  GeneratedColonist,
  NeedLayerId,
  NeedLayerInput,
  OccupationBucketId,
  OccupationKey,
  PreemptJobView,
  SchedulePresetId,
  ScheduleSlot,
  SkillId,
  SkillProgress,
  SkillTalent,
} from './types';

/** Local throw-on-out-of-range index read (noUncheckedIndexedAccess). */
function pick<T>(list: readonly T[], index: number): T {
  const value = list[index];
  if (value === undefined) throw new Error(`ai: index ${index} out of range`);
  return value;
}

function xpToNext(level: number, config: AiConfig): number {
  return pick(config.skill.xpToNext, level);
}

/** AI-02: `config.presets[preset][hour]`. */
export function getScheduleSlot(preset: SchedulePresetId, hour: number, config: AiConfig): ScheduleSlot {
  return pick(config.presets[preset], hour);
}

/** AI-20: every need layer that is on, highest first. No food check (the world applies AI-24). */
export function getNeedLayers(input: NeedLayerInput, config: AiRuntimeConfig): readonly NeedLayerId[] {
  const { needs, severities, policy, tick, preset, slot } = input;
  const ai = config.ai;
  const preempt = ai.preempt;
  const mealOk = wantsToEat(
    { needs, policy, tick },
    { needs: config.needs, ticksPerGameHour: config.ticksPerGameHour },
  );

  const on: Record<NeedLayerId, boolean> = {
    criticalMeal:
      mealOk &&
      (needs.hunger === 0 ||
        (severities.malnutrition >= preempt.criticalMalnutritionAtOrAbove &&
          needs.hunger < preempt.criticalHungerBelow)),
    criticalSleep:
      preset === 'emergencyWork'
        ? severities.exhaustion >= preempt.emergencyExhaustionAtOrAbove
        : needs.rest === 0,
    warningMeal: mealOk && needs.hunger < preempt.warningHungerBelow,
    normalMeal: mealOk,
    normalSleep:
      slot !== 'work' &&
      (needs.rest <= config.needs.rest.sleepAtOrBelow ||
        (slot === 'sleep' && needs.rest < ai.schedule.sleepSlotStartBelow)),
    recreationRest:
      slot === 'recreation' && needs.recreation < ai.schedule.recreationSlotResumeAtOrAbove,
  };

  return NEED_LAYER_IDS.filter((id) => on[id]);
}

/** AI-23: a work job in a protected stage (soft layers leave it alone). */
export function isSoftPreemptProtected(job: PreemptJobView): boolean {
  switch (job.kind) {
    case 'cook':
      return (job.fetched ?? 0) > 0 || job.stage === 'work';
    case 'repair':
      return job.stage === 'work';
    case 'haul':
      return job.stage === 'toStorage';
    case 'unload':
      return job.stage === 'toSlot';
    case 'deliver':
    case 'refuel':
      return job.stage === 'toSite';
    default:
      return false;
  }
}

/** AI-21: an `emergency` sleep ends outside the sleep slot once rested and no longer exhausted. */
export function shouldEndEmergencySleep(input: EmergencyWakeInput, config: AiConfig): boolean {
  const preempt = config.preempt;
  return (
    input.slot !== 'sleep' &&
    input.rest >= preempt.emergencyWakeRestAtOrAbove &&
    input.exhaustion < preempt.emergencyExhaustionAtOrAbove
  );
}

/** AI-30: `skill.talents[talent].levelCap`. */
export function getSkillCap(talent: SkillTalent, config: AiConfig): number {
  return config.skill.talents[talent].levelCap;
}

/** AI-33: the cap buffer `xpToNext[cap - 1]`. */
export function getSkillCapBuffer(talent: SkillTalent, config: AiConfig): number {
  return xpToNext(getSkillCap(talent, config) - 1, config);
}

/** AI-33: XP of one work-stage progress tick. */
export function getWorkTickXp(talent: SkillTalent, config: AiRuntimeConfig): number {
  return (config.ai.skill.baseXpPerHour / config.ticksPerGameHour) * config.ai.skill.talents[talent].xpMultiplier;
}

/** AI-33: add XP, carry level-ups below the cap, then clamp to the cap buffer. */
export function gainSkillXp(
  progress: SkillProgress,
  talent: SkillTalent,
  amount: number,
  config: AiConfig,
): SkillProgress {
  const cap = getSkillCap(talent, config);
  let level = progress.level;
  let xp = progress.xp + amount;

  while (level < cap && xp >= xpToNext(level, config)) {
    xp -= xpToNext(level, config);
    level += 1;
  }

  if (level >= cap) {
    xp = Math.min(xp, getSkillCapBuffer(talent, config));
  }

  return { level, xp };
}

/** AI-34: one needsMood bucket of decay (returns the input itself when exempt). */
export function decaySkillHour(
  progress: SkillProgress,
  talent: SkillTalent,
  worked: boolean,
  config: AiConfig,
): SkillProgress {
  const spec = config.skill.talents[talent];
  const decay = spec.decay;
  if (decay === null || worked || progress.level < decay.fromLevel) {
    return progress;
  }

  const xp = progress.xp - decay.xpPerHour;
  if (xp >= 0) {
    return { level: progress.level, xp };
  }

  const level = progress.level - 1;
  const next = xpToNext(level, config);
  return {
    level,
    xp:
      level < decay.fromLevel
        ? Math.floor(next * config.skill.decayFloorRatio)
        : Math.max(0, next + xp),
  };
}

/** AI-33: add `skill` to `worked`, kept in SKILL_IDS order without duplicates. */
export function addWorkedSkill(worked: readonly SkillId[], skill: SkillId): readonly SkillId[] {
  if (worked.includes(skill)) return worked;
  const next = [...worked, skill];
  next.sort((a, b) => SKILL_IDS.indexOf(a) - SKILL_IDS.indexOf(b));
  return next;
}

/** AI-31/32: one colonist from `rng`, following the documented draw order. */
export function generateColonistProfile(rng: RngState, config: AiConfig): RngDraw<GeneratedColonist> {
  const g = config.generation;
  let state = rng;

  const float = (): number => {
    const draw = nextFloat(state);
    state = draw.rng;
    return draw.value;
  };
  const int = (min: number, max: number): number => {
    const draw = nextInt(state, min, max);
    state = draw.rng;
    return draw.value;
  };
  const chance = (probability: number): boolean => {
    const draw = nextChance(state, probability);
    state = draw.rng;
    return draw.value;
  };
  const weighted = (weights: readonly number[]): number => {
    const draw = nextWeighted(state, weights);
    state = draw.rng;
    return draw.value;
  };

  const bucketId: OccupationBucketId = pick(
    OCCUPATION_BUCKET_IDS,
    weighted(OCCUPATION_BUCKET_IDS.map((id) => g.buckets[id].weight)),
  );
  const bucket = g.buckets[bucketId];
  const occupationKey: OccupationKey = pick(
    bucket.occupationKeys,
    int(0, bucket.occupationKeys.length - 1),
  );
  const age = int(g.ageRange.min, g.ageRange.max);

  const skills = Object.fromEntries(SKILL_IDS.map((s) => [s, 0])) as Record<SkillId, number>;
  const talents = Object.fromEntries(SKILL_IDS.map((s) => [s, 'none'])) as Record<SkillId, SkillTalent>;

  const addExtraPassions = (exclude: readonly SkillId[]): void => {
    const e = g.extraPassion;
    for (const s of SKILL_IDS) {
      if (exclude.includes(s) || skills[s] < e.minLevel) continue;
      if (chance(Math.min(e.max, skills[s] * skills[s] * e.coefficient))) talents[s] = 'passion';
    }
  };

  let flawTraitId: string | null = null;

  if (bucket.kind === 'general') {
    const gen = g.general;
    skills[bucket.main] = int(gen.mainLevel.min, gen.mainLevel.max);
    skills[bucket.sub] = int(gen.subLevel.min, gen.subLevel.max);
    for (const s of SKILL_IDS) {
      if (s !== bucket.main && s !== bucket.sub) skills[s] = weighted(gen.otherLevelWeights);
    }

    const eligible = SKILL_IDS.filter((s) => skills[s] >= gen.firstTalentMinLevel);
    const levelsDesc = [...new Set(eligible.map((s) => skills[s]))].sort((a, b) => b - a);
    const chosen: SkillId[] = [];
    for (const level of levelsDesc) {
      const left = gen.firstTalentCandidates - chosen.length;
      if (left <= 0) break;
      const tied = eligible.filter((s) => skills[s] === level);
      if (tied.length <= left) {
        chosen.push(...tied);
      } else {
        const remaining = [...tied];
        for (let k = 0; k < left; k++) {
          const index = int(0, remaining.length - 1);
          chosen.push(pick(remaining, index));
          remaining.splice(index, 1);
        }
      }
    }

    const candidates = SKILL_IDS.filter((s) => chosen.includes(s));
    const first = pick(candidates, weighted(candidates.map((s) => skills[s] * skills[s])));
    talents[first] = chance(gen.geniusChance) ? 'genius' : 'passion';
    addExtraPassions([first]);
    flawTraitId = SKILL_IDS.some((s) => talents[s] === 'genius') ? g.geniusFlawTraitId : null;
  } else {
    const pro = g.prodigy;
    const main = pick(SKILL_IDS, int(0, SKILL_IDS.length - 1));
    skills[main] = int(pro.mainLevel.min, pro.mainLevel.max);
    for (const s of SKILL_IDS) {
      if (s !== main) skills[s] = weighted(pro.otherLevelWeights);
    }

    const others = SKILL_IDS.filter((s) => s !== main);
    const top = Math.max(...others.map((s) => skills[s]));
    const ties = others.filter((s) => skills[s] === top);
    const second = ties.length === 1 ? pick(ties, 0) : pick(ties, int(0, ties.length - 1));

    const f = float();
    if (f < pro.doubleGeniusChance) {
      talents[main] = 'genius';
      talents[second] = 'genius';
      flawTraitId = g.geniusFlawTraitId;
    } else if (f < pro.doubleGeniusChance + pro.geniusChance) {
      talents[main] = 'genius';
      talents[second] = 'passion';
    } else {
      talents[main] = 'passion';
      talents[second] = 'passion';
    }
    addExtraPassions([main, second]);
  }

  return {
    value: {
      profile: { bucketId, occupationKey, age, flawTraitId },
      skills,
      talents,
    },
    rng: state,
  };
}
