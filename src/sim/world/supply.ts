/**
 * WLD-100~103 (W2-2): derived supply claims, hatch slot accounting and the shared supply / destination choices used by
 * the job assignment and arrival handling. Overhaul R3 물류안 A (WLD-191 / 192): haul destinations are the hatch and the
 * shelf tiles (racks) ranked by `getStorageRank` — only destRank > srcRank; repair costs come from the hatch and the
 * storage racks.
 *
 * Pure: inputs are never mutated. Every value comes from the injected config.
 */

import { ITEM_KIND_IDS } from '../items/types';
import type { ItemKindId } from '../items/types';
import { initialFreshness } from '../items';
import { RESOURCE_IDS, isTilePassable, toTilePos } from '../map';
import type { TileIndex } from '../map/types';
import { getStorageRank } from './shelfIndex';
import type {
  GroundItem,
  HaulDestination,
  ItemId,
  SimConfig,
  SupplyClaims,
  SupplySource,
  WorldState,
} from './types';

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

/** Manhattan distance between two tile indices. */
export function tileDistance(width: number, a: TileIndex, b: TileIndex): number {
  const pa = toTilePos(width, a);
  const pb = toTilePos(width, b);
  return Math.abs(pa.x - pb.x) + Math.abs(pa.y - pb.y);
}

// ---------------------------------------------------------------------------
// WLD-100 derived supply claims (never stored)
// ---------------------------------------------------------------------------

interface MutableClaims {
  storage: Partial<Record<ItemKindId, number>>;
  items: Record<ItemId, number>;
}

function addStorageClaim(claims: MutableClaims, kind: ItemKindId, amount: number): void {
  if (!(amount > 0)) return;
  claims.storage[kind] = (claims.storage[kind] ?? 0) + amount;
}

function addItemClaim(claims: MutableClaims, itemId: ItemId, amount: number): void {
  if (!(amount > 0)) return;
  claims.items[itemId] = (claims.items[itemId] ?? 0) + amount;
}

function claimSource(
  claims: MutableClaims,
  source: SupplySource,
  kind: ItemKindId,
  amount: number,
): void {
  if (source.kind === 'storage') addStorageClaim(claims, kind, amount);
  else addItemClaim(claims, source.itemId, amount);
}

/**
 * WLD-100: units of every kind claimed by the current jobs: deliver / refuel in 'toStorage' (their amount),
 * eat in 'travel' (1 unit), cook ingredients not yet fetched, and every repair job's repair cost (hatch only).
 */
export function getSupplyClaims(world: WorldState, config: SimConfig): SupplyClaims {
  const claims: MutableClaims = { storage: {}, items: {} };

  for (const colonistId of world.colonistIds) {
    const job = world.jobById[colonistId];
    if (job === undefined || job === null) continue;

    switch (job.kind) {
      case 'deliver':
        if (job.stage === 'toStorage') claimSource(claims, job.source, job.resource, job.amount);
        break;
      case 'refuel': {
        if (job.stage !== 'toStorage') break;
        const building = world.map.buildingsById[job.buildingId];
        if (building === undefined) break;
        const spec = config.power.fuelGenerators[building.kind];
        if (spec === undefined) break;
        claimSource(claims, job.source, spec.fuelItem, job.amount);
        break;
      }
      case 'feed':
        if (job.stage === 'fetch') claimSource(claims, job.source, job.itemKind, 1);
        break;
      case 'eat':
        // WLD-100: a meal on its way claims one unit (overhaul R0 deletes the WLD-113 table meal).
        if (job.stage === 'travel') claimSource(claims, job.source, job.itemKind, 1);
        break;
      case 'cook':
        for (let i = job.fetched; i < job.ingredients.length; i++) {
          const ingredient = job.ingredients[i];
          if (ingredient === undefined) continue;
          claimSource(claims, ingredient.source, ingredient.itemKind, ingredient.amount);
        }
        break;
      case 'unload':
        // WLD-191: units still in the hatch on their way to a shelf.
        if (job.stage === 'toStorage') addStorageClaim(claims, job.itemKind, job.amount);
        break;
      case 'repair': {
        // WLD-192: the cost is claimed from the hatch first, the rest from storage-rack stacks (shelf index order).
        const cost = config.power.repair.cost;
        for (const kind of RESOURCE_IDS) {
          let left = cost[kind] ?? 0;
          if (!(left > 0)) continue;
          const hatch = Math.min(left, Math.max(0, (world.storage[kind] ?? 0) - (claims.storage[kind] ?? 0)));
          addStorageClaim(claims, kind, hatch);
          left -= hatch;
          for (const stack of storageRackStacks(world, kind)) {
            if (!(left > 0)) break;
            const take = Math.min(left, Math.max(0, stack.amount - (claims.items[stack.id] ?? 0)));
            addItemClaim(claims, stack.id, take);
            left -= take;
          }
          addStorageClaim(claims, kind, left);
        }
        break;
      }
      default:
        break;
    }
  }

  return { storage: claims.storage, items: claims.items };
}

