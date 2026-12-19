/**
 * PR-W3-2A combat tick pipeline (WLD-131 / 132 / 136 / 138). SSOT: docs/spec/world.md §4-14.
 *
 * Stage hooks called from step.ts (no raid → every enemy hook is a no-op, the tick equals the pre-combat one):
 * - ② refreshCombatNav: (re)build the derived combat nav while a raid is active.
 * - ③ runEnemyPhase: enemy FSM in id order (CMB-37 — movement, pressure advance, PR-R structure attack CMB-47).
 * - ④ runShotPhase (+ personal smoke reflex CMB-53, structure hit ticks CMB-44) and advanceEnemyBleeding.
 * - ⑤ resolveCombatOutcomes: enemy death / escape (loot), morale · retreat · mop-up, raid end, storyteller hour,
 *   raid warnings and launch (WLD-136), expired smoke removal.
 * Every draft carries causeKey 'combat' (WLD-138); numbering happens in stage 6 (flushEvents).
 */

import { moraleEffect } from '../mood';
import { trainMedicine, trainSkill } from './skillsWorld';
import {
  computeArmorProfile,
  createRepairBlockedEvent,
  createSmokeArea,
  createWaveMorale,
  decideEnemyState,
  decideRaidOutcome,
  evaluateWaveMorale,
  extendDisruption,
  getAmmoHitDisruptTicks,
  getEffectiveCover,
  getRemainingEhp,
  createStructureAttackEvents,
  buildEnemyPathGrid,
  hasShootableTarget,
  planPressureAdvance,
  planStructureAttack,
  recordCommanderKill,
  reinforceMultiplierAt,
  resolveShotCycle,
  selectTarget,
  shouldAutoDeploySmoke,
  shouldAutoMopUp,
  traceSightLine,
} from '../combat';
import type {
  AmmoKindId,
  CombatEventDraft,
  CombatFaction,
  EmpTargetTag,
  EnemyKindId,
  TargetCandidate,
  WeaponId,
} from '../combat/types';
import { advanceHealth, createHealthState, evaluateHealth, scaleHealthConfig, shouldVagrantRetreat, tendWounds } from '../health';
import { computeFlowField } from '../pathfinding';
import type { HealthConfig, HealthContext, HealthState } from '../health/types';
import {
  damageStructureAt,
  getBuildingFootprint,
  getStructureHealthAt,
  getTileSpeed,
  getTileTraversal,
  toTilePos,
} from '../map';
import type { MapObjectId, TileIndex } from '../map/types';
import { getPowerSummary } from '../power';
import type { RngState } from '../rng/types';
import { launchPlannedRaid, runStorytellerHour, scheduleNextRaid } from '../storyteller';
import type { PlannedRaid, StorytellerDeps } from '../storyteller/types';
import { isColonistHidden, isDrafted } from './combatGating';
import { runCaravanHour, runRecruitmentHour } from './act1World';
import { advanceRelay } from './relay';
import { addToSupplyCrate } from './supply';
import { buildCombatNav, ensureExitFlow, isAlarmRadarOperating, listRaidSpawnTiles, listRaidSpawnTilesForDirection, readAmmoStock, withoutCombatNav } from './combatWorld';
import { isHourlyDue } from './hourly';
import { colonistHealthContext, colonistStatus, tileOf } from './jobPrimitives';
import { clearEdgeWaitsOnBrokenRampart, refundCancelledBlueprints } from './fortWorld';
import { cleanupRemovedFeature } from './structureWorld';
import { getGaitTilesPerTick } from './speeds';
import { hasCompletedCombatLocker } from './lockerWorld';
import type { ColonistId, SimConfig, SimEventDraft, WorldEnemy, WorldState } from './types';

/** MAP-57 / CMB-43: the walkable combat-debris object a destroyed structure leaves behind (spec-named object id). */
export const COMBAT_DEBRIS_OBJECT: MapObjectId = 'debris';

/** CMB-22: every week-3 target is a 'bio' human — colonists included (spec constant, not a balance number). */
const COLONIST_TAGS: readonly EmpTargetTag[] = ['bio'];

const ENEMY_CONTEXT: HealthContext = { faction: 'enemy', activity: 'combat', hoursSinceCombatEnded: null, downed: false };

function combatDraft(tick: number, draft: CombatEventDraft): SimEventDraft {
  return { tick, ...draft, causeKey: 'combat' } as SimEventDraft;
}

/** CMB-71 rule: a roster healthScale !== 1 plays with scaleHealthConfig (memoised per call site). */
function enemyHealthConfigs(config: SimConfig): (kind: EnemyKindId) => HealthConfig {
  const cache = new Map<number, HealthConfig>();
  return (kind) => {
    const scale = config.combat.enemies[kind].healthScale;
    if (scale === 1) return config.health;
    let scaled = cache.get(scale);
    if (scaled === undefined) {
      scaled = scaleHealthConfig(config.health, scale);
      cache.set(scale, scaled);
    }
    return scaled;
  };
}

function storytellerDeps(config: SimConfig): StorytellerDeps {
  return {
    config: config.storyteller,
    combatConfig: config.combat,
    buildConfig: config.build,
    calendar: {
      ticksPerGameHour: config.world.ticksPerGameHour,
      hoursPerGameDay: config.world.hoursPerGameDay,
      startHour: config.world.startHour,
      ticksPerRealSecond1x: config.world.ticksPerRealSecond1x,
    },
  };
}

