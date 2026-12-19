/**
 * WLD-96 (PR-W3-2A) post-chain format checks of the combat-world save fields: `storyteller` (STY-01),
 * `battleFormation` · `shelter` · `shelterLinkedToMuster` (ORD §3 / ORD-49) and `combat` (WLD-130). Runs after the
 * migration chain on every save (a v10 save gets the defaults first, so only a present bad value can fail). Any
 * malformed value throws `Error('invalidSave')`; nothing is repaired. Scope = the PR-W3-2A 1B interpretation #28
 * (type / enum / integer / in-grid tile checks — not cross-table consistency).
 */

import { AMMO_KIND_IDS, BASE_SUPPORT_KINDS, ENEMY_AI_STATES, ENEMY_KIND_IDS, SPELL_KINDS } from '../combat/types';
import { LOCKER_RECIPE_IDS, POWER_LEVER_SOURCES } from './types';
import type { SimConfig } from './types';
import { isPlainObject } from './saveCodec';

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
  check(s.lockerReadyTick === null || (isInt(s.lockerReadyTick) && s.lockerReadyTick >= 0));
  if (s.firstRaidWindow !== null) {
    const w = record(s.firstRaidWindow);
    check(isInt(w.naturalTick) && isInt(w.deadlineTick) && w.naturalTick <= w.deadlineTick);
  }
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
  // ORD-61 (overhaul R0): no `mode` field — the safe zone is always automatic.
  check(typeof s.active === 'boolean');
  for (const pos of list(s.safeZone)) check(isTilePos(pos));
}

function validateEnemy(value: unknown, tileCount: number): void {
  const e = record(value);
  check(typeof e.id === 'string' && ENEMY_KIND_IDS.includes(e.kind as never) && isInt(e.raidId));
  check(isTile(e.tile, tileCount));
  check(isPlainObject(e.health) && ENEMY_AI_STATES.includes(e.aiState as never) && isPlainObject(e.pressure));
  for (const t of list(e.advancePath)) check(isTile(t, tileCount));
  check(isFiniteNumber(e.moveProgress) && isInt(e.nextShotTick) && isInt(e.disruptedUntilTick));
  if ('stunnedUntilTick' in e) check(isInt(e.stunnedUntilTick));
  if ('slowedUntilTick' in e) check(isInt(e.slowedUntilTick));
}

function validateCombat(value: unknown, tileCount: number, colonistIds: readonly unknown[]): void {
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
  // PR-R WLD-97: the WLD-96 gate.tile check is gone (combat.gate 🗑 — deleted by the v11 -> v12 migration).
  for (const cs of Object.values(record(c.colonistById))) check(isPlainObject(cs));
  // 개편 R5 WLD-201 / WLD-210.
  check(typeof c.combatPowerMode === 'boolean');
  if (c.powerLever !== null) {
    const lever = record(c.powerLever);
    check(typeof lever.target === 'boolean' && POWER_LEVER_SOURCES.includes(lever.source as never));
    check(lever.operatorId === null || (typeof lever.operatorId === 'string' && colonistIds.includes(lever.operatorId)));
  }
  const geared = record(c.gearedById);
  check(Object.keys(geared).length === colonistIds.length);
  for (const id of colonistIds) {
    check(typeof id === 'string' && Object.hasOwn(geared, id) && typeof geared[id] === 'boolean');
  }
  // 개편 R6 WLD-228.
  const spellReady = record(c.spellReadyAtTick);
  for (const kind of SPELL_KINDS) check(isInt(spellReady[kind]));
  for (const field of list(c.reinforceFields)) {
    const f = record(field);
    for (const tile of list(f.tiles)) check(isTile(tile, tileCount));
    check(isInt(f.expiresAtTick));
    check(isFiniteNumber(f.structureDamageMultiplier) && f.structureDamageMultiplier >= 0 && f.structureDamageMultiplier <= 1);
  }
  const covered = record(c.coveredById);
  check(Object.keys(covered).length === colonistIds.length);
  for (const id of colonistIds) {
    check(typeof id === 'string' && Object.hasOwn(covered, id) && typeof covered[id] === 'boolean');
  }
  const selfTend = record(c.selfTendById);
  for (const [id, value] of Object.entries(selfTend)) {
    check(colonistIds.includes(id));
    const st = record(value);
    check(isInt(st.startedAtTick) && isInt(st.completeAtTick) && typeof st.postureCovered === 'boolean');
  }
}