// ---------------------------------------------------------------------------
// WLD-102 hatch virtual slots
// ---------------------------------------------------------------------------

/** WLD-102: Σ ceil(count / maxStack) over kinds held in the hatch storage (count > 0). */
export function getHatchSlotsUsed(world: WorldState, config: SimConfig): number {
  let slots = 0;
  for (const kind of ITEM_KIND_IDS) {
    const count = world.storage[kind] ?? 0;
    if (count <= 0) continue;
    slots += Math.ceil(count / config.item.items[kind].maxStack);
  }
  return slots;
}

/** Units of every kind already on their way into the hatch (assigned hauls, both stages), in ONE pass. */
function hatchIncomingByKind(
  world: WorldState,
  config: SimConfig,
): Partial<Record<ItemKindId, number>> {
  const incoming: Partial<Record<ItemKindId, number>> = {};
  for (const colonistId of world.colonistIds) {
    const job = world.jobById[colonistId];
    if (job === undefined || job === null || job.kind !== 'haul' || job.destination.kind !== 'storage') continue;
    if (job.stage === 'toItem') {
      const item = world.items[job.itemId];
      if (item === undefined) continue;
      incoming[item.itemKind] =
        (incoming[item.itemKind] ?? 0) + Math.min(item.amount, config.work.carryCapacity);
    } else {
      const carry = world.carryById[colonistId];
      if (carry === null || carry === undefined) continue;
      incoming[carry.itemKind] = (incoming[carry.itemKind] ?? 0) + carry.amount;
    }
  }
  return incoming;
}

/**
 * WLD-102: largest amount of `kind` the hatch can take right now without exceeding its virtual slot limit
 * (current storage + hauls already on their way + the candidate amount).
 */
export function hatchRoomFor(world: WorldState, kind: ItemKindId, config: SimConfig): number {
  const maxStack = config.item.items[kind].maxStack;
  const limit = config.world.storage.hatchVirtualSlots;
  const incoming = hatchIncomingByKind(world, config);
  const current = (world.storage[kind] ?? 0) + (incoming[kind] ?? 0);

  let otherSlots = 0;
  for (const other of ITEM_KIND_IDS) {
    if (other === kind) continue;
    const count = (world.storage[other] ?? 0) + (incoming[other] ?? 0);
    if (count <= 0) continue;
    otherSlots += Math.ceil(count / config.item.items[other].maxStack);
  }

  if (current <= 0) {
    const freeSlots = limit - otherSlots;
    return freeSlots > 0 ? freeSlots * maxStack : 0;
  }

  const slots = Math.ceil(current / maxStack);
  const freeInLastSlot = slots * maxStack - current;
  const freeSlots = limit - otherSlots - slots;
  if (freeSlots <= 0) return Math.max(0, freeInLastSlot);
  return freeInLastSlot + freeSlots * maxStack;
}

// ---------------------------------------------------------------------------
// WLD-100 supply source selection
// ---------------------------------------------------------------------------

