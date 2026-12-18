/**
 * Visual look derivation (ARCH-16). Reads `WorldState` only; the job FSM is mapped to the small set of visual
 * activities the registry knows how to draw, and a building's state slots to its read-only `FacilityLook`.
 */

import { getPowerRole, readPowerSlots } from '../sim/power';
import type { BuildingId, BuildingInstance } from '../sim/map/types';
import type { ColonistId, Job, WorldEnemy, WorldState } from '../sim/world/types';
import { getRemainingEhp } from '../sim/combat';
import { scaleHealthConfig } from '../sim/health';
import type { TileIndex } from '../sim/map/types';
import type {
  ColonistActivity,
  ColonistAppearance,
  ColonistLook,
  ColonistLookConfig,
  EnemyLook,
  EnemyLookConfig,
  FacilityLook,
  FacilityLookConfig,
  FacilityVisualState,
  MoodEmote,
  TempBand,
  UnitTone,
} from './types';
import {
  BODY_TYPES,
  BODY_TYPE_IDS,
  COLONIST_ACCESSORY_IDS,
  COLONIST_TOOL_IDS,
  COLONIST_TRAIT_IDS,
  ROLE_BY_OCCUPATION_BUCKET,
  ROLE_RULES,
} from './types';
import { HAIR_PALETTES, HAT_PALETTES, PANTS_PALETTES, SHIRT_PALETTES, SKIN_PALETTES } from './visuals/palette';
import { VIEW_CONFIG } from '../data/viewConfig';
import { getColonistMoodFactors, getColonistTile } from '../sim/world';
import { getWeatherKind } from '../sim/temp';
import { getMoodBand } from '../sim/mood';

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

/** A colonist is working AT `id` when a cook / research job on it is in its 'work' stage (others never count). */
function isWorkingAt(job: Job | null | undefined, id: BuildingId): boolean {
  if (job === null || job === undefined) return false;
  if (job.kind === 'cook') return job.stage === 'work' && job.buildingId === id;
  if (job.kind === 'research') return job.stage === 'work' && job.benchId === id;
  return false;
}

/** Job FSM -> visual activity. */
export function colonistActivity(job: Job | null): ColonistActivity {
  if (job === null) return 'idle';
  switch (job.kind) {
    case 'move':
      return 'moving';
    case 'harvest':
    case 'build':
    case 'sow':
    case 'harvestCrop':
      return job.stage === 'travel' ? 'moving' : 'working';
    case 'deliver':
    case 'haul':
    case 'unload':
    case 'refuel':
      return 'hauling';
    case 'repair':
    case 'repairStructure':
      return job.stage === 'travel' ? 'moving' : 'working';
    case 'eat':
      return job.stage === 'eat' ? 'idle' : 'moving';
    case 'sleep':
      return job.stage === 'travel' ? 'moving' : 'idle';
    case 'cook':
      return job.stage === 'work' ? 'working' : 'moving';
    case 'research':
      return job.stage === 'travel' ? 'moving' : 'working';
    // PR-W3-2A WLD-137 (sim contract completeness only — the visual pass is PR-W3-3).
    case 'feed': return 'working';
    case 'tend':
      return job.stage === 'travel' ? 'moving' : 'working';
    case 'rescue':
      return 'moving';
    // 개편 R5 (1B, minimal frame): the lever / gear / locker craft jobs.
    case 'operateLever':
    case 'gearSwap':
    case 'gearReturn':
    case 'lockerCraft':
      return job.stage === 'travel' ? 'moving' : 'working';
    default: {
      const exhaustive: never = job;
      return exhaustive;
    }
  }
}

// PR-2.5B-2 (B-05 v3.4) deterministic appearance hash: FNV-1a over `${seed}|${id}|${field}` + murmur3 fmix32 finalizer.
const FNV1A_OFFSET_BASIS = 0x811c9dc5;
const FNV1A_PRIME = 0x01000193;
const FMIX32_C1 = 0x85ebca6b;
const FMIX32_C2 = 0xc2b2ae35;

