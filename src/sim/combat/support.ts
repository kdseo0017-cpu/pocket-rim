/**
 * CMB-50~53 base-support discharge pulses (PWR-35), 개편 R6 CMB-80~86 spells and the personal smoke auto-reflex.
 *
 * Pure functions over the PWR-35 discharge: inputs are never mutated, every number comes from the injected
 * `CombatConfig` / `PowerConfig` and `docs/spec/combat.md` is the SSOT.
 */

import { applyDamage } from '../health';
import type { HealthContext } from '../health/types';
import { getTileTraversal } from '../map';
import type { MapState, TileIndex } from '../map/types';
import type { PowerGrid } from '../power/types';
import { computePowerGrid, computePoweredFortCache, dischargeBatteriesForSupport } from '../power';
import { resolveEmpEffect } from './damage';
import { isTileInSmoke, tileDistance } from './sight';
import type {
  AutoSmokeInput,
  CombatantId,
  CombatConfig,
  CombatPowerDeps,
  PulseActivationInput,
  PulseActivationResult,
  ReinforceField,
  SmokeArea,
  SpellActivationInput,
  SpellActivationResult,
  SpellTargetUpdate,
  SupportCooldowns,
} from './types';

const ENEMY_CONTEXT: HealthContext = { faction: 'enemy', activity: 'combat', hoursSinceCombatEnded: null, downed: false };

/** CMB-51 cooldown → PWR-35 discharge → disruption of alive enemies in range (input order). */
export function activateDischargePulse(input: PulseActivationInput, deps: CombatPowerDeps): PulseActivationResult {
  const spec = deps.config.support.pulses[input.kind];

  if (input.tick < input.cooldowns[input.kind]) {
    return { ok: false, reason: 'coolingDown', buildingsById: input.map.buildingsById, cooldowns: input.cooldowns };
  }

  const discharge = dischargeBatteriesForSupport(input.map, spec.cost, deps.powerConfig, deps.buildConfig);
  if (!discharge.ok) {
    return { ok: false, reason: discharge.reason, buildingsById: input.map.buildingsById, cooldowns: input.cooldowns };
  }

  const affectedIds: CombatantId[] = [];
  const disrupted: { id: CombatantId; disruptedUntilTick: number }[] = [];
  for (const target of input.targets) {
    if (target.faction !== 'enemy' || !target.alive) continue;
    if (tileDistance(input.width, input.centerTile, target.tile) > spec.radius) continue;
    affectedIds.push(target.id);
    if (resolveEmpEffect(target.tags) === 'disrupt') {
      disrupted.push({
        id: target.id,
        disruptedUntilTick: applyDisruption(target.disruptedUntilTick, input.tick, deps.config),
      });
    }
  }

  const cooldowns: SupportCooldowns = { ...input.cooldowns, [input.kind]: input.tick + spec.cooldownTicks };

  return {
    ok: true,
    buildingsById: discharge.buildingsById,
    cooldowns,
    disrupted,
    spent: discharge.spent,
    remainingAvailable: discharge.remainingAvailable,
    event: {
      kind: 'baseSupportUsed',
      payload: {
        supportKind: input.kind,
        spent: discharge.spent,
        remainingAvailable: discharge.remainingAvailable,
        centerTile: input.centerTile,
        affectedIds,
      },
    },
  };
}

/** CMB-52 refreshed, never stacked: max(disruptedUntilTick, tick + disruption.durationTicks). */
export function applyDisruption(disruptedUntilTick: number, tick: number, config: CombatConfig): number {
  return extendDisruption(disruptedUntilTick, tick, config.support.disruption.durationTicks);
}

/** CMB-52 / CMB-27 (PR-W3-3B) max(disruptedUntilTick, tick + durationTicks); a non-positive duration changes nothing. */
export function extendDisruption(disruptedUntilTick: number, tick: number, durationTicks: number): number {
  if (durationTicks <= 0) return disruptedUntilTick;
  return Math.max(disruptedUntilTick, tick + durationTicks);
}

/** CMB-53 personal smoke auto-reflex: hit, able, stocked, enabled and not already in active smoke (R6: not covered). */
export function shouldAutoDeploySmoke(input: AutoSmokeInput): boolean {
  return (
    input.hitThisTick &&
    !input.incapacitated &&
    !(input.covered === true) &&
    input.smokeCharges >= 1 &&
    input.autoReflexEnabled &&
    !isTileInSmoke(input.width, input.tile, input.smokeAreas, input.tick)
  );
}

