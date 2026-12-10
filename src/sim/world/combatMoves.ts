/**
 * PR-W3-2A stage ③ colonist combat movement (WLD-134 gear swap · formation slot, WLD-137 / ORD-48 evacuation).
 * SSOT: docs/spec/world.md §4-14. Runs right before the work assignment (step.ts stage 3).
 */

import { getAccessTiles, getBuildingFootprint, toIndex, toTilePos } from '../map';
import type { TileIndex } from '../map/types';
import { findPathToAny } from '../pathfinding';
import { getEvacuationZone, isDrafted } from './combatGating';
import { cancelJob, isColonistAble, setJob, setMovementPath, tileOf } from './jobPrimitives';
import type { ColonistId, SimConfig, WorldState } from './types';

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

/** WLD-134 access tiles (MAP-54) of every completed combat locker (`combatWorld.lockerKinds`). */
export function lockerAccessTiles(world: WorldState, config: SimConfig): readonly TileIndex[] {
  const tiles = new Set<TileIndex>();
  const lockers = Object.values(world.map.buildingsById)
    .filter((b) => config.combatWorld.lockerKinds.includes(b.kind))
    .sort((a, b) => a.id - b.id);
  for (const b of lockers) {
    const footprint = getBuildingFootprint(
      world.map,
      b.kind,
      toTilePos(world.map.width, b.anchorTile),
      b.rotation,
      config.build,
    );
    if (footprint === null) continue;
    for (const t of getAccessTiles(world.map, footprint, config.map, config.build)) tiles.add(t);
  }
  return [...tiles].sort((a, b) => a - b);
}

function clearGearSwap(world: WorldState, colonistId: ColonistId): WorldState {
  const deployment = world.battleFormation.deployment.map((d) =>
    d.colonistId === colonistId && d.needsGearSwap ? { ...d, needsGearSwap: false } : d,
  );
  return { ...world, battleFormation: { ...world.battleFormation, deployment } };
}

/**
 * WLD-134 deployed colonists: needsGearSwap → the nearest locker access tile (path length), stay gearSwapTicks,
 * then weapon / armor = the combat outfit and needsGearSwap = false; then the formation slot. Individually drafted
 * colonists without a slot hold position (player move orders only). No reachable locker → the swap is skipped.
 */
function runFormationMoves(world: WorldState, config: SimConfig): WorldState {
  let result = world;
  for (const colonistId of world.colonistIds) {
    if (!isDrafted(result, colonistId) || !isColonistAble(result, colonistId, config)) continue;
    const deployed = result.battleFormation.deployment.find((d) => d.colonistId === colonistId);
    if (deployed === undefined) continue;
    const combat = result.combat.colonistById[colonistId];
    if (combat === undefined) continue;

    if (combat.gearSwapTicksLeft !== null) {
      const left = combat.gearSwapTicksLeft - 1;
      const outfit = combat.combatOutfit;
      const next =
        left > 0
          ? { ...combat, gearSwapTicksLeft: left }
          : {
              ...combat,
              gearSwapTicksLeft: null,
              weapon: outfit?.weapon ?? combat.weapon,
              armor: outfit === null ? combat.armor : [...outfit.armor],
            };
      result = {
        ...result,
        combat: { ...result.combat, colonistById: { ...result.combat.colonistById, [colonistId]: next } },
      };
      if (left <= 0) result = clearGearSwap(result, colonistId);
      continue;
    }

    const here = tileOf(result, colonistId);
    if (deployed.needsGearSwap) {
      const goals = lockerAccessTiles(result, config);
      if (goals.includes(here)) {
        result = cancelJob(result, colonistId);
        result = {
          ...result,
          combat: {
            ...result.combat,
            colonistById: {
              ...result.combat.colonistById,
              [colonistId]: { ...combat, gearSwapTicksLeft: config.combatWorld.gearSwapTicks },
            },
          },
        };
        continue;
      }
      const moved = moveToward(result, colonistId, goals);
      if (moved.moving) {
        result = moved.world;
        continue;
      }
      result = clearGearSwap(result, colonistId);
    }

    const slot = toIndex(result.map.width, deployed.tile.x, deployed.tile.y);
    if (here === slot) continue;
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

/** WLD-132 ③ colonist combat movement: formation (gear swap, slot), then evacuation. */
export function runColonistCombatMoves(world: WorldState, config: SimConfig): WorldState {
  return enforceEvacuation(runFormationMoves(world, config), config, true);
}
