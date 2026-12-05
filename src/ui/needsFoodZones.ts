/**
 * W2-2 zone / stockpile / growing UI models and commands (P1a-03 / 04, AI-44).
 * Pure (ARCH-03/04): no input mutation, no randomness, no clocks — debounce uses the `nowMs` argument.
 */

import { STOCKPILE_PRESET_IDS } from '../data/viewConfig';
import type { StockpilePresetId, ViewConfig, ZoneToolId } from '../data/viewConfig';
import { ITEM_CONFIG } from '../data/itemConfig';
import { ITEM_CATEGORIES, ITEM_KIND_IDS } from '../sim/items/types';
import type { ItemCategory } from '../sim/items/types';
import { toIndex } from '../sim/map';
import type {
  StockpileSettings,
  TileIndex,
  TilePos,
  ZoneId,
  ZoneKind,
  ZoneSettings,
} from '../sim/map/types';
import type { SimCommand, SimConfig, WorldState } from '../sim/world/types';
import type {
  GrowingSheetModel,
  StockpileSheetEdit,
  StockpileSheetModel,
  ZoneLensOverlay,
  ZoneSettingsQueue,
} from './types';

/** UX-04 zone lens: one entry per zone tile, ascending zone id then ascending tile. */
export function zoneLensOverlay(world: WorldState): ZoneLensOverlay {
  const zones = Object.values(world.map.zonesById).sort((a, b) => a.id - b.id);
  return {
    tiles: zones.flatMap((zone) =>
      [...zone.tiles].sort((a, b) => a - b).map((tile) => ({
        tile,
        zoneId: zone.id,
        kind: zone.kind,
        priority: zone.kind === 'stockpile' ? zone.priority : null,
        crop: zone.kind === 'growing' ? zone.crop : null,
      })),
    ),
  };
}

/** P1a-04 stockpile sheet; null for an unknown zone or a growing zone. */
export function stockpileSheetModel(
  world: WorldState,
  zoneId: ZoneId,
  config: SimConfig,
  view: ViewConfig,
): StockpileSheetModel | null {
  const zone = world.map.zonesById[zoneId];
  if (zone === undefined || zone.kind !== 'stockpile') return null;
  let preset: StockpilePresetId | null = null;
  if (zone.deniedItems.length === 0) {
    for (const id of STOCKPILE_PRESET_IDS) {
      const spec = view.stockpilePresets[id];
      if (spec.categories.length !== zone.allowedCategories.length) continue;
      if (!spec.categories.every((category, index) => category === zone.allowedCategories[index])) continue;
      if (spec.priority !== null && spec.priority !== zone.priority) continue;
      preset = id;
      break;
    }
  }
  const occupied = new Set<TileIndex>(Object.values(world.items).map((item) => item.tile));
  return {
    zoneId: zone.id,
    priority: zone.priority,
    preset,
    tileCount: zone.tiles.length,
    usedTiles: zone.tiles.filter((tile) => occupied.has(tile)).length,
    categories: ITEM_CATEGORIES.map((category) => ({
      category,
      allowed: zone.allowedCategories.includes(category),
    })),
    items: ITEM_KIND_IDS.map((itemKind) => {
      const category = config.item.items[itemKind].category;
      return {
        itemKind,
        category,
        allowed: zone.allowedCategories.includes(category) && !zone.deniedItems.includes(itemKind),
      };
    }),
  };
}

const categoryOrder = (category: ItemCategory): number => ITEM_CATEGORIES.indexOf(category);

const registryOrder = (kind: keyof typeof ITEM_CONFIG.items): number =>
  (ITEM_KIND_IDS as readonly string[]).indexOf(kind);

/** P1a-04 stockpile sheet edit (OQ-126). Pure. */
export function applyStockpileEdit(
  settings: StockpileSettings,
  edit: StockpileSheetEdit,
  view: ViewConfig,
): StockpileSettings {
  switch (edit.kind) {
    case 'preset': {
      const spec = view.stockpilePresets[edit.preset];
      return {
        ...settings,
        allowedCategories: [...spec.categories],
        deniedItems: [],
        priority: spec.priority ?? settings.priority,
      };
    }
    case 'priority':
      return { ...settings, priority: edit.priority };
    case 'category': {
      const deniedWithoutCategory = settings.deniedItems.filter(
        (kind) => ITEM_CONFIG.items[kind].category !== edit.category,
      );
      if (edit.allowed) {
        if (settings.allowedCategories.includes(edit.category)) {
          return { ...settings, deniedItems: deniedWithoutCategory };
        }
        return {
          ...settings,
          allowedCategories: [...settings.allowedCategories, edit.category].sort(
            (a, b) => categoryOrder(a) - categoryOrder(b),
          ),
          deniedItems: deniedWithoutCategory,
        };
      }
      return {
        ...settings,
        allowedCategories: settings.allowedCategories.filter((category) => category !== edit.category),
        deniedItems: deniedWithoutCategory,
      };
    }
    case 'item': {
      const category = ITEM_CONFIG.items[edit.itemKind].category;
      const categoryAllowed = settings.allowedCategories.includes(category);
      if (!edit.allowed) {
        if (!categoryAllowed || settings.deniedItems.includes(edit.itemKind)) return settings;
        return {
          ...settings,
          deniedItems: [...settings.deniedItems, edit.itemKind].sort(
            (a, b) => registryOrder(a) - registryOrder(b),
          ),
        };
      }
      const deniedWithout = settings.deniedItems.filter((kind) => kind !== edit.itemKind);
      if (categoryAllowed) return { ...settings, deniedItems: deniedWithout };
      const siblings = ITEM_KIND_IDS.filter(
        (kind) => kind !== edit.itemKind && ITEM_CONFIG.items[kind].category === category,
      );
      return {
        ...settings,
        allowedCategories: [...settings.allowedCategories, category].sort(
          (a, b) => categoryOrder(a) - categoryOrder(b),
        ),
        deniedItems: [...deniedWithout, ...siblings].sort((a, b) => registryOrder(a) - registryOrder(b)),
      };
    }
  }
}

