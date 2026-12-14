/**
 * PR-W3-3A WLD-140 "습격 직전 완성 기지" playtest preset (docs/spec/world.md WLD-140).
 *
 * `createRaidPresetWorld` ASSEMBLES a legal Save v11 WorldState: the seed's normal start world (WLD-20) with a
 * completed indoor base, a powered alarm radar, the director's research, a combat locker + outfits, a defence line at
 * the canyon mouth and a composed raid that arrives `arrivalRealSeconds` (1x) later. It never adds or changes a rule:
 * the structures / buildings go through the map's own placement + completion functions (MAP-21 / MAP-27 / MAP-53),
 * caches are rebuilt the way createWorld builds them, and every later tick is the normal stepWorld.
 *
 * Pure and deterministic (ARCH-03 / ARCH-05): same config + preset -> the same world.
 */
import type { ItemKindId } from '../items/types';
import {
  blueprintKey,
  completeBlueprint,
  computeRooms,
  placeBlueprints,
  placeBuildingBlueprint,
  toIndex,
  toTilePos,
} from '../map';
import type { DirtyFlags, MapState, StructureKind, TileIndex, TilePos } from '../map/types';
import { assignFormationSlot } from '../orders';
import { computePowerGrid, writePowerSlots } from '../power';
import { inheritRoomTemperatures, outdoorTemperature } from '../temp';
import { buildNav, createWorld } from './create';
import { centerOfTile } from './jobPrimitives';
import type { PresetOffset, RaidPresetConfig, RaidPresetError, SimConfig, WorldState } from './types';

const CLEAN_FLAGS: DirtyFlags = { nav: false, room: false, power: false };

function fail(reason: RaidPresetError): never {
  throw new Error(reason);
}

function offsetTile(anchor: TilePos, offset: PresetOffset): TilePos {
  return { x: anchor.x + offset.dx, y: anchor.y + offset.dy };
}

/** WLD-140 ① the tiles the preset builds on lose their natural object (a clearable one: `harvest !== null`). */
function clearObjects(map: MapState, tiles: readonly TileIndex[], config: SimConfig): MapState {
  const objects = [...map.objects];
  const ruinParts = { ...map.ruinParts };
  const ruinClusterByTile = { ...map.ruinClusterByTile };
  let changed = false;
  for (const tile of tiles) {
    const object = objects[tile] ?? null;
    if (object === null) continue;
    if (config.map.objects[object].harvest === null) fail('blockedTile');
    objects[tile] = null;
    delete ruinParts[String(tile)];
    delete ruinClusterByTile[String(tile)];
    changed = true;
  }
  return changed ? { ...map, objects, ruinParts, ruinClusterByTile } : map;
}

function buildStructures(map: MapState, kind: StructureKind, tiles: readonly TilePos[], config: SimConfig): MapState {
  if (tiles.length === 0) return map;
  const placed = placeBlueprints(map, kind, tiles, config.map, config.build);
  if (placed.rejected.length > 0) fail('blockedTile');
  let result = placed.map;
  const layer = config.build.structures[kind].layer;
  for (const tile of tiles) result = completeBlueprint(result, blueprintKey(layer, toIndex(map.width, tile.x, tile.y)), config.build);
  return result;
}

function footprintOf(anchor: TilePos, w: number, h: number): TilePos[] {
  const tiles: TilePos[] = [];
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) tiles.push({ x: anchor.x + dx, y: anchor.y + dy });
  return tiles;
}

