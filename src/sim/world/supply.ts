/**
 * WLD-100~103 (W2-2): derived supply claims, hatch slot accounting and the shared supply / destination choices used by
 * the job assignment and arrival handling. Overhaul R0 (WLD-166): stockpile zones are deleted, so the hatch is the
 * only haul destination (no slot priority, no hatch -> stockpile unload, no stockpile cooldowns).
 *
 * Pure: inputs are never mutated. Every value comes from the injected config.
 */

import { ITEM_KIND_IDS } from '../items/types';
import type { ItemKindId } from '../items/types';
import { RESOURCE_IDS, toTilePos } from '../map';
import type { TileIndex } from '../map/types';
import type {
  GroundItem,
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
      case 'eat':
        // WLD-113 (W2-4): a table meal claims its planned units; a W2-2 meal plans exactly one.
        if (job.stage === 'travel') claimSource(claims, job.source, job.itemKind, job.plannedUnits);
        break;
      case 'cook':
        for (let i = job.fetched; i < job.ingredients.length; i++) {
          const ingredient = job.ingredients[i];
          if (ingredient === undefined) continue;
          claimSource(claims, ingredient.source, ingredient.itemKind, ingredient.amount);
        }
        break;
      case 'repair': {
        const cost = config.power.repair.cost;
        for (const kind of RESOURCE_IDS) {
          addStorageClaim(claims, kind, cost[kind] ?? 0);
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
    if (job === undefined || job === null || job.kind !== 'haul') continue;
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
// WLD-103 haul destination (overhaul R0 WLD-166: the hatch only)
// ---------------------------------------------------------------------------

export interface HaulDestinationChoice {
  /** Units that can be carried into the hatch (already capped by the hatch room). */
  readonly amount: number;
  readonly tile: TileIndex;
}

/**
 * WLD-103 / WLD-166: the hatch as the destination of the ground stack `item` when the hatch is in `region` and has
 * room for at least one unit (WLD-102 virtual slots); else null. Amount = min(stack, carryCapacity, hatch room).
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