function validateNewJobs(value: unknown): void {
  const jobById = record(value);
  for (const job of Object.values(jobById)) {
    if (job === null) continue;
    const j = record(job);
    if (j.kind === 'operateLever') {
      check(isInt(j.panelId) && (j.stage === 'travel' || j.stage === 'work') && isFiniteNumber(j.workDone));
    } else if (j.kind === 'gearSwap') {
      check(
        isInt(j.lockerId) &&
          (j.stage === 'travel' || j.stage === 'wait' || j.stage === 'swap') &&
          isFiniteNumber(j.workDone) &&
          j.reservedKey === null,
      );
    } else if (j.kind === 'gearReturn') {
      check(
        isInt(j.lockerId) &&
          (j.stage === 'travel' || j.stage === 'work') &&
          isFiniteNumber(j.workDone) &&
          j.reservedKey === null,
      );
    } else if (j.kind === 'lockerCraft') {
      check(
        isInt(j.lockerId) &&
          (j.slot === 0 || j.slot === 1) &&
          (j.stage === 'travel' || j.stage === 'work') &&
          typeof j.reservedKey === 'string',
      );
    }
  }
}

/** 개편 R5 WLD-210 config-dependent checks (hub blueprints + locker craft state). */
export function validateHubSave(world: Readonly<Record<string, unknown>>, config: SimConfig): void {
  const map = record(world.map);
  const buildings = record(map.buildingsById);
  const blueprints = record(map.blueprints);
  for (const b of Object.values(buildings)) {
    const building = record(b);
    if (!config.combatWorld.lockerKinds.includes(building.kind as never)) continue;
    const state = record(building.state);
    check(isInt(state.tier) && state.tier >= 1 && state.tier <= 3);
    for (const slot of [0, 1]) {
      const recipe = state[`craft${slot}Recipe`];
      check(
        recipe === null ||
          (typeof recipe === 'string' && (LOCKER_RECIPE_IDS as readonly string[]).includes(recipe)),
      );
      check(isInt(state[`craft${slot}Count`]) && (state[`craft${slot}Count`] as number) >= 0);
      check(isFiniteNumber(state[`craft${slot}WorkDone`]) && (state[`craft${slot}WorkDone`] as number) >= 0);
    }
  }
  const pointed = new Set<number>();
  for (const bp of Object.values(blueprints)) {
    const blueprint = record(bp);
    if (blueprint.relocateFromBuildingId !== undefined) {
      const id = blueprint.relocateFromBuildingId;
      check(isInt(id) && Object.hasOwn(buildings, String(id)));
      const idNum = id as number;
      const target = record(buildings[String(idNum)]);
      check(blueprint.kind === target.kind);
      const spec = config.build.buildings[target.kind as keyof typeof config.build.buildings];
      check(spec !== undefined && spec.relocatableOnly === true);
      check(!pointed.has(idNum));
      pointed.add(idNum);
    }
    if (blueprint.upgradeBuildingId !== undefined) {
      const id = blueprint.upgradeBuildingId;
      check(isInt(id) && Object.hasOwn(buildings, String(id)));
      const idNum = id as number;
      const target = record(buildings[String(idNum)]);
      check(config.combatWorld.lockerKinds.includes(target.kind as never));
      check(isInt(blueprint.upgradeTier));
      check(!pointed.has(idNum));
      pointed.add(idNum);
    }
  }
}

/** WLD-96 post-chain checks of the v11 combat-world fields (throws `Error('invalidSave')`). */
export function validateCombatWorldSave(world: Readonly<Record<string, unknown>>, map: Readonly<Record<string, unknown>>): void {
  const width = map.width;
  const height = map.height;
  if (!isInt(width) || !isInt(height) || width < 1 || height < 1) fail();
  const tileCount = width * height;
  const colonistIds = list(world.colonistIds);
  validateStoryteller(world.storyteller);
  validateFormation(world.battleFormation);
  validateShelter(world.shelter);
  check(typeof world.shelterLinkedToMuster === 'boolean');
  validateCombat(world.combat, tileCount, colonistIds);
  validateNewJobs(world.jobById);
}
