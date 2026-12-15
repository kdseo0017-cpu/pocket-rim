/**
 * Save slots contract (ARCH-13, ARCH-18). The world is serialized only through the simulation's
 * `serializeWorld` / `deserializeSave` (WLD-81/82) and stored as JSON text through a `StoragePort`.
 *
 * Slots: `autoSlotCount` rolling auto slots + `manualSlotCount` manual slots (HostConfig.saves).
 * Storage keys: `${keyPrefix}auto-${index}` / `${keyPrefix}manual-${index}` (default keyPrefix SAVE_KEY_PREFIX).
 * Stored value: JSON.stringify(StoredSlot).
 * Overhaul R0 WLD-161: the pre-overhaul slots live under LEGACY_SAVE_KEY_PREFIX ("save:") and are never loaded;
 * `resetLegacySaves` deletes them. Player preferences (`pocketRim_prefs`, src/platform PrefsPort) are not save slots
 * and survive the reset.
 */

import type { LegacySaveReset, SaveFile, SimConfig, WorldState } from '../sim/world/types';
import type { StoragePort } from '../platform/ports';

export type SlotKind = 'auto' | 'manual';

export interface SlotRef {
  readonly kind: SlotKind;
  /** 0-based index within its kind. */
  readonly index: number;
}

export interface SlotMeta {
  readonly kind: SlotKind;
  readonly index: number;
  /** world.tick at save time. */
  readonly tick: number;
  /** Monotonic save sequence: (max seq over every stored slot) + 1. Decides the rolling auto slot. */
  readonly seq: number;
  /** Wall-clock ms from the injected `now()` (display only). */
  readonly savedAtMs: number;
  readonly schemaVersion: number;
}

export interface StoredSlot {
  readonly meta: SlotMeta;
  readonly save: SaveFile;
}

export interface SlotSummary {
  readonly kind: SlotKind;
  readonly index: number;
  /** null = empty or unreadable. */
  readonly meta: SlotMeta | null;
  /** true when a value exists but cannot be parsed as a StoredSlot. */
  readonly corrupt: boolean;
}

/** Error keys shown to the player through src/ui/i18n/ko.ts (ARCH-17). */
/** Overhaul R0 WLD-161: `legacySaveReset` (a pre-overhaul save — no conversion) replaces S2 `saveVersionMismatch`. */
export type SaveErrorKey = 'invalidSave' | 'legacySaveReset' | 'slotEmpty' | 'storageUnavailable';
export const SAVE_ERROR_KEYS: readonly SaveErrorKey[] = [
  'invalidSave',
  'legacySaveReset',
  'slotEmpty',
  'storageUnavailable',
];

/** Every player-facing save failure is a SaveError carrying an i18n key. */
export class SaveError extends Error {
  readonly key: SaveErrorKey;

  constructor(key: SaveErrorKey) {
    super(key);
    this.name = 'SaveError';
    this.key = key;
  }
}

export interface SaveSlotsOptions {
  readonly storage: StoragePort;
  readonly autoSlotCount: number;
  readonly manualSlotCount: number;
  /** Wall clock (ms), injected. */
  readonly now: () => number;
  /** Default SAVE_KEY_PREFIX. */
  readonly keyPrefix?: string;
  /**
   * Config used to rebuild the derived caches on load (WLD-82 `deserializeSave(raw, config)`).
   * Default: SIM_CONFIG (src/data/worldConfig.ts).
   */
  readonly simConfig?: SimConfig;
}

export interface SaveSlots {
  /** Auto slots 0..n-1, then manual slots 0..m-1. Never throws on corrupt values (corrupt: true). */
  list(): Promise<readonly SlotSummary[]>;
  /** Rolling: the lowest-index empty (or corrupt) auto slot, else the auto slot with the smallest seq. */
  saveAuto(world: WorldState): Promise<SlotMeta>;
  /** Throws RangeError for an index outside 0..manualSlotCount-1. */
  saveManual(index: number, world: WorldState): Promise<SlotMeta>;
  /** Throws SaveError: slotEmpty | invalidSave | legacySaveReset | storageUnavailable. */
  load(slot: SlotRef): Promise<WorldState>;
  remove(slot: SlotRef): Promise<void>;
  /**
   * Overhaul R0 WLD-161: removes every storage key starting with LEGACY_SAVE_KEY_PREFIX (`listKeys` then
   * `removeItem`, ascending). Resolves `{ kind: 'legacySaveReset' }` when at least one key was removed, else null.
   * Touches no other key (current slots, `pocketRim_prefs`). Throws SaveError storageUnavailable.
   */
  resetLegacySaves(): Promise<LegacySaveReset | null>;
}

/** Overhaul R0 WLD-161: storage key prefix of the current (v2 format) save slots. */
export const SAVE_KEY_PREFIX = 'pocketRim_v2_save:';
/** Overhaul R0 WLD-161: storage key prefix of the pre-overhaul save slots (deleted, never loaded). */
export const LEGACY_SAVE_KEY_PREFIX = 'save:';