function hash32(seed: number, id: ColonistId, field: string): number {
  const text = `${seed}|${id}|${field}`;
  let h = FNV1A_OFFSET_BASIS;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, FNV1A_PRIME);
  }
  h ^= h >>> 16;
  h = Math.imul(h, FMIX32_C1);
  h ^= h >>> 13;
  h = Math.imul(h, FMIX32_C2);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Deterministic choice from a non-empty list (no rng, no Math.random). */
function pick<T>(list: readonly T[], seed: number, id: ColonistId, field: string): T {
  const value = list[hash32(seed, id, field) % list.length];
  if (value === undefined) throw new Error(`empty pick list for '${field}'`);
  return value;
}

/** Deterministic choice from a palette (same index -> base + shade of one entry). */
function pickTone(list: readonly UnitTone[], seed: number, id: ColonistId, field: string): UnitTone {
  return pick(list, seed, id, field);
}

function toneAt(list: readonly UnitTone[], index: number): UnitTone {
  const tone = list[index];
  if (tone === undefined) throw new Error('palette index out of range');
  return tone;
}

/**
 * PR-2.5B-2 (B-05 v3.4) the fixed appearance of every colonist in world.colonistIds (see ColonistAppearance for the
 * derivation). Pure; never mutates `world`; reads only seed / colonistIds / profileById.
 */
export function colonistAppearances(world: WorldState): Readonly<Record<ColonistId, ColonistAppearance>> {
  const out: Record<ColonistId, ColonistAppearance> = {};
  const seed = world.seed;
  const art = VIEW_CONFIG.art;
  const takenShirts = new Set<number>();

  for (const id of world.colonistIds) {
    const profile = world.profileById[id] ?? null;
    const role = profile === null ? null : ROLE_BY_OCCUPATION_BUCKET[profile.bucketId];

    const bodyType = pick(role === null ? BODY_TYPE_IDS : ROLE_RULES[role].bodyTypes, seed, id, 'body');
    const outfit = pick(
      role === null
        ? BODY_TYPES[bodyType].outfits
        : BODY_TYPES[bodyType].outfits.filter((o) => ROLE_RULES[role].outfits.includes(o)),
      seed,
      id,
      'outfit',
    );
    const headgear = pick(BODY_TYPES[bodyType].headgear, seed, id, 'headgear');
    const tool = pick(role === null ? COLONIST_TOOL_IDS : ROLE_RULES[role].tools, seed, id, 'tool');
    const accessory = pick([null, ...COLONIST_ACCESSORY_IDS], seed, id, 'accessory');
    const trait = pick([null, ...COLONIST_TRAIT_IDS], seed, id, 'trait');

    const pants = pickTone(PANTS_PALETTES, seed, id, 'pants');
    const skin = pickTone(SKIN_PALETTES, seed, id, 'skin');
    const hair = pickTone(HAIR_PALETTES, seed, id, 'hair');
    const hat = pickTone(HAT_PALETTES, seed, id, 'hat');

    const periodSpan = art.blinkPeriodMs.max - art.blinkPeriodMs.min + 1;
    const blinkPeriodMs = art.blinkPeriodMs.min + (hash32(seed, id, 'blinkPeriod') % periodSpan);
    const blinkOffsetMs = hash32(seed, id, 'blinkOffset') % blinkPeriodMs;

    // Shirt colour: squad assignment over colonistIds in order (linear probe from the hashed preference).
    const shirtCount = SHIRT_PALETTES.length;
    const preferred = hash32(seed, id, 'shirt') % shirtCount;
    let shirtIndex = preferred;
    for (let k = 0; k < shirtCount; k++) {
      const candidate = (preferred + k) % shirtCount;
      if (!takenShirts.has(candidate)) {
        shirtIndex = candidate;
        break;
      }
    }
    takenShirts.add(shirtIndex);
    if (takenShirts.size === shirtCount) takenShirts.clear();
    const shirt = toneAt(SHIRT_PALETTES, shirtIndex);

    out[id] = {
      role,
      bodyType,
      outfit,
      headgear,
      accessory,
      trait,
      tool,
      shirtColour: shirt.base,
      shirtShade: shirt.shade,
      pantsColour: pants.base,
      pantsShade: pants.shade,
      skinColour: skin.base,
      skinShade: skin.shade,
      hairColour: hair.base,
      hairShade: hair.shade,
      hatColour: hat.base,
      hatShade: hat.shade,
      blinkPeriodMs,
      blinkOffsetMs,
    };
  }

  return out;
}