/** WLD-140. Throws `Error(RaidPresetError)` when the seed's map cannot hold the layout. */
export function createRaidPresetWorld(config: SimConfig, preset: RaidPresetConfig): WorldState {
  const start = createWorld(preset.seed, { ...config, world: { ...config.world, colonistCount: preset.colonistCount } });
  const canyon = start.map.canyon;
  if (canyon === null) fail('noCanyon');
  const width = start.map.width;
  const hatch = toTilePos(width, start.map.hatchIndex);
  const mouth = toTilePos(width, canyon.mouthTile);
  const indexOf = (p: TilePos): TileIndex => toIndex(width, p.x, p.y);

  // ① tiles: interior (floor + roof, the hatch tile keeps its hatch), wall ring + doors, buildings, defence line.
  const { interior } = preset.base;
  const inside: TilePos[] = [];
  const ring: TilePos[] = [];
  for (let dy = interior.y0 - 1; dy <= interior.y1 + 1; dy++) {
    for (let dx = interior.x0 - 1; dx <= interior.x1 + 1; dx++) {
      const tile = offsetTile(hatch, { dx, dy });
      const border = dx < interior.x0 || dx > interior.x1 || dy < interior.y0 || dy > interior.y1;
      if (border) ring.push(tile);
      else if (indexOf(tile) !== start.map.hatchIndex) inside.push(tile);
    }
  }
  const doorKeys = new Set(preset.base.doors.map((d) => indexOf(offsetTile(hatch, d))));
  const walls = ring.filter((t) => !doorKeys.has(indexOf(t)));
  const doors = ring.filter((t) => doorKeys.has(indexOf(t)));
  const buildingTiles = preset.base.buildings.flatMap((b) => {
    const size = config.build.buildings[b.kind].size;
    const swap = b.rotation % 2 === 1;
    return footprintOf(offsetTile(hatch, b), swap ? size.h : size.w, swap ? size.w : size.h);
  });
  const fromMouth = (offsets: readonly PresetOffset[]): TilePos[] => offsets.map((o) => offsetTile(mouth, o));
  const sandbags = fromMouth(preset.defense.sandbags);
  const barricades = fromMouth(preset.defense.barricades);
  const platforms = fromMouth(preset.defense.firingPlatforms);

  // The hatch (harvest null) is never cleared: a ring / building / defence tile on it fails with 'blockedTile'.
  const built = [...inside, ...ring, ...buildingTiles, ...sandbags, ...barricades, ...platforms].map(indexOf);
  let map = clearObjects(start.map, built, config);

  // ② structures (MAP-21 + MAP-27) then buildings (MAP-53 + MAP-27). PR-R MAP-73: the wall ring and doors are
  // completed before the roof — a roof is only placed within roofSupport.rangeTiles of a completed support.
  map = buildStructures(map, 'floor', inside, config);
  map = buildStructures(map, 'wall', walls, config);
  map = buildStructures(map, 'door', doors, config);
  map = buildStructures(map, 'roof', inside, config);
  map = buildStructures(map, 'sandbag', sandbags, config);
  map = buildStructures(map, 'barricade', barricades, config);
  map = buildStructures(map, 'firingPlatform', platforms, config);
  for (const spec of preset.base.buildings) {
    const placed = placeBuildingBlueprint(map, spec.kind, offsetTile(hatch, spec), spec.rotation, config.map, config.build);
    if (placed.placed === null) fail('buildingRejected');
    map = completeBlueprint(placed.map, placed.placed, config.build);
  }

  // ③ power slots: batteries charged, every consumer powered (= what the hourly balance writes for a supplied grid).
  const buildingsById = { ...map.buildingsById };
  for (const building of Object.values(map.buildingsById)) {
    const delta = config.build.buildings[building.kind].powerDelta;
    if (building.kind === 'battery') {
      buildingsById[building.id] = writePowerSlots(building, { stored: preset.batteryStored });
    } else if (delta < 0) {
      buildingsById[building.id] = writePowerSlots(building, { powered: true });
    }
  }
  map = { ...map, buildingsById, lastPlacement: [] };

  // ④ derived caches, the way createWorld builds them (MAP-42, PTH, PWR-02, TMP rooms).
  map = { ...map, ...computeRooms(map, config.map, config.build), dirtyFlags: CLEAN_FLAGS };
  const { hoursPerGameDay, ticksPerGameHour, startHour } = config.world;
  const tick = ((preset.day - 1) * hoursPerGameDay + (preset.hour - startHour)) * ticksPerGameHour;
  const outdoor = outdoorTemperature(tick, start.climate.weather, config.world, config.temp, config.weather);
  const climate = {
    ...start.climate,
    roomTemps: inheritRoomTemperatures(start.map, start.climate.roomTemps, map, outdoor),
  };

  // ⑤ colonists: start tiles, combat outfit (WLD-134 — swapped at the locker on muster), formation slots (ORD-30).
  const positionById = { ...start.positionById };
  const colonistById = { ...start.combat.colonistById };
  let battleFormation = start.battleFormation;
  start.colonistIds.forEach((id, i) => {
    const tileOffset = preset.base.colonistTiles[i];
    if (tileOffset !== undefined) positionById[id] = centerOfTile(width, indexOf(offsetTile(hatch, tileOffset)));
    const combatState = colonistById[id];
    if (combatState !== undefined) colonistById[id] = { ...combatState, combatOutfit: preset.outfit };
    const slot = preset.defense.formationSlots[i];
    if (slot !== undefined) battleFormation = assignFormationSlot(battleFormation, id, offsetTile(mouth, slot));
  });

  // ⑥ storage (materials always present, perishable kinds get a fresh count — WLD-94).
  const storage: Record<string, number> = { ...start.storage };
  const storageFreshness: Partial<Record<ItemKindId, number>> = { ...start.storageFreshness };
  for (const [kind, amount] of Object.entries(preset.storage) as [ItemKindId, number][]) {
    storage[kind] = amount;
    if (amount > 0 && config.item.items[kind].spoilageGroup !== 'none') storageFreshness[kind] = 1;
  }

  // ⑦ the composed raid (STY-01 / STY-20): radar warning now, detector warning `detectorLead` before arrival.
  const ticksPerRealSecond = config.world.ticksPerRealSecond1x;
  const arrivalTick = tick + preset.arrivalRealSeconds * ticksPerRealSecond;
  const budget = preset.enemyKinds.reduce(
    (sum, kind) => sum + config.combat.enemies[kind].baseEhp * config.storyteller.composition.unitCostPerEhp,
    0,
  );
  const storyteller = {
    ...start.storyteller,
    nextRaidTick: null,
    plannedRaid: {
      raidId: start.storyteller.raidsLaunched + 2,
      arrivalTick,
      detectorWarningTick: arrivalTick - preset.detectorLeadRealSeconds * ticksPerRealSecond,
      radarWarningTick: tick,
      enemyKinds: [...preset.enemyKinds],
      budget,
    },
    raidsLaunched: start.storyteller.raidsLaunched + 1,
    lastRaidEndedTick: tick - hoursPerGameDay * ticksPerGameHour,
  };

  return {
    ...start,
    tick,
    map,
    nav: buildNav(map, config),
    powerGrid: computePowerGrid(map, config.build, config.power),
    climate,
    positionById,
    storage: storage as WorldState['storage'],
    storageFreshness,
    research: { completed: [...preset.research], progressById: {}, activeId: null },
    battleFormation,
    storyteller,
    combat: { ...start.combat, colonistById, ammoStock: { ...preset.ammoStock } },
  };
}