/** OQ-126 보완 ③: the last edit per zone is sent once, after the quiet time. Pure. */
export function queueZoneSettings(
  queue: ZoneSettingsQueue,
  zoneId: ZoneId,
  settings: ZoneSettings,
  nowMs: number,
  view: ViewConfig,
): ZoneSettingsQueue {
  return {
    pending: [...queue.pending.filter((entry) => entry.zoneId !== zoneId), {
      zoneId,
      settings,
      dueMs: nowMs + view.zoneFilterDebounceMs,
    }].sort((a, b) => a.zoneId - b.zoneId),
  };
}

/** Entries with dueMs <= nowMs become setZoneSettings commands (ascending zoneId). Pure. */
export function flushZoneSettings(
  queue: ZoneSettingsQueue,
  nowMs: number,
): { readonly queue: ZoneSettingsQueue; readonly commands: readonly SimCommand[] } {
  const commands: SimCommand[] = [];
  const remaining: { readonly zoneId: ZoneId; readonly settings: ZoneSettings; readonly dueMs: number }[] = [];
  for (const entry of queue.pending) {
    if (entry.dueMs <= nowMs) {
      commands.push({ type: 'setZoneSettings', zoneId: entry.zoneId, settings: entry.settings });
    } else {
      remaining.push(entry);
    }
  }
  return { queue: { pending: remaining }, commands };
}

/** P1a-04 growing zone sheet; null for an unknown zone or a stockpile. */
export function growingSheetModel(
  world: WorldState,
  zoneId: ZoneId,
  config: SimConfig,
): GrowingSheetModel | null {
  const zone = world.map.zonesById[zoneId];
  if (zone === undefined || zone.kind !== 'growing') return null;
  void config;
  let planted = 0;
  let mature = 0;
  let growthSum = 0;
  let maxFrost = 0;
  for (const tile of zone.tiles) {
    const crop = world.cropsByTile[String(tile)];
    if (crop === undefined) continue;
    planted += 1;
    growthSum += crop.growth;
    if (crop.growth >= 1) mature += 1;
    if (crop.frost > maxFrost) maxFrost = crop.frost;
  }
  return {
    zoneId: zone.id,
    crop: zone.crop,
    tileCount: zone.tiles.length,
    planted,
    mature,
    growthPct: planted === 0 ? 0 : Math.round((100 * growthSum) / planted),
    frostPct: planted === 0 ? 0 : Math.round(100 * maxFrost),
  };
}

/** AI-44 (W2-3) the one helper for a new zone's settings (zone tool preview + zoneToolCommands). */
export function defaultZoneSettings(kind: ZoneKind, view: ViewConfig): ZoneSettings {
  if (kind === 'stockpile') {
    return {
      kind: 'stockpile',
      priority: view.zoneDefaults.stockpile.priority,
      allowedCategories: [...view.stockpilePresets[view.zoneDefaults.stockpile.preset].categories],
      deniedItems: [],
    };
  }
  return { kind: 'growing', crop: view.zoneDefaults.growingCrop };
}

/** [구역] tools (P1a-03): zone creation / erase commands. */
export function zoneToolCommands(
  tool: ZoneToolId,
  tiles: readonly TilePos[],
  world: WorldState,
  view: ViewConfig,
): readonly SimCommand[] {
  if (tiles.length === 0) return [];
  if (tool === 'stockpile' || tool === 'growing') {
    return [{ type: 'createZone', zone: defaultZoneSettings(tool, view), tiles }];
  }
  const tileToZone = new Map<TileIndex, ZoneId>();
  for (const zone of Object.values(world.map.zonesById)) {
    for (const tile of zone.tiles) {
      if (!tileToZone.has(tile)) tileToZone.set(tile, zone.id);
    }
  }
  const byZone = new Map<ZoneId, TilePos[]>();
  for (const pos of tiles) {
    const zoneId = tileToZone.get(toIndex(world.map.width, pos.x, pos.y));
    if (zoneId === undefined) continue;
    const list = byZone.get(zoneId);
    if (list === undefined) byZone.set(zoneId, [pos]);
    else list.push(pos);
  }
  return [...byZone.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([zoneId, zoneTiles]) => ({ type: 'removeZoneTiles', zoneId, tiles: zoneTiles }));
}
