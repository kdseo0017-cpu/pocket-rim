import { findPathToAny } from '../pathfinding';
import { getEvacuationZone } from './combatGating';
import { tileOf } from './jobPrimitives';
import { selectBed } from './autonomy';
import type { BedCandidate, WorldState } from './types';

export function careNav(world: WorldState) {
  const zone = getEvacuationZone(world);
  if (!zone) return world.nav;
  const passable = new Uint8Array(world.nav.passable.length);
  for (const tile of zone) passable[tile] = world.nav.passable[tile] ?? 0;
  return { ...world.nav, passable };
}

export function availableBed(world: WorldState, start: number, patient: boolean) {
  const nav = careNav(world);
  if (!nav.passable[start]) return null;
  const candidates: BedCandidate[] = [];
  for (const bed of Object.values(world.map.buildingsById)) {
    const medical = bed.kind === 'medicalBed';
    if (bed.kind !== 'bed' && !(medical && patient)) continue;
    if (world.reservations['bed:' + bed.id] !== undefined) continue;
    if (world.colonistIds.some(id => world.lifeById[id] === 'incapacitated' &&
        world.map.buildingIdByTile[tileOf(world, id)] === bed.id)) continue;
    const tile = bed.anchorTile;
    if (!nav.passable[tile] || nav.regionByTile[tile] !== nav.regionByTile[start]) continue;
    const distance = tile === start ? 0 : findPathToAny(nav, start, [tile]).length;
    if (distance === 0 && tile !== start) continue;
    const role = world.functionalRooms[world.map.roomIdByTile[tile] ?? -1]?.role;
    candidates.push({ id: bed.id, medical, distance, dedicated: role === (medical ? 'infirmary' : 'bedroom') });
  }
  const id = selectBed(candidates, patient);
  return id === null ? null : world.map.buildingsById[id] ?? null;
}
