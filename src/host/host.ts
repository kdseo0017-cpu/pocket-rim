import type { HostConfig } from '../data/hostConfig';
import { stepWorld } from '../sim/world';
import type { SimCommand, SimConfig, SimEvent, WorldState } from '../sim/world/types';
import { advanceClock, createClock } from './clock';
import type { HostFrameResult, HostState, StepFn } from './types';

/**
 * Pure host bookkeeping (ARCH-04/12/16): runs `stepWorld` for the steps the clock owes, keeps
 * `prevWorld -> currWorld` + `alpha` for rendering, and hands queued commands to the first step only.
 */

export function createHostState(world: WorldState): HostState {
  return { prevWorld: world, currWorld: world, clock: createClock(), alpha: 1 };
}

export function advanceHost(
  host: HostState,
  frameDeltaMs: number,
  commands: readonly SimCommand[],
  simConfig: SimConfig,
  hostConfig: HostConfig,
  step: StepFn = stepWorld,
): HostFrameResult {
  const currWorld = host.currWorld;

  if (currWorld.paused) {
    if (commands.length === 0) {
      return {
        host: { ...host, prevWorld: currWorld, clock: createClock(), alpha: 1 },
        events: [],
        steps: 0,
        consumedCommands: 0,
      };
    }

    const result = step(currWorld, commands, simConfig);
    return {
      host: {
        prevWorld: currWorld,
        currWorld: result.world,
        clock: createClock(),
        alpha: result.world.paused ? 1 : 0,
      },
      events: result.events,
      steps: 1,
      consumedCommands: commands.length,
    };
  }

  const advance = advanceClock(host.clock, frameDeltaMs, currWorld.speed, false, hostConfig);

  let prevWorld = host.prevWorld;
  let world = currWorld;
  let clock = advance.clock;
  let alpha = advance.alpha;
  let steps = 0;
  let consumedCommands = 0;
  const events: SimEvent[] = [];

  for (let i = 0; i < advance.steps; i++) {
    const result = step(world, i === 0 ? commands : [], simConfig);
    prevWorld = world;
    world = result.world;
    steps += 1;
    if (i === 0) consumedCommands = commands.length;
    events.push(...result.events);

    if (world.paused) {
      clock = createClock();
      alpha = 1;
      break;
    }
  }

  return { host: { prevWorld, currWorld: world, clock, alpha }, events, steps, consumedCommands };
}
