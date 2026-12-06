/**
 * TMP-20 ~ TMP-27, TMP-31, TMP-40 indoor temperatures, thermal profile, devices and room status (headless, pure).
 *
 * Every balance number comes from the `TempConfig` / `BuildConfig` arguments. Inputs are never mutated; the
 * returned temperature record is a fresh object holding one entry per indoor room (`String(roomId)`).
 */

import { getEmbedSides } from '../map';
import type { BuildConfig, BuildingInstance, MapState, RoomInfo } from '../map/types';
import type {
  IndoorSummary,
  RoomSnapshot,
  RoomTempStatus,
  RoomThermal,
  TempConfig,
  TempHourConfig,
  TempHourInput,
} from './types';

/** Fixed 4-neighbour offsets: up (y-1), left (x-1), right (x+1), down (y+1) (ARCH-09). */
const DIRECTIONS: readonly (readonly [number, number])[] = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
];

/** Room id at `tile` (-1: outdoors, boundary, or out of range). */
function roomIdAt(map: MapState, tile: number): number {
  if (!Number.isInteger(tile) || tile < 0 || tile >= map.roomIdByTile.length) return -1;
  return map.roomIdByTile[tile] ?? -1;
}

/** In-grid tile `steps` steps from `tile` along (dx, dy), or -1. */
function stepTile(map: MapState, tile: number, dx: number, dy: number, steps: number): number {
  const x = tile % map.width;
  const y = (tile - x) / map.width;
  const nx = x + dx * steps;
  const ny = y + dy * steps;
  if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) return -1;
  return ny * map.width + nx;
}

function roomRecord(rooms: readonly RoomInfo[]): Record<number, RoomInfo> {
  const byId: Record<number, RoomInfo> = {};
  for (const room of rooms) byId[room.id] = room;
  return byId;
}

function isIndoorRoom(rooms: Readonly<Record<number, RoomInfo>>, id: number): boolean {
  const room = rooms[id];
  return room !== undefined && room.indoor;
}

/** The indoor room covering `tile`, or null. */
function indoorRoomAt(
  map: MapState,
  rooms: Readonly<Record<number, RoomInfo>>,
  tile: number,
): RoomInfo | null {
  const id = roomIdAt(map, tile);
  if (id < 0) return null;
  const room = rooms[id];
  return room !== undefined && room.indoor ? room : null;
}

/** TMP-25 the temperature at a tile: its indoor room's temperature, otherwise the outdoor temperature. */
export function temperatureAt(
  map: MapState,
  tile: number,
  roomTemps: Readonly<Record<string, number>>,
  outdoorTemp: number,
): number {
  const id = roomIdAt(map, tile);
  if (id < 0) return outdoorTemp;
  if (!isIndoorRoom(roomRecord(map.rooms), id)) return outdoorTemp;
  return roomTemps[String(id)] ?? outdoorTemp;
}

/**
 * TMP-21 the thermal profile of every indoor room (ascending id).
 *
 * Each room tile looks at its in-grid 4-neighbours outside the room (the boundary tile `b`), and the tile behind
 * it (`c`). Insulating objects / double walls count as insulated, doors to the outdoors as door edges, and
 * everything backed by another indoor room as an interior edge (not counted).
 */