function withStorytellerRng(world: WorldState, rng: RngState): WorldState['rng'] {
  return rng === world.rng.storyteller ? world.rng : { ...world.rng, storyteller: rng };
}

/** Non-incapacitated colonists (WLD-171 — colonists never die) and their tiles (colonistIds order). */
function ableColonists(world: WorldState, config: SimConfig): { readonly id: ColonistId; readonly tile: TileIndex }[] {
  const out: { id: ColonistId; tile: TileIndex }[] = [];
  for (const id of world.colonistIds) {
    const health = world.healthById[id];
    if (health === undefined) continue;
    if (colonistStatus(world, id, health, config).incapacitated) continue;
    const tile = tileOf(world, id);
    if (tile >= 0) out.push({ id, tile });
  }
  return out;
}

// ---------------------------------------------------------------------------
// ② combat nav
// ---------------------------------------------------------------------------

/** WLD-132 ②: while a raid is active, a missing (load / raid start / nav change) combat nav is rebuilt. */
export function refreshCombatNav(world: WorldState, config: SimConfig): WorldState {
  if (world.combat.raid === null) return world;
  if (world.combatNav !== undefined && world.combatNav !== null) return world;
  return { ...world, combatNav: buildCombatNav(world, config) };
}

// ---------------------------------------------------------------------------
// ③ enemy FSM
// ---------------------------------------------------------------------------

/**
 * PR-R CMB-47 / WLD-150 one attack beat of an enemy on the enemy-breakable `tile` (its next tile): on the CMB-18 cycle
 * the cycle damage goes through damageStructureAt (MAP-71), the tile's hit tick is recorded (CMB-44), the drafts
 * structureAttacked (+ structureDestroyed) are pushed and a destroyed feature's ghosts are cleaned the same tick.
 * Between cycles nothing happens. No rng, no hit roll. Returns the world and the enemy's next shot tick.
 */
function attackStructure(
  world: WorldState,
  enemy: WorldEnemy,
  tile: TileIndex,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): { readonly world: WorldState; readonly nextShotTick: number } {
  const weapon = config.combat.enemies[enemy.kind].weapon;
  const plan = planStructureAttack(weapon, tick, enemy.nextShotTick, config.combat);
  if (!plan.fired) return { world, nextShotTick: plan.nextShotTick };

  const before = getStructureHealthAt(world.map, tile, config.build);
  const buildingId = world.map.buildingIdByTile[tile] ?? -1;
  const reinforce = reinforceMultiplierAt(world.combat.reinforceFields, tile, tick);
  const damage = reinforce === null ? plan.damage : plan.damage * reinforce;
  const hit = damageStructureAt(world.map, tile, damage, config.map, config.build);
  let result: WorldState = {
    ...world,
    map: hit.map,
    combat: { ...world.combat, lastHitTickByTile: { ...world.combat.lastHitTickByTile, [String(tile)]: tick } },
  };
  const destroyed = hit.destroyed;
  const hpLeft = destroyed !== null || before === null ? 0 : before.hp - hit.applied;
  const drafts = createStructureAttackEvents({
    enemyId: enemy.id,
    tile,
    applied: hit.applied,
    hpLeft,
    destroyed: destroyed === null ? null : { kind: destroyed.kind, tiles: destroyed.tiles },
  });
  for (const draft of drafts) events.push(combatDraft(tick, draft));
  if (destroyed !== null) {
    // WLD-150: a building-layer structure and a building never share a tile (MAP-21) — the tile says which one.
    const isBuilding = (world.map.structures.building[tile] ?? null) === null && buildingId >= 0;
    result = cleanupRemovedFeature(result, {
      key: destroyed.key,
      buildingId: isBuilding ? buildingId : null,
      tiles: destroyed.tiles,
    });
    // PR-S S2 WLD-156: cancelled upgrade blueprints are refunded (WLD-71 / 51); a colonist on a broken rampart tile
    // stays in place — only an edge wait touching that tile is dropped (revamp spec Q8-1, 2026-12-14).
    result = refundCancelledBlueprints(result, hit.cancelledBlueprints, config);
    result = clearEdgeWaitsOnBrokenRampart(result, destroyed, config);
  }
  return { world: result, nextShotTick: plan.nextShotTick };
}

/**
 * WLD-132 ③ enemy FSM in id order (CMB-37): decide, move (flow field / advance path / exit) over the CMB-46 enemy
 * path grid. PR-R CMB-47: a next tile that is enemy-'breakable' on the CURRENT map (MAP-74) is not entered — the
 * enemy attacks it from its tile (progress 0, FSM state kept); the enemy that destroys it enters on a later tick,
 * later enemies (id order) see the debris. An enemy-'blocked' next tile stops the enemy.
 */
