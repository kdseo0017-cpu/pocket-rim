/**
 * PR-W3-2A stage ③ colonist combat movement (WLD-134 gear swap · formation slot, WLD-137 / ORD-48 evacuation).
 * 개편 R5: power-panel lever operator selection, gear swap / return and formation movement.
 * SSOT: docs/spec/world.md §4-14 / §4-22. Runs right before the work assignment (step.ts stage 3).
 */

import { getAccessTiles, getBuildingFootprint, toIndex, toTilePos } from '../map';
import type { BuildingId, BuildingInstance, TileIndex } from '../map/types';
import { findPathToAny } from '../pathfinding';
import { getEvacuationZone, isDrafted } from './combatGating';
import { cancelJob, isColonistAble, setJob, setMovementPath, tileOf } from './jobPrimitives';
import { hasCompletedPowerPanel, isGearReleaseImmediate } from './lockerWorld';
import type { ColonistId, Job, SimConfig, WorldState } from './types';

/** Starts (or keeps) a move job toward `goals`; false = unreachable (nothing changes). */
function moveToward(
  world: WorldState,
  colonistId: ColonistId,
  goals: readonly TileIndex[],
): { readonly world: WorldState; readonly moving: boolean } {
  const job = world.jobById[colonistId] ?? null;
  if (job !== null && job.kind === 'move' && goals.includes(job.goal)) return { world, moving: true };
  const path = findPathToAny(world.nav, tileOf(world, colonistId), goals);
  const goal = path[path.length - 1];
  if (goal === undefined) return { world, moving: false };
  let result = cancelJob(world, colonistId);
  result = setJob(result, colonistId, { kind: 'move', reservedKey: null, goal });
  result = setMovementPath(result, colonistId, path);
  return { world: result, moving: true };
}

/** Tiles inside a completed building's footprint. */
export function buildingFootprint(world: WorldState, building: BuildingInstance, config: SimConfig): readonly TileIndex[] {
  return (
    getBuildingFootprint(
      world.map,
      building.kind,
      toTilePos(world.map.width, building.anchorTile),
      building.rotation,
      config.build,
    ) ?? []
  );
}

/** WLD-134 access tiles (MAP-54) of every completed combat locker (`combatWorld.lockerKinds`). */
export function lockerAccessTiles(world: WorldState, config: SimConfig): readonly TileIndex[] {
  const tiles = new Set<TileIndex>();
  const lockers = Object.values(world.map.buildingsById)
    .filter((b) => config.combatWorld.lockerKinds.includes(b.kind))
    .sort((a, b) => a.id - b.id);
  for (const b of lockers) {
    const footprint = buildingFootprint(world, b, config);
    for (const t of getAccessTiles(world.map, footprint, config.map, config.build)) tiles.add(t);
  }
  return [...tiles].sort((a, b) => a - b);
}

/** Access tiles of one building (empty when the building vanished). */
export function buildingAccessTiles(world: WorldState, building: BuildingInstance, config: SimConfig): readonly TileIndex[] {
  return getAccessTiles(world.map, buildingFootprint(world, building, config), config.map, config.build);
}

interface LockerChoice {
  readonly lockerId: BuildingId;
  readonly path: readonly TileIndex[];
  readonly reachable: boolean;
}

/** Nearest walkable locker access tile for `fromTile` (ties: lower building id). No locker => null. */
export function nearestLockerFor(world: WorldState, config: SimConfig, fromTile: TileIndex): LockerChoice | null {
  const lockers = Object.values(world.map.buildingsById)
    .filter((b) => config.combatWorld.lockerKinds.includes(b.kind))
    .sort((a, b) => a.id - b.id);
  if (lockers.length === 0) return null;
  let best: LockerChoice | null = null;
  let fallback: LockerChoice | null = null;
  for (const locker of lockers) {
    const access = buildingAccessTiles(world, locker, config);
    if (access.length === 0) continue;
    if (access.includes(fromTile)) return { lockerId: locker.id, path: [], reachable: true };
    const path = findPathToAny(world.nav, fromTile, access);
    if (path.length > 0) {
      if (best === null || path.length < best.path.length) best = { lockerId: locker.id, path, reachable: true };
    } else if (fallback === null) {
      fallback = { lockerId: locker.id, path: [], reachable: false };
    }
  }
  return best ?? fallback;
}