export function computeRoomThermals(
  map: MapState,
  temp: TempConfig,
  build: BuildConfig,
): readonly RoomThermal[] {
  const rooms = roomRecord(map.rooms);
  const insulatingObjects = temp.insulation.insulatingObjects;
  const outerWallStructures = temp.insulation.outerWallStructures;

  const indoorRooms = map.rooms.filter((room) => room.indoor).slice().sort((a, b) => a.id - b.id);
  const result: RoomThermal[] = [];

  for (const room of indoorRooms) {
    let exposedEdges = 0;
    let insulatedEdges = 0;
    let doorEdges = 0;

    for (let tile = 0; tile < map.roomIdByTile.length; tile++) {
      if ((map.roomIdByTile[tile] ?? -1) !== room.id) continue;

      for (const [dx, dy] of DIRECTIONS) {
        const boundary = stepTile(map, tile, dx, dy, 1);
        if (boundary < 0) continue;
        if ((map.roomIdByTile[boundary] ?? -1) === room.id) continue;

        const boundaryObject = map.objects[boundary] ?? null;
        if (boundaryObject !== null && insulatingObjects.includes(boundaryObject)) {
          insulatedEdges++;
          continue;
        }

        const boundaryStructure = map.structures.building[boundary] ?? null;
        if (boundaryStructure !== null && build.structures[boundaryStructure].passable) {
          const behind = stepTile(map, boundary, dx, dy, 1);
          if (behind >= 0 && isIndoorRoom(rooms, roomIdAt(map, behind))) {
            // Door between two indoor rooms: airlock, interior edge.
          } else {
            doorEdges++;
          }
          continue;
        }

        const behind = stepTile(map, boundary, dx, dy, 1);
        if (behind < 0) {
          exposedEdges++;
          continue;
        }
        if (isIndoorRoom(rooms, roomIdAt(map, behind))) continue;

        const behindStructure = map.structures.building[behind] ?? null;
        const behindObject = map.objects[behind] ?? null;
        const doubleWall =
          (behindStructure !== null && outerWallStructures.includes(behindStructure)) ||
          (behindObject !== null && insulatingObjects.includes(behindObject));
        if (doubleWall) insulatedEdges++;
        else exposedEdges++;
      }
    }

    const conductance = Math.min(
      1,
      (exposedEdges * temp.insulation.wallSingle +
        insulatedEdges * temp.insulation.wallDouble +
        doorEdges * temp.insulation.door) /
        room.tileCount,
    );

    result.push({
      roomId: room.id,
      tileCount: room.tileCount,
      exposedEdges,
      insulatedEdges,
      doorEdges,
      conductance,
    });
  }

  return result;
}

/** TMP-31 the target °C of a heater / cooler (state slot when finite, else the kind's default). */
export function getDeviceTarget(building: BuildingInstance, temp: TempConfig): number {
  const slot = building.state.targetTemp;
  if (typeof slot === 'number' && Number.isFinite(slot)) return slot;
  const spec = temp.heaters[building.kind] ?? temp.coolers[building.kind];
  return spec !== undefined ? spec.defaultTarget : Number.NaN;
}

/** TMP-31 round to the command step and clamp to the target range; non-finite input => null. */
export function normalizeTargetTemperature(value: number, temp: TempConfig): number | null {
  if (!Number.isFinite(value)) return null;
  const { min, max, step } = temp.targetRange;
  const rounded = Math.round(value / step) * step;
  return Math.min(max, Math.max(min, rounded));
}