export interface SupplyChoice {
  readonly source: SupplySource;
  readonly available: number;
  readonly tile: TileIndex;
  /** The ground stack for an item source, else null. */
  readonly item: GroundItem | null;
}

/**
 * WLD-100: every supplier of `kind` — the hatch first, then every ground stack
 * in `seq` order, except stacks reserved by a haul (`item:<id>`). Availability = count − claim. `accept` can reject
 * unreachable suppliers. The caller applies its own ordering (distance / freshness / …).
 */
export function listSupplySources(
  world: WorldState,
  kind: ItemKindId,
  claims: SupplyClaims,
  accept: ((source: SupplySource, tile: TileIndex) => boolean) | null = null,
): SupplyChoice[] {
  const choices: SupplyChoice[] = [];

  const storageAvailable = (world.storage[kind] ?? 0) - (claims.storage[kind] ?? 0);
  if (storageAvailable > 0 && (accept === null || accept({ kind: 'storage' }, world.map.hatchIndex))) {
    choices.push({
      source: { kind: 'storage' },
      available: storageAvailable,
      tile: world.map.hatchIndex,
      item: null,
    });
  }

  const stacks = Object.values(world.items)
    .filter((item): item is GroundItem => item !== undefined && item.itemKind === kind)
    .sort((a, b) => a.seq - b.seq);
  for (const item of stacks) {
    if (world.reservations['item:' + item.id] !== undefined) continue;
    const available = item.amount - (claims.items[item.id] ?? 0);
    if (available <= 0) continue;
    if (accept !== null && !accept({ kind: 'item', itemId: item.id }, item.tile)) continue;
    choices.push({ source: { kind: 'item', itemId: item.id }, available, tile: item.tile, item });
  }

  return choices;
}

/**
 * WLD-100: the closest supplier of `kind` for a colonist on `colonistTile` (see `listSupplySources`).
 * Ties: the hatch before a ground stack, then the stack `seq`.
 */
export function findSupplySource(
  world: WorldState,
  kind: ItemKindId,
  colonistTile: TileIndex,
  claims: SupplyClaims,
  accept: ((source: SupplySource, tile: TileIndex) => boolean) | null = null,
): SupplyChoice | null {
  const width = world.map.width;
  let best: SupplyChoice | null = null;
  let bestDistance = 0;

  for (const choice of listSupplySources(world, kind, claims, accept)) {
    const distance = tileDistance(width, colonistTile, choice.tile);
    // The list order (hatch, then stack seq) breaks distance ties because only a strictly closer source wins.
    if (best === null || distance < bestDistance) {
      best = choice;
      bestDistance = distance;
    }
  }

  return best;
}

// ---------------------------------------------------------------------------
// WLD-191 물류안 A destinations / WLD-192 storage-rack supply
// ---------------------------------------------------------------------------

/** WLD-192 ground stacks of `kind` on storage-rack tiles (shelf.cooling false), shelf index order then seq. */
export function storageRackStacks(world: WorldState, kind: ItemKindId): GroundItem[] {
  const out: GroundItem[] = [];
  const rackOrder = new Map<number, number>();
  world.shelfIndex.storageTiles.forEach((tile, order) => rackOrder.set(tile, order));
  for (const item of Object.values(world.items)) {
    // 개편 R7 WLD-273 (R7 독립 검수 B3): a crate stack is never rack stock, wherever it lies.
    if (item === undefined || item.itemKind !== kind || !rackOrder.has(item.tile) || item.inCrate === true) continue;
    out.push(item);
  }
  return out.sort((a, b) => rackOrder.get(a.tile)! - rackOrder.get(b.tile)! || a.seq - b.seq);
}

/** WLD-192 units of `kind` the hatch + storage racks can still give (claims subtracted). */
export function repairSupplyAvailable(world: WorldState, kind: ItemKindId, claims: SupplyClaims): number {
  let total = (world.storage[kind] ?? 0) - (claims.storage[kind] ?? 0);
  for (const stack of storageRackStacks(world, kind)) {
    if (world.reservations['item:' + stack.id] !== undefined) continue;
    total += Math.max(0, stack.amount - (claims.items[stack.id] ?? 0));
  }
  return total;
}

