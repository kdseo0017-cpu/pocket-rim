/**
 * WLD-100~105 (W2-2): derived supply claims, stockpile priority / hatch slot accounting and the shared supply /
 * destination choices used by the job assignment and arrival handling.
 *
 * Pure: inputs are never mutated. Every value comes from the injected config.
 */

import { ITEM_KIND_IDS } from '../items/types';
import type { ItemKindId } from '../items/types';
import { RESOURCE_IDS, toTilePos } from '../map';
import type { StockpileSettings, TileIndex } from '../map/types';
import type {
  GroundItem,
  HaulDestination,
  ItemId,
  SimConfig,
  SupplyClaims,
  SupplySource,
  TargetKey,
  WorldState,
} from './types';

// ---------------------------------------------------------------------------
// Geometry / zone helpers
// ---------------------------------------------------------------------------

/** Manhattan distance between two tile indices. */
export function tileDistance(width: number, a: TileIndex, b: TileIndex): number {
  const pa = toTilePos(width, a);
  const pb = toTilePos(width, b);
  return Math.abs(pa.x - pb.x) + Math.abs(pa.y - pb.y);
}

/** MAP-60: the stockpile zone whose tiles include `tile`, or null. */
export function getStockpileZoneAt(world: WorldState, tile: TileIndex): StockpileSettings | null {
  for (const zone of Object.values(world.map.zonesById)) {
    if (zone.kind !== 'stockpile') continue;
    if (zone.tiles.includes(tile)) return zone;
  }
  return null;
}