/** TMP-20 ~ TMP-24 one hourly indoor update. */
export function runTemperatureHour(
  input: TempHourInput,
  config: TempHourConfig,
): Readonly<Record<string, number>> {
  const { map, outdoorTemp, runningDeviceIds } = input;
  const { temp, build } = config;
  const rooms = roomRecord(map.rooms);

  // TMP-21/22 start from the previous temperatures and exchange with the outdoors.
  const temps: Record<string, number> = {};
  for (const thermal of computeRoomThermals(map, temp, build)) {
    const key = String(thermal.roomId);
    const previous = input.roomTemps[key] ?? outdoorTemp;
    temps[key] = previous + thermal.conductance * (outdoorTemp - previous);
  }

  // TMP-23 devices in ascending building id; side temperatures are read / written as they stand.
  const buildings = Object.values(map.buildingsById).slice().sort((a, b) => a.id - b.id);
  for (const building of buildings) {
    const heater = temp.heaters[building.kind];
    if (heater !== undefined) {
      if (runningDeviceIds.includes(building.id)) {
        const room = indoorRoomAt(map, rooms, building.anchorTile);
        if (room !== null) {
          const key = String(room.id);
          const current = temps[key] ?? outdoorTemp;
          const target = getDeviceTarget(building, temp);
          if (current < target) {
            temps[key] = current + Math.min(heater.output / room.tileCount, target - current);
          }
        }
      }
      continue;
    }

    const cooler = temp.coolers[building.kind];
    if (cooler !== undefined) {
      if (runningDeviceIds.includes(building.id)) {
        const sides = getEmbedSides(map, building.anchorTile, building.rotation);
        const front = indoorRoomAt(map, rooms, sides.front);
        const target = getDeviceTarget(building, temp);
        let removedHeat = 0;
        if (front !== null) {
          const key = String(front.id);
          const current = temps[key] ?? outdoorTemp;
          if (current > target) {
            const removed = Math.min(cooler.output / front.tileCount, current - target);
            temps[key] = current - removed;
            removedHeat = removed * front.tileCount;
          }
        } else {
          removedHeat = outdoorTemp > target ? cooler.output : 0;
        }

        const back = indoorRoomAt(map, rooms, sides.back);
        if (back !== null && (front === null || back.id !== front.id)) {
          const key = String(back.id);
          const current = temps[key] ?? outdoorTemp;
          temps[key] = current + (removedHeat * cooler.exhaustRatio) / back.tileCount;
        }
      }
      continue;
    }

    const vent = temp.vents[building.kind];
    if (vent !== undefined) {
      if (building.enabled) {
        const sides = getEmbedSides(map, building.anchorTile, building.rotation);
        const front = indoorRoomAt(map, rooms, sides.front);
        const back = indoorRoomAt(map, rooms, sides.back);

        if (front !== null && back !== null && front.id !== back.id) {
          const frontKey = String(front.id);
          const backKey = String(back.id);
          const frontTemp = temps[frontKey] ?? outdoorTemp;
          const backTemp = temps[backKey] ?? outdoorTemp;
          const delta = backTemp - frontTemp;
          const cap = (Math.abs(delta) * front.tileCount * back.tileCount) / (front.tileCount + back.tileCount);
          const moved = Math.sign(delta) * Math.min(vent.conductance * Math.abs(delta), cap);
          temps[frontKey] = frontTemp + moved / front.tileCount;
          temps[backKey] = backTemp - moved / back.tileCount;
        } else if (front === null || back === null) {
          // Exactly one side indoor: outdoor exchange. Same room on both sides / both outdoor: no effect.
          const room = front !== null ? front : back;
          if (room !== null) {
            const key = String(room.id);
            const current = temps[key] ?? outdoorTemp;
            const delta = outdoorTemp - current;
            const moved =
              Math.sign(delta) * Math.min(vent.conductance * Math.abs(delta), Math.abs(delta) * room.tileCount);
            temps[key] = current + moved / room.tileCount;
          }
        }
      }
      continue;
    }
  }

  return temps;
}

/** TMP-26 temperatures after a MAP-40 recomputation (tile-weighted mean of the previous room temperatures). */
export function inheritRoomTemperatures(
  prev: RoomSnapshot,
  prevTemps: Readonly<Record<string, number>>,
  next: RoomSnapshot,
  outdoorTemp: number,
): Readonly<Record<string, number>> {
  const prevRooms = roomRecord(prev.rooms);
  const nextRooms = roomRecord(next.rooms);
  const sums: Record<number, number> = {};
  const counts: Record<number, number> = {};

  for (let tile = 0; tile < next.roomIdByTile.length; tile++) {
    const nextId = next.roomIdByTile[tile] ?? -1;
    if (nextId < 0) continue;
    const nextRoom = nextRooms[nextId];
    if (nextRoom === undefined || !nextRoom.indoor) continue;

    let value = outdoorTemp;
    const prevId = tile < prev.roomIdByTile.length ? (prev.roomIdByTile[tile] ?? -1) : -1;
    if (prevId >= 0) {
      const prevRoom = prevRooms[prevId];
      if (prevRoom !== undefined && prevRoom.indoor) value = prevTemps[String(prevId)] ?? outdoorTemp;
    }

    sums[nextId] = (sums[nextId] ?? 0) + value;
    counts[nextId] = (counts[nextId] ?? 0) + 1;
  }

  const result: Record<string, number> = {};
  for (const room of next.rooms) {
    if (!room.indoor) continue;
    const count = counts[room.id] ?? 0;
    result[String(room.id)] = count > 0 ? (sums[room.id] ?? 0) / count : outdoorTemp;
  }
  return result;
}

