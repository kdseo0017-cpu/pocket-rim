/**
 * 개편 R7 WLD-280 save checks of the act-1 blocks (relay / recruitment / caravan / credits), the storyteller R7 fields
 * and the supply-crate flag on ground items. Clean-reset policy (Save v1): a save without these fields is `invalidSave`.
 */
import { ITEM_KIND_IDS } from '../items/types';
import { RAID_DIRECTIONS } from '../storyteller/types';
import { isPlainObject } from './saveCodec';

function fail(): never {
  throw new Error('invalidSave');
}
function check(ok: boolean): void {
  if (!ok) fail();
}
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isNat = (v: unknown): v is number => isInt(v) && v >= 0;
const isNatOrNull = (v: unknown): boolean => v === null || isNat(v);
function record(v: unknown): Record<string, unknown> {
  if (!isPlainObject(v)) fail();
  return v;
}
function itemCounts(v: unknown): void {
  const r = record(v);
  for (const [k, n] of Object.entries(r)) check(ITEM_KIND_IDS.includes(k as never) && isNat(n));
}

export function validateAct1Save(world: Readonly<Record<string, unknown>>): void {
  const relay = record(world.relay);
  check(isNatOrNull(relay.activatedTick) && isNat(relay.progressTicks) && isNatOrNull(relay.completedTick));
  // R7 독립 검수: a completion needs an activation at or before it.
  if (relay.completedTick !== null) check(relay.activatedTick !== null && (relay.completedTick as number) >= (relay.activatedTick as number));

  const recruitment = record(world.recruitment);
  check(typeof recruitment.fixedJoined === 'boolean' && typeof recruitment.closed === 'boolean');
  check(isNatOrNull(recruitment.nextJoinTick));

  const caravan = record(world.caravan);
  check(isNatOrNull(caravan.nextVisitTick) && isNat(caravan.visitsCompleted));
  if (caravan.visit !== null) {
    const v = record(caravan.visit);
    check(isNat(v.seq) && isNat(v.arrivedTick) && isNat(v.departTick) && (v.departTick as number) >= (v.arrivedTick as number));
    itemCounts(v.stock);
    itemCounts(v.buyPrice);
    itemCounts(v.sellPrice);
  }
  check(isNat(world.credits));

  const s = record(world.storyteller);
  check(isNat(s.relayWavesComposed) && typeof s.relayCompletionHandled === 'boolean');
  if (s.plannedRaid !== null && s.plannedRaid !== undefined) {
    const p = record(s.plannedRaid);
    check(Array.isArray(p.directions) && p.directions.length >= 1 && p.directions.length <= 2);
    for (const d of p.directions as unknown[]) check(RAID_DIRECTIONS.includes(d as never));
    const dirs = p.directions as unknown[];
    check(new Set(dirs).size === dirs.length); // STY-73: distinct sides
    check(p.relayWave === null || (isInt(p.relayWave) && p.relayWave >= 1));
  }

  for (const item of Object.values(record(world.items))) {
    const it = record(item);
    if ('inCrate' in it) check(it.inCrate === true);
  }
}
