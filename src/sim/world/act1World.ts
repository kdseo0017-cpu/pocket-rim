/**
 * 개편 R7 act-1 world stages and Commands (docs/spec/world.md §12-3 · §12-4 · §12-5): recruitment (WLD-250~256), the
 * roaming caravan / emergency pod (WLD-260~266) and the delivery into the hatch + the hatch-front supply crate
 * (WLD-266 / 271). Pure helpers live in ./recruitment.ts and ./caravan.ts; this file applies them to the world.
 * Randomness: the `storyteller` stream only, in the WLD-256 / WLD-262 order.
 */

import { generateColonistProfile } from '../ai';
import type { GeneratedColonist } from '../ai/types';
import { createHealthState } from '../health';
import { ITEM_KIND_IDS } from '../items/types';
import type { ItemKindId } from '../items/types';
import { initialFreshness } from '../items';
import { toTilePos } from '../map';
import { nextChance, nextFloat, nextInt } from '../rng';
import type { RngState } from '../rng/types';
import { RAID_DIRECTIONS } from '../storyteller/types';
import { evaluatePodOrder, evaluateTrade, nextCaravanVisitTick, rollCaravanVisit } from './caravan';
import { getGameTime } from './calendar';
import { listRaidSpawnTilesForDirection } from './combatWorld';
import { reject } from './commandUtils';
import { spawnColonist } from './create';
import { centerOfTile } from './jobPrimitives';
import { trackCJoinDays } from './recruitment';
import { depositToStorage } from './storage';
import { addToSupplyCrate, getHatchFrontTile, hatchRoomFor } from './supply';
import type { JoinKind, SimCommand, SimConfig, SimEventDraft, TradeLines, WorldState } from './types';

const ticksPerDay = (config: SimConfig): number => config.world.ticksPerGameHour * config.world.hoursPerGameDay;
const dayStartTick = (day: number, config: SimConfig): number =>
  ((day - 1) * config.world.hoursPerGameDay - config.world.startHour) * config.world.ticksPerGameHour;
const withStoryRng = (world: WorldState, rng: RngState): WorldState =>
  rng === world.rng.storyteller ? world : { ...world, rng: { ...world.rng, storyteller: rng } };

// ---------------------------------------------------------------------------
// Recruitment (WLD-251~256)
// ---------------------------------------------------------------------------

/** WLD-251 the fixed joiner's profile correction: crafting ★ (at least passion), crafting >= minLevel (cap), no flaw. */
function fixedJoinerProfile(colonist: GeneratedColonist, config: SimConfig): GeneratedColonist {
  const talent = colonist.talents.crafting === 'none' ? 'passion' : colonist.talents.crafting;
  const cap = config.ai.skill.talents[talent].levelCap;
  const level = Math.min(cap, Math.max(colonist.skills.crafting, config.recruitment.fixedJoiner.minCraftingLevel));
  return {
    profile: { ...colonist.profile, flawTraitId: null },
    skills: { ...colonist.skills, crafting: level },
    talents: { ...colonist.talents, crafting: talent },
  };
}

/** WLD-254 / 252 / 255 one join: direction → profile → spawn → event → next interval (or the cap latch). */
function join(world: WorldState, kind: JoinKind, config: SimConfig, tick: number, events: SimEventDraft[]): WorldState {
  let rng = world.rng.storyteller;
  const dir = nextInt(rng, 0, RAID_DIRECTIONS.length - 1);
  rng = dir.rng;
  const tile = listRaidSpawnTilesForDirection(world.map, config, RAID_DIRECTIONS[dir.value]!)[0]!;
  const drawn = generateColonistProfile(rng, config.ai);
  rng = drawn.rng;
  const colonist = kind === 'fixed' ? fixedJoinerProfile(drawn.value, config) : drawn.value;
  const health = kind === 'survivor'
    ? { ...createHealthState(config.health), hp: config.recruitment.survivorHp }
    : createHealthState(config.health);
  const spawned = spawnColonist(
    world,
    {
      position: centerOfTile(world.map.width, tile),
      skills: colonist.skills,
      health,
      talents: colonist.talents,
      profile: colonist.profile,
    },
    config,
  );
  let result = spawned.world;
  const pos = toTilePos(result.map.width, tile);
  events.push({
    tick,
    kind: 'colonistJoined',
    causeKey: 'labor',
    payload: { colonistId: spawned.colonistId, kind, x: pos.x, y: pos.y },
  });
  const count = result.colonistIds.length;
  if (count >= config.recruitment.cap) {
    return withStoryRng({ ...result, recruitment: { fixedJoined: true, nextJoinTick: null, closed: true } }, rng);
  }
  const f = nextFloat(rng);
  const days = trackCJoinDays(count, f.value, config.recruitment);
  result = {
    ...result,
    recruitment: { fixedJoined: true, nextJoinTick: tick + Math.floor(days * ticksPerDay(config)), closed: false },
  };
  return withStoryRng(result, f.rng);
}

/** WLD-251 / 253 the storyteller-bucket recruitment step (no joins during a raid). */
export function runRecruitmentHour(world: WorldState, config: SimConfig, tick: number, events: SimEventDraft[]): WorldState {
  const r = world.recruitment;
  if (r.closed || world.combat.raid !== null) return world;
  if (world.colonistIds.length >= config.recruitment.cap) {
    return { ...world, recruitment: { ...r, nextJoinTick: null, closed: true } };
  }
  if (!r.fixedJoined) {
    const { day, hour } = config.recruitment.fixedJoiner;
    const due = dayStartTick(day, config) + hour * config.world.ticksPerGameHour;
    return tick >= due ? join(world, 'fixed', config, tick, events) : world;
  }
  if (r.nextJoinTick === null || tick < r.nextJoinTick) return world;
  const roll = nextChance(world.rng.storyteller, config.recruitment.survivorChance);
  return join(withStoryRng(world, roll.rng), roll.value ? 'survivor' : 'wanderer', config, tick, events);
}

