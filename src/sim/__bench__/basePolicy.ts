/**
 * WLD-121 base W2 scripted player (`Sim15dPolicy`): a pure, deterministic policy that only issues standard
 * SimCommands. Every call re-derives its whole plan from the world (no state between calls) and every game number
 * comes from `config` (SimConfig) or the injected `BasePolicyConfig`. Room geometry, harvest radii and targets are
 * arguments; only structural literals (0, 1, 2) live here.
 *
 * Order of work per call: research -> room site -> shelter structures -> interior buildings -> harvesting -> a
 * growing zone. Output commands follow the WLD-121 deterministic order:
 * setActiveResearch, designateHarvest (mine, chop, deconstruct, forage), placeBlueprints (wall, door, floor, roof,
 * wire), placeBuilding (beds, bench, lamp, table, stove, generator), addBill, createZone.
 */

import { isBerryReady } from '../food';
import { blueprintKey, getBuildingFootprint, placeBuildingBlueprint, toIndex, toTilePos } from '../map';
import type {
  BuildingId,
  BuildingKindId,
  MapObjectId,
  StructureKind,
  StructureLayer,
  TileIndex,
  TilePos,
} from '../map/types';
import { STRUCTURE_LAYERS } from '../map/types';
import { getResearchNodeStatus, isBuildingUnlocked } from '../research';
import type { SimCommand, SimConfig, WorldState } from '../world/types';
import type { BasePolicyConfig, Sim15dPolicy } from './types';

/** Fixed structure emission order (WLD-121). */
const STRUCTURE_ORDER: readonly StructureKind[] = ['wall', 'door', 'floor', 'roof', 'wire'];
/** Fixed designation emission order for object-removal kinds (WLD-121). */
const REMOVAL_ORDER: readonly RemovalKind[] = ['mine', 'chop', 'deconstruct'];

type RemovalKind = 'mine' | 'chop' | 'deconstruct';
type MaterialResource = 'wood' | 'stone' | 'steel';

/** The room site: interior top-left plus the door / outside / generator / wire geometry derived from it. */
interface RoomSite {
  readonly ix: number;
  readonly iy: number;
  readonly door: TilePos;
  readonly outside: TilePos;
  readonly generator: TilePos;
  readonly wire: readonly TilePos[];
}

/** Tiles newly designated during one call, per kind, plus the combined membership set (world + this call). */
interface Designations {
  readonly designated: Set<TileIndex>;
  readonly mine: Set<TileIndex>;
  readonly chop: Set<TileIndex>;
  readonly deconstruct: Set<TileIndex>;
  readonly forage: Set<TileIndex>;
}

interface BuildingPlan {
  readonly commands: SimCommand[];
  readonly bill: SimCommand | null;
}

function manhattan(a: TilePos, b: TilePos): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function isRemovableObject(config: SimConfig, object: MapObjectId): boolean {
  const harvest = config.map.objects[object].harvest;
  if (harvest === null) return false;
  return harvest.designation === 'mine' || harvest.designation === 'chop' || harvest.designation === 'deconstruct';
}

function createDesignations(world: WorldState): Designations {
  const designated = new Set<TileIndex>();
  for (const designation of Object.values(world.map.designations)) designated.add(designation.tile);
  return { designated, mine: new Set(), chop: new Set(), deconstruct: new Set(), forage: new Set() };
}

/** Designate a removable object's harvest kind; false when it is not removable or already designated. */
function addRemovalDesignation(
  world: WorldState,
  config: SimConfig,
  designations: Designations,
  tile: TileIndex,
): boolean {
  if (designations.designated.has(tile)) return false;
  const object = world.map.objects[tile] ?? null;
  if (object === null) return false;
  const harvest = config.map.objects[object].harvest;
  if (harvest === null) return false;
  const kind = harvest.designation;
  if (kind !== 'mine' && kind !== 'chop' && kind !== 'deconstruct') return false;
  designations.designated.add(tile);
  designations[kind].add(tile);
  return true;
}

function addForageDesignation(designations: Designations, tile: TileIndex): boolean {
  if (designations.designated.has(tile)) return false;
  designations.designated.add(tile);
  designations.forage.add(tile);
  return true;
}

function harvestYield(config: SimConfig, object: MapObjectId, resource: MaterialResource): number {
  const harvest = config.map.objects[object].harvest;
  return harvest === null ? 0 : harvest.yield[resource] ?? 0;
}