/** One look per colonist, in spawn order (see ColonistLook for every field). */
export function colonistLooks(world: WorldState, selectedId: ColonistId | null, config: ColonistLookConfig): ColonistLook[] {
  const appearances = colonistAppearances(world);
  const art = VIEW_CONFIG.art;

  return world.colonistIds.map((id, index) => {
    const appearance = appearances[id];
    if (appearance === undefined) throw new Error(`missing appearance for '${id}'`);
    const life = world.lifeById[id] ?? 'active';
    const activity = colonistActivity(world.jobById[id] ?? null);

    const pos = world.positionById[id];
    const path = world.movementById[id]?.path ?? [];
    let facing: -1 | 1 = 1;
    if (pos !== undefined) {
      for (const tile of path) {
        const centreX = (tile % world.map.width) + 0.5;
        if (centreX !== pos.x) {
          facing = centreX < pos.x ? -1 : 1;
          break;
        }
      }
    }

    const tile = getColonistTile(world, id);
    const onSoil =
      tile >= 0 && world.map.terrain[tile] === 'soil' && (world.map.structures.floor[tile] ?? null) === null;

const weather = getWeatherKind(world.climate.weather, world.tick);
const thermal: TempBand =
  (world.healthById[id]?.climateExposure ?? 0) < config.temp.exposure.threshold
    ? 'comfort'
    : weather === 'coldSnap'
      ? 'cold'
      : weather === 'heatwave'
        ? 'hot'
        : 'comfort';

    let moodEmote: MoodEmote = 'calm';
    if (life === 'active') {
      const mood = world.moodById[id]?.mood;
      const factorIds = getColonistMoodFactors(world, id, config).map((factor) => factor.id);
      const alert =
        (mood !== undefined && getMoodBand(mood, config.mood) === 'critical') ||
        factorIds.some((factorId) => art.moodEmote.alertFactors.includes(factorId));
      if (alert) moodEmote = 'alert';
      else if (factorIds.some((factorId) => art.moodEmote.tiredFactors.includes(factorId))) moodEmote = 'tired';
      else if (mood !== undefined && mood > config.mood.baseMood) moodEmote = 'happy';
    }

    return {
      id,
      index,
      activity,
      carrying: world.carryById[id]?.itemKind ?? null,
      life,
      selected: id === selectedId,
      appearance,
      facing,
      onSoil,
      thermal,
      moodEmote,
      tool: life === 'active' && activity === 'working' ? appearance.tool : null,
    };
  });
}

/**
 * PR-2.5B-1 (B-01~B-03) read-only state snapshot of one completed building (see `FacilityLook` for every field).
 * Pure: reads `building` (+ its PWR slots through `readPowerSlots`), the role from `getPowerRole`, the generator /
 * battery specs of `config.power` and the colonists' jobs of `world`; never mutates its inputs.
 */