/** CMB-53 personal smoke area centred on the tile with the config radius and duration. */
export function createSmokeArea(center: TileIndex, tick: number, config: CombatConfig): SmokeArea {
  return {
    center,
    radius: config.personalSmoke.radius,
    expiresAtTick: tick + config.personalSmoke.durationTicks,
  };
}

// ---------------------------------------------------------------------------
// 개편 R6 CMB-80~86 spells
// ---------------------------------------------------------------------------

function tileCentreOf(tile: TileIndex, width: number): { x: number; y: number } {
  const x = tile % width;
  return { x: x + 0.5, y: Math.floor(tile / width) + 0.5 };
}

function fortRoleAt(map: MapState, tile: TileIndex, deps: CombatPowerDeps): 'rampart' | 'gate' | null {
  const kind = map.structures.building[tile] ?? null;
  if (kind === null) return null;
  return deps.buildConfig.structures[kind].fortification ?? null;
}

function isEnemyOpen(map: MapState, tile: TileIndex, input: SpellActivationInput, deps: CombatPowerDeps): boolean {
  if (!Number.isInteger(tile) || tile < 0 || tile >= map.width * map.height) return false;
  if (input.mapConfig !== undefined) {
    return getTileTraversal(map, tile, 'enemy', input.mapConfig, deps.buildConfig) === 'open';
  }
  // Minimal fallback for pure tests without a MapConfig: any natural object blocks, as do impassable features.
  if ((map.objects[tile] ?? null) !== null) return false;
  const kind = map.structures.building[tile] ?? null;
  if (kind !== null) {
    const spec = deps.buildConfig.structures[kind];
    if (!spec.passable || spec.enemyPassable === false) return false;
  }
  const buildingId = map.buildingIdByTile[tile] ?? -1;
  if (buildingId >= 0) {
    const b = map.buildingsById[buildingId];
    if (b !== undefined) {
      const spec = deps.buildConfig.buildings[b.kind];
      if (!spec.passable || spec.enemyPassable === false) return false;
    }
  }
  return true;
}

function knockbackTile(
  map: MapState,
  from: TileIndex,
  segment: readonly TileIndex[],
  tiles: number,
  input: SpellActivationInput,
  deps: CombatPowerDeps,
): TileIndex {
  let nearest = segment[0] as TileIndex;
  let best = Number.POSITIVE_INFINITY;
  for (const s of segment) {
    const d = tileDistance(map.width, from, s);
    if (d < best - 1e-9 || (Math.abs(d - best) <= 1e-9 && s < nearest)) {
      best = d;
      nearest = s;
    }
  }
  const a = tileCentreOf(from, map.width);
  const b = tileCentreOf(nearest, map.width);
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  let sx = 0;
  let sy = 0;
  if (Math.abs(dx) >= Math.abs(dy)) {
    if (Math.abs(dx) > 1e-9) sx = Math.sign(dx);
    else if (Math.abs(dy) > 1e-9) sy = Math.sign(dy);
  } else {
    sy = Math.sign(dy);
  }
  let tile = from;
  const w = map.width;
  for (let k = 0; k < tiles; k++) {
    const x = tile % w;
    const y = Math.floor(tile / w);
    const nx = x + sx;
    const ny = y + sy;
    if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) break;
    const next = ny * w + nx;
    if (!isEnemyOpen(map, next, input, deps)) break;
    tile = next;
  }
  return tile;
}

/**
 * CMB-83 (revised 2026-12-18, independent review B-5-2): a recorded segment aim is valid only when its shape is
 * `rampartSegment`, it holds 1..maxLength distinct in-grid tiles, every tile is a powered fortification of the
 * spell's role set (gates only when includeGates) on ONE battery net, and the tiles are 4-connected.
 */
