/**
 * PR-W3-3A WLD-140 "습격 직전 완성 기지" playtest preset (docs/spec/world.md WLD-140).
 *
 * `createRaidPresetWorld` ASSEMBLES a legal Save v13 WorldState: the seed's normal start world (WLD-20) with a
 * completed indoor base, a powered alarm radar, the director's research, a combat locker + outfits, a closed 2-tile
 * wooden rampart ring with an east 2x2 wooden gate around the base (PR-S S2), a second cover line inside the gate and
 * a composed raid that arrives `arrivalRealSeconds` (1x) later. It never adds or changes a rule:
 * the structures / buildings go through the map's own placement + completion functions (MAP-21 / MAP-27 / MAP-53),
 * caches are rebuilt the way createWorld builds them, and every later tick is the normal stepWorld.
 *
 * Pure and deterministic (ARCH-03 / ARCH-05): same config + preset -> the same world.
 */
import type { ItemKindId } from "../items/types";
import {
  blueprintKey,
  completeBlueprint,
  computeRooms,
  placeBlueprints,
  placeBuildingBlueprint,
  toIndex,
  toTilePos,
} from "../map";
import type {
  DirtyFlags,
  MapState,
  OutwardChoice,
  StructureKind,
  TileIndex,
  TilePos,
} from "../map/types";
import { assignFormationSlot } from "../orders";
import { computePowerGrid, getPowerRole, writePowerSlots } from "../power";
import { deriveRooms } from "./realtime";
import { computeFortDerived } from "./combatWorld";
import { buildNav, createWorld } from "./create";
import { centerOfTile } from "./jobPrimitives";
import type {
  PresetOffset,
  PresetRect,
  RaidPresetConfig,
  RaidPresetError,
  SimConfig,
  WorldState,
} from "./types";

const CLEAN_FLAGS: DirtyFlags = {
  nav: false,
  room: false,
  power: false,
  hvac: false,
  safeZone: false,
};

function fail(reason: RaidPresetError): never {
  throw new Error(reason);
}

function offsetTile(anchor: TilePos, offset: PresetOffset): TilePos {
  return { x: anchor.x + offset.dx, y: anchor.y + offset.dy };
}

/** WLD-140 ① the tiles the preset builds on lose their natural object (a clearable one: `harvest !== null`). */
function clearObjects(
  map: MapState,
  tiles: readonly TileIndex[],
  config: SimConfig,
): MapState {
  const objects = [...map.objects];
  const ruinParts = { ...map.ruinParts };
  const ruinClusterByTile = { ...map.ruinClusterByTile };
  let changed = false;
  for (const tile of tiles) {
    const object = objects[tile] ?? null;
    if (object === null) continue;
    if (config.map.objects[object].harvest === null) fail("blockedTile");
    objects[tile] = null;
    delete ruinParts[String(tile)];
    delete ruinClusterByTile[String(tile)];
    changed = true;
  }
  return changed ? { ...map, objects, ruinParts, ruinClusterByTile } : map;
}

function buildStructures(
  map: MapState,
  kind: StructureKind,
  tiles: readonly TilePos[],
  config: SimConfig,
  outward: OutwardChoice = "auto",
): MapState {
  if (tiles.length === 0) return map;
  const placed = placeBlueprints(
    map,
    kind,
    tiles,
    config.map,
    config.build,
    outward,
  );
  if (placed.rejected.length > 0) fail("blockedTile");
  let result = placed.map;
  const layer = config.build.structures[kind].layer;
  for (const tile of tiles)
    result = completeBlueprint(
      result,
      blueprintKey(layer, toIndex(map.width, tile.x, tile.y)),
      config.build,
    );
  return result;
}

/** PR-S S2: the hatch-relative tiles of a rectangle (row-major). */
function rectTiles(anchor: TilePos, rect: PresetRect): TilePos[] {
  const tiles: TilePos[] = [];
  for (let dy = rect.y0; dy <= rect.y1; dy++) {
    for (let dx = rect.x0; dx <= rect.x1; dx++)
      tiles.push({ x: anchor.x + dx, y: anchor.y + dy });
  }
  return tiles;
}

/** PR-S S2: the `thickness`-tile band just outside the hatch-relative rectangle `inner` (row-major). */
function bandTiles(
  anchor: TilePos,
  inner: PresetRect,
  thickness: number,
): TilePos[] {
  const outer = {
    x0: inner.x0 - thickness,
    y0: inner.y0 - thickness,
    x1: inner.x1 + thickness,
    y1: inner.y1 + thickness,
  };
  return rectTiles(anchor, outer).filter((p) => {
    const dx = p.x - anchor.x;
    const dy = p.y - anchor.y;
    return dx < inner.x0 || dx > inner.x1 || dy < inner.y0 || dy > inner.y1;
  });
}

