import type { TempApi, TileBufferState, RoomSnapshot } from './types';
import type { MapState } from '../map/types';

export function hvacDemand(tiles: number, formula: { readonly base: number; readonly perTile: number }): number {
  return formula.base + Math.ceil(tiles * formula.perTile);
}

function adjacent(map: MapState, tile: number) {
  const w = map.width,
    x = tile % w;
  return [tile - w, x ? tile - 1 : -1, x + 1 < w ? tile + 1 : -1, tile + w].filter(
    (i) => i >= 0 && i < map.width * map.height,
  );
}
// Each component shares a capacity. Seed all units before expanding any frontier.
export const computeHvacCoverage: TempApi['computeHvacCoverage'] = (map, ids, weather, config) => {
  const n = map.width * map.height,
    mask = new Uint8Array(n),
    bits = new Uint32Array(Math.ceil(n / 32));
  const counts: Record<number, number> = {},
    demand: Record<number, number> = {};
  const indoor = (tile: number) => map.rooms[map.roomIdByTile[tile]!]?.indoor === true;
  const doors = new Set<number>();
  const parent = map.rooms.map((r) => r.id);
  function root(i: number): number {
    while (parent[i] !== i) i = parent[i]!;
    return i;
  }
  for (const tile of map.enclosedDoors) {
    const near = adjacent(map, tile);
    const rooms = new Set(near.filter(indoor).map((i) => map.roomIdByTile[i]!));
    if (rooms.size < 2) continue;
    doors.add(tile);
    const first = [...rooms][0]!;
    for (const id of rooms) parent[root(id)] = root(first);
  }
  const groups = new Map<number, number[]>();
  for (const id of [...ids].sort((a, b) => a - b)) {
    const tile = map.buildingsById[id]!.anchorTile;
    if (!indoor(tile)) continue;
    const zone = root(map.roomIdByTile[tile]!);
    if (!groups.has(zone)) groups.set(zone, []);
    groups.get(zone)!.push(id);
  }
  if (!groups.size)
    return { coveredMask: mask, coveredBits: bits, coveredCountByHvacId: counts, demandByHvacId: demand };
  const seen = new Uint8Array(n),
    queue = new Int32Array(n);
  for (const group of groups.values()) {
    let tail = 0,
      total = 0;
    function push(tile: number) {
      if (!seen[tile] && (indoor(tile) || doors.has(tile))) {
        seen[tile] = 1;
        queue[tail++] = tile;
      }
    }
    for (const id of group) push(map.buildingsById[id]!.anchorTile);
    for (let k = 0; k < tail && total < group.length * config.hvac.tilesPerUnit; k++) {
      const tile = queue[k]!;
      if (!doors.has(tile)) {
        total++;
        mask[tile] = 1;
        bits[tile >>> 5] = bits[tile >>> 5]! | (1 << (tile & 31));
      }
      for (const i of adjacent(map, tile)) push(i);
    }
    const formula = config.hvac.demand[weather];
    group.forEach((id, k) => {
      const count = Math.floor(total / group.length) + Number(k < total % group.length);
      counts[id] = count;
      demand[id] = hvacDemand(count, formula);
    });
  }
  return { coveredMask: mask, coveredBits: bits, coveredCountByHvacId: counts, demandByHvacId: demand };
};
export function emptyBuffer(n: number): TileBufferState {
  return { values: new Float32Array(n), activeBits: new Uint32Array(Math.ceil(n / 32)) };
}
// Visit the union of active and covered bits. Copy both arrays only on the first change.
export const advanceThermalBuffer: TempApi['advanceThermalBuffer'] = (buffer, coverage, weather, dt, config) => {
  const drain =
    weather === 'heatwave' || weather === 'coldSnap' ? config.hvac.disasterDrainHours : config.hvac.drainHours;
  let copy: ReturnType<typeof clone> | undefined;
  function clone() {
    return { values: buffer.values.slice(), activeBits: buffer.activeBits.slice() };
  }
  for (let wordIndex = 0; wordIndex < buffer.activeBits.length; wordIndex++) {
    let word = buffer.activeBits[wordIndex]! | coverage.coveredBits[wordIndex]!;
    while (word) {
      const bit = word & -word,
        tile = wordIndex * 32 + 31 - Math.clz32(bit);
      word ^= bit;
      const value = buffer.values[tile]! + (coverage.coveredMask[tile] ? dt / config.hvac.chargeHours : -dt / drain);
      const next = value < config.bufferEpsilon ? 0 : value > 1 - config.bufferEpsilon ? 1 : value;
      if (next === buffer.values[tile]) continue;
      copy ??= clone();
      copy.values[tile] = next;
      copy.activeBits[wordIndex] = next ? copy.activeBits[wordIndex]! | bit : copy.activeBits[wordIndex]! & ~bit;
    }
  }
  return copy ?? buffer;
};
export const advanceClimateExposure: TempApi['advanceClimateExposure'] = (health, safe, weather, dt, config) => {
  const exposure = config.exposure;
  const rate = safe
    ? -exposure.recoveryPerHour
    : (weather === 'clear' || weather === 'rain' ? exposure.perHour : exposure.disasterPerHour) *
      (health.severeInjury === 'deepBurn' ? exposure.burnMultiplier : 1);
  const value = Math.max(0, Math.min(1, health.climateExposure + dt * rate));
  return value === health.climateExposure ? health : { ...health, climateExposure: value };
};
export function findFormedRooms(prev: RoomSnapshot, next: RoomSnapshot) {
  const existing = new Set<number>();
  next.roomIdByTile.forEach((id, tile) => {
    if (id >= 0 && prev.rooms[prev.roomIdByTile[tile]!]?.indoor) existing.add(id);
  });
  return next.rooms.filter((r) => r.indoor && !existing.has(r.id));
}