/** Clears the deployment `needsGearSwap` flag of a colonist. */
export function clearGearSwap(world: WorldState, colonistId: ColonistId): WorldState {
  const deployment = world.battleFormation.deployment;
  if (!deployment.some((d) => d.colonistId === colonistId && d.needsGearSwap)) return world;
  return {
    ...world,
    battleFormation: {
      ...world.battleFormation,
      deployment: deployment.map((d) =>
        d.colonistId === colonistId && d.needsGearSwap ? { ...d, needsGearSwap: false } : d,
      ),
    },
  };
}

/** Sets the colonist's worn weapon / armour and the geared flag. */
export function setColonistGear(
  world: WorldState,
  colonistId: ColonistId,
  weapon: import('../combat/types').WeaponId,
  armor: readonly import('../combat/types').ArmorId[],
  geared: boolean,
): WorldState {
  const cs = world.combat.colonistById[colonistId];
  if (cs === undefined) return world;
  return {
    ...world,
    combat: {
      ...world.combat,
      colonistById: { ...world.combat.colonistById, [colonistId]: { ...cs, weapon, armor: [...armor] } },
      gearedById: { ...world.combat.gearedById, [colonistId]: geared },
    },
  };
}

/** WLD-205 wounded / resting immediate release: loadout restored, geared false (no locker trip). */
export function releaseGearImmediately(world: WorldState, colonistId: ColonistId, config: SimConfig): WorldState {
  const job = world.jobById[colonistId] ?? null;
  let result = world;
  if (job !== null && (job.kind === 'gearSwap' || job.kind === 'gearReturn' || job.kind === 'operateLever')) {
    result = cancelJob(result, colonistId);
  }
  if (result.combat.gearedById[colonistId] !== true) return result;
  const loadout = config.combatWorld.colonistLoadout;
  result = setColonistGear(result, colonistId, loadout.weapon, loadout.armor, false);
  return clearGearSwap(result, colonistId);
}

/** Starts (or restarts) a gearSwap job for a colonist that must change at a locker. */
export function startGearSwapForColonist(world: WorldState, colonistId: ColonistId, config: SimConfig): WorldState {
  const here = tileOf(world, colonistId);
  if (here < 0) return world;
  const choice = nearestLockerFor(world, config, here);
  if (choice === null) return world;
  let result = cancelJob(world, colonistId);
  const job: Job = {
    kind: 'gearSwap',
    reservedKey: null,
    lockerId: choice.lockerId,
    stage: 'travel',
    workDone: 0,
  };
  result = setJob(result, colonistId, job);
  if (choice.reachable) result = setMovementPath(result, colonistId, choice.path);
  return result;
}

/** WLD-205: healthy undrafted geared colonist returns the gear at the nearest locker (unreachable => immediate). */
export function ensureGearReturnForColonist(world: WorldState, colonistId: ColonistId, config: SimConfig): WorldState {
  if (world.combat.gearedById[colonistId] !== true) return world;
  if (isGearReleaseImmediate(world, config, colonistId)) return releaseGearImmediately(world, colonistId, config);
  const here = tileOf(world, colonistId);
  if (here < 0) return releaseGearImmediately(world, colonistId, config);
  const existing = world.jobById[colonistId] ?? null;
  if (existing !== null && existing.kind === 'gearReturn' && world.map.buildingsById[existing.lockerId] !== undefined) {
    return world;
  }
  const choice = nearestLockerFor(world, config, here);
  if (choice === null || !choice.reachable) return releaseGearImmediately(world, colonistId, config);
  let result = cancelJob(world, colonistId);
  result = setJob(result, colonistId, {
    kind: 'gearReturn',
    reservedKey: null,
    lockerId: choice.lockerId,
    stage: 'travel',
    workDone: 0,
  });
  result = setMovementPath(result, colonistId, choice.path);
  return result;
}

/** Cancels an old lever operator's job when a request is replaced or cleared. */
function cancelLeverOperator(world: WorldState, operatorId: ColonistId | null): WorldState {
  if (operatorId === null) return world;
  const job = world.jobById[operatorId] ?? null;
  if (job !== null && job.kind === 'operateLever') return cancelJob(world, operatorId);
  return world;
}

/**
 * WLD-202 lever request. target === combatPowerMode clears a pending request. Without a completed power panel no
 * request is created. Replacing a request releases the old operator.
 */
