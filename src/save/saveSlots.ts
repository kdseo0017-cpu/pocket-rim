import { SIM_CONFIG } from '../data/worldConfig';
import type { StoragePort } from '../platform/ports';
import { deserializeSave, serializeWorld } from '../sim/world/save';
import { CURRENT_SCHEMA_VERSION } from '../sim/world/types';
import type { LegacySaveReset, WorldState } from '../sim/world/types';
import { LEGACY_SAVE_KEY_PREFIX, SAVE_KEY_PREFIX, SaveError } from './types';
import type { SaveSlots, SaveSlotsOptions, SlotKind, SlotMeta, SlotRef, SlotSummary, StoredSlot } from './types';
import { toSaveError } from './transfer';

const FIRST_SEQ = 1;

interface SlotRead {
  readonly meta: SlotMeta | null;
  readonly corrupt: boolean;
}

function slotKey(prefix: string, kind: SlotKind, index: number): string {
  return `${prefix}${kind}-${index}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** A StoredSlot is a non-null object with object `meta` (numeric seq/tick) and object `save`. */
function isStoredSlot(value: unknown): value is StoredSlot {
  if (!isRecord(value) || !isRecord(value.meta) || !isRecord(value.save)) return false;
  return typeof value.meta.seq === 'number' && typeof value.meta.tick === 'number';
}

async function readSlot(storage: StoragePort, key: string): Promise<SlotRead> {
  let raw: string | null;
  try {
    raw = await storage.getItem(key);
  } catch {
    throw new SaveError('storageUnavailable');
  }
  if (raw === null) return { meta: null, corrupt: false };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { meta: null, corrupt: true };
  }
  return isStoredSlot(parsed) ? { meta: parsed.meta, corrupt: false } : { meta: null, corrupt: true };
}

/** Rolling auto slots + manual slots over a StoragePort (ARCH-13/18). */
export function createSaveSlots(options: SaveSlotsOptions): SaveSlots {
  const prefix = options.keyPrefix ?? SAVE_KEY_PREFIX;
  const autoCount = options.autoSlotCount;
  const manualCount = options.manualSlotCount;

  function slotRefs(): SlotRef[] {
    return [
      ...Array.from({ length: autoCount }, (_, index): SlotRef => ({ kind: 'auto', index })),
      ...Array.from({ length: manualCount }, (_, index): SlotRef => ({ kind: 'manual', index })),
    ];
  }

  async function list(): Promise<readonly SlotSummary[]> {
    const summaries: SlotSummary[] = [];
    for (const ref of slotRefs()) {
      const slot = await readSlot(options.storage, slotKey(prefix, ref.kind, ref.index));
      summaries.push({ kind: ref.kind, index: ref.index, meta: slot.meta, corrupt: slot.corrupt });
    }
    return summaries;
  }

  async function nextSeq(): Promise<number> {
    let max = 0;
    for (const summary of await list()) {
      if (summary.meta !== null && summary.meta.seq > max) max = summary.meta.seq;
    }
    return max + FIRST_SEQ;
  }

  async function write(kind: SlotKind, index: number, world: WorldState): Promise<SlotMeta> {
    const meta: SlotMeta = {
      kind,
      index,
      tick: world.tick,
      seq: await nextSeq(),
      savedAtMs: options.now(),
      schemaVersion: CURRENT_SCHEMA_VERSION,
    };
    const stored: StoredSlot = { meta, save: serializeWorld(world) };
    try {
      await options.storage.setItem(slotKey(prefix, kind, index), JSON.stringify(stored));
    } catch {
      throw new SaveError('storageUnavailable');
    }
    return meta;
  }

  async function saveAuto(world: WorldState): Promise<SlotMeta> {
    const summaries = (await list()).filter((summary) => summary.kind === 'auto');
    let target: SlotSummary | null = null;
    let oldestSeq = Number.POSITIVE_INFINITY;
    for (const summary of summaries) {
      if (summary.meta === null) {
        target = summary;
        break;
      }
      if (summary.meta.seq < oldestSeq) {
        oldestSeq = summary.meta.seq;
        target = summary;
      }
    }
    if (target === null) throw new RangeError('saveSlots: no auto slots');
    return write('auto', target.index, world);
  }

  async function saveManual(index: number, world: WorldState): Promise<SlotMeta> {
    if (!Number.isInteger(index) || index < 0 || index >= manualCount) {
      throw new RangeError('saveSlots: manual slot index out of range');
    }
    return write('manual', index, world);
  }

  async function load(slot: SlotRef): Promise<WorldState> {
    let raw: string | null;
    try {
      raw = await options.storage.getItem(slotKey(prefix, slot.kind, slot.index));
    } catch {
      throw new SaveError('storageUnavailable');
    }
    if (raw === null) throw new SaveError('slotEmpty');

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new SaveError('invalidSave');
    }
    if (!isRecord(parsed) || !('save' in parsed)) throw new SaveError('invalidSave');

    try {
      return deserializeSave(parsed.save, options.simConfig ?? SIM_CONFIG);
    } catch (error) {
      throw toSaveError(error);
    }
  }

  async function remove(slot: SlotRef): Promise<void> {
    try {
      await options.storage.removeItem(slotKey(prefix, slot.kind, slot.index));
    } catch {
      throw new SaveError('storageUnavailable');
    }
  }

  /** WLD-162: deletes every pre-overhaul slot ("save:" keys); other keys (current slots, preferences) stay. */
  async function resetLegacySaves(): Promise<LegacySaveReset | null> {
    try {
      const keys = await options.storage.listKeys(LEGACY_SAVE_KEY_PREFIX);
      for (const key of keys) await options.storage.removeItem(key);
      return keys.length > 0 ? { kind: 'legacySaveReset' } : null;
    } catch {
      throw new SaveError('storageUnavailable');
    }
  }

  return { list, saveAuto, saveManual, load, remove, resetLegacySaves };
}