function segmentTilesValid(
  aim: SpellActivationInput['aim'],
  map: MapState,
  grid: PowerGrid,
  includeGates: boolean,
  maxLength: number,
  deps: CombatPowerDeps,
): boolean {
  const segment = aim.segment;
  if (aim.shape !== 'rampartSegment' || segment === null || segment.length === 0 || segment.length > maxLength) {
    return false;
  }
  const size = map.width * map.height;
  const tiles = new Set<TileIndex>();
  let netId: number | null = null;
  for (const tile of segment) {
    if (!Number.isInteger(tile) || tile < 0 || tile >= size || tiles.has(tile)) return false;
    tiles.add(tile);
    const role = fortRoleAt(map, tile, deps);
    if (role === null || (!includeGates && role === 'gate')) return false;
    const net = grid.netByTile[tile] ?? -1;
    if (net < 0 || grid.nets[net]?.hasBattery !== true) return false;
    if (netId === null) netId = net;
    else if (net !== netId) return false;
  }
  // 4-connectivity: a BFS over the segment's own tiles from its first tile reaches every tile.
  const start = segment[0] as TileIndex;
  const seen = new Set<TileIndex>([start]);
  const queue: TileIndex[] = [start];
  const w = map.width;
  for (let head = 0; head < queue.length; head++) {
    const tile = queue[head] as TileIndex;
    const x = tile % w;
    const neighbours = [tile - w, x > 0 ? tile - 1 : -1, x < w - 1 ? tile + 1 : -1, tile + w];
    for (const n of neighbours) {
      if (n < 0 || !tiles.has(n) || seen.has(n)) continue;
      seen.add(n);
      queue.push(n);
    }
  }
  return seen.size === tiles.size;
}