/** WLD-102: the zone filter accepts `kind` (category allowed and item not denied). */
export function stockpileAccepts(
  settings: StockpileSettings,
  kind: ItemKindId,
  config: SimConfig,
): boolean {
  return (
    settings.allowedCategories.includes(config.item.items[kind].category) &&
    !settings.deniedItems.includes(kind)
  );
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
 * WLD-100: units of every kind claimed by the current jobs: deliver / refuel / unload in 'toStorage' (their amount),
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
      case 'unload':
        // WLD-105: the units leave the hatch when they are picked up at `toStorage` and move into carryById, so
        // only that stage still claims a hatch stack.
        if (job.stage === 'toStorage') addStorageClaim(claims, job.itemKind, job.amount);
        break;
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
// WLD-102 effective priority / hatch virtual slots
// ---------------------------------------------------------------------------

/** WLD-102: effective priority of a ground stack where it lies (0 = refused / outside any stockpile / unknown). */
export function getStoredPriority(world: WorldState, itemId: ItemId, config: SimConfig): number {
  const item = world.items[itemId];
  if (item === undefined) return 0;
  const zone = getStockpileZoneAt(world, item.tile);
  if (zone === null || !stockpileAccepts(zone, item.itemKind, config)) return 0;
  return config.world.storage.priorityRank[zone.priority];
}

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
    if (job.destination.kind !== 'storage') continue;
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
 * WLD-100: every supplier of `kind` — the hatch first, then every ground stack (inside or outside stockpile zones)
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
// WLD-103 / WLD-105 haul destinations
// ---------------------------------------------------------------------------

export interface HaulDestinationChoice {
  readonly destination: HaulDestination;
  readonly slotKey: TargetKey | null;
  /** Units that can be carried to this destination (already capped by the destination room). */
  readonly amount: number;
  readonly priority: number;
  readonly tile: TileIndex;
}

interface SlotChoice {
  readonly tile: TileIndex;
  readonly amount: number;
  readonly priority: number;
}

function isSlotReserved(world: WorldState, tile: TileIndex): boolean {
  return world.reservations['slot:' + tile] !== undefined;
}

/** Stockpile tiles that can receive `kind` (empty or the same kind below maxStack), `fromPriority` exceeded. */
function stockpileSlotChoices(
  world: WorldState,
  kind: ItemKindId,
  maxAmount: number,
  fromPriority: number,
  region: number,
  ignoredItemId: ItemId | null,
  config: SimConfig,
): SlotChoice[] {
  const maxStack = config.item.items[kind].maxStack;
  const choices: SlotChoice[] = [];
  const zones = Object.values(world.map.zonesById).sort((a, b) => a.id - b.id);

  // W2-4.5 ⑤: one pass over every ground stack summarises each tile (same-kind amount, any other kind present),
  // so the zone loop never rescans `world.items` per tile.
  interface TileSummary {
    sameAmount: number;
    otherKind: boolean;
  }
  const byTile = new Map<TileIndex, TileSummary>();
  for (const item of Object.values(world.items)) {
    if (item === undefined || item.id === ignoredItemId) continue;
    let summary = byTile.get(item.tile);
    if (summary === undefined) {
      summary = { sameAmount: 0, otherKind: false };
      byTile.set(item.tile, summary);
    }
    if (item.itemKind === kind) summary.sameAmount += item.amount;
    else summary.otherKind = true;
  }

  for (const zone of zones) {
    if (zone.kind !== 'stockpile') continue;
    if (!stockpileAccepts(zone, kind, config)) continue;
    const priority = config.world.storage.priorityRank[zone.priority];
    if (priority <= fromPriority) continue;

    for (const tile of zone.tiles) {
      if (isSlotReserved(world, tile)) continue;
      if (world.nav.regionByTile[tile] !== region) continue;

      const summary = byTile.get(tile);
      const sameAmount = summary === undefined ? 0 : summary.sameAmount;
      if (summary !== undefined && summary.otherKind) continue;
      const room = maxStack - sameAmount;
      if (room <= 0) continue;
      const amount = Math.min(maxAmount, room);
      if (amount < 1) continue;
      choices.push({ tile, amount, priority });
    }
  }

  return choices;
}

function betterSlotChoice(a: SlotChoice, b: SlotChoice, width: number, origin: TileIndex): SlotChoice {
  if (a.priority !== b.priority) return a.priority > b.priority ? a : b;
  const da = tileDistance(width, origin, a.tile);
  const db = tileDistance(width, origin, b.tile);
  if (da !== db) return da < db ? a : b;
  return a.tile <= b.tile ? a : b;
}

/** WLD-105: the best stockpile slot for `kind` (priority > the hatch), or null. */
export function findStockpileSlot(
  world: WorldState,
  kind: ItemKindId,
  maxAmount: number,
  origin: TileIndex,
  hatchPriority: number,
  region: number,
  config: SimConfig,
): SlotChoice | null {
  const choices = stockpileSlotChoices(world, kind, maxAmount, hatchPriority, region, null, config);
  let best: SlotChoice | null = null;
  for (const choice of choices) {
    best = best === null ? choice : betterSlotChoice(best, choice, world.map.width, origin);
  }
  return best;
}

/**
 * WLD-103: the best destination for the ground stack `item` (effective priority strictly greater than `fromPriority`).
 * The hatch is fixed at `hatchPriority`; stockpile tiles must accept the kind and have room. Ties: higher priority,
 * then the shorter Manhattan distance from the stack, then the lower tile index.
 */
export function findHaulDestination(
  world: WorldState,
  item: GroundItem,
  fromPriority: number,
  region: number,
  config: SimConfig,
): HaulDestinationChoice | null {
  const width = world.map.width;
  const maxAmount = Math.min(item.amount, config.work.carryCapacity);
  const hatchPriority = config.world.storage.priorityRank[config.world.storage.hatchPriority];

  let best: HaulDestinationChoice | null = null;

  if (
    fromPriority < hatchPriority &&
    world.nav.regionByTile[world.map.hatchIndex] === region
  ) {
    const room = hatchRoomFor(world, item.itemKind, config);
    const amount = Math.min(maxAmount, room);
    if (amount >= 1) {
      best = {
        destination: { kind: 'storage' },
        slotKey: null,
        amount,
        priority: hatchPriority,
        tile: world.map.hatchIndex,
      };
    }
  }

  const slots = stockpileSlotChoices(
    world,
    item.itemKind,
    maxAmount,
    fromPriority,
    region,
    item.id,
    config,
  );
  for (const slot of slots) {
    const choice: HaulDestinationChoice = {
      destination: { kind: 'slot', tile: slot.tile },
      slotKey: 'slot:' + slot.tile,
      amount: slot.amount,
      priority: slot.priority,
      tile: slot.tile,
    };
    best = betterDestination(best, choice, width, item.tile);
  }

  return best;
}

function betterDestination(
  a: HaulDestinationChoice | null,
  b: HaulDestinationChoice,
  width: number,
  origin: TileIndex,
): HaulDestinationChoice {
  if (a === null) return b;
  if (a.priority !== b.priority) return a.priority > b.priority ? a : b;
  const da = tileDistance(width, origin, a.tile);
  const db = tileDistance(width, origin, b.tile);
  if (da !== db) return da < db ? a : b;
  return a.tile <= b.tile ? a : b;
}