export function runEnemyPhase(
  world: WorldState,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): { readonly world: WorldState; readonly escaped: ReadonlySet<string> } {
  const escaped = new Set<string>();
  const nav = world.combatNav ?? null;
  const raid = world.combat.raid;
  if (raid === null || nav === null || world.combat.enemies.length === 0) return { world, escaped };

  const healthConfigOf = enemyHealthConfigs(config);
  const grid = nav.grid;
  const field = nav.approachFlow;
  const exitTiles = new Set(nav.spawnTiles);
  // 개편 R8 WRP-42: the retreat field is built on the first retreat of this nav and stored back below.
  let navWithExit = nav;
  // 개편 R6 CMB-90 (review B-4-1): a hidden colonist ([엄폐] / rampart self-tend) is no shootable target, so an
  // all-hidden defence lets the FSM count no-target ticks and advance instead of skirmishing forever.
  const hostileTiles = ableColonists(world, config)
    .filter((c) => !isColonistHidden(world, c.id, config))
    .map((c) => c.tile);
  // 개편 R8 CMB-37 hunt (batch-sim finding): a hunting enemy's pressure advance follows a field toward the able, visible
  // colonist tiles — cached on the combat nav while that goal set is unchanged (`huntFlow`), rebuilt when it changes.
  const huntGoals = [...new Set(hostileTiles)].sort((a, b) => a - b);
  const huntAdvance = (from: TileIndex): readonly TileIndex[] => {
    if (huntGoals.length === 0) return [];
    const cached = navWithExit.huntFlow;
    // reused while the goal set is unchanged, or within one realtime step of its build (moving colonists change the set
    // every tick — R8 review N1: rebuilding a 120×90 field every few ticks broke the WRP-42 p99 gate).
    const fresh =
      cached !== null &&
      (tick - cached.tick < config.world.realtime.ticksPerStep ||
        (cached.goals.length === huntGoals.length && cached.goals.every((t, i) => t === huntGoals[i])));
    if (!fresh) {
      const huntField = computeFlowField(buildEnemyPathGrid(grid, world.nav.moveCost, config.combat), huntGoals);
      navWithExit = { ...navWithExit, huntFlow: { goals: huntGoals, field: huntField, tick } };
    }
    return planPressureAdvance((navWithExit.huntFlow as NonNullable<typeof navWithExit.huntFlow>).field, from, config.combat);
  };
  let result = world;
  const enemies: WorldEnemy[] = [];

  const slowPenalty = Math.max(
    config.combat.spells.empPulse.slowPenalty,
    config.combat.spells.rampartPulse.slowPenalty,
  );
  for (const enemy of world.combat.enemies) {
    // 개편 R6 WLD-226 (review B-4-3): an enemy killed earlier this tick (a stage-1 spell) neither moves nor attacks;
    // it is removed in stage 5. A stunned enemy skips its move.
    if (!evaluateHealth(enemy.health, [], ENEMY_CONTEXT, healthConfigOf(enemy.kind)).alive) {
      enemies.push(enemy);
      continue;
    }
    if (tick < (enemy.stunnedUntilTick ?? 0)) {
      enemies.push(enemy);
      continue;
    }
    const roster = config.combat.enemies[enemy.kind];
    const shouldRetreat =
      raid.morale.retreatTriggered ||
      (roster.retreat === 'vagrantIndividual' && shouldVagrantRetreat(enemy.health, healthConfigOf(enemy.kind)));
    const decision = decideEnemyState(
      {
        state: enemy.aiState,
        hasShootableTarget: hasShootableTarget(grid, enemy.tile, roster.weapon, hostileTiles, config.combat),
        pressure: enemy.pressure,
        shouldRetreat,
        advancePath: enemy.advancePath,
        tile: enemy.tile,
        field,
      },
      config.combat,
    );

    let tile = enemy.tile;
    // 개편 R8 CMB-37 hunt: an enemy (any state but retreat — R8 review B1) standing at the end of its approach field
    // (hatch reached / unreachable) gets `pressure.hunting` and keeps it; every fresh pressure advance of a hunting
    // enemy follows the colonist field — [] (stay) when no colonist is visible, never back onto the hatch (a memoryless
    // rule stepped off and back onto the hatch forever).
    const hunting =
      decision.state !== 'retreat' &&
      (enemy.pressure.hunting === true || (field.nextTile[enemy.tile] ?? -1) < 0);
    let path = decision.advancePath;
    if (decision.state === 'assault' && enemy.advancePath.length === 0 && hunting) path = huntAdvance(enemy.tile);
    const pressure =
      decision.state === 'retreat'
        ? { noTargetTicks: decision.pressure.noTargetTicks }
        : hunting
          ? { ...decision.pressure, hunting: true as const }
          : decision.pressure;
    let progress = enemy.moveProgress;
    let nextShotTick = enemy.nextShotTick;
    if (decision.state === 'retreat' || decision.state === 'approach' || decision.state === 'assault') {
      if (decision.state === 'retreat') navWithExit = ensureExitFlow(navWithExit, world, config);
      const flow = decision.state === 'retreat' ? (navWithExit.exitFlow as NonNullable<typeof navWithExit.exitFlow>) : field;
      while (!(decision.state === 'retreat' && exitTiles.has(tile))) {
        const next = decision.state === 'assault' ? path[0] : flow.nextTile[tile];
        if (next === undefined || next < 0) {
          if (decision.state === 'assault') path = [];
          progress = 0;
          break;
        }
        const traversal = getTileTraversal(result.map, next, 'enemy', config.map, config.build);
        if (traversal === 'breakable') {
          // CMB-47: stay and attack the feature on the next tile (the path is kept — the tile is entered once broken).
          const attack = attackStructure(result, { ...enemy, nextShotTick }, next, config, tick, events);
          result = attack.world;
          nextShotTick = attack.nextShotTick;
          progress = 0;
          break;
        }
        if (traversal === 'blocked') {
          if (decision.state === 'assault') path = [];
          progress = 0;
          break;
        }
        // WLD-30 / CMB-37 (PR-GAIT): base × run multiplier × the tile speed of the tile being entered.
        // 개편 R6 CMB-95: a slowed enemy moves at × (1 − slowPenalty).
        const slowFactor = tick < (enemy.slowedUntilTick ?? 0) ? 1 - slowPenalty : 1;
        progress += getGaitTilesPerTick('run', config.movement) * getTileSpeed(result.map, next, config.movement) * slowFactor;
        if (progress < 1) break;
        progress -= 1;
        tile = next;
        if (decision.state === 'assault') path = path.slice(1);
      }
      if (decision.state === 'retreat' && exitTiles.has(tile)) escaped.add(enemy.id);
    } else {
      progress = 0;
    }

    enemies.push({
      ...enemy,
      tile,
      aiState: decision.state,
      pressure,
      advancePath: path,
      moveProgress: progress,
      nextShotTick,
    });
  }

  // 개편 R8 WRP-42 / CMB-37: keep a retreat / hunt field built this tick on the (still current) combat nav.
  if (navWithExit !== nav && result.combatNav === nav) result = { ...result, combatNav: navWithExit };
  return { world: { ...result, combat: { ...result.combat, enemies } }, escaped };
}

