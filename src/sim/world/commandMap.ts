import { isBerryReady } from "../food";
import { initialFreshness } from "../items";
import {
  addZoneTiles,
  blueprintKey,
  cancelBlueprints,
  cancelDesignations,
  createZone,
  deleteZone,
  designate,
  getUpgradeTarget,
  isBuildingKind,
  isTilePassable,
  isValidZoneSettings,
  placeBlueprints,
  placeBuildingBlueprint,
  placeUpgradeBlueprints,
  removeZoneTiles,
  RESOURCE_IDS,
  toIndex,
  toTilePos,
  undoLastPlacement,
} from "../map";
import { canReachRegion, findPath } from "../pathfinding";
import { isBuildingUnlocked } from "../research";
import { reject } from "./commandUtils";
import {
  cancelJob,
  dropItem,
  isColonistAble,
  isGrowingZoneTile,
  tileOf,
  withMap,
} from "./jobPrimitives";
import { getStockpileZoneAt, stockpileAccepts } from "./supply";
import type {
  ColonistId,
  Job,
  SimCommand,
  SimConfig,
  SimEventDraft,
  WorldState,
} from "./types";

/** W2-4.5 ②: does an edited zone leave this job without a valid target / destination? */
function isStaleZoneJob(
  world: WorldState,
  colonistId: ColonistId,
  job: Job,
  config: SimConfig,
): boolean {
  if (job.kind === "sow")
    return !isGrowingZoneTile(world, job.target, job.crop);
  if (job.kind === "unload") {
    const zone = getStockpileZoneAt(world, job.tile);
    return zone === null || !stockpileAccepts(zone, job.itemKind, config);
  }
  if (job.kind === "haul") {
    if (job.destination.kind !== "slot") return false;
    const kind =
      job.stage === "toItem"
        ? world.items[job.itemId]?.itemKind
        : (world.carryById[colonistId] ?? null)?.itemKind;
    if (kind === undefined) return false;
    const zone = getStockpileZoneAt(world, job.destination.tile);
    return zone === null || !stockpileAccepts(zone, kind, config);
  }
  return false;
}

/** W2-4.5 ②: after a zone edit, cancel every sow / haul(slot) / unload the new map no longer supports. */
export function cancelStaleZoneJobs(
  world: WorldState,
  config: SimConfig,
): WorldState {
  let result = world;
  for (const colonistId of world.colonistIds) {
    const job = result.jobById[colonistId] ?? null;
    if (job === null) continue;
    if (!isStaleZoneJob(result, colonistId, job, config)) continue;
    result = cancelJob(result, colonistId);
  }
  return result;
}

export function applyMoveColonist(
  world: WorldState,
  command: Extract<SimCommand, { type: "moveColonist" }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  const { colonistId, x, y } = command;
  if (!world.colonistIds.includes(colonistId)) {
    reject(world, command.type, "unknownColonist", events);
    return world;
  }
  if (!isColonistAble(world, colonistId, config)) {
    reject(world, command.type, "colonistUnavailable", events);
    return world;
  }
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x >= world.map.width ||
    y >= world.map.height
  ) {
    reject(world, command.type, "outOfBounds", events);
    return world;
  }
  const goal = toIndex(world.map.width, x, y);
  if (!isTilePassable(world.map, goal, config.map, config.build)) {
    reject(world, command.type, "impassable", events);
    return world;
  }
  const colonistTile = tileOf(world, colonistId);
  // PR-R WLD-52 / WLD-153: one-way reach is enough for a move order (PTH-11 — no way back needed).
  const region = world.nav.regionByTile[colonistTile] ?? -1;
  if (
    region < 0 ||
    !canReachRegion(
      world.nav.regionGraph,
      region,
      world.nav.regionByTile[goal] ?? -1,
    )
  ) {
    reject(world, command.type, "unreachable", events);
    return world;
  }

  const result = cancelJob(world, colonistId);
  return {
    ...result,
    jobById: {
      ...result.jobById,
      [colonistId]: { kind: "move", reservedKey: null, goal },
    },
    movementById: {
      ...result.movementById,
      [colonistId]: { path: findPath(result.nav, colonistTile, goal) },
    },
  };
}

/**
 * PR-S S2 WLD-157 `upgradeStructures`: MAP-78 placeUpgradeBlueprints. Placed tiles report blueprintPlaced with the next
 * tier; rejections report blueprintRejected whose `structure` is the tile's building-layer structure (null on an empty
 * or out-of-grid tile — 1B interpretation). A next tier with an unfinished requiredResearch rejects the whole command
 * like WLD-139 (wood / stone tiers have none; the steel tier rampartSteel / gateSteel needs baseDefense — 2026-12-14).
 */