/** CMB-80~86: cooldown → powered fortification → aim validity → PWR-35 discharge → effect. Pure. */
export function activateSpell(input: SpellActivationInput, deps: CombatPowerDeps): SpellActivationResult {
  const spec = deps.config.spells[input.kind];
  const emp = deps.config.spells.empPulse;
  const rampart = deps.config.spells.rampartPulse;
  const reinforce = deps.config.spells.emergencyReinforce;
  if (input.tick < input.cooldowns[input.kind]) {
    return { ok: false, reason: 'coolingDown', buildingsById: input.map.buildingsById, cooldowns: input.cooldowns };
  }
  const grid = input.grid ?? computePowerGrid(input.map, deps.buildConfig, deps.powerConfig);
  const fortCache = computePoweredFortCache(input.map, grid, deps.buildConfig, 0);
  if (fortCache.poweredTiles.length === 0) {
    return { ok: false, reason: 'noPoweredFortification', buildingsById: input.map.buildingsById, cooldowns: input.cooldowns };
  }
  const aim = input.aim;
  const size = input.width * (input.map.height);
  if (input.kind === 'empPulse') {
    if (aim.shape !== 'circleAttack' || aim.tile === null || !Number.isInteger(aim.tile) || aim.tile < 0 || aim.tile >= size) {
      return { ok: false, reason: 'invalidAim', buildingsById: input.map.buildingsById, cooldowns: input.cooldowns };
    }
    const withinRange = fortCache.poweredTiles.some((tile) => tileDistance(input.width, tile, aim.tile as TileIndex) <= emp.rangeTiles + 1e-9);
    if (!withinRange) {
      return { ok: false, reason: 'invalidAim', buildingsById: input.map.buildingsById, cooldowns: input.cooldowns };
    }
  } else if (input.kind === 'rampartPulse') {
    if (!segmentTilesValid(aim, input.map, grid, false, rampart.segmentLength, deps)) {
      return { ok: false, reason: 'invalidAim', buildingsById: input.map.buildingsById, cooldowns: input.cooldowns };
    }
  } else {
    if (!segmentTilesValid(aim, input.map, grid, true, reinforce.segmentLength, deps)) {
      return { ok: false, reason: 'invalidAim', buildingsById: input.map.buildingsById, cooldowns: input.cooldowns };
    }
  }

  const discharge = dischargeBatteriesForSupport(input.map, spec.cost, deps.powerConfig, deps.buildConfig);
  if (!discharge.ok) {
    return { ok: false, reason: discharge.reason, buildingsById: input.map.buildingsById, cooldowns: input.cooldowns };
  }

  const updates: SpellTargetUpdate[] = [];
  const affectedIds: CombatantId[] = [];
  let reinforceFields: readonly ReinforceField[] = input.reinforceFields ?? [];

  if (input.kind === 'empPulse') {
    const center = aim.tile as TileIndex;
    for (const target of input.targets) {
      if (target.faction !== 'enemy' || !target.alive) continue;
      if (tileDistance(input.width, center, target.tile) > emp.radius + 1e-9) continue;
      affectedIds.push(target.id);
      const health = applyDamage(
        target.health,
        { amount: emp.damage, kind: 'thermal', armor: { body: 0, helmet: 0 }, injuryRoll: 0 },
        [],
        ENEMY_CONTEXT,
        target.healthConfig,
      );
      const siege = target.tags.includes('siegeEngine');
      // Q8-2 "기절 후 명중 저하·슬로우": the after-effects start when the stun ends (immune siege engines: now).
      const stunEnd = siege ? input.tick : input.tick + emp.stunTicks;
      updates.push({
        id: target.id,
        tile: target.tile,
        health,
        stunnedUntilTick: siege ? target.stunnedUntilTick : Math.max(target.stunnedUntilTick, stunEnd),
        slowedUntilTick: Math.max(target.slowedUntilTick, stunEnd + emp.slowTicks),
        disruptedUntilTick: siege ? target.disruptedUntilTick : Math.max(target.disruptedUntilTick, stunEnd + emp.slowTicks),
      });
    }
  } else if (input.kind === 'rampartPulse') {
    const segment = aim.segment as readonly TileIndex[];
    for (const target of input.targets) {
      if (target.faction !== 'enemy' || !target.alive) continue;
      const inRange = segment.some((tile) => tileDistance(input.width, tile, target.tile) <= rampart.effectRadius + 1e-9);
      if (!inRange) continue;
      affectedIds.push(target.id);
      const health = applyDamage(
        target.health,
        { amount: rampart.damage, kind: 'thermal', armor: { body: 0, helmet: 0 }, injuryRoll: 0 },
        [],
        ENEMY_CONTEXT,
        target.healthConfig,
      );
      const siege = target.tags.includes('siegeEngine');
      const tile = knockbackTile(input.map, target.tile, segment, rampart.knockbackTiles, input, deps);
      // Q8-2: the slow (and the infantry disruption) follow the stun, they do not run under it.
      const stunEnd = input.tick + (siege ? rampart.siegeStunTicks : rampart.infantryStunTicks);
      updates.push({
        id: target.id,
        tile,
        health,
        stunnedUntilTick: Math.max(target.stunnedUntilTick, stunEnd),
        slowedUntilTick: Math.max(target.slowedUntilTick, stunEnd + rampart.slowTicks),
        disruptedUntilTick: siege ? target.disruptedUntilTick : Math.max(target.disruptedUntilTick, stunEnd + rampart.slowTicks),
      });
    }
  } else {
    reinforceFields = [
      ...(input.reinforceFields ?? []),
      {
        tiles: [...(aim.segment as readonly TileIndex[])],
        expiresAtTick: input.tick + reinforce.durationTicks,
        structureDamageMultiplier: reinforce.structureDamageMultiplier,
      },
    ];
  }

  const cooldowns = { ...input.cooldowns, [input.kind]: input.tick + spec.cooldownTicks };
  return {
    ok: true,
    buildingsById: discharge.buildingsById,
    cooldowns,
    targets: updates,
    reinforceFields,
    spent: discharge.spent,
    remainingAvailable: discharge.remainingAvailable,
    event: {
      kind: 'baseSupportUsed',
      payload: {
        supportKind: input.kind,
        spent: discharge.spent,
        remainingAvailable: discharge.remainingAvailable,
        centerTile: aim.tile ?? 0,
        affectedIds,
      },
    },
  };
}

/** CMB-93~95 self-tend ticks by medicine level (linear from maxTicks to minTicks). */
export function getSelfTendTicks(medicineLevel: number, maxLevel: number, config: CombatConfig): number {
  const max = config.selfTend.maxTicks;
  const min = config.selfTend.minTicks;
  if (maxLevel <= 0) return max;
  const level = Math.min(maxLevel, Math.max(0, medicineLevel));
  return Math.round(max - (max - min) * (level / maxLevel));
}

/** CMB-82 effective structure-damage multiplier from active emergency fields on `tile`, or null when none. */
export function reinforceMultiplierAt(
  fields: readonly ReinforceField[],
  tile: TileIndex,
  tick: number,
): number | null {
  let best: number | null = null;
  for (const field of fields) {
    if (tick >= field.expiresAtTick) continue;
    if (!field.tiles.includes(tile)) continue;
    if (best === null || field.structureDamageMultiplier < best) best = field.structureDamageMultiplier;
  }
  return best;
}