// ---------------------------------------------------------------------------
// ④ shots · smoke reflex · structure hits · enemy bleeding
// ---------------------------------------------------------------------------

/** CMB-44 the front tile (CMB-11) of a covered target holds a player structure / building → record the hit tick. */
function recordStructureHit(
  world: WorldState,
  shooterTile: TileIndex,
  targetTile: TileIndex,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
  blockedTiles: Set<TileIndex>,
): WorldState {
  const grid = world.combatNav?.grid;
  if (grid === undefined) return world;
  if (!(getEffectiveCover(grid, shooterTile, targetTile, config.combat) > 0)) return world;
  const line = traceSightLine(world.map.width, shooterTile, targetTile);
  const front = line.length >= 2 ? line[line.length - 2] : undefined;
  if (front === undefined || front === shooterTile) return world;
  const buildingId = world.map.buildingIdByTile[front] ?? -1;
  const hasStructure = (world.map.structures.building[front] ?? null) !== null;
  if (!hasStructure && buildingId < 0) return world;

  // WLD-138: one repairBlockedByCombat per tile per tick while a build / repair job targets the hit tile.
  if (!blockedTiles.has(front) && isBuildOrRepairTarget(world, front, config)) {
    blockedTiles.add(front);
    events.push(combatDraft(tick, createRepairBlockedEvent(front, buildingId >= 0 ? buildingId : null, tick, config.combat)));
  }
  return {
    ...world,
    combat: { ...world.combat, lastHitTickByTile: { ...world.combat.lastHitTickByTile, [String(front)]: tick } },
  };
}

/** A colonist's build job on the tile's blueprint, or repair job on the building covering the tile. */
function isBuildOrRepairTarget(world: WorldState, tile: TileIndex, config: SimConfig): boolean {
  for (const id of world.colonistIds) {
    const job = world.jobById[id] ?? null;
    if (job === null) continue;
    if (job.kind === 'build' && world.map.blueprints[job.blueprintKey]?.tile === tile) return true;
    if (job.kind === 'repair' && tileCoveredByBuilding(world, job.buildingId, tile, config)) return true;
  }
  return false;
}

function tileCoveredByBuilding(world: WorldState, buildingId: number, tile: TileIndex, config: SimConfig): boolean {
  const b = world.map.buildingsById[buildingId];
  if (b === undefined) return false;
  const footprint = getBuildingFootprint(world.map, b.kind, toTilePos(world.map.width, b.anchorTile), b.rotation, config.build);
  return footprint !== null && footprint.includes(tile);
}

/**
 * WLD-132 ④ shots (CMB-18): drafted able colonists (colonistIds order), then skirmishing enemies (id order), target
 * `nearest` (CMB-38), damage applied at once; then the personal smoke reflex of colonists hit this tick (CMB-53).
 */