function footprintOf(anchor: TilePos, w: number, h: number): TilePos[] {
  const tiles: TilePos[] = [];
  for (let dy = 0; dy < h; dy++)
    for (let dx = 0; dx < w; dx++)
      tiles.push({ x: anchor.x + dx, y: anchor.y + dy });
  return tiles;
}

/** WLD-140. Throws `Error(RaidPresetError)` when the seed's map cannot hold the layout. */
export function createRaidPresetWorld(
  config: SimConfig,
  preset: RaidPresetConfig,
): WorldState {
  const start = createWorld(preset.seed, {
    ...config,
    world: { ...config.world, colonistCount: preset.colonistCount },
  });
  const width = start.map.width;
  const hatch = toTilePos(width, start.map.hatchIndex);
  const indexOf = (p: TilePos): TileIndex => toIndex(width, p.x, p.y);

  // ① tiles: interior (floor + roof, the hatch tile keeps its hatch), wall ring + doors, buildings, defence line.
  const { interior } = preset.base;
  const inside: TilePos[] = [];
  const ring: TilePos[] = [];
  for (let dy = interior.y0 - 1; dy <= interior.y1 + 1; dy++) {
    for (let dx = interior.x0 - 1; dx <= interior.x1 + 1; dx++) {
      const tile = offsetTile(hatch, { dx, dy });
      const border =
        dx < interior.x0 ||
        dx > interior.x1 ||
        dy < interior.y0 ||
        dy > interior.y1;
      if (border) ring.push(tile);
      else if (indexOf(tile) !== start.map.hatchIndex) inside.push(tile);
    }
  }
  const doorKeys = new Set(
    preset.base.doors.map((d) => indexOf(offsetTile(hatch, d))),
  );
  const walls = ring.filter((t) => !doorKeys.has(indexOf(t)));
  const doors = ring.filter((t) => doorKeys.has(indexOf(t)));
  const buildingTiles = preset.base.buildings.flatMap((b) => {
    const size = config.build.buildings[b.kind].size;
    const swap = b.rotation % 2 === 1;
    return footprintOf(
      offsetTile(hatch, b),
      swap ? size.h : size.w,
      swap ? size.w : size.h,
    );
  });
  // PR-S S2 (WLD-140 revised): the defence is anchored on the hatch — rampart ring band, east gate(s), second cover
  // line inside the gate.
  const fromHatch = (offsets: readonly PresetOffset[]): TilePos[] =>
    offsets.map((o) => offsetTile(hatch, o));
  const { ringInner, ringThickness } = preset.defense;
  const gateTiles = preset.defense.gates.flatMap((g) => rectTiles(hatch, g));
  const gateKeys = new Set(gateTiles.map(indexOf));
  const rampartTiles = bandTiles(hatch, ringInner, ringThickness).filter(
    (t) => !gateKeys.has(indexOf(t)),
  );
  const courtyard = rectTiles(hatch, ringInner).filter(
    (t) => indexOf(t) !== start.map.hatchIndex,
  );
  const barricades = fromHatch(preset.defense.barricades);
  // 개편 R6 PWR-80 (review B-1): a wire line from the base wall to the ring puts the ring on the battery net.
  const wires = fromHatch(preset.defense.wires);

  // The hatch (harvest null) is never cleared: a ring / building / defence tile on it fails with 'blockedTile'.
  // PR-S S2: the ring's inner ground (minus the hatch tile) is cleared too.
  const built = [
    ...inside,
    ...ring,
    ...buildingTiles,
    ...courtyard,
    ...rampartTiles,
    ...gateTiles,
    ...barricades,
    ...wires,
  ];
  let map = clearObjects(start.map, [...new Set(built.map(indexOf))], config);

  // ② structures (MAP-21 + MAP-27) then buildings (MAP-53 + MAP-27). PR-R MAP-73: the wall ring and doors are
  // completed before the roof — a roof is only placed within roofSupport.rangeTiles of a completed support.
  map = buildStructures(map, "floor", inside, config);
  map = buildStructures(map, "wall", walls, config);
  map = buildStructures(map, "door", doors, config);
  map = buildStructures(map, "roof", inside, config);
  map = { ...map, ...computeRooms(map, config.map, config.build) };
  // PR-S S2 MAP-77: the gate first (auto, open-line mode → the side with the most outward faces = east), then the ring
  // (auto, enclosure mode with the completed gate in the barrier → the outer row faces out).
  map = buildStructures(map, "gateWood", gateTiles, config);
  map = buildStructures(map, "rampartWood", rampartTiles, config);
  map = buildStructures(map, "barricade", barricades, config);
  map = buildStructures(map, "wire", wires, config);
  for (const spec of preset.base.buildings) {
    const placed = placeBuildingBlueprint(
      map,
      spec.kind,
      offsetTile(hatch, spec),
      spec.rotation,
      config.map,
      config.build,
    );
    if (placed.placed === null) fail("buildingRejected");
    map = completeBlueprint(placed.map, placed.placed, config.build);
  }

  // ③ power slots: batteries charged, every consumer powered (= what the hourly balance writes for a supplied grid).
  const buildingsById = { ...map.buildingsById };
  for (const building of Object.values(map.buildingsById)) {
    const role = getPowerRole(building.kind, config.power, config.build);
    if (building.kind === "battery") {
      buildingsById[building.id] = writePowerSlots(building, {
        stored: preset.batteryStored,
      });
    } else if (role === "consumer") {
      // 개편 R5 PWR-72: a T1 combat locker has zero demand in peace (powered false / shed false).
      const dynamicLoad = config.build.buildings[building.kind].dynamicLoad;
      buildingsById[building.id] =
        dynamicLoad !== undefined && dynamicLoad !== 'hvac'
          ? writePowerSlots(building, { powered: false, shed: false })
          : writePowerSlots(building, { powered: true });
    }
  }
  map = { ...map, buildingsById, lastPlacement: [] };

  // ④ derived caches, the way createWorld builds them (MAP-42, PTH, PWR-02, TMP rooms).
  map = {
    ...map,
    ...computeRooms(map, config.map, config.build),
    dirtyFlags: CLEAN_FLAGS,
  };
  const { hoursPerGameDay, ticksPerGameHour, startHour } = config.world;
  const tick =
    ((preset.day - 1) * hoursPerGameDay + (preset.hour - startHour)) *
    ticksPerGameHour;

  // ⑤ colonists: start tiles, combat outfit (WLD-134 — swapped at the locker on muster), formation slots (ORD-30).
  const positionById = { ...start.positionById };
  const colonistById = { ...start.combat.colonistById };
  let battleFormation = start.battleFormation;
  start.colonistIds.forEach((id, i) => {
    const tileOffset = preset.base.colonistTiles[i];
    if (tileOffset !== undefined)
      positionById[id] = centerOfTile(
        width,
        indexOf(offsetTile(hatch, tileOffset)),
      );
    const combatState = colonistById[id];
    if (combatState !== undefined)
      colonistById[id] = { ...combatState, combatOutfit: preset.outfit };
    const slot = preset.defense.formationSlots[i];
    if (slot !== undefined)
      battleFormation = assignFormationSlot(
        battleFormation,
        id,
        offsetTile(hatch, slot),
      );
  });

  // ⑥ storage (materials always present, perishable kinds get a fresh count — WLD-94).
  const storage: Record<string, number> = { ...start.storage };
  const storageFreshness: Partial<Record<ItemKindId, number>> = {
    ...start.storageFreshness,
  };
  for (const [kind, amount] of Object.entries(preset.storage) as [
    ItemKindId,
    number,
  ][]) {
    storage[kind] = amount;
    if (amount > 0 && config.item.items[kind].spoilageGroup !== "none")
      storageFreshness[kind] = 1;
  }

  // ⑦ the composed raid (STY-01 / STY-20): radar warning now, detector warning `detectorLead` before arrival.
  const ticksPerRealSecond = config.world.ticksPerRealSecond1x;
  const arrivalTick = tick + preset.arrivalRealSeconds * ticksPerRealSecond;
  const budget = preset.enemyKinds.reduce(
    (sum, kind) =>
      sum +
      config.combat.enemies[kind].baseEhp *
        config.storyteller.composition.unitCostPerEhp,
    0,
  );
  const storyteller = {
    ...start.storyteller,
    nextRaidTick: null,
    plannedRaid: {
      raidId: start.storyteller.raidsLaunched + 2,
      arrivalTick,
      detectorWarningTick:
        arrivalTick - preset.detectorLeadRealSeconds * ticksPerRealSecond,
      radarWarningTick: tick,
      enemyKinds: [...preset.enemyKinds],
      budget,
      // 개편 R7 WLD-249: the preset defence faces north, so its raid comes from the north.
      directions: ['north'] as const,
      relayWave: null,
    },
    raidsLaunched: start.storyteller.raidsLaunched + 1,
    lastRaidEndedTick: tick - hoursPerGameDay * ticksPerGameHour,
  };

  const powerGrid = computePowerGrid(map, config.build, config.power);
  return deriveRooms(
    {
      ...start,
      tick,
      map,
      nav: buildNav(map, config),
      powerGrid,
      // 개편 R7 WLD-251: the preset's 4 colonists = 3 start + the fixed joiner, already in; track C idle in the scene.
      recruitment: { fixedJoined: true, nextJoinTick: null, closed: false },
      // 개편 R6 WLD-230: the preset ring is new — rebuild the derived fortification cache.
      fortCache: computeFortDerived(map, powerGrid, config),

      positionById,
      storage: storage as WorldState["storage"],
      storageFreshness,
      research: {
        completed: [...preset.research],
        progressById: {},
        activeId: null,
      },
      battleFormation,
      storyteller,
      combat: {
        ...start.combat,
        colonistById,
        ammoStock: { ...preset.ammoStock },
      },
    },
    config,
  );
}