function sortedTiles(tiles: ReadonlySet<TileIndex>, width: number): TilePos[] {
  return [...tiles].sort((a, b) => a - b).map((tile) => toTilePos(width, tile));
}

function hasPassableNeighbour(world: WorldState, tile: TileIndex): boolean {
  const { width, height } = world.map;
  const x = tile % width;
  const y = (tile - x) / width;
  if (y > 0 && world.nav.passable[tile - width] === 1) return true;
  if (x > 0 && world.nav.passable[tile - 1] === 1) return true;
  if (x < width - 1 && world.nav.passable[tile + 1] === 1) return true;
  if (y < height - 1 && world.nav.passable[tile + width] === 1) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Step 0 — room site
// ---------------------------------------------------------------------------

/** Tiles from `outside` to `hatch` (x first, then y), hatch excluded; empty when `outside` is the hatch. */
function buildWirePath(outside: TilePos, hatch: TilePos): TilePos[] {
  if (outside.x === hatch.x && outside.y === hatch.y) return [];
  const path: TilePos[] = [];
  const push = (x: number, y: number): void => {
    if (x === hatch.x && y === hatch.y) return;
    path.push({ x, y });
  };

  push(outside.x, outside.y);
  if (outside.x !== hatch.x) {
    const step = hatch.x > outside.x ? 1 : -1;
    for (let x = outside.x + step; ; x += step) {
      push(x, outside.y);
      if (x === hatch.x) break;
    }
  }
  if (outside.y !== hatch.y) {
    const step = hatch.y > outside.y ? 1 : -1;
    for (let y = outside.y + step; ; y += step) {
      push(hatch.x, y);
      if (y === hatch.y) break;
    }
  }
  return path;
}

function makeSite(ix: number, iy: number, policy: BasePolicyConfig, hatch: TilePos): RoomSite {
  const width = policy.room.width;
  const height = policy.room.height;
  const dx = Math.floor(width / 2);
  const door: TilePos = { x: ix + dx, y: iy + height };
  const outside: TilePos = { x: door.x, y: iy + height + 1 };
  const generator: TilePos = { x: ix - 3, y: iy };
  return { ix, iy, door, outside, generator, wire: buildWirePath(outside, hatch) };
}

function isSiteValid(
  world: WorldState,
  config: SimConfig,
  policy: BasePolicyConfig,
  hatch: TilePos,
  site: RoomSite,
): boolean {
  const { width, height, objects } = world.map;
  const roomWidth = policy.room.width;
  const roomHeight = policy.room.height;

  const tileAllowed = (pos: TilePos): boolean => {
    if (pos.x < 0 || pos.y < 0 || pos.x >= width || pos.y >= height) return false;
    const object = objects[toIndex(width, pos.x, pos.y)] ?? null;
    return object === null || isRemovableObject(config, object);
  };

  for (let y = site.iy - 1; y <= site.iy + roomHeight; y++) {
    for (let x = site.ix - 1; x <= site.ix + roomWidth; x++) {
      if (x === hatch.x && y === hatch.y) return false;
      const pos: TilePos = { x, y };
      if (!tileAllowed(pos)) return false;
      if (manhattan(pos, hatch) > policy.radius.site) return false;
    }
  }

  if (!(site.outside.x === hatch.x && site.outside.y === hatch.y) && !tileAllowed(site.outside)) {
    return false;
  }

  const generatorSize = config.build.buildings.woodGenerator.size;
  for (let dy = 0; dy < generatorSize.h; dy++) {
    for (let dx = 0; dx < generatorSize.w; dx++) {
      const x = site.generator.x + dx;
      const y = site.generator.y + dy;
      if (x === hatch.x && y === hatch.y) return false;
      if (!tileAllowed({ x, y })) return false;
    }
  }

  for (const pos of site.wire) {
    if (!tileAllowed(pos)) return false;
  }
  return true;
}

function findSite(
  world: WorldState,
  config: SimConfig,
  policy: BasePolicyConfig,
  hatch: TilePos,
): RoomSite | null {
  const roomWidth = policy.room.width;
  const roomHeight = policy.room.height;
  const dx = Math.floor(roomWidth / 2);

  // The interior layout below must fit (WLD-121).
  if (world.colonistIds.length > dx) return null;
  if (dx + 3 > roomWidth - 1) return null;
  if (roomHeight < 5) return null;

  const primary = makeSite(hatch.x - dx, hatch.y - 1 - roomHeight, policy, hatch);
  if (isSiteValid(world, config, policy, hatch, primary)) return primary;

  const radius = policy.radius.site;
  const width = world.map.width;
  const candidates: { readonly site: RoomSite; readonly distance: number; readonly order: number }[] = [];
  const minIx = hatch.x - radius + 1;
  const maxIx = hatch.x + radius - roomWidth;
  const minIy = hatch.y - radius + 1;
  const maxIy = hatch.y + radius - roomHeight;
  for (let iy = minIy; iy <= maxIy; iy++) {
    for (let ix = minIx; ix <= maxIx; ix++) {
      const site = makeSite(ix, iy, policy, hatch);
      candidates.push({ site, distance: manhattan(site.outside, hatch), order: iy * width + ix });
    }
  }
  candidates.sort((a, b) => a.distance - b.distance || a.order - b.order);
  for (const candidate of candidates) {
    if (isSiteValid(world, config, policy, hatch, candidate.site)) return candidate.site;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Step 1 — shelter structures
// ---------------------------------------------------------------------------

function planStructureTile(
  world: WorldState,
  config: SimConfig,
  designations: Designations,
  planned: Record<StructureKind, Set<TileIndex>>,
  kind: StructureKind,
  tile: TileIndex,
): void {
  const layer: StructureLayer = config.build.structures[kind].layer;
  if ((world.map.structures[layer][tile] ?? null) === kind) return;
  if (world.map.blueprints[blueprintKey(layer, tile)] !== undefined) return;
  if ((world.map.objects[tile] ?? null) !== null) {
    addRemovalDesignation(world, config, designations, tile);
    return;
  }
  planned[kind].add(tile);
}

function planStructures(
  world: WorldState,
  config: SimConfig,
  policy: BasePolicyConfig,
  designations: Designations,
  planned: Record<StructureKind, Set<TileIndex>>,
  site: RoomSite,
): void {
  const width = world.map.width;
  const roomWidth = policy.room.width;
  const roomHeight = policy.room.height;

  for (let y = site.iy - 1; y <= site.iy + roomHeight; y++) {
    for (let x = site.ix - 1; x <= site.ix + roomWidth; x++) {
      const tile = toIndex(width, x, y);
      const onRing = x === site.ix - 1 || x === site.ix + roomWidth || y === site.iy - 1 || y === site.iy + roomHeight;
      if (onRing) {
        const isDoor = x === site.door.x && y === site.door.y;
        planStructureTile(world, config, designations, planned, isDoor ? 'door' : 'wall', tile);
        continue;
      }
      planStructureTile(world, config, designations, planned, 'floor', tile);
      planStructureTile(world, config, designations, planned, 'roof', tile);
    }
  }

  for (const pos of site.wire) {
    planStructureTile(world, config, designations, planned, 'wire', toIndex(width, pos.x, pos.y));
  }
}

// ---------------------------------------------------------------------------
// Step 2 — interior buildings
// ---------------------------------------------------------------------------

function findCompletedBuilding(world: WorldState, kind: BuildingKindId, anchorTile: TileIndex): BuildingId | null {
  for (const building of Object.values(world.map.buildingsById)) {
    if (building.kind === kind && building.anchorTile === anchorTile) return building.id;
  }
  return null;
}

function planInteriorBuildings(
  world: WorldState,
  config: SimConfig,
  policy: BasePolicyConfig,
  designations: Designations,
  site: RoomSite,
): BuildingPlan {
  const width = world.map.width;
  const dx = Math.floor(policy.room.width / 2);
  const roomHeight = policy.room.height;

  const planned: { readonly kind: BuildingKindId; readonly anchor: TilePos }[] = [];
  for (let i = 0; i < world.colonistIds.length; i++) {
    planned.push({ kind: 'bed', anchor: { x: site.ix + i, y: site.iy } });
  }
  planned.push({ kind: 'researchBench', anchor: { x: site.ix + dx + 1, y: site.iy } });
  planned.push({ kind: 'lamp', anchor: { x: site.ix + dx + 3, y: site.iy } });
  planned.push({ kind: 'table', anchor: { x: site.ix + dx + 1, y: site.iy + 2 } });
  planned.push({ kind: 'electricStove', anchor: { x: site.ix, y: site.iy + roomHeight - 1 } });
  planned.push({ kind: 'woodGenerator', anchor: { x: site.generator.x, y: site.generator.y } });

  const commands: SimCommand[] = [];
  let bill: SimCommand | null = null;

  for (const entry of planned) {
    const anchorIndex = toIndex(width, entry.anchor.x, entry.anchor.y);
    const completedId = findCompletedBuilding(world, entry.kind, anchorIndex);
    if (completedId !== null) {
      if (entry.kind === 'electricStove') {
        const bills = world.billsByBuildingId[String(completedId)] ?? [];
        if (bills.length === 0) {
          bill = {
            type: 'addBill',
            buildingId: completedId,
            recipe: policy.stoveBill.recipe,
            mode: 'doUntilX',
            target: policy.stoveBill.target,
          };
        }
      }
      continue;
    }
    const blueprint = world.map.blueprints[blueprintKey('building', anchorIndex)];
    if (blueprint !== undefined && blueprint.kind === entry.kind) continue;
    if (!isBuildingUnlocked(world.research, config.build.buildings[entry.kind].requiredResearch)) continue;

    const footprint = getBuildingFootprint(world.map, entry.kind, entry.anchor, 0, config.build);
    if (footprint === null) continue;
    let blocked = false;
    for (const tile of footprint) {
      if ((world.map.objects[tile] ?? null) === null) continue;
      blocked = true;
      addRemovalDesignation(world, config, designations, tile);
    }
    if (blocked) continue;

    const dryRun = placeBuildingBlueprint(world.map, entry.kind, entry.anchor, 0, config.map, config.build);
    if (dryRun.rejected !== null) continue;
    commands.push({
      type: 'placeBuilding',
      building: entry.kind,
      x: entry.anchor.x,
      y: entry.anchor.y,
      rotation: 0,
    });
  }

  return { commands, bill };
}

// ---------------------------------------------------------------------------
// Step 3 — research
// ---------------------------------------------------------------------------

function planResearch(world: WorldState, config: SimConfig, policy: BasePolicyConfig): SimCommand | null {
  if (world.research.activeId !== null) return null;
  for (const nodeId of policy.researchOrder) {
    if (getResearchNodeStatus(world.research, nodeId, config.research) === 'available') {
      return { type: 'setActiveResearch', nodeId };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Step 4 — harvesting
// ---------------------------------------------------------------------------

function pendingResources(
  world: WorldState,
  config: SimConfig,
  designated: ReadonlySet<TileIndex>,
): Record<MaterialResource, number> {
  let wood = 0;
  let stone = 0;
  let steel = 0;
  for (const tile of designated) {
    const object = world.map.objects[tile] ?? null;
    if (object === null) continue;
    const harvest = config.map.objects[object].harvest;
    if (harvest === null) continue;
    wood += harvest.yield.wood ?? 0;
    stone += harvest.yield.stone ?? 0;
    steel += harvest.yield.steel ?? 0;
  }
  return { wood, stone, steel };
}

function stockResource(world: WorldState, resource: MaterialResource): number {
  let total = world.storage[resource] ?? 0;
  for (const item of Object.values(world.items)) {
    if (item.itemKind === resource) total += item.amount;
  }
  return total;
}

function makeBuckets(maxDistance: number): TileIndex[][] {
  const buckets: TileIndex[][] = [];
  for (let distance = 0; distance <= maxDistance; distance++) buckets.push([]);
  return buckets;
}

/** Add the next candidates (already in (distance, index) order) until stock + pending reaches `target`. */
function designateUntilTarget(
  world: WorldState,
  config: SimConfig,
  designations: Designations,
  buckets: readonly TileIndex[][],
  object: MapObjectId,
  resource: MaterialResource,
  stock: number,
  pending: number,
  target: number,
): number {
  const perTile = harvestYield(config, object, resource);
  let current = pending;
  outer: for (const bucket of buckets) {
    for (const tile of bucket) {
      if (stock + current >= target) break outer;
      if (!addRemovalDesignation(world, config, designations, tile)) continue;
      current += perTile;
    }
  }
  return current;
}

function planHarvest(
  world: WorldState,
  config: SimConfig,
  policy: BasePolicyConfig,
  hatch: TilePos,
  designations: Designations,
): void {
  const width = world.map.width;
  const total = world.map.objects.length;
  const maxDistance = Math.max(
    policy.radius.forage,
    policy.radius.chop,
    policy.radius.mine,
    policy.radius.ruins,
  );
  const forageRadius = policy.radius.forage;
  const chopRadius = policy.radius.chop;
  const mineRadius = policy.radius.mine;
  const ruinsRadius = policy.radius.ruins;

  const chopBuckets = makeBuckets(maxDistance);
  const mineBuckets = makeBuckets(maxDistance);
  const ruinBuckets = makeBuckets(maxDistance);

  // Pending yields of the designations that already exist or were collected by steps 1-2 (WLD-121 step 4).
  const pending = pendingResources(world, config, designations.designated);

  // One ascending pass over the map fills every bucket; each bucket keeps ascending tile index order.
  for (let tile = 0; tile < total; tile++) {
    const object = world.map.objects[tile] ?? null;
    if (object === null) continue;
    const x = tile % width;
    const y = (tile - x) / width;
    const distance = Math.abs(x - hatch.x) + Math.abs(y - hatch.y);
    if (distance > maxDistance) continue;

    if (object === 'berryBush') {
      if (
        distance <= forageRadius &&
        !designations.designated.has(tile) &&
        isBerryReady(world.berryRegrowByTile, tile, world.tick)
      ) {
        addForageDesignation(designations, tile);
      }
    } else if (object === 'tree') {
      if (distance <= chopRadius) chopBuckets[distance]?.push(tile);
    } else if (object === 'rockHill') {
      if (distance <= mineRadius && hasPassableNeighbour(world, tile)) mineBuckets[distance]?.push(tile);
    } else if (object === 'ruin') {
      if (distance <= ruinsRadius) ruinBuckets[distance]?.push(tile);
    }
  }

  // Each loop adds only its own resource to the pending sum, so the three budgets stay independent.
  designateUntilTarget(
    world,
    config,
    designations,
    chopBuckets,
    'tree',
    'wood',
    stockResource(world, 'wood'),
    pending.wood,
    policy.woodTarget,
  );
  designateUntilTarget(
    world,
    config,
    designations,
    mineBuckets,
    'rockHill',
    'stone',
    stockResource(world, 'stone'),
    pending.stone,
    policy.stoneTarget,
  );
  designateUntilTarget(
    world,
    config,
    designations,
    ruinBuckets,
    'ruin',
    'steel',
    stockResource(world, 'steel'),
    pending.steel,
    policy.steelTarget,
  );
}

// ---------------------------------------------------------------------------
// Step 5 — growing zone
// ---------------------------------------------------------------------------

function hasAnyStructure(world: WorldState, tile: TileIndex): boolean {
  return STRUCTURE_LAYERS.some((layer) => (world.map.structures[layer][tile] ?? null) !== null);
}

function hasAnyBlueprint(world: WorldState, tile: TileIndex): boolean {
  return STRUCTURE_LAYERS.some((layer) => world.map.blueprints[blueprintKey(layer, tile)] !== undefined);
}

function addReserved(reserved: Set<TileIndex>, width: number, height: number, x: number, y: number): void {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  reserved.add(toIndex(width, x, y));
}

function planGrowingZone(
  world: WorldState,
  config: SimConfig,
  policy: BasePolicyConfig,
  hatch: TilePos,
  site: RoomSite | null,
): SimCommand | null {
  for (const zone of Object.values(world.map.zonesById)) {
    if (zone.kind === 'growing') return null;
  }

  const width = world.map.width;
  const height = world.map.height;
  const reserved = new Set<TileIndex>();

  addReserved(reserved, width, height, hatch.x, hatch.y);
  addReserved(reserved, width, height, hatch.x + 1, hatch.y);
  addReserved(reserved, width, height, hatch.x - 1, hatch.y);
  addReserved(reserved, width, height, hatch.x, hatch.y + 1);
  addReserved(reserved, width, height, hatch.x, hatch.y - 1);

  if (site !== null) {
    const roomWidth = policy.room.width;
    const roomHeight = policy.room.height;
    for (let y = site.iy - 2; y <= site.iy + roomHeight + 1; y++) {
      for (let x = site.ix - 2; x <= site.ix + roomWidth + 1; x++) {
        addReserved(reserved, width, height, x, y);
      }
    }
    const generatorSize = config.build.buildings.woodGenerator.size;
    for (let dy = -1; dy <= generatorSize.h; dy++) {
      for (let dx = -1; dx <= generatorSize.w; dx++) {
        addReserved(reserved, width, height, site.generator.x + dx, site.generator.y + dy);
      }
    }
    for (const pos of site.wire) addReserved(reserved, width, height, pos.x, pos.y);
  }

  const zoneTiles = new Set<TileIndex>();
  for (const zone of Object.values(world.map.zonesById)) {
    for (const tile of zone.tiles) zoneTiles.add(tile);
  }

  const buckets: TileIndex[][] = [];
  for (let distance = 0; distance <= policy.radius.growing; distance++) buckets.push([]);
  const total = world.map.objects.length;
  for (let tile = 0; tile < total; tile++) {
    const x = tile % width;
    const y = (tile - x) / width;
    const distance = Math.abs(x - hatch.x) + Math.abs(y - hatch.y);
    if (distance > policy.radius.growing) continue;
    if (world.map.terrain[tile] !== 'soil') continue;
    if ((world.map.objects[tile] ?? null) !== null) continue;
    if (world.nav.passable[tile] !== 1) continue;
    if (zoneTiles.has(tile) || reserved.has(tile)) continue;
    if (hasAnyStructure(world, tile) || hasAnyBlueprint(world, tile)) continue;
    buckets[distance]?.push(tile);
  }

  const selected: TileIndex[] = [];
  for (const bucket of buckets) {
    for (const tile of bucket) {
      if (selected.length >= policy.growingTiles) break;
      selected.push(tile);
    }
    if (selected.length >= policy.growingTiles) break;
  }
  if (selected.length === 0) return null;

  selected.sort((a, b) => a - b);
  return {
    type: 'createZone',
    zone: { kind: 'growing', crop: policy.growingCrop },
    tiles: selected.map((tile) => toTilePos(width, tile)),
  };
}

// ---------------------------------------------------------------------------
// Policy
// ---------------------------------------------------------------------------

function evaluate(world: WorldState, config: SimConfig, policy: BasePolicyConfig): SimCommand[] {
  const width = world.map.width;
  const hatch = toTilePos(width, world.map.hatchIndex);
  const designations = createDesignations(world);
  const site = findSite(world, config, policy, hatch);

  const plannedStructures: Record<StructureKind, Set<TileIndex>> = {
    wall: new Set(),
    door: new Set(),
    floor: new Set(),
    roof: new Set(),
    wire: new Set(),
    sandbag: new Set(),
    barricade: new Set(),
    rampartWood: new Set(),
    rampartStone: new Set(),
    rampartSteel: new Set(),
    gateWood: new Set(),
    gateStone: new Set(),
    gateSteel: new Set(),
  };
  if (site !== null) planStructures(world, config, policy, designations, plannedStructures, site);

  const buildings: BuildingPlan =
    site === null
      ? { commands: [], bill: null }
      : planInteriorBuildings(world, config, policy, designations, site);

  planHarvest(world, config, policy, hatch, designations);
  const research = planResearch(world, config, policy);
  const zone = planGrowingZone(world, config, policy, hatch, site);

  const commands: SimCommand[] = [];
  if (research !== null) commands.push(research);
  for (const kind of REMOVAL_ORDER) {
    const tiles = sortedTiles(designations[kind], width);
    if (tiles.length > 0) commands.push({ type: 'designateHarvest', designation: kind, tiles });
  }
  const forageTiles = sortedTiles(designations.forage, width);
  if (forageTiles.length > 0) commands.push({ type: 'designateHarvest', designation: 'forage', tiles: forageTiles });
  for (const kind of STRUCTURE_ORDER) {
    const tiles = sortedTiles(plannedStructures[kind], width);
    if (tiles.length > 0) commands.push({ type: 'placeBlueprints', structure: kind, tiles });
  }
  for (const command of buildings.commands) commands.push(command);
  if (buildings.bill !== null) commands.push(buildings.bill);
  if (zone !== null) commands.push(zone);
  return commands;
}

export function createBasePolicy(policyConfig: BasePolicyConfig): Sim15dPolicy {
  return (world: WorldState, config: SimConfig): readonly SimCommand[] => evaluate(world, config, policyConfig);
}