export function runShotPhase(world: WorldState, config: SimConfig, tick: number, events: SimEventDraft[]): WorldState {
  const nav = world.combatNav ?? null;
  if (world.combat.raid === null || nav === null || world.combat.enemies.length === 0) return world;
  const grid = nav.grid;
  const healthConfigOf = enemyHealthConfigs(config);
  let result = world;
  let rng = world.rng.combat;
  const hitColonists = new Set<ColonistId>();
  const blockedTiles = new Set<TileIndex>();

  const enemyAlive = (e: WorldEnemy): boolean => evaluateHealth(e.health, [], ENEMY_CONTEXT, healthConfigOf(e.kind)).alive;
  const candidates = (): TargetCandidate[] => {
    const list: TargetCandidate[] = [];
    for (const id of result.colonistIds) {
      const health = result.healthById[id];
      if (health === undefined) continue;
      const status = colonistStatus(result, id, health, config);
      list.push({
        id,
        faction: 'colonist',
        tile: tileOf(result, id),
        alive: status.alive,
        incapacitated: status.incapacitated || isColonistHidden(result, id, config),
        commander: false,
      });
    }
    for (const e of result.combat.enemies) {
      list.push({ id: e.id, faction: 'enemy', tile: e.tile, alive: enemyAlive(e), incapacitated: false, commander: config.combat.enemies[e.kind].commander });
    }
    return list;
  };

  const fire = (
    faction: CombatFaction,
    shooterId: string,
    shooterTile: TileIndex,
    snapshot: {
      readonly weapon: WeaponId;
      readonly ammo: AmmoKindId;
      readonly shootingLevel: number;
      readonly injuryAccuracyPenalty: number;
      readonly fireRatePenalty: number;
      readonly disrupted: boolean;
      readonly prdStreak: number;
      readonly nextShotTick: number;
    },
  ): { readonly nextShotTick: number; readonly prdStreak: number; readonly shotsFired: number } | null => {
    const picked = selectTarget({ faction, tile: shooterTile, weapon: snapshot.weapon }, candidates(), grid, config.combat);
    if (picked === null) return null;
    const isColonistTarget = picked.faction === 'colonist';
    const enemyTarget = isColonistTarget ? undefined : result.combat.enemies.find((e) => e.id === picked.id);
    const targetHealth: HealthState | undefined = isColonistTarget ? result.healthById[picked.id] : enemyTarget?.health;
    if (targetHealth === undefined) return null;
    const targetHealthConfig = enemyTarget === undefined ? config.health : healthConfigOf(enemyTarget.kind);
    const armor = isColonistTarget
      ? (result.combat.colonistById[picked.id]?.armor ?? [])
      : config.combat.enemies[(enemyTarget as WorldEnemy).kind].armor;
    const shot = resolveShotCycle(
      {
        tick,
        nextShotTick: snapshot.nextShotTick,
        shot: {
          shooter: {
            id: shooterId,
            faction,
            tile: shooterTile,
            weapon: snapshot.weapon,
            ammo: snapshot.ammo,
            shootingLevel: snapshot.shootingLevel,
            injuryAccuracyPenalty: snapshot.injuryAccuracyPenalty,
            fireRatePenalty: snapshot.fireRatePenalty,
            disrupted: snapshot.disrupted,
            prdStreak: snapshot.prdStreak,
          },
          grid,
          smokeAreas: result.combat.smokeAreas,
          tick,
          prdEnabled: true,
        },
        target: {
          target: {
            id: picked.id,
            tile: picked.tile,
            tags: isColonistTarget ? COLONIST_TAGS : config.combat.enemies[(enemyTarget as WorldEnemy).kind].tags,
            armor: computeArmorProfile(armor, config.combat),
            giant: !isColonistTarget && config.combat.enemies[(enemyTarget as WorldEnemy).kind].giant,
          },
          health: targetHealth,
          healthConfig: targetHealthConfig,
          traits: [],
          context: isColonistTarget ? colonistHealthContext(result, picked.id) : ENEMY_CONTEXT,
        },
      },
      rng,
      config.combat,
    );
    rng = shot.rng;
    for (const draft of shot.events) {
      events.push(combatDraft(tick, draft));
      result = recordStructureHit(result, shooterTile, picked.tile, config, tick, events, blockedTiles);
    }
    if (shot.targetHealth !== targetHealth) {
      if (isColonistTarget) {
        result = { ...result, healthById: { ...result.healthById, [picked.id]: shot.targetHealth } };
      } else {
        result = {
          ...result,
          combat: {
            ...result.combat,
            enemies: result.combat.enemies.map((e) => (e.id === picked.id ? { ...e, health: shot.targetHealth } : e)),
          },
        };
      }
    }
    if (shot.targetHit && enemyTarget !== undefined) {
      const d = getAmmoHitDisruptTicks(snapshot.weapon, snapshot.ammo, config.combat.enemies[enemyTarget.kind].tags, config.combat);
      if (d > 0) {
        const currentEnemy = result.combat.enemies.find((e) => e.id === picked.id);
        if (currentEnemy !== undefined) {
          const until = extendDisruption(currentEnemy.disruptedUntilTick, tick, d);
          if (until !== currentEnemy.disruptedUntilTick) {
            result = {
              ...result,
              combat: {
                ...result.combat,
                enemies: result.combat.enemies.map((e) => (e.id === picked.id ? { ...e, disruptedUntilTick: until } : e)),
              },
            };
          }
        }
      }
    }
    if (shot.targetHit && isColonistTarget) hitColonists.add(picked.id);
    return { nextShotTick: shot.nextShotTick, prdStreak: shot.prdStreak, shotsFired: shot.shotsFired };
  };

  // Colonists: drafted and able (CMB-18), shared ammo kind (CMB-25).
  for (const id of result.colonistIds) {
    if (!isDrafted(result, id)) continue;
    const health = result.healthById[id];
    const combat = result.combat.colonistById[id];
    if (health === undefined || combat === undefined) continue;
    const status = colonistStatus(result, id, health, config);
    if (status.incapacitated) continue;
    // PR-S S2 WLD-155 (revamp spec v1.0.1 Q8-1): preparing to climb or descend (1 s) — no fire this tick (the cycle is
    // not advanced). A descending colonist still stands on the rampart, so its cover / accuracy bonus stays (CMB-12).
    const wait = result.movementById[id]?.edgeWait;
    if (wait !== undefined && tick < wait.readyAtTick) continue;
    if (isColonistHidden(result, id, config) || result.combat.selfTendById[id] !== undefined) continue;
    const kind = result.combat.ammoKind;
    const effect = moraleEffect(result.moodById[id]?.mood ?? config.mood.baseMood, config.mood);
    const perShot = config.combat.weapons[combat.weapon].ammoPerShot;
    const stocked = config.combat.ammo[kind].stocked;
    const usesFallback = stocked && readAmmoStock(result.combat, kind) < perShot;
    const fired = fire('colonist', id, tileOf(result, id), {
      weapon: combat.weapon,
      ammo: usesFallback ? config.combatWorld.fallbackAmmo : kind,
      shootingLevel: result.skillsById[id]?.shooting ?? 0,
      injuryAccuracyPenalty: status.injuryEffect.accuracy - effect.accuracy,
      fireRatePenalty: 1 - (1 - status.injuryEffect.fireRate) * effect.fireRate,
      disrupted: false,
      prdStreak: combat.prdStreak,
      nextShotTick: combat.nextShotTick,
    });
    if (fired === null) continue;
    if (fired.shotsFired > 0) {
      const xp = config.ai.skill.baseXpPerHour * config.ai.training.shootingDensity *
        config.combat.weapons[combat.weapon].cycleTicks / config.world.ticksPerGameHour;
      result = trainSkill(result, id, 'shooting', config, xp);
    }
    if (stocked && !usesFallback && fired.shotsFired > 0 && perShot > 0) {
      const stock = readAmmoStock(result.combat, kind);
      const next = Math.max(0, stock - fired.shotsFired * perShot);
      if (next !== result.combat.ammoStock?.[kind]) {
        result = { ...result, combat: { ...result.combat, ammoStock: { ...(result.combat.ammoStock ?? {}), [kind]: next } } };
      }
    }
    const current = result.combat.colonistById[id] ?? combat;
    if (current.nextShotTick === fired.nextShotTick && current.prdStreak === fired.prdStreak) continue;
    result = {
      ...result,
      combat: {
        ...result.combat,
        colonistById: { ...result.combat.colonistById, [id]: { ...current, nextShotTick: fired.nextShotTick, prdStreak: fired.prdStreak } },
      },
    };
  }

  // CMB-27: an emptied stocked kind reverts to the fallback kind (no event).
  if (config.combat.ammo[result.combat.ammoKind].stocked && readAmmoStock(result.combat, result.combat.ammoKind) === 0) {
    result = { ...result, combat: { ...result.combat, ammoKind: config.combatWorld.fallbackAmmo } };
  }

  // Enemies: skirmishing (CMB-37) and alive, roster weapon / ammo.
  for (const enemy of [...result.combat.enemies]) {
    const current = result.combat.enemies.find((e) => e.id === enemy.id);
    if (current === undefined || current.aiState !== 'skirmish') continue;
    if (tick < (current.stunnedUntilTick ?? 0)) continue;
    const status = evaluateHealth(current.health, [], ENEMY_CONTEXT, healthConfigOf(current.kind));
    if (!status.alive) continue;
    const roster = config.combat.enemies[current.kind];
    const fired = fire('enemy', current.id, current.tile, {
      weapon: roster.weapon,
      ammo: roster.ammo,
      shootingLevel: roster.shootingLevel,
      injuryAccuracyPenalty: 0,
      fireRatePenalty: 0,
      disrupted: tick < current.disruptedUntilTick,
      prdStreak: 0,
      nextShotTick: current.nextShotTick,
    });
    if (fired === null || fired.nextShotTick === current.nextShotTick) continue;
    result = {
      ...result,
      combat: {
        ...result.combat,
        enemies: result.combat.enemies.map((e) => (e.id === current.id ? { ...e, nextShotTick: fired.nextShotTick } : e)),
      },
    };
  }

  // CMB-53 personal smoke auto-reflex (always ON in week 3) of the colonists hit this tick, colonistIds order.
  for (const id of result.colonistIds) {
    if (!hitColonists.has(id)) continue;
    const combat = result.combat.colonistById[id];
    const health = result.healthById[id];
    if (combat === undefined || health === undefined) continue;
    const tile = tileOf(result, id);
    const deploy = shouldAutoDeploySmoke({
      hitThisTick: true,
      incapacitated: colonistStatus(result, id, health, config).incapacitated,
      smokeCharges: combat.smokeCharges,
      autoReflexEnabled: true,
      covered: isColonistHidden(result, id, config),
      tile,
      width: result.map.width,
      smokeAreas: result.combat.smokeAreas,
      tick,
    });
    if (!deploy) continue;
    result = {
      ...result,
      combat: {
        ...result.combat,
        smokeAreas: [...result.combat.smokeAreas, createSmokeArea(tile, tick, config.combat)],
        colonistById: { ...result.combat.colonistById, [id]: { ...combat, smokeCharges: combat.smokeCharges - 1 } },
      },
    };
  }

  return rng === world.rng.combat ? result : { ...result, rng: { ...result.rng, combat: rng } };
}

