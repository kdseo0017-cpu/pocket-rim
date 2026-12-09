/**
 * WLD-96 (PR-W3-2A) post-chain format checks of the combat-world save fields: `storyteller` (STY-01),
 * `battleFormation` · `shelter` · `shelterLinkedToMuster` (ORD §3 / ORD-49) and `combat` (WLD-130). Runs after the
 * migration chain on every save (a v10 save gets the defaults first, so only a present bad value can fail). Any
 * malformed value throws `Error('invalidSave')`; nothing is repaired. Scope = the PR-W3-2A 1B interpretation #28
 * (type / enum / integer / in-grid tile checks — not cross-table consistency).
 */

import { AMMO_KIND_IDS, BASE_SUPPORT_KINDS, ENEMY_AI_STATES, ENEMY_KIND_IDS } from '../combat/types';
import { isPlainObject } from './saveCodec';

const GATE_OUTWARDS: readonly string[] = ['up', 'left', 'right', 'down'];
const SHELTER_MODES: readonly string[] = ['auto', 'manual'];

function fail(): never {
  throw new Error('invalidSave');
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isIntOrNull = (v: unknown): boolean => v === null || isInt(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isTile = (v: unknown, tileCount: number): boolean => isInt(v) && v >= 0 && v < tileCount;
const isTilePos = (v: unknown): boolean => isPlainObject(v) && isInt(v.x) && isInt(v.y);

function record(v: unknown): Record<string, unknown> {
  return isPlainObject(v) ? v : fail();
}

function list(v: unknown): readonly unknown[] {
  return Array.isArray(v) ? v : fail();
}

function check(ok: boolean): void {
  if (!ok) fail();
}

function validateStoryteller(value: unknown): void {
  const s = record(value);
  check(isIntOrNull(s.nextRaidTick));
  check(isIntOrNull(s.lastRaidEndedTick));
  check(isInt(s.raidsLaunched) && s.raidsLaunched >= 0);
  for (const sample of list(s.supplySamples)) check(isFiniteNumber(sample));
  if (s.plannedRaid !== null) {
    const p = record(s.plannedRaid);
    check(isInt(p.raidId) && isInt(p.arrivalTick) && isInt(p.detectorWarningTick) && isInt(p.radarWarningTick));
    for (const kind of list(p.enemyKinds)) check(ENEMY_KIND_IDS.includes(kind as never));
    check(p.budget === null || isFiniteNumber(p.budget));
  }
}

function validateFormation(value: unknown): void {
  const f = record(value);
  check(typeof f.active === 'boolean');
  for (const slot of list(f.preset)) check(isPlainObject(slot) && typeof slot.colonistId === 'string' && isTilePos(slot.tile));
  for (const d of list(f.deployment)) {
    check(isPlainObject(d) && typeof d.colonistId === 'string' && isTilePos(d.tile) && typeof d.needsGearSwap === 'boolean');
  }
  for (const id of list(f.drafted)) check(typeof id === 'string');
}

function validateShelter(value: unknown): void {
  const s = record(value);
  check(typeof s.active === 'boolean' && SHELTER_MODES.includes(s.mode as string));
  for (const pos of list(s.safeZone)) check(isTilePos(pos));
}

function validateEnemy(value: unknown, tileCount: number): void {
  const e = record(value);
  check(typeof e.id === 'string' && ENEMY_KIND_IDS.includes(e.kind as never) && isInt(e.raidId));
  check(isTile(e.tile, tileCount));
  check(isPlainObject(e.health) && ENEMY_AI_STATES.includes(e.aiState as never) && isPlainObject(e.pressure));
  for (const t of list(e.advancePath)) check(isTile(t, tileCount));
  check(isFiniteNumber(e.moveProgress) && isInt(e.nextShotTick) && isInt(e.disruptedUntilTick));
}

function validateCombat(value: unknown, tileCount: number): void {
  const c = record(value);
  if (c.raid !== null) {
    const r = record(c.raid);
    check(isInt(r.raidId) && isInt(r.startedAtTick) && isPlainObject(r.morale) && typeof r.mopUpTriggered === 'boolean');
  }
  for (const enemy of list(c.enemies)) validateEnemy(enemy, tileCount);
  check(isInt(c.nextEnemySeq) && c.nextEnemySeq >= 1);
  for (const area of list(c.smokeAreas)) {
    const a = record(area);
    check(isTile(a.center, tileCount) && isFiniteNumber(a.radius) && isInt(a.expiresAtTick));
  }
  const ready = record(c.supportReadyAtTick);
  for (const kind of BASE_SUPPORT_KINDS) check(isInt(ready[kind]));
  for (const tick of Object.values(record(c.lastHitTickByTile))) check(isInt(tick));
  check(AMMO_KIND_IDS.includes(c.ammoKind as never));
  if (c.gate !== null) {
    const g = record(c.gate);
    check(isTile(g.tile, tileCount) && GATE_OUTWARDS.includes(g.outward as string));
  }
  for (const cs of Object.values(record(c.colonistById))) check(isPlainObject(cs));
}

/** WLD-96 post-chain checks of the v11 combat-world fields (throws `Error('invalidSave')`). */
export function validateCombatWorldSave(world: Readonly<Record<string, unknown>>, map: Readonly<Record<string, unknown>>): void {
  const width = map.width;
  const height = map.height;
  if (!isInt(width) || !isInt(height) || width < 1 || height < 1) fail();
  const tileCount = width * height;
  validateStoryteller(world.storyteller);
  validateFormation(world.battleFormation);
  validateShelter(world.shelter);
  check(typeof world.shelterLinkedToMuster === 'boolean');
  validateCombat(world.combat, tileCount);
}
