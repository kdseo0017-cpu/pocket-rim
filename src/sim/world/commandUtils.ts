import type { BuildingId, BuildingInstance } from '../map/types';
import type { CommandRejectReason, SimCommandType, SimEventDraft, WorldState } from './types';

export interface CommandApplication {
  readonly world: WorldState;
  readonly events: readonly SimEventDraft[];
  /** Accepted `debugSkipTicks` total (WLD-14). */
  readonly skipTicks: number;
}

export function reject(
  world: WorldState,
  command: SimCommandType,
  reason: CommandRejectReason,
  events: SimEventDraft[],
): void {
  events.push({
    tick: world.tick,
    kind: 'commandRejected',
    causeKey: 'system',
    payload: { command, reason },
  });
}

/** Replaces one building in `map.buildingsById` (keeps the world / map object when it is unchanged). */
export function withBuilding(world: WorldState, buildingId: BuildingId, building: BuildingInstance): WorldState {
  if (world.map.buildingsById[buildingId] === building) return world;
  return {
    ...world,
    map: { ...world.map, buildingsById: { ...world.map.buildingsById, [buildingId]: building } },
  };
}