/** WLD-132 ④ / WLD-170 enemy bleeding: advanceHealth with rest 'none' (enemies never recover), h = 1 / ticksPerGameHour. */
export function advanceEnemyBleeding(world: WorldState, config: SimConfig): WorldState {
  if (world.combat.enemies.length === 0) return world;
  const healthConfigOf = enemyHealthConfigs(config);
  const hours = 1 / config.world.ticksPerGameHour;
  let changed = false;
  const enemies = world.combat.enemies.map((e) => {
    const health = advanceHealth(e.health, hours, { faction: 'enemy', rest: 'none' }, healthConfigOf(e.kind));
    if (health === e.health) return e;
    changed = true;
    return { ...e, health };
  });
  return changed ? { ...world, combat: { ...world.combat, enemies } } : world;
}

// ---------------------------------------------------------------------------
// ⑤ deaths · escapes · morale · raid end · storyteller · launch · smoke expiry
// ---------------------------------------------------------------------------

/**
 * WLD-131 loot of a dead enemy (QoL #2 — haulable at once). 개편 R7 WLD-271: it lands as the out-only supply crate on the
 * enemy's tile (inCrate stacks) instead of loose ground stacks.
 */
function dropLoot(world: WorldState, enemy: WorldEnemy, config: SimConfig): WorldState {
  let result = world;
  const loot = config.combatWorld.loot[enemy.kind];
  for (const [resource, amount] of Object.entries(loot)) {
    if (amount === undefined || !(amount > 0)) continue;
    result = addToSupplyCrate(result, resource as keyof typeof config.item.items, amount, enemy.tile, config);
  }
  return result;
}