export function facilityLook(world: WorldState, building: BuildingInstance, config: FacilityLookConfig): FacilityLook {
  const role = getPowerRole(building.kind, config.power, config.build);
  const slots = readPowerSlots(building, config.power);
  const generator = role === 'fuelGenerator' ? config.power.fuelGenerators[building.kind] : undefined;
  const battery = role === 'battery' ? config.power.batteries[building.kind] : undefined;

  let fillRatio: number | null = null;
  if (generator !== undefined) fillRatio = clamp01(slots.fuel / generator.fuelCapacity);
  else if (battery !== undefined) fillRatio = clamp01(slots.stored / battery.capacity);

  const working = Object.values(world.jobById).some((job) => isWorkingAt(job, building.id));

  const dynamicLoad = config.build.buildings[building.kind].dynamicLoad;
  const lockerLight = role === 'consumer' && dynamicLoad !== undefined && dynamicLoad !== 'hvac';
  return {
    rotation: building.rotation,
    enabled: building.enabled,
    powered: lockerLight ? !slots.shed : role === 'consumer' ? slots.powered : true,
    shed: role === 'consumer' ? slots.shed : false,
    broken: slots.broken,
    overdrive: role === 'fuelGenerator' && generator !== undefined && (slots.overdrive || slots.heat >= generator.heatWarnRatio),
    fillRatio,
    working,
  };
}

/**
 * ART_PIPELINE v4.0 §3.5 four-signal state of a facility look, by priority (see `FacilityVisualState`):
 * broken > off (!enabled || !powered || shed) > overdrive > running.
 */
export function facilityVisualState(look: FacilityLook): FacilityVisualState {
  if (look.broken) return 'broken';
  if (!look.enabled || !look.powered || look.shed) return 'off';
  if (look.overdrive) return 'overdrive';
  return 'running';
}

// ---------------------------------------------------------------------------
// PR-W3-3A raiders and bleeding colonists
// ---------------------------------------------------------------------------

/**
 * The tile a raider is moving into this tick (the WLD-132 ③ movement rule): assault -> advancePath[0]; approach ->
 * the combat nav approach flow (PR-R: the enemy path grid — breach flow 🗑); retreat -> the exit flow; skirmish (or no nav) -> none. Null = standing.
 */
export function enemyNextTile(world: WorldState, enemy: WorldEnemy): TileIndex | null {
  if (enemy.aiState === 'assault') return enemy.advancePath[0] ?? null;
  const nav = world.combatNav ?? null;
  if (nav === null) return null;
  const flow =
    enemy.aiState === 'retreat' ? nav.exitFlow : enemy.aiState === 'approach' ? nav.approachFlow : null;
  if (flow === null) return null;
  const next = flow.nextTile[enemy.tile] ?? -1;
  return next >= 0 ? next : null;
}

/** Read-only snapshot per raider, in world.combat.enemies order. */
export function enemyLooks(world: WorldState, config: EnemyLookConfig): EnemyLook[] {
  const width = world.map.width;
  return world.combat.enemies.map((enemy) => {
    const roster = config.combat.enemies[enemy.kind];
    const healthConfig = scaleHealthConfig(config.health, roster.healthScale);
    const hp = roster.baseEhp > 0 ? getRemainingEhp(enemy.health, true, roster.baseEhp, healthConfig) / roster.baseEhp : 0;
    const next = enemyNextTile(world, enemy);
    const dx = next === null ? 0 : (next % width) - (enemy.tile % width);
    return {
      id: enemy.id,
      kind: enemy.kind,
      line: roster.line,
      commander: roster.commander,
      hpRatio: clamp01(hp),
      disrupted: world.tick < enemy.disruptedUntilTick,
      retreating: enemy.aiState === 'retreat',
      moving: next !== null && enemy.moveProgress > 0,
      facing: dx > 0 ? 1 : -1,
    };
  });
}

/**
 * Colonists bleeding right now (HLT-42 bleed rate > 0; downed colonists included), with an intensity in (0, 1] = rate / refRate
 * (clamped). `refRatePerHour` is the render scale of a heavy bleed (ViewConfig).
 */
export function bleedingColonists(
  world: WorldState,
  refRatePerHour: number,
): readonly { readonly id: ColonistId; readonly intensity: number }[] {
  const out: { id: ColonistId; intensity: number }[] = [];
  for (const id of world.colonistIds) {
    const health = world.healthById[id];
    if (health === undefined) continue;
    const rate = health.bleedRatePerHour;
    if (rate > 0) out.push({ id, intensity: Math.min(1, Math.max(rate / refRatePerHour, 0.05)) });
  }
  return out;
}