export function applyUpgradeCommand(
  world: WorldState,
  command: Extract<SimCommand, { type: "upgradeStructures" }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  const { width, height } = world.map;
  const inGrid = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < width && y < height;
  const kindAt = (x: number, y: number) =>
    inGrid(x, y)
      ? (world.map.structures.building[toIndex(width, x, y)] ?? null)
      : null;
  for (const tile of command.tiles) {
    const current = kindAt(tile.x, tile.y);
    const target =
      current === null ? null : getUpgradeTarget(current, config.build);
    if (
      target !== null &&
      !isBuildingUnlocked(
        world.research,
        config.build.structures[target].requiredResearch ?? null,
      )
    ) {
      reject(world, command.type, "researchLocked", events);
      return world;
    }
  }
  const placed = placeUpgradeBlueprints(world.map, command.tiles, config.build);
  const result = withMap(world, placed.map);
  for (const key of placed.placed) {
    const blueprint = result.map.blueprints[key];
    if (blueprint === undefined || isBuildingKind(blueprint.kind)) continue;
    const pos = toTilePos(width, blueprint.tile);
    events.push({
      tick: result.tick,
      kind: "blueprintPlaced",
      causeKey: "labor",
      payload: { structure: blueprint.kind, x: pos.x, y: pos.y },
    });
  }
  for (const rejected of placed.rejected) {
    events.push({
      tick: result.tick,
      kind: "blueprintRejected",
      causeKey: "labor",
      payload: {
        structure: kindAt(rejected.tile.x, rejected.tile.y),
        x: rejected.tile.x,
        y: rejected.tile.y,
        reason: rejected.reason,
      },
    });
  }
  return result;
}

export function applyBlueprintCommand(
  world: WorldState,
  command: Extract<
    SimCommand,
    { type: "placeBlueprints" | "cancelBlueprints" | "undoLastPlacement" }
  >,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  if (command.type === "placeBlueprints") {
    // WLD-139 (PR-W3-2A): a structure with an unfinished requiredResearch (MAP-20) rejects the whole command.
    if (
      !isBuildingUnlocked(
        world.research,
        config.build.structures[command.structure].requiredResearch ?? null,
      )
    ) {
      reject(world, command.type, "researchLocked", events);
      return world;
    }
    // PR-S S2 WLD-157: the outward choice goes to MAP-21 / MAP-77 (ignored for non-fortification kinds).
    const placed = placeBlueprints(
      world.map,
      command.structure,
      command.tiles,
      config.map,
      config.build,
      command.outward,
    );
    let result = withMap(world, placed.map);
    for (const key of placed.placed) {
      const blueprint = result.map.blueprints[key];
      if (blueprint === undefined) continue;
      const pos = toTilePos(result.map.width, blueprint.tile);
      events.push({
        tick: result.tick,
        kind: "blueprintPlaced",
        causeKey: "labor",
        payload: { structure: command.structure, x: pos.x, y: pos.y },
      });
    }
    for (const rejected of placed.rejected) {
      events.push({
        tick: result.tick,
        kind: "blueprintRejected",
        causeKey: "labor",
        payload: {
          structure: command.structure,
          x: rejected.tile.x,
          y: rejected.tile.y,
          reason: rejected.reason,
        },
      });
    }
    return result;
  }

  const cancelled =
    command.type === "cancelBlueprints"
      ? cancelBlueprints(world.map, command.tiles, config.build)
      : undoLastPlacement(world.map, config.build);
  let result = withMap(world, cancelled.map);
  for (const blueprint of cancelled.cancelled) {
    const pos = toTilePos(result.map.width, blueprint.tile);
    events.push({
      tick: result.tick,
      kind: "blueprintCancelled",
      causeKey: "labor",
      payload: { structure: blueprint.kind, x: pos.x, y: pos.y },
    });
    for (const resource of RESOURCE_IDS) {
      const amount = blueprint.delivered[resource] ?? 0;
      if (amount > 0) {
        result = dropItem(
          result,
          resource,
          amount,
          blueprint.tile,
          initialFreshness(resource, config.item),
        );
      }
    }
    const layer = isBuildingKind(blueprint.kind)
      ? "building"
      : config.build.structures[blueprint.kind].layer;
    const holder =
      result.reservations["blueprint:" + blueprintKey(layer, blueprint.tile)];
    if (holder !== undefined) result = cancelJob(result, holder);
  }
  // WLD-158 ③ (MAP-82 ⑤): a job holding a withdrawn auto clear designation loses its target (WLD-51).
  for (const tile of cancelled.withdrawn) {
    const holder = result.reservations["designation:" + tile];
    if (holder !== undefined) result = cancelJob(result, holder);
  }
  return result;
}

export function applyPlaceBuilding(
  world: WorldState,
  command: Extract<SimCommand, { type: "placeBuilding" }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  const required = config.build.buildings[command.building].requiredResearch;
  if (!isBuildingUnlocked(world.research, required)) {
    events.push({
      tick: world.tick,
      kind: "buildingRejected",
      causeKey: "labor",
      payload: {
        building: command.building,
        x: command.x,
        y: command.y,
        rotation: command.rotation,
        reason: "researchLocked",
      },
    });
    return world;
  }
  const placed = placeBuildingBlueprint(
    world.map,
    command.building,
    { x: command.x, y: command.y },
    command.rotation,
    config.map,
    config.build,
  );
  const result = withMap(world, placed.map);
  if (placed.placed !== null) {
    events.push({
      tick: result.tick,
      kind: "blueprintPlaced",
      causeKey: "labor",
      payload: { structure: command.building, x: command.x, y: command.y },
    });
  } else if (placed.rejected !== null) {
    events.push({
      tick: result.tick,
      kind: "buildingRejected",
      causeKey: "labor",
      payload: {
        building: command.building,
        x: command.x,
        y: command.y,
        rotation: command.rotation,
        reason: placed.rejected,
      },
    });
  }
  return result;
}

