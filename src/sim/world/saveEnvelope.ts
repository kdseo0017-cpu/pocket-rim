/**
 * Overhaul R0 WLD-160/161 save envelope (docs/spec/world.md §4-20): `saveFormat 'pocketRim_v2'` + `schemaVersion 1`.
 * A pre-overhaul save (no sentinel, integer schemaVersion >= 1) is LegacySaveReset — never converted, never a crash.
 * The content checks that still matter for v1 moved here from the deleted saveMigrations.ts (WLD-96 combat world,
 * WLD-97 structure HP, WLD-85/89 climate / research / mood); the canyon / layout check is gone (MAP-91).
 */
import { ACTIVITY_POLICIES, SKILL_IDS } from '../ai/types';
import { FOOD_ITEM_IDS } from '../items/types';
import { MOOD_MEMORY_IDS } from '../mood/types';
import { FOOD_POLICIES } from '../needs/types';
import { RESEARCH_NODE_IDS } from '../research/types';
import { WORK_TYPE_IDS } from './types';
import { SEVERE_INJURY_IDS } from '../health/types';
import { RNG_STREAM_IDS } from '../rng/types';
import { isPlainObject, isUint32 } from './saveCodec';
import { validateCombatWorldSave } from './saveValidateCombat';
import { validateAct1Save } from './saveValidateAct1';
import type { SaveEnvelope, SaveFile, SavedWorld } from './types';
import { CURRENT_SCHEMA_VERSION, LIFE_STATES, SAVE_FORMAT } from './types';

/** WLD-175 (overhaul R1) the finite-number fields of a saved single-HP HealthState. */
const HEALTH_NUMBER_FIELDS = [
  'hp',
  'bleedRatePerHour',
  'malnutrition',
  'exhaustion',
  'climateExposure',
  'medicineBonus',
] as const;

function isSavedHealth(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  for (const field of HEALTH_NUMBER_FIELDS) {
    const v = value[field];
    if (typeof v !== 'number' || !Number.isFinite(v)) return false;
  }
  if (Number(value.climateExposure) < 0 || Number(value.climateExposure) > 1) return false;
  const tag = value.severeInjury;
  return tag === null || (typeof tag === 'string' && (SEVERE_INJURY_IDS as readonly string[]).includes(tag));
}

/**
 * WLD-175: healthById / lifeById are plain objects, every colonist and enemy health has the single-HP shape and every
 * life state is active / incapacitated. An overhaul R0 save (five-part partHp) fails here → invalidSave.
 */
function validateHealthSave(world: Record<string, unknown>): void {
  const healthById = world.healthById;
  const lifeById = world.lifeById;
  if (!isPlainObject(healthById) || !isPlainObject(lifeById)) throw new Error('invalidSave');
  for (const health of Object.values(healthById)) if (!isSavedHealth(health)) throw new Error('invalidSave');
  for (const life of Object.values(lifeById)) {
    if (typeof life !== 'string' || !(LIFE_STATES as readonly string[]).includes(life)) throw new Error('invalidSave');
  }
  const combat = world.combat;
  const enemies = isPlainObject(combat) ? combat.enemies : undefined;
  if (!Array.isArray(enemies)) throw new Error('invalidSave');
  for (const enemy of enemies)
    if (!isPlainObject(enemy) || !isSavedHealth(enemy.health)) throw new Error('invalidSave');
}

/** Integer in `[0, max)`; strings such as `'5'` and `1.5` are not integers. */
function isIndexBelow(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < max;
}

/**
 * Former WLD-97 check (no config needed — the `≥ maxHp` drop lives in deserializeSave): map.structureHp is a
 * plain object whose keys are canonical decimal tile indices inside the grid (`String(n) === key`) naming an HP
 * feature key (MAP-70: a tile with a building-layer structure, or the anchorTile of a completed building), and whose
 * values are finite numbers > 0. Anything else → invalidSave.
 */
