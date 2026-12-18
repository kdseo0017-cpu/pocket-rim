/**
 * 개편 R7 WLD-240~245 the act-1 old-world relay in the world (docs/spec/world.md §12-1): the [가동] Command and its latch
 * (MAP-128 `latchActivation`), the powered-time progress and the act-1 completion. The timeline of the relay waves is the
 * storyteller's (STY-76~79 — it receives `relay.activatedTick / completedTick` as a flat input).
 */

import type { BuildingId, TilePos } from '../map/types';
import { readPowerSlots } from '../power';
import { reject } from './commandUtils';
import type { SimCommand, SimConfig, SimEventDraft, WorldState } from './types';

/** WLD-240 powered ticks to 100 %. */
export function relayProgressTarget(config: SimConfig): number {
  return config.storyteller.relay.progressHours * config.world.ticksPerGameHour;
}

/** MAP-128 the building kind latches (data-driven — ARCH-18). */
function isLatchKind(world: WorldState, id: BuildingId, config: SimConfig): boolean {
  const building = world.map.buildingsById[id];
  return building !== undefined && config.build.buildings[building.kind].latchActivation === true;
}

/** Completed latch buildings, id ascending. */
function latchBuildingIds(world: WorldState, config: SimConfig): BuildingId[] {
  return Object.values(world.map.buildingsById)
    .filter((b) => config.build.buildings[b.kind].latchActivation === true)
    .map((b) => b.id)
    .sort((a, b) => a - b);
}

/** WLD-241 [가동]: unknownBuilding → relayAlreadyActive → switch on + latch + relayActivated. */
export function applyActivateRelay(
  world: WorldState,
  command: Extract<SimCommand, { type: 'activateRelay' }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  if (!isLatchKind(world, command.buildingId, config)) {
    reject(world, command.type, 'unknownBuilding', events);
    return world;
  }
  if (world.relay.activatedTick !== null) {
    reject(world, command.type, 'relayAlreadyActive', events);
    return world;
  }
  const building = world.map.buildingsById[command.buildingId]!;
  events.push({ tick: world.tick, kind: 'relayActivated', causeKey: 'labor', payload: { buildingId: command.buildingId } });
  return {
    ...world,
    map: { ...world.map, buildingsById: { ...world.map.buildingsById, [building.id]: { ...building, enabled: true } } },
    relay: { ...world.relay, activatedTick: world.tick },
  };
}

/**
 * WLD-242 the latch guard run before the building / designation Commands. True = the Command was rejected here (a
 * `commandRejected` draft was pushed): setBuildingEnabled on a latch building before the latch (relayNotActivated) or
 * off after it (relayLatched); a demolish / deconstruct designation touching a latched relay's footprint (relayLatched).
 */
export function rejectedByRelayLatch(
  world: WorldState,
  command: SimCommand,
  config: SimConfig,
  events: SimEventDraft[],
): boolean {
  if (command.type === 'setBuildingEnabled') {
    if (!isLatchKind(world, command.buildingId, config)) return false;
    if (world.relay.activatedTick === null && command.enabled) {
      reject(world, command.type, 'relayNotActivated', events);
      return true;
    }
    if (world.relay.activatedTick !== null && !command.enabled) {
      reject(world, command.type, 'relayLatched', events);
      return true;
    }
    return false;
  }
  if (command.type === 'designateHarvest' && (command.designation === 'demolish' || command.designation === 'deconstruct')) {
    if (world.relay.activatedTick === null) return false;
    const width = world.map.width;
    const touches = command.tiles.some((p: TilePos) => {
      if (p.x < 0 || p.y < 0 || p.x >= width || p.y >= world.map.height) return false;
      const id = world.map.buildingIdByTile[p.y * width + p.x] ?? -1;
      return id >= 0 && isLatchKind(world, id, config);
    });
    if (touches) {
      reject(world, command.type, 'relayLatched', events);
      return true;
    }
  }
  return false;
}

/**
 * WLD-244 (R7 독립 검수 B1) relay waves already launched = composed − a relay wave still planned (one plan at a time,
 * waves are composed in order). Read from the storyteller state — the world may read it (the storyteller never reads
 * the world, STY-7A).
 */
export function relayWavesLaunched(world: WorldState): number {
  const st = world.storyteller;
  return st.relayWavesComposed - (st.plannedRaid !== null && st.plannedRaid.relayWave !== null ? 1 : 0);
}

/**
 * WLD-242 / 243 / 244 stage 5 (after the combat outcomes, before the storyteller): a latch building completed after the
 * latch is switched on; powered ticks accrue (no regression); 100 % with no enemy and the scheduled waves (1~3파 —
 * `relay.waves.length`) all launched completes act 1 once. With raids off (`storyteller.raids.enabled = false`, dev /
 * audit sessions) no wave ever comes, so the wave gate is skipped.
 */
export function advanceRelay(world: WorldState, config: SimConfig, tick: number, events: SimEventDraft[]): WorldState {
  const relay = world.relay;
  if (relay.activatedTick === null || relay.completedTick !== null) return world;
  let result = world;
  const ids = latchBuildingIds(result, config);
  for (const id of ids) {
    const building = result.map.buildingsById[id]!;
    if (building.enabled) continue;
    result = {
      ...result,
      map: { ...result.map, buildingsById: { ...result.map.buildingsById, [id]: { ...building, enabled: true } } },
    };
  }
  const target = relayProgressTarget(config);
  const powered = ids.some((id) => readPowerSlots(result.map.buildingsById[id]!, config.power).powered);
  const progressTicks = powered ? Math.min(target, relay.progressTicks + 1) : relay.progressTicks;
  const wavesDone =
    !config.storyteller.raids.enabled || relayWavesLaunched(result) >= config.storyteller.relay.waves.length;
  const complete = progressTicks >= target && result.combat.enemies.length === 0 && wavesDone;
  if (complete) events.push({ tick, kind: 'act1Completed', causeKey: 'combat', payload: { tick } });
  if (progressTicks === relay.progressTicks && !complete && result === world) return world;
  return { ...result, relay: { ...relay, progressTicks, completedTick: complete ? tick : null } };
}