/** Ground stacks per tile (one pass, WLD-190 temporary table). */
export function itemsByTile(world: WorldState): Map<TileIndex, GroundItem[]> {
  const byTile = new Map<TileIndex, GroundItem[]>();
  for (const item of Object.values(world.items)) {
    if (item === undefined) continue;
    const list = byTile.get(item.tile);
    if (list === undefined) byTile.set(item.tile, [item]);
    else list.push(item);
  }
  return byTile;
}

/**
 * WLD-191 room a shelf tile has for `kind`: 0 unless no other kind lies there, no `slot:<tile>` is held and the same
 * kind sums below maxStack; else maxStack − sum. `ownSlot` = the caller holds that slot (its reservation is ignored).
 */
export function shelfRoom(
  world: WorldState,
  tile: TileIndex,
  kind: ItemKindId,
  byTile: ReadonlyMap<TileIndex, readonly GroundItem[]>,
  config: SimConfig,
  ownSlot = false,
): number {
  if (!ownSlot && world.reservations['slot:' + tile] !== undefined) return 0;
  let sum = 0;
  for (const item of byTile.get(tile) ?? []) {
    if (item.itemKind !== kind) return 0;
    sum += item.amount;
  }
  return Math.max(0, config.item.items[kind].maxStack - sum);
}

export interface LogisticsDestinationChoice {
  readonly destination: HaulDestination;
  /** Units the destination can take (hatch room / shelf room), >= 1. */
  readonly room: number;
  /** Destination tile (the hatch tile for storage). */
  readonly tile: TileIndex;
  readonly rank: number;
}

/**
 * WLD-191: the best place for `kind` above `srcRank` reachable in `region`: rank high -> low; at a shelf rank, a less
 * full same-kind shelf tile first, then an empty one, each in shelf index order; the hatch is one place of its rank
 * (needs WLD-102 room). Null when no place with destRank > srcRank has room.
 */
export function findLogisticsDestination(
  world: WorldState,
  kind: ItemKindId,
  srcRank: number,
  region: number,
  byTile: ReadonlyMap<TileIndex, readonly GroundItem[]>,
  config: SimConfig,
): LogisticsDestinationChoice | null {
  const options: { rank: number; order: number; choice: LogisticsDestinationChoice }[] = [];
  const hatch = world.map.hatchIndex;
  const hatchRank = getStorageRank(world.map, { kind: 'storage' }, kind, config);
  if (hatchRank > srcRank && world.nav.regionByTile[hatch] === region) {
    const room = hatchRoomFor(world, kind, config);
    if (room >= 1) options.push({ rank: hatchRank, order: 0, choice: { destination: { kind: 'storage' }, room, tile: hatch, rank: hatchRank } });
  }
  let order = 0;
  for (const tiles of [world.shelfIndex.freezerTiles, world.shelfIndex.storageTiles]) {
    for (const tile of tiles) {
      order++;
      const rank = getStorageRank(world.map, { kind: 'tile', tile }, kind, config);
      if (!(rank > srcRank) || world.nav.regionByTile[tile] !== region) continue;
      const room = shelfRoom(world, tile, kind, byTile, config);
      if (room < 1) continue;
      const partial = (byTile.get(tile) ?? []).length > 0;
      options.push({ rank, order: (partial ? 0 : 1) * 1e9 + order, choice: { destination: { kind: 'shelf', tile }, room, tile, rank } });
    }
  }
  options.sort((a, b) => b.rank - a.rank || a.order - b.order);
  return options[0]?.choice ?? null;
}

