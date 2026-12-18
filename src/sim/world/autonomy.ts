import { cancelJob } from './jobPrimitives';
import type { BedCandidate, BenchContest, CareCandidate, CareTask, ColonistId, SimConfig, WorldState } from './types';

export function selectBed(beds: readonly BedCandidate[], patient: boolean): number | null {
  return beds.filter(b => patient || !b.medical).sort((a, b) =>
    Number(b.medical) - Number(a.medical) || Number(b.dedicated) - Number(a.dedicated) ||
    a.distance - b.distance || a.id - b.id)[0]?.id ?? null;
}

export function selectCaregiver(candidates: readonly CareCandidate[], task: CareTask): ColonistId | null {
  const ready = candidates.filter(c => c.active && !c.drafted && c.safeRoute);
  const regular = ready.filter(c => !c.convalescing && (c.priority === 1 || c.priority === 2));
  const bySkill = (a: CareCandidate, b: CareCandidate) => b.medicine - a.medicine || a.distance - b.distance;
  const doctors = regular.filter(c => !c.sleeping || task === 'emergency').sort((a, b) =>
    Number(a.sleeping) - Number(b.sleeping) || a.priority - b.priority || bySkill(a, b));
  if (doctors.length) return doctors[0]!.id;
  if (regular.length) return null;
  const helper = ready.filter(c => !c.convalescing && !c.sleeping && c.priority === 3).sort(bySkill)[0];
  if (helper) return helper.id;
  if (task === 'emergency' || task === 'feed') {
    const recovering = ready.filter(c => c.convalescing && c.priority !== 0).sort(bySkill)[0];
    if (recovering) return recovering.id;
  }
  return ready.filter(c => c.priority === 0 && !c.convalescing && !c.sleeping).sort(bySkill)[0]?.id ?? null;
}

export function preemptBench(world: WorldState, worker: ColonistId, contest: BenchContest, config: SimConfig): WorldState {
  if (contest.incumbent !== 3 || (contest.challenger !== 1 && contest.challenger !== 2)) return world;
  if (contest.kind !== 'research' && contest.progressRatio >= config.work.protectProgressAt) return world;
  return cancelJob(world, worker);
}