function validateStructureHpSave(map: Record<string, unknown>): void {
  const structureHp = map.structureHp;
  if (!isPlainObject(structureHp)) throw new Error('invalidSave');
  const entries = Object.entries(structureHp);
  if (entries.length === 0) return;

  const { width, height } = map;
  if (typeof width !== 'number' || !Number.isInteger(width) || width < 1) throw new Error('invalidSave');
  if (typeof height !== 'number' || !Number.isInteger(height) || height < 1) throw new Error('invalidSave');
  const tileCount = width * height;

  const structures = map.structures;
  if (!isPlainObject(structures) || !isPlainObject(structures.building)) throw new Error('invalidSave');
  const building = structures.building;
  const buildingsById = map.buildingsById;
  if (!isPlainObject(buildingsById)) throw new Error('invalidSave');
  const anchors = new Set<number>();
  for (const b of Object.values(buildingsById)) {
    if (isPlainObject(b) && isIndexBelow(b.anchorTile, tileCount)) anchors.add(b.anchorTile);
  }

  for (const [key, value] of entries) {
    const tile = Number(key);
    if (!isIndexBelow(tile, tileCount) || String(tile) !== key) throw new Error('invalidSave');
    const kind = building[key];
    const hasStructure = kind !== undefined && kind !== null;
    if (!hasStructure && !anchors.has(tile)) throw new Error('invalidSave');
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw new Error('invalidSave');
  }
}

/** WLD-161 content checks (no config needed). Returns the world with exactly the RNG_STREAM_IDS streams. */
function checkSavedWorld(world: Record<string, unknown>): SavedWorld {
  const map = world.map;
  if (!isPlainObject(map)) throw new Error('invalidSave');

  if (!isUint32(world.seed)) throw new Error('invalidSave');

  // WLD-163: every stream is required — no derivation from the seed.
  const rng = world.rng;
  if (!isPlainObject(rng)) throw new Error('invalidSave');
  const streams: Record<string, { s: number }> = {};
  for (const id of RNG_STREAM_IDS) {
    const state = rng[id];
    if (!isPlainObject(state) || !isUint32(state.s)) throw new Error('invalidSave');
    streams[id] = { s: state.s };
  }

  const climate = world.climate;
  if (!isPlainObject(climate) || !isPlainObject(climate.weather)) {
    throw new Error('invalidSave');
  }

  const { rain, anomaly } = climate.weather;
  if (rain !== null && (!isPlainObject(rain) || !isUint32(rain.untilTick) || anomaly !== null))
    throw new Error('invalidSave');
  if (
    anomaly !== null &&
    (!isPlainObject(anomaly) ||
      !isUint32(anomaly.startTick) ||
      !isUint32(anomaly.endTick) ||
      anomaly.endTick <= anomaly.startTick ||
      (anomaly.kind !== 'heatwave' && anomaly.kind !== 'coldSnap'))
  )
    throw new Error('invalidSave');
  if (!isPlainObject(map.dirtyFlags) || typeof map.dirtyFlags.hvac !== 'boolean') throw new Error('invalidSave');
  for (const key of ['thermalBuffer', 'lightRestartByTile']) {
    const layer = world[key];
    if (!isPlainObject(layer)) throw new Error('invalidSave');
    for (const [index, v] of Object.entries(layer)) {
      if (!isIndexBelow(Number(index), Number(map.width) * Number(map.height)) || String(Number(index)) !== index)
        throw new Error('invalidSave');
      if (key === 'thermalBuffer' ? !(typeof v === 'number' && v > 0 && v <= 1 && Math.fround(v) > 0) : !isUint32(v))
        throw new Error('invalidSave');
    }
  }
  if (!isPlainObject(map.buildingsById)) throw new Error('invalidSave');
  for (const b of Object.values(map.buildingsById)) {
    if (!isPlainObject(b) || !isPlainObject(b.state) || typeof b.kind !== 'string') throw new Error('invalidSave');
    for (const k of ['hvacCooldownUntilTick', 'restartTick']) {
      if (k in b.state && !isUint32(b.state[k])) throw new Error('invalidSave');
    }
  }
  // Former WLD-89: research state and moods.
  const research = world.research;
  if (!isPlainObject(research) || !Array.isArray(research.completed) || !isPlainObject(research.progressById)) {
    throw new Error('invalidSave');
  }
  if (!isPlainObject(world.moodById)) throw new Error('invalidSave');

  // Former WLD-96: the combat-world fields.
  validateCombatWorldSave(world, map);
  // 개편 R7 WLD-280: the act-1 blocks.
  validateAct1Save(world);

  // Former WLD-97: the structure HP record.
  validateStructureHpSave(map);

  // Overhaul R1 WLD-175: the single-HP health shape.
  validateHealthSave(world);
  validateAutonomy(world);

  return { ...world, rng: streams } as unknown as SavedWorld;
}