/** WLD-191 G5 cooldown: a srcRank >= 1 move of `kind` is allowed now. */
export function logisticsCooldownReady(world: WorldState, kind: ItemKindId, config: SimConfig): boolean {
  const rules = config.world.storage.cooldownTicks;
  const { lastTick, lastTickByKind } = world.logisticsCooldown;
  if (lastTick !== null && world.tick - lastTick < rules.global) return false;
  const last = lastTickByKind[kind];
  return last === undefined || world.tick - last >= rules.perKind;
}

// ---------------------------------------------------------------------------
// WLD-103 hatch-only haul destination (kept for the hatch room contract)
// ---------------------------------------------------------------------------

export interface HaulDestinationChoice {
  /** Units that can be carried into the hatch (already capped by the hatch room). */
  readonly amount: number;
  readonly tile: TileIndex;
}

/**
 * WLD-103: the hatch as the destination of the ground stack `item` when the hatch is in `region` and has room for at
 * least one unit (WLD-102 virtual slots); else null. Amount = min(stack, carryCapacity, hatch room).
 */
export function findHaulDestination(
  world: WorldState,
  item: GroundItem,
  region: number,
  config: SimConfig,
): HaulDestinationChoice | null {
  if (world.nav.regionByTile[world.map.hatchIndex] !== region) return null;
  const maxAmount = Math.min(item.amount, config.work.carryCapacity);
  const amount = Math.min(maxAmount, hatchRoomFor(world, item.itemKind, config));
  if (amount < 1) return null;
  return { amount, tile: world.map.hatchIndex };
}

/**
 * 개편 R7 WLD-271 the hatch-front tile: the hatch's 4 neighbours in the order down → right → left → up, the first one a
 * colonist can stand on with no structure (rack, door, wall …) and no building on it; the hatch tile when none (R7
 * 독립 검수 B3 — a crate on a rack tile would become rack stock).
 */
export function getHatchFrontTile(world: WorldState, config: SimConfig): TileIndex {
  const { width, height, hatchIndex } = world.map;
  const x = hatchIndex % width;
  const y = (hatchIndex - x) / width;
  const order: readonly [number, number][] = [[0, 1], [1, 0], [-1, 0], [0, -1]];
  for (const [dx, dy] of order) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
    const tile = ny * width + nx;
    const structure = world.map.structures.building[tile] ?? null;
    const building = world.map.buildingIdByTile[tile] ?? -1;
    if (structure === null && building < 0 && isTilePassable(world.map, tile, config.map, config.build)) return tile;
  }
  return hatchIndex;
}

/** 개편 R7 WLD-270 the derived supply crates: inCrate stacks grouped by tile (ascending), counts summed per kind. */
export function listSupplyCrates(world: WorldState): readonly import('./types').SupplyCrateView[] {
  const byTile = new Map<TileIndex, Partial<Record<ItemKindId, number>>>();
  for (const item of Object.values(world.items)) {
    if (item.inCrate !== true) continue;
    const items = byTile.get(item.tile) ?? {};
    items[item.itemKind] = (items[item.itemKind] ?? 0) + item.amount;
    byTile.set(item.tile, items);
  }
  return [...byTile.entries()].sort((a, b) => a[0] - b[0]).map(([tile, items]) => ({ tile, items }));
}

/**
 * 개편 R7 WLD-271 add `amount` of `kind` to the supply crate on `tile` as inCrate stacks of at most maxStack (the only
 * code path that creates crate stacks — WLD-272).
 */
export function addToSupplyCrate(
  world: WorldState,
  kind: ItemKindId,
  amount: number,
  tile: TileIndex,
  config: SimConfig,
): WorldState {
  if (!(amount > 0)) return world;
  const maxStack = config.item.items[kind].maxStack;
  const freshness = initialFreshness(kind, config.item);
  let result = world;
  for (let left = amount; left > 0; left -= maxStack) {
    const seq = result.nextItemSeq;
    const item = { id: 'i' + seq, seq, itemKind: kind, amount: Math.min(left, maxStack), tile, freshness, inCrate: true as const };
    result = { ...result, items: { ...result.items, [item.id]: item }, nextItemSeq: seq + 1 };
  }
  return result;
}