export function applyZoneCommand(
  world: WorldState,
  command: Extract<
    SimCommand,
    { type: "createZone" | "addZoneTiles" | "removeZoneTiles" | "deleteZone" }
  >,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  switch (command.type) {
    case "createZone": {
      if (!isValidZoneSettings(command.zone)) {
        reject(world, command.type, "invalidZoneSettings", events);
        return world;
      }
      const created = createZone(
        world.map,
        command.zone,
        command.tiles,
        config.map,
        config.build,
      );
      const result = withMap(world, created.map);
      for (const rejected of created.rejected) {
        events.push({
          tick: result.tick,
          kind: "zoneTileRejected",
          causeKey: "labor",
          payload: {
            zoneId: null,
            x: rejected.tile.x,
            y: rejected.tile.y,
            reason: rejected.reason,
          },
        });
      }
      if (created.zoneId !== null) {
        const zone = result.map.zonesById[created.zoneId];
        if (zone !== undefined) {
          events.push({
            tick: result.tick,
            kind: "zoneCreated",
            causeKey: "labor",
            payload: {
              zoneId: zone.id,
              zone: command.zone.kind,
              tileCount: zone.tiles.length,
            },
          });
        }
      }
      return result;
    }
    case "addZoneTiles": {
      if (world.map.zonesById[command.zoneId] === undefined) {
        reject(world, command.type, "unknownZone", events);
        return world;
      }
      const added = addZoneTiles(
        world.map,
        command.zoneId,
        command.tiles,
        config.map,
        config.build,
      );
      const result = withMap(world, added.map);
      for (const rejected of added.rejected) {
        events.push({
          tick: result.tick,
          kind: "zoneTileRejected",
          causeKey: "labor",
          payload: {
            zoneId: command.zoneId,
            x: rejected.tile.x,
            y: rejected.tile.y,
            reason: rejected.reason,
          },
        });
      }
      return result;
    }
    case "removeZoneTiles": {
      if (world.map.zonesById[command.zoneId] === undefined) {
        reject(world, command.type, "unknownZone", events);
        return world;
      }
      return cancelStaleZoneJobs(
        withMap(
          world,
          removeZoneTiles(world.map, command.zoneId, command.tiles).map,
        ),
        config,
      );
    }
    case "deleteZone": {
      if (world.map.zonesById[command.zoneId] === undefined) {
        reject(world, command.type, "unknownZone", events);
        return world;
      }
      return cancelStaleZoneJobs(
        withMap(world, deleteZone(world.map, command.zoneId)),
        config,
      );
    }
  }
}

export function applyDesignationCommand(
  world: WorldState,
  command: Extract<
    SimCommand,
    { type: "designateHarvest" | "cancelDesignations" }
  >,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  if (command.type === "designateHarvest") {
    const designated = designate(
      world.map,
      command.designation,
      command.tiles,
      config.map,
    );
    let result = withMap(world, designated.map);
    for (const rejected of designated.rejected) {
      events.push({
        tick: result.tick,
        kind: "designationRejected",
        causeKey: "labor",
        payload: {
          designation: command.designation,
          x: rejected.tile.x,
          y: rejected.tile.y,
          reason: rejected.reason,
        },
      });
    }
    if (command.designation === "forage") {
      // FOOD-20 / MAP-24: a bush still regrowing is rejected after the map checks pass; remove its designation.
      const regrowing = command.tiles.filter((pos) => {
        const tile = toIndex(result.map.width, pos.x, pos.y);
        if (tile < 0 || tile >= result.map.width * result.map.height)
          return false;
        if (world.map.designations[String(tile)] !== undefined) return false;
        const designation = result.map.designations[String(tile)];
        if (designation === undefined || designation.kind !== "forage")
          return false;
        return !isBerryReady(world.berryRegrowByTile, tile, world.tick);
      });
      if (regrowing.length > 0) {
        result = withMap(result, cancelDesignations(result.map, regrowing).map);
        for (const pos of regrowing) {
          events.push({
            tick: result.tick,
            kind: "designationRejected",
            causeKey: "labor",
            payload: {
              designation: command.designation,
              x: pos.x,
              y: pos.y,
              reason: "regrowing",
            },
          });
        }
      }
    }
    return result;
  }

  const cancelled = cancelDesignations(world.map, command.tiles);
  let result = withMap(world, cancelled.map);
  for (const tile of cancelled.removed) {
    const holder = result.reservations["designation:" + tile];
    if (holder !== undefined) result = cancelJob(result, holder);
  }
  return result;
}