/** TMP-27 indoor rooms of `next` with no tile that belonged to an indoor room of `prev` (ascending id). */
export function findFormedRooms(prev: RoomSnapshot, next: RoomSnapshot): readonly RoomInfo[] {
  const prevRooms = roomRecord(prev.rooms);
  const tilesByRoom: Record<number, number[]> = {};
  for (let tile = 0; tile < next.roomIdByTile.length; tile++) {
    const id = next.roomIdByTile[tile] ?? -1;
    if (id < 0) continue;
    const tiles = tilesByRoom[id];
    if (tiles === undefined) tilesByRoom[id] = [tile];
    else tiles.push(tile);
  }

  const formed: RoomInfo[] = [];
  for (const room of next.rooms) {
    if (!room.indoor) continue;
    const tiles = tilesByRoom[room.id] ?? [];
    let hadIndoorTile = false;
    for (const tile of tiles) {
      const prevId = tile < prev.roomIdByTile.length ? (prev.roomIdByTile[tile] ?? -1) : -1;
      if (prevId >= 0) {
        const prevRoom = prevRooms[prevId];
        if (prevRoom !== undefined && prevRoom.indoor) {
          hadIndoorTile = true;
          break;
        }
      }
    }
    if (!hadIndoorTile) formed.push(room);
  }
  return formed;
}

/** TMP-40 one room's status for the indoor summary dot. */
export function getRoomStatus(
  map: MapState,
  roomId: number,
  roomTemps: Readonly<Record<string, number>>,
  outdoorTemp: number,
  temp: TempConfig,
): RoomTempStatus {
  const rooms = roomRecord(map.rooms);
  const room = rooms[roomId];
  if (room === undefined || !room.indoor) return 'ok';

  const current = roomTemps[String(roomId)] ?? outdoorTemp;
  const { min, max } = temp.comfort;
  const { targetTolerance, dangerMargin } = temp.roomStatus;

  if (current < min - dangerMargin || current > max + dangerMargin) return 'danger';
  if (current < min || current > max) return 'warn';

  for (const building of Object.values(map.buildingsById)) {
    if (!building.enabled) continue;
    if (temp.heaters[building.kind] !== undefined) {
      const anchorRoom = indoorRoomAt(map, rooms, building.anchorTile);
      if (anchorRoom !== null && anchorRoom.id === roomId) {
        const target = getDeviceTarget(building, temp);
        if (current < target - targetTolerance) return 'warn';
      }
    }
    if (temp.coolers[building.kind] !== undefined) {
      const front = getEmbedSides(map, building.anchorTile, building.rotation).front;
      const frontRoom = indoorRoomAt(map, rooms, front);
      if (frontRoom !== null && frontRoom.id === roomId) {
        const target = getDeviceTarget(building, temp);
        if (current > target + targetTolerance) return 'warn';
      }
    }
  }

  return 'ok';
}

/** TMP-40 warn / danger counts over all indoor rooms. */
export function getIndoorSummary(
  map: MapState,
  roomTemps: Readonly<Record<string, number>>,
  outdoorTemp: number,
  temp: TempConfig,
): IndoorSummary {
  let warn = 0;
  let danger = 0;
  for (const room of map.rooms) {
    if (!room.indoor) continue;
    const status = getRoomStatus(map, room.id, roomTemps, outdoorTemp, temp);
    if (status === 'warn') warn++;
    else if (status === 'danger') danger++;
  }
  return { warn, danger };
}
