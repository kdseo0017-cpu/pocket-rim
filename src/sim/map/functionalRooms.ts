import type { FunctionalRoomApi, DerivedRoomMeta, RoomFixture } from './types';

export const classifyFunctionalRoom: FunctionalRoomApi['classifyFunctionalRoom'] = (indoor, floor, fixtures) => {
  if (!indoor || !floor) return 'none';
  const core = fixtures.filter((fixture) => fixture.kind !== 'hvac');
  if (!core.length) return 'none';
  if (
    core.some((fixture) => fixture.kind === 'electricStove') &&
    core.every((fixture) => fixture.kind === 'freezerRack' || (fixture.kind === 'electricStove' && fixture.protected))
  )
    return 'kitchen';
  if (core.some((fixture) => !fixture.protected)) return 'none';
  if (core.length === 1 && core[0]?.kind === 'bed') return 'bedroom';
  if (core.every((fixture) => fixture.kind === 'medicalBed')) return 'infirmary';
  if (core.every((fixture) => fixture.kind === 'researchBench')) return 'lab';
  return 'none';
};

export const computeFunctionalRooms: FunctionalRoomApi['computeFunctionalRooms'] = (map, values, nets, lighting, build) => {
  const stats = map.rooms.map(() => ({
    first: -1,
    floor: true,
    net: -1,
    fixtures: new Map<number, { kind: RoomFixture; protected: boolean }>(),
  }));
  const result: Record<number, DerivedRoomMeta> = {};
  if (!stats.length) return result;
  const width = map.width;
  for (let tile = 0; tile < map.roomIdByTile.length; tile++) {
    const statsForRoom = stats[map.roomIdByTile[tile]!];
    if (!statsForRoom) continue;
    if (statsForRoom.first < 0) statsForRoom.first = tile;
    if (!map.structures.floor[tile]) statsForRoom.floor = false;
    for (const i of [tile, tile - width, tile - 1, tile + 1, tile + width]) {
      if (i !== tile && !map.structures.building[i]) continue;
      const net = nets[i]!;
      if (net >= 0 && (statsForRoom.net < 0 || net < statsForRoom.net)) statsForRoom.net = net;
    }
    // Overhaul R3 FOOD-55: a 1×1 structure tile with a roomFixture (racks) is a fixture of its room too.
    const tileKind = map.structures.building[tile] ?? null;
    const tileFixture = tileKind === null ? undefined : build.structures[tileKind].roomFixture;
    if (tileFixture !== undefined) statsForRoom.fixtures.set(-1 - tile, { kind: tileFixture, protected: values[tile]! > 0 });
    const id = map.buildingIdByTile[tile]!;
    if (id < 0) continue;
    const buildingKind = map.buildingsById[id]!.kind;
    const kind = build.buildings[buildingKind].roomFixture ?? 'other';
    statsForRoom.fixtures.set(id, {
      kind,
      protected: values[tile]! > 0 && statsForRoom.fixtures.get(id)?.protected !== false,
    });
  }
  for (const { id, indoor, tileCount } of map.rooms) {
    const statsForRoom = stats[id]!;
    const lampCount = indoor ? Math.ceil(tileCount / lighting.tilesPerLamp) : 0;
    result[id] = {
      roomId: id,
      indoor,
      tileCount,
      firstTile: statsForRoom.first,
      hasFullFloor: statsForRoom.floor,
      powerNetId: statsForRoom.net,
      lampCount,
      lightPowerDraw: lampCount * lighting.powerPerLamp,
      role: classifyFunctionalRoom(indoor, statsForRoom.floor, [...statsForRoom.fixtures.values()]),
    };
  }
  return result;
};