export function requestLever(
  world: WorldState,
  target: boolean,
  source: 'muster' | 'dismiss' | 'manual',
  config: SimConfig,
): WorldState {
  const prev = world.combat.powerLever;
  if (target === world.combat.combatPowerMode) {
    if (prev === null) return world;
    let result = cancelLeverOperator(world, prev.operatorId);
    result = { ...result, combat: { ...result.combat, powerLever: null } };
    return result;
  }
  if (!hasCompletedPowerPanel(world, config)) return world;
  if (prev !== null && prev.target === target && prev.source === source) return world;
  let result = cancelLeverOperator(world, prev?.operatorId ?? null);
  result = {
    ...result,
    combat: {
      ...result.combat,
      powerLever: { target, source, operatorId: null },
    },
  };
  return result;
}

/** WLD-202 stage-3 lever worker selection (muster: non-combatant first, else drafted; dismiss/manual: non-drafted). */
function runLeverStage3(world: WorldState, config: SimConfig): WorldState {
  const request = world.combat.powerLever;
  if (request === null) return world;
  const panels = Object.values(world.map.buildingsById)
    .filter((b) => config.combatWorld.powerPanelKinds.includes(b.kind))
    .sort((a, b) => a.id - b.id);
  const panel = panels[0];
  if (panel === undefined) return world;

  if (request.operatorId !== null) {
    const id = request.operatorId;
    const job = world.jobById[id] ?? null;
    if (
      world.colonistIds.includes(id) &&
      isColonistAble(world, id, config) &&
      job !== null &&
      job.kind === 'operateLever' &&
      job.panelId === panel.id
    ) {
      return world;
    }
  }
  let result = cancelLeverOperator(world, request.operatorId);
  const access = buildingAccessTiles(result, panel, config);
  if (access.length === 0) {
    return result.combat.powerLever?.operatorId === null
      ? result
      : { ...result, combat: { ...result.combat, powerLever: { ...request, operatorId: null } } };
  }

  const reach = (id: ColonistId): { len: number; path: readonly TileIndex[] } | null => {
    if (!result.colonistIds.includes(id)) return null;
    if (!isColonistAble(result, id, config)) return null;
    if ((result.lifeById[id] ?? 'active') !== 'active') return null;
    const from = tileOf(result, id);
    if (from < 0) return null;
    if (access.includes(from)) return { len: 0, path: [] };
    const path = findPathToAny(result.nav, from, access);
    return path.length > 0 ? { len: path.length, path } : null;
  };
  const bestOf = (ids: readonly ColonistId[]): { id: ColonistId; path: readonly TileIndex[] } | null => {
    let best: { id: ColonistId; len: number; path: readonly TileIndex[] } | null = null;
    for (const id of ids) {
      const r = reach(id);
      if (r === null) continue;
      if (best === null || r.len < best.len) best = { id, len: r.len, path: r.path };
    }
    return best === null ? null : { id: best.id, path: best.path };
  };

  const drafted = new Set(result.battleFormation.drafted);
  const ableActive = result.colonistIds.filter((id) => reach(id) !== null);
  const nonCombatants = ableActive.filter(
    (id) => !drafted.has(id) && result.activityPolicyById[id] !== 'convalesce',
  );
  let chosen: { id: ColonistId; path: readonly TileIndex[] } | null;
  if (request.source === 'muster') {
    chosen = bestOf(nonCombatants) ?? bestOf(ableActive);
  } else {
    const nonDrafted = ableActive.filter((id) => !drafted.has(id));
    chosen = bestOf(nonDrafted) ?? bestOf(ableActive);
  }
  if (chosen === null) {
    return result.combat.powerLever?.operatorId === null
      ? result
      : { ...result, combat: { ...result.combat, powerLever: { ...request, operatorId: null } } };
  }
  const operatorId = chosen.id;
  result = cancelJob(result, operatorId);
  result = {
    ...result,
    reservations: { ...result.reservations, [`lever:${panel.id}`]: operatorId },
    jobById: {
      ...result.jobById,
      [operatorId]: {
        kind: 'operateLever',
        reservedKey: `lever:${panel.id}`,
        panelId: panel.id,
        stage: 'travel',
        workDone: 0,
      },
    },
    movementById: { ...result.movementById, [operatorId]: { path: chosen.path } },
    combat: { ...result.combat, powerLever: { ...request, operatorId } },
  };
  return result;
}

/**
 * 개편 R8 정정 (WLD-205): jobs the stage-3 return does not cancel — the return follows once they end. Each is
 * re-assigned by another layer in the same tick (AI-25 meal / sleep, WLD-137 · 173 care dispatch, WLD-137 evacuation
 * move or a player move order — AI-25 step 2), so cancelling it flipped the job inside every tick and the WLD-154
 * rampart edge wait restarted for good.
 */