/** WLD-131 launch: enemies on the spawn tiles (k mod n), raid + morale, raidStarted; no spawn tile → skip + next draw. */
function launchRaid(world: WorldState, plan: PlannedRaid, config: SimConfig, tick: number, events: SimEventDraft[]): WorldState {
  const spawns = listRaidSpawnTiles(world.map, config);
  // 개편 R7 WLD-246 / 247: one ordered side list per planned direction (side middle first).
  const sides = plan.directions.map((d) => listRaidSpawnTilesForDirection(world.map, config, d));
  if (spawns.length === 0) {
    const next = scheduleNextRaid(world.storyteller, tick, world.rng.storyteller, storytellerDeps(config));
    return { ...world, storyteller: next.state, rng: withStorytellerRng(world, next.rng) };
  }
  const healthConfigOf = enemyHealthConfigs(config);
  const enemies: WorldEnemy[] = [...world.combat.enemies];
  let seq = world.combat.nextEnemySeq;
  plan.enemyKinds.forEach((kind, k) => {
    enemies.push({
      id: 'e' + seq,
      kind,
      raidId: plan.raidId,
      // 개편 R7 WLD-247: direction k mod d, then the ⌊k / d⌋-th tile of that side (cycling).
      tile: ((side) => side[Math.floor(k / sides.length) % side.length] as TileIndex)(sides[k % sides.length]!),
      health: createHealthState(healthConfigOf(kind)),
      aiState: 'approach',
      pressure: { noTargetTicks: 0 },
      advancePath: [],
      moveProgress: 0,
      nextShotTick: tick,
      disruptedUntilTick: 0,
      stunnedUntilTick: 0,
      slowedUntilTick: 0,
    });
    seq += 1;
  });
  events.push(combatDraft(tick, { kind: 'raidStarted', payload: { raidId: plan.raidId, enemyKinds: [...plan.enemyKinds] } }));
  return withoutCombatNav({
    ...world,
    combat: {
      ...world.combat,
      raid: {
        raidId: plan.raidId,
        startedAtTick: tick,
        morale: createWaveMorale(plan.raidId, plan.enemyKinds, config.combat),
        mopUpTriggered: false,
      },
      enemies,
      nextEnemySeq: seq,
    },
  });
}

/** WLD-136 storyteller stage: hourly bucket, warnings (radar then detector), arrival / launch. */
function runStorytellerStage(world: WorldState, config: SimConfig, tick: number, events: SimEventDraft[]): WorldState {
  let result = world;
  const deps = storytellerDeps(config);
  if (isHourlyDue(tick, 'storyteller', config.world)) {
    // WLD-170: colonists never die — the storyteller counts every colonist.
    const living = result.colonistIds.length;
    const supply = getPowerSummary(result.map, tick, config.world.ticksPerGameHour, config.power, config.build).supply;
    const step = runStorytellerHour(
      result.storyteller,
      // 개편 R5 WLD-208: the flat locker flag (STY-60 / 64).
      {
        tick,
        supply,
        colonists: living,
        map: result.map,
        hasCompletedCombatLocker: hasCompletedCombatLocker(result, config),
        // 개편 R7 STY-76 / WLD-245 the flat relay input.
        relay: { activatedTick: result.relay.activatedTick, completedTick: result.relay.completedTick },
      },
      result.rng.storyteller,
      deps,
    );
    result = { ...result, storyteller: step.state, rng: withStorytellerRng(result, step.rng) };
    // 개편 R7 WLD-251~256 / 261~263: track C (recruitment) and the caravan share the storyteller bucket and stream.
    result = runRecruitmentHour(result, config, tick, events);
    result = runCaravanHour(result, config, tick, events);
  }
  if (!config.storyteller.raids.enabled) return result;

  const plan = result.storyteller.plannedRaid;
  if (plan !== null) {
    const payload = { raidId: plan.raidId, arrivalTick: plan.arrivalTick, enemyCount: plan.enemyKinds.length };
    // 개편 R7 WLD-249: the 24h warning always goes out — 'radar' with an operating radar, else 'sign'.
    if (plan.radarWarningTick === tick) {
      const source = isAlarmRadarOperating(result, config) ? 'radar' : 'sign';
      events.push({ tick, kind: 'raidWarning', causeKey: 'combat', payload: { ...payload, source } });
    }
    if (plan.detectorWarningTick === tick) {
      events.push({ tick, kind: 'raidWarning', causeKey: 'combat', payload: { ...payload, source: 'detector' } });
    }
  }

  const launch = launchPlannedRaid(result.storyteller, tick, result.combat.raid !== null);
  result = launch.state === result.storyteller ? result : { ...result, storyteller: launch.state };
  if (launch.raid !== null) result = launchRaid(result, launch.raid, config, tick, events);
  return result;
}