/** WLD-161. See WorldApi.readSaveEnvelope. */
export function readSaveEnvelope(raw: unknown): SaveEnvelope {
  if (!isPlainObject(raw)) throw new Error('invalidSave');
  const version = raw.schemaVersion;
  if (raw.saveFormat !== SAVE_FORMAT) {
    if (typeof version === 'number' && Number.isInteger(version) && version >= 1) return { kind: 'legacySaveReset' };
    throw new Error('invalidSave');
  }
  if (version !== CURRENT_SCHEMA_VERSION) throw new Error('invalidSave');
  const world = raw.world;
  if (!isPlainObject(world)) throw new Error('invalidSave');
  const save: SaveFile = {
    saveFormat: SAVE_FORMAT,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    world: checkSavedWorld(world),
  };
  return { kind: 'current', save };
}

/** WLD-161. `readSaveEnvelope` as a throwing check: Error('legacySaveReset') for an old save. */
export function checkSave(raw: unknown): SaveFile {
  const envelope = readSaveEnvelope(raw);
  if (envelope.kind === 'legacySaveReset') throw new Error('legacySaveReset');
  return envelope.save;
}


function validateAutonomy(w: Record<string, unknown>): void {
  const validTick = (v: unknown) => v === null || isUint32(v);
  const gauge = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 100;
  const { moraleEvents: m, activityPolicyById: activities, foodPolicyById: food, colonistIds: ids, research } = w;
  if (!Array.isArray(ids) || !isPlainObject(activities) || !isPlainObject(food) ||
    !isPlainObject(m) || !Array.isArray(m.killUntilTicks) || !m.killUntilTicks.every(isUint32) ||
    !validTick(m.commanderUntilTick) || !validTick(m.victoryUntilTick)) throw new Error('invalidSave');
  const node = (v: unknown) => RESEARCH_NODE_IDS.some(id => id === v);
  if (!isPlainObject(research) || !Array.isArray(research.completed) || !research.completed.every(node) ||
    (research.activeId !== null && !node(research.activeId)) || !isPlainObject(research.progressById) ||
    !Object.entries(research.progressById).every(([id, rp]) =>
      node(id) && typeof rp === 'number' && Number.isFinite(rp) && rp >= 0)) throw new Error('invalidSave');
  for (const id of ids) {
    if (typeof id !== 'string') throw new Error('invalidSave');
    const read = (key: string) => {
      const table = w[key];
      if (!isPlainObject(table)) throw new Error('invalidSave');
      return table[id];
    };
    const recent = read('workedSkillsById');
    const mood = read('moodById');
    const needs = read('needsById');
    const priorities = read('workPrioritiesById');
    if (!isPlainObject(recent) || !Object.entries(recent).every(([key, value]) =>
      SKILL_IDS.some(s => s === key) && isUint32(value)) ||
      !isPlainObject(needs) || !gauge(needs.hunger) || !gauge(needs.rest) || !validTick(needs.lastMealStartTick) ||
      !isPlainObject(mood) || !gauge(mood.mood) || typeof mood.criticalLatched !== 'boolean' ||
      !isPlainObject(priorities) || !WORK_TYPE_IDS.every(t => [0, 1, 2, 3].some(n => n === priorities[t])) ||
      (id in activities && !ACTIVITY_POLICIES.some(p => p === activities[id])) ||
      (id in food && !FOOD_POLICIES.some(p => p === food[id]))) throw new Error('invalidSave');
    const memories = mood.memoryUntilTick;
    if (!isPlainObject(memories) || !MOOD_MEMORY_IDS.every(key => validTick(memories[key]))) throw new Error('invalidSave');
    const job = read('jobById');
    if (job !== null && !isPlainObject(job)) throw new Error('invalidSave');
    if (job?.kind === 'feed') {
      const source = job.source;
      if (!ids.includes(job.patientId) || job.patientId === id || job.reservedKey !== 'patient:' + job.patientId ||
          !isPlainObject(source) || !(source.kind === 'storage' || (source.kind === 'item' && typeof source.itemId === 'string')) ||
          !['fetch', 'toPatient', 'feed'].some(s => s === job.stage) || !isUint32(job.progress) ||
          !FOOD_ITEM_IDS.some(k => k === job.itemKind))
        throw new Error('invalidSave');
    }
  }
}
