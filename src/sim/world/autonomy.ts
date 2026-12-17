/** R4 1B 컴파일 스텁. 배정 전에 접근 가능성과 예약 여부를 world에서 계산한다. */
import type { BedCandidate, BenchContest, CareCandidate, CareTask, ColonistId, SimConfig, WorldState } from './types';

export function selectBed(_beds: readonly BedCandidate[], _patient: boolean): number | null {
  return null;
}

export function selectCaregiver(_candidates: readonly CareCandidate[], _task: CareTask): ColonistId | null {
  return null;
}

export function preemptBench(world: WorldState, _worker: ColonistId, _contest: BenchContest, _config: SimConfig): WorldState {
  return world;
}