/**
 * WLD-132 ⑤ after the colonist health evaluation: enemy deaths (loot, commander kills) and escapes, morale / retreat
 * (CMB-32), auto mop-up (CMB-34), raid end (WLD-131 — debris stays), storyteller (WLD-136), expired smoke removal.
 */
export function resolveCombatOutcomes(
  world: WorldState,
  escaped: ReadonlySet<string>,
  config: SimConfig,
  tick: number,
  events: SimEventDraft[],
): WorldState {
  let result = world;
  const raid = result.combat.raid;
  if (raid !== null) {
    const healthConfigOf = enemyHealthConfigs(config);
    let morale = raid.morale;
    const remaining: WorldEnemy[] = [];
    for (const enemy of result.combat.enemies) {
      const status = evaluateHealth(enemy.health, [], ENEMY_CONTEXT, healthConfigOf(enemy.kind));
      if (!status.alive) {
        const kill = recordCommanderKill(morale, enemy.id, enemy.kind, config.combat);
        morale = kill.morale;
        if (kill.event !== null) events.push(combatDraft(tick, kill.event));
        const pos = toTilePos(result.map.width, enemy.tile);
        events.push({
          tick,
          kind: 'enemyKilled',
          causeKey: 'combat',
          payload: { raidId: enemy.raidId, enemyId: enemy.id, kind: enemy.kind, x: pos.x, y: pos.y },
        });
        result = dropLoot(result, enemy, config);
        continue;
      }
      if (escaped.has(enemy.id)) {
        events.push({ tick, kind: 'enemyEscaped', causeKey: 'combat', payload: { raidId: enemy.raidId, enemyId: enemy.id, kind: enemy.kind } });
        continue;
      }
      remaining.push(enemy);
    }

    const enemyPower = remaining.reduce(
      (sum, e) => sum + getRemainingEhp(e.health, true, config.combat.enemies[e.kind].baseEhp, healthConfigOf(e.kind)),
      0,
    );
    morale = evaluateWaveMorale(morale, enemyPower, config.combat).morale;
    const actionable = ableColonists(result, config).length;
    const mopUpTriggered = raid.mopUpTriggered || (remaining.length > 0 && shouldAutoMopUp(enemyPower, actionable, config.combat));
    result = {
      ...result,
      combat: { ...result.combat, enemies: remaining, raid: { ...raid, morale, mopUpTriggered } },
    };

    if (remaining.length === 0) {
      // WLD-131 raid end: outcome → raidEnded → next interval (STY-11) → raid / smoke / nav cleared; debris stays.
      const outcome = decideRaidOutcome(morale, mopUpTriggered);
      events.push(combatDraft(tick, outcome.event));
      const next = scheduleNextRaid(result.storyteller, tick, result.rng.storyteller, storytellerDeps(config));
      result = withoutCombatNav({
        ...result,
        storyteller: next.state,
        rng: withStorytellerRng(result, next.rng),
        combat: { ...result.combat, raid: null, smokeAreas: [] },
      });
    }
  }

  // 개편 R7 WLD-243 / 244: relay progress and the act-1 completion (after the raid end, before the storyteller).
  result = advanceRelay(result, config, tick, events);
  result = runStorytellerStage(result, config, tick, events);

  const smoke = result.combat.smokeAreas;
  if (smoke.some((area) => tick >= area.expiresAtTick)) {
    result = { ...result, combat: { ...result.combat, smokeAreas: smoke.filter((area) => tick < area.expiresAtTick) } };
  }
  const fields = result.combat.reinforceFields;
  if (fields.some((field) => tick >= field.expiresAtTick)) {
    result = {
      ...result,
      combat: { ...result.combat, reinforceFields: fields.filter((field) => tick < field.expiresAtTick) },
    };
  }
  return result;
}

/**
 * 개편 R6 CMB-93~95 stage-4 self-tend progress (runs before the shot phase, every tick, raid or not).
 */
export function advanceSelfTend(world: WorldState, config: SimConfig, tick: number): WorldState {
  const active = Object.entries(world.combat.selfTendById);
  if (active.length === 0) return world;
  let result = world;
  const selfTendById: Partial<Record<ColonistId, import('./types').SelfTendState>> = { ...world.combat.selfTendById };
  let changed = false;
  for (const [id, state] of active) {
    if (state === undefined) continue;
    const health = result.healthById[id];
    const able = result.colonistIds.includes(id) && (result.lifeById[id] ?? 'active') === 'active';
    if (health === undefined || !able || !(health.bleedRatePerHour > 0)) {
      delete selfTendById[id];
      changed = true;
      continue;
    }
    if (tick < state.completeAtTick) continue;
    const medicine = result.skillsById[id]?.medicine ?? 0;
    result = {
      ...result,
      healthById: { ...result.healthById, [id]: tendWounds(health, medicine, config.health) },
    };
    result = trainMedicine(result, id, 'selfTend', config);
    delete selfTendById[id];
    changed = true;
  }
  if (!changed) return result;
  return { ...result, combat: { ...result.combat, selfTendById } };
}