const GEAR_RETURN_WAITS_FOR: ReadonlySet<Job['kind']> = new Set<Job['kind']>(['eat', 'sleep', 'feed', 'tend', 'rescue', 'move']);

/**
 * WLD-205 stage-3 return: every undrafted able geared colonist heads to a locker (or is released immediately). 개편 R8
 * (batch-sim finding): a running meal / sleep finishes first — cancelling it here while the AI-25 need layer restarts it
 * the same tick flipped the job every tick (the WLD-154 rampart edge wait never ran out → starved / exhausted on a wall).
 */
function runGearReturnStage3(world: WorldState, config: SimConfig): WorldState {
  let result = world;
  for (const id of world.colonistIds) {
    if (isDrafted(result, id)) continue;
    if (result.combat.gearedById[id] !== true) continue;
    const job = result.jobById[id] ?? null;
    if (job !== null && job.kind === 'operateLever') continue;
    if (job !== null && GEAR_RETURN_WAITS_FOR.has(job.kind)) {
      // R8 review B2: the injured are still released at once (WLD-205 — no job is cancelled by an immediate release).
      if (isGearReleaseImmediate(result, config, id)) result = releaseGearImmediately(result, id, config);
      continue;
    }
    result = ensureGearReturnForColonist(result, id, config);
  }
  return result;
}

/** WLD-203 formation moves: gear swap at the nearest locker first, then the formation slot. */
function runFormationMoves(world: WorldState, config: SimConfig): WorldState {
  let result = world;
  for (const colonistId of world.colonistIds) {
    if (!isDrafted(result, colonistId) || !isColonistAble(result, colonistId, config)) continue;
    const deployed = result.battleFormation.deployment.find((d) => d.colonistId === colonistId);
    if (deployed === undefined) continue;
    if (result.combat.colonistById[colonistId] === undefined) continue;

    if (deployed.needsGearSwap && result.combat.gearedById[colonistId] !== true) {
      const existing = result.jobById[colonistId] ?? null;
      if (existing !== null && existing.kind === 'gearSwap') {
        if (result.map.buildingsById[existing.lockerId] === undefined) {
          result = startGearSwapForColonist(result, colonistId, config);
        }
      } else {
        result = startGearSwapForColonist(result, colonistId, config);
      }
      continue;
    }
    if (deployed.needsGearSwap && result.combat.gearedById[colonistId] === true) {
      result = clearGearSwap(result, colonistId);
    }

    const slot = toIndex(result.map.width, deployed.tile.x, deployed.tile.y);
    if (tileOf(result, colonistId) === slot) continue;
    result = moveToward(result, colonistId, [slot]).world;
  }
  return result;
}

/** Last tile of the colonist's current path, or null when it is not moving. */
function pathEnd(world: WorldState, colonistId: ColonistId): TileIndex | null {
  const path = world.movementById[colonistId]?.path ?? [];
  return path[path.length - 1] ?? null;
}

/**
 * WLD-137 / ORD-48 evacuation with a non-empty safe zone, non-drafted able colonists: outside the zone → cancel and
 * move to the nearest zone tile (path length); inside → any job heading out of the zone is cancelled (activity
 * radius). `enterZone = false` only re-applies the inside check (after the work assignment).
 */
export function enforceEvacuation(world: WorldState, config: SimConfig, enterZone: boolean): WorldState {
  const zone = getEvacuationZone(world);
  if (zone === null) return world;
  const zoneTiles = [...zone].sort((a, b) => a - b);
  let result = world;
  for (const colonistId of world.colonistIds) {
    if (isDrafted(result, colonistId) || !isColonistAble(result, colonistId, config)) continue;
    const here = tileOf(result, colonistId);
    if (!zone.has(here)) {
      if (enterZone) result = moveToward(result, colonistId, zoneTiles).world;
      continue;
    }
    const end = pathEnd(result, colonistId);
    if (end !== null && !zone.has(end)) result = cancelJob(result, colonistId);
  }
  return result;
}

/** WLD-132 ③ colonist combat movement: lever operator, gear return, formation (gear swap, slot), then evacuation. */
export function runColonistCombatMoves(world: WorldState, config: SimConfig): WorldState {
  let result = runLeverStage3(world, config);
  result = runGearReturnStage3(result, config);
  result = runFormationMoves(result, config);
  return enforceEvacuation(result, config, true);
}