// ---------------------------------------------------------------------------
// Caravan (WLD-261~263)
// ---------------------------------------------------------------------------

/** WLD-261~263 the storyteller-bucket caravan step: first-visit schedule, arrival (12h dock), departure. */
export function runCaravanHour(world: WorldState, config: SimConfig, tick: number, events: SimEventDraft[]): WorldState {
  const c = world.caravan;
  const cfg = config.caravan;
  if (c.visit !== null) {
    if (tick < c.visit.departTick) return world;
    const next = nextCaravanVisitTick(tick, ticksPerDay(config), world.rng.storyteller, cfg);
    events.push({ tick, kind: 'caravanDeparted', causeKey: 'labor', payload: { seq: c.visit.seq } });
    return withStoryRng(
      { ...world, caravan: { nextVisitTick: next.tick, visit: null, visitsCompleted: c.visitsCompleted + 1 } },
      next.rng,
    );
  }
  if (c.nextVisitTick === null) {
    if (c.visitsCompleted !== 0) return world;
    if (getGameTime(tick, config.world).day < cfg.firstVisit.fromDay) return world;
    const f = nextFloat(world.rng.storyteller);
    const from = dayStartTick(cfg.firstVisit.fromDay, config);
    const span = (cfg.firstVisit.toDay - cfg.firstVisit.fromDay + 1) * ticksPerDay(config);
    const at = Math.max(tick, from + Math.floor(f.value * span));
    return withStoryRng({ ...world, caravan: { ...c, nextVisitTick: at } }, f.rng);
  }
  if (tick < c.nextVisitTick) return world;
  const rolled = rollCaravanVisit(c.visitsCompleted + 1, tick, config.world.ticksPerGameHour, world.rng.storyteller, cfg);
  events.push({ tick, kind: 'caravanArrived', causeKey: 'labor', payload: { seq: rolled.visit.seq, departTick: rolled.visit.departTick } });
  return withStoryRng({ ...world, caravan: { ...c, nextVisitTick: null, visit: rolled.visit } }, rolled.rng);
}

// ---------------------------------------------------------------------------
// Delivery (WLD-266) + Commands (WLD-264 / 265)
// ---------------------------------------------------------------------------

/**
 * WLD-266 bought goods: hatchRoomFor into the hatch, the rest into the hatch-front crate, kind by kind in the item table
 * order (`ITEM_KIND_IDS` — not the order the lines were filled in; R7 독립 검수).
 */
function deliver(world: WorldState, lines: TradeLines, config: SimConfig): { world: WorldState; crateTile: number | null } {
  let result = world;
  let crateTile: number | null = null;
  for (const kind of ITEM_KIND_IDS) {
    const n = lines[kind] ?? 0;
    if (n <= 0) continue;
    const room = hatchRoomFor(result, kind, config);
    const stored = Math.min(n, room);
    if (stored > 0) result = depositToStorage(result, kind, stored, initialFreshness(kind, config.item), config);
    const overflow = n - stored;
    if (overflow > 0) {
      crateTile = getHatchFrontTile(result, config);
      result = addToSupplyCrate(result, kind, overflow, crateTile, config);
    }
  }
  return { world: result, crateTile };
}

/** WLD-264 / 265 tradeCaravan · orderEmergencyPod. */
export function applyAct1Command(
  world: WorldState,
  command: Extract<SimCommand, { type: 'tradeCaravan' } | { type: 'orderEmergencyPod' }>,
  config: SimConfig,
  events: SimEventDraft[],
): WorldState {
  if (command.type === 'tradeCaravan') {
    const visit = world.caravan.visit;
    if (visit === null) {
      reject(world, command.type, 'noCaravan', events);
      return world;
    }
    const result = evaluateTrade({ visit, buy: command.buy, sell: command.sell, storage: world.storage, credits: world.credits });
    if (!result.ok) {
      reject(world, command.type, result.reason, events);
      return world;
    }
    const storage: Record<string, number> = { ...world.storage };
    for (const kind of Object.keys(command.sell) as ItemKindId[]) {
      const n = command.sell[kind] ?? 0;
      if (n > 0) storage[kind] = (storage[kind] ?? 0) - n;
    }
    const sold: WorldState = {
      ...world,
      storage: storage as WorldState['storage'],
      credits: result.creditsAfter,
      caravan: { ...world.caravan, visit: { ...visit, stock: result.stockAfter } },
    };
    const delivered = deliver(sold, command.buy, config);
    events.push({
      tick: world.tick,
      kind: 'caravanDroneDispatched',
      causeKey: 'labor',
      payload: { seq: visit.seq, bought: command.buy, sold: command.sell, crateTile: delivered.crateTile },
    });
    return delivered.world;
  }
  const result = evaluatePodOrder(
    { available: world.relay.activatedTick !== null, buy: command.buy, credits: world.credits },
    config.caravan.basePrice,
    config.caravan,
  );
  if (!result.ok) {
    reject(world, command.type, result.reason, events);
    return world;
  }
  const delivered = deliver({ ...world, credits: result.creditsAfter }, command.buy, config);
  events.push({
    tick: world.tick,
    kind: 'emergencyPodDropped',
    causeKey: 'labor',
    payload: { bought: command.buy, crateTile: delivered.crateTile },
  });
  return delivered.world;
}
