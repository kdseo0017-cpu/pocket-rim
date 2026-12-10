/**
 * CMB-72 arena tick stepping · CMB-73 run summary (PR-W3-2A). SSOT: docs/spec/combat.md, BALANCE_BENCH §4-1.
 *
 * Pure and deterministic: the run state is never mutated (every step builds new objects) and the only randomness is
 * the world's injected `combat` RNG stream.
 */

import { advanceHealth, evaluateHealth, scaleHealthConfig, shouldVagrantRetreat } from '../health';
import type { HealthConfig, HealthContext, HealthStatus } from '../health/types';
import type { PathGrid } from '../pathfinding/types';
import { computeFlowField } from '../pathfinding';
import type { FlowField } from '../pathfinding/types';
import type { RngState } from '../rng/types';
import { createCombatArenaWorld } from './arena';
import { planContactBreach, wideRouteExists } from './breach';
import { computeArmorByPart, getAmmoHitDisruptTicks } from './damage';
import { decideEnemyState, resolveShotCycle, selectTarget } from './fsm';
import { decideRaidOutcome, evaluateWaveMorale, getRemainingEhp, recordCommanderKill, shouldAutoMopUp } from './morale';
import { hasShootableTarget } from './pressure';
import { activateDischargePulse, createSmokeArea, extendDisruption, shouldAutoDeploySmoke } from './support';
import { BASE_SUPPORT_KINDS } from './types';
import type {
  ArenaCombatant,
  ArenaCombatantRuntime,
  BaseSupportKind,
  CombatArenaDeps,
  CombatArenaMark,
  CombatArenaOutcome,
  CombatArenaRun,
  CombatArenaRunOptions,
  CombatArenaRunState,
  CombatArenaSetup,
  CombatArenaSummary,
  CombatArenaTimelineEntry,
  CombatArenaWorld,
  CombatConfig,
  CombatEventDraft,
  CombatGrid,
  EmpTargetTag,
  PulseTarget,
  SmokeArea,
  SupportCooldowns,
  TargetCandidate,
  TileIndex,
} from './types';

/** CMB-72 create: enemies 'approach', colonists null; breachRequired from the setup grid (CMB-40). */
export function createCombatArenaRunState(
  world: CombatArenaWorld,
  options: CombatArenaRunOptions,
  deps: CombatArenaDeps,
): CombatArenaRunState {
  return {
    world,
    runtime: world.combatants.map((c) => ({
      id: c.id,
      aiState: c.faction === 'enemy' ? 'approach' : null,
      nextShotTick: 0,
      advancePath: [],
      moveProgress: 0,
      exited: false,
    })),
    breachRequired: !wideRouteExists(world.grid, options.entranceTiles, options.goalTiles, deps.config),
    mopUpTriggered: false,
    outcome: null,
  };
}

/** Plain-bio EMP tag list of colonists (week-3 targets are all 'bio'). */
const BIO_TAGS: readonly EmpTargetTag[] = ['bio'];

/** Flow-field grid: uniform entry cost, passable tiles from the given mask. */
function toPathGrid(grid: CombatGrid, passable: ArrayLike<boolean | number>): PathGrid {
  const size = grid.width * grid.height;
  return { width: grid.width, height: grid.height, passable, moveCost: new Float64Array(size).fill(1) };
}

/** CMB-37 breach flow field: breachable tiles count as passable. */
function breachMask(grid: CombatGrid): Uint8Array {
  const size = grid.width * grid.height;
  const mask = new Uint8Array(size);
  for (let i = 0; i < size; i++) mask[i] = Boolean(grid.passable[i]) || Boolean(grid.breachable[i]) ? 1 : 0;
  return mask;
}

/** CMB-43: destroyed tiles become walkable combat debris (row of config.grid.objects.debris), nothing breachable. */
function applyDebris(grid: CombatGrid, tiles: readonly TileIndex[], config: CombatConfig): CombatGrid {
  const passable = Uint8Array.from(grid.passable, (v) => (v ? 1 : 0));
  const blocksSight = Uint8Array.from(grid.blocksSight, (v) => (v ? 1 : 0));
  const cover = Float64Array.from(grid.cover);
  const standCover = Float64Array.from(grid.standCover);
  const standAccuracyBonus = Float64Array.from(grid.standAccuracyBonus);
  const breachable = Uint8Array.from(grid.breachable, (v) => (v ? 1 : 0));
  const row = config.grid.objects.debris;
  for (const tile of tiles) {
    passable[tile] = 1;
    blocksSight[tile] = row?.blocksSight ? 1 : 0;
    cover[tile] = row?.cover != null ? config.cover[row.cover] : 0;
    standCover[tile] = 0;
    standAccuracyBonus[tile] = 0;
    breachable[tile] = 0;
  }
  return { width: grid.width, height: grid.height, passable, blocksSight, cover, standCover, standAccuracyBonus, breachable };
}

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Run-local flow-field memo (never module state — ARCH-03). Both fields depend only on the grid (replaced by a new
 * object on every contact breach, never mutated), `breachRequired` and the run's fixed goal / exit tiles.
 */
interface ArenaFlowCache {
  readonly grid: CombatGrid;
  readonly breachRequired: boolean;
  readonly approachField: FlowField;
  readonly exitField: FlowField;
}

interface ArenaStepResult {
  readonly state: CombatArenaRunState;
  readonly timeline: readonly CombatArenaTimelineEntry[];
  readonly flowCache: ArenaFlowCache | null;
}

/** CMB-72 one tick (pulse → grid → FSM → shots → smoke → bleed → morale → end). Unchanged once outcome is set. */
export function stepCombatArena(
  state: CombatArenaRunState,
  options: CombatArenaRunOptions,
  deps: CombatArenaDeps,
): { readonly state: CombatArenaRunState; readonly timeline: readonly CombatArenaTimelineEntry[] } {
  const step = stepCombatArenaInternal(state, options, deps, null);
  return { state: step.state, timeline: step.timeline };
}

/** stepCombatArena body; `flowCache` (valid for the same options) is reused while grid and breachRequired match. */
function stepCombatArenaInternal(
  state: CombatArenaRunState,
  options: CombatArenaRunOptions,
  deps: CombatArenaDeps,
  flowCache: ArenaFlowCache | null,
): ArenaStepResult {
  if (state.outcome !== null) return { state, timeline: [], flowCache };
  let nextFlowCache = flowCache;

  const config = deps.config;
  const world = state.world;
  const tick = world.tick;
  const timeline: CombatArenaTimelineEntry[] = [];
  const push = (event: CombatEventDraft | CombatArenaMark): void => {
    timeline.push({ tick, event });
  };

  let map = world.map;
  let grid = world.grid;
  let rng: RngState = world.rng;
  let cooldowns: SupportCooldowns = world.supportReadyAtTick;
  let smokeAreas: readonly SmokeArea[] = world.smokeAreas;
  let morale = world.morale;
  let breachRequired = state.breachRequired;
  const combatants: ArenaCombatant[] = [...world.combatants];
  const runtime: ArenaCombatantRuntime[] = [...state.runtime];

  // --- health helpers (per-step memo of the scaled configs) ---
  const configCache = new Map<number, HealthConfig>();
  const healthConfigOf = (c: ArenaCombatant): HealthConfig => {
    if (c.healthScale === 1) return deps.healthConfig;
    let cached = configCache.get(c.healthScale);
    if (cached === undefined) {
      cached = scaleHealthConfig(deps.healthConfig, c.healthScale);
      configCache.set(c.healthScale, cached);
    }
    return cached;
  };
  const statusOf = (c: ArenaCombatant): HealthStatus => {
    const context: HealthContext = { faction: c.faction, activity: 'combat', hoursSinceCombatEnded: null };
    return evaluateHealth(c.health, [], context, healthConfigOf(c));
  };
  const isStanding = (i: number): boolean => {
    const c = combatants[i] as ArenaCombatant;
    const status = statusOf(c);
    return status.alive && !status.incapacitated && !(runtime[i] as ArenaCombatantRuntime).exited;
  };
  const tagsOf = (c: ArenaCombatant): readonly EmpTargetTag[] => (c.kind === null ? BIO_TAGS : config.enemies[c.kind].tags);
  const isCommander = (c: ArenaCombatant): boolean => c.kind !== null && config.enemies[c.kind].commander;

  const downBefore = combatants.map((c) => {
    const status = statusOf(c);
    return !status.alive || status.incapacitated;
  });

  // --- 1. scripted pulses (CMB-51) ---
  for (const order of options.pulsePlan) {
    if (order.tick !== tick) continue;
    const targets: PulseTarget[] = combatants.map((c, i) => ({
      id: c.id,
      faction: c.faction,
      alive: statusOf(c).alive && !(runtime[i] as ArenaCombatantRuntime).exited,
      tile: c.tile,
      tags: tagsOf(c),
      disruptedUntilTick: c.disruptedUntilTick,
    }));
    const result = activateDischargePulse(
      { map, width: grid.width, kind: order.kind, centerTile: order.center, cooldowns, targets, tick },
      deps,
    );
    if (!result.ok) continue;
    map = { ...map, buildingsById: result.buildingsById };
    cooldowns = result.cooldowns;
    for (const disrupted of result.disrupted) {
      const index = combatants.findIndex((c) => c.id === disrupted.id);
      if (index >= 0) combatants[index] = { ...(combatants[index] as ArenaCombatant), disruptedUntilTick: disrupted.disruptedUntilTick };
    }
    push(result.event);
  }

  // --- 3. enemy FSM: movement · pressure · contact breach (colonists hold their tiles) ---
  const enemyOrder = combatants
    .map((c, i) => ({ id: c.id, i, enemy: c.faction === 'enemy' }))
    .filter((entry) => entry.enemy)
    .sort((a, b) => byId(a.id, b.id))
    .map((entry) => entry.i);

  const liveEnemies = enemyOrder.filter((i) => {
    const r = runtime[i] as ArenaCombatantRuntime;
    return !r.exited && statusOf(combatants[i] as ArenaCombatant).alive;
  });

  if (liveEnemies.length > 0) {
    if (nextFlowCache === null || nextFlowCache.grid !== grid || nextFlowCache.breachRequired !== breachRequired) {
      const approachMask: ArrayLike<boolean | number> = breachRequired ? breachMask(grid) : grid.passable;
      nextFlowCache = {
        grid,
        breachRequired,
        approachField: computeFlowField(toPathGrid(grid, approachMask), options.goalTiles),
        exitField: computeFlowField(toPathGrid(grid, grid.passable), options.exitTiles),
      };
    }
    const approachField: FlowField = nextFlowCache.approachField;
    const exitField: FlowField = nextFlowCache.exitField;
    const exitSet = new Set<TileIndex>(options.exitTiles);

    const hostileTiles = (): TileIndex[] => {
      const tiles: TileIndex[] = [];
      combatants.forEach((c, i) => {
        if (c.faction === 'colonist' && isStanding(i)) tiles.push(c.tile);
      });
      return tiles;
    };

    /** Walks one tile toward `next`; a blocked breachable tile triggers a contact breach (CMB-37 / CMB-42). */
    const stepToward = (i: number, next: TileIndex): 'moved' | 'breached' | 'blocked' => {
      const c = combatants[i] as ArenaCombatant;
      if (Boolean(grid.passable[next])) {
        combatants[i] = { ...c, tile: next };
        return 'moved';
      }
      const breach = planContactBreach(
        { grid, enemyId: c.id, enemyTile: c.tile, contactTile: next, breachRequired },
        config,
      );
      if (breach.tiles.length === 0) return 'blocked';
      grid = applyDebris(grid, breach.debrisTiles, config);
      if (breach.event !== null) push(breach.event);
      return 'breached';
    };

    for (const i of liveEnemies) {
      const c = combatants[i] as ArenaCombatant;
      const r = runtime[i] as ArenaCombatantRuntime;
      if (c.kind === null || r.aiState === null) continue;
      const roster = config.enemies[c.kind];
      const hcfg = healthConfigOf(c);

      const shouldRetreat =
        morale.retreatTriggered || (roster.retreat === 'vagrantIndividual' && shouldVagrantRetreat(c.health, hcfg));
      const hasTarget = hasShootableTarget(grid, c.tile, c.weapon, hostileTiles(), config);
      const decision = decideEnemyState(
        {
          state: r.aiState,
          hasShootableTarget: hasTarget,
          pressure: c.pressure,
          shouldRetreat,
          advancePath: r.advancePath,
          tile: c.tile,
          field: approachField,
        },
        config,
      );

      combatants[i] = { ...c, pressure: decision.pressure };
      let path: readonly TileIndex[] = decision.advancePath;
      let progress = r.moveProgress;
      let exited = false;

      if (decision.state === 'retreat') {
        if (exitSet.has((combatants[i] as ArenaCombatant).tile)) {
          exited = true;
        } else {
          progress += options.tilesPerTick;
          while (progress >= 1) {
            const here: TileIndex = (combatants[i] as ArenaCombatant).tile;
            const next: TileIndex | undefined = exitField.nextTile[here];
            if (next === undefined || next < 0) break;
            progress -= 1;
            combatants[i] = { ...(combatants[i] as ArenaCombatant), tile: next };
            if (exitSet.has(next)) {
              exited = true;
              break;
            }
          }
        }
      } else if (decision.state === 'approach' || decision.state === 'assault') {
        progress += options.tilesPerTick;
        while (progress >= 1) {
          const here: TileIndex = (combatants[i] as ArenaCombatant).tile;
          const next: TileIndex | undefined = decision.state === 'assault' ? path[0] : approachField.nextTile[here];
          if (next === undefined || next < 0) {
            if (decision.state === 'assault') path = [];
            break;
          }
          const outcome = stepToward(i, next);
          if (outcome === 'blocked') {
            if (decision.state === 'assault') path = [];
            break;
          }
          if (outcome === 'breached') break;
          progress -= 1;
          if (decision.state === 'assault') path = path.slice(1);
        }
        if (progress > 1) progress = 1;
      } else {
        progress = 0;
      }

      runtime[i] = {
        ...r,
        aiState: decision.state,
        advancePath: path,
        moveProgress: progress,
        exited,
      };
      if (exited) push({ kind: 'enemyExited', payload: { id: c.id } });
    }

    // --- 2 (applied at the end of the FSM pass). Grid changed → breachRequired recomputed (CMB-40). ---
    if (grid !== world.grid) {
      breachRequired = !wideRouteExists(grid, options.entranceTiles, options.goalTiles, config);
    }
  }

  // --- 4. shots (CMB-18): colonists in loadout order, then enemies by id ---
  const hitColonists = new Set<number>();
  const shooterOrder = [
    ...combatants.map((c, i) => ({ c, i })).filter((entry) => entry.c.faction === 'colonist').map((entry) => entry.i),
    ...enemyOrder,
  ];
  const candidatesOf = (): TargetCandidate[] =>
    combatants.map((c, i) => {
      const status = statusOf(c);
      return {
        id: c.id,
        faction: c.faction,
        tile: c.tile,
        alive: status.alive && !(runtime[i] as ArenaCombatantRuntime).exited,
        incapacitated: status.incapacitated,
        commander: isCommander(c),
      };
    });

  for (const i of shooterOrder) {
    const shooter = combatants[i] as ArenaCombatant;
    const shooterRuntime = runtime[i] as ArenaCombatantRuntime;
    if (shooterRuntime.exited) continue;
    const shooterStatus = statusOf(shooter);
    if (!shooterStatus.alive) continue;
    if (shooter.faction === 'colonist') {
      if (shooterStatus.incapacitated) continue;
    } else if (shooterRuntime.aiState !== 'skirmish') {
      continue;
    }

    const policy = shooter.faction === 'colonist' ? options.targetPolicy : 'nearest';
    const picked = selectTarget(
      { faction: shooter.faction, tile: shooter.tile, weapon: shooter.weapon },
      candidatesOf(),
      grid,
      config,
      policy,
    );
    if (picked === null) continue;
    const targetIndex = combatants.findIndex((c) => c.id === picked.id);
    if (targetIndex < 0) continue;
    const target = combatants[targetIndex] as ArenaCombatant;

    const result = resolveShotCycle(
      {
        tick,
        nextShotTick: shooterRuntime.nextShotTick,
        shot: {
          shooter: {
            id: shooter.id,
            faction: shooter.faction,
            tile: shooter.tile,
            weapon: shooter.weapon,
            ammo: shooter.ammo,
            shootingLevel: shooter.shootingLevel,
            painAccuracyPenalty: shooterStatus.painPenalty.accuracy,
            disrupted: tick < shooter.disruptedUntilTick,
            prdStreak: shooter.prdStreak,
          },
          grid,
          smokeAreas,
          tick,
          prdEnabled: options.prdEnabled,
        },
        target: {
          target: {
            id: target.id,
            tile: target.tile,
            tags: tagsOf(target),
            armorByPart: computeArmorByPart(target.armor, config),
            giant: target.kind !== null && config.enemies[target.kind].giant,
          },
          health: target.health,
          healthConfig: healthConfigOf(target),
          traits: [],
          context: { faction: target.faction, activity: 'combat', hoursSinceCombatEnded: null },
        },
      },
      rng,
      config,
    );

    rng = result.rng;
    for (const event of result.events) push(event);
    combatants[i] = { ...shooter, prdStreak: result.prdStreak };
    runtime[i] = { ...shooterRuntime, nextShotTick: result.nextShotTick };
    {
      const hitTarget = combatants[targetIndex] as ArenaCombatant;
      const d = result.targetHit ? getAmmoHitDisruptTicks(shooter.weapon, shooter.ammo, tagsOf(target), config) : 0;
      const until = d > 0 ? extendDisruption(hitTarget.disruptedUntilTick, tick, d) : hitTarget.disruptedUntilTick;
      combatants[targetIndex] =
        until === hitTarget.disruptedUntilTick
          ? { ...hitTarget, health: result.targetHealth }
          : { ...hitTarget, health: result.targetHealth, disruptedUntilTick: until };
    }
    if (result.targetHit && target.faction === 'colonist') hitColonists.add(targetIndex);
  }

  // --- 4b. personal smoke auto-reflex (CMB-53) ---
  for (const i of [...hitColonists].sort((a, b) => a - b)) {
    const c = combatants[i] as ArenaCombatant;
    const deploy = shouldAutoDeploySmoke({
      hitThisTick: true,
      incapacitated: statusOf(c).incapacitated,
      smokeCharges: c.smokeCharges,
      autoReflexEnabled: options.autoSmokeEnabled,
      tile: c.tile,
      width: grid.width,
      smokeAreas,
      tick,
    });
    if (!deploy) continue;
    smokeAreas = [...smokeAreas, createSmokeArea(c.tile, tick, config)];
    combatants[i] = { ...c, smokeCharges: c.smokeCharges - 1 };
  }

  // --- 5. bleeding → health evaluation → marks → morale · commanders · mop-up → end ---
  const hours = 1 / options.ticksPerGameHour;
  combatants.forEach((c, i) => {
    if ((runtime[i] as ArenaCombatantRuntime).exited) return;
    combatants[i] = { ...c, health: advanceHealth(c.health, hours, { inBed: false }, healthConfigOf(c)) };
  });

  combatants.forEach((c, i) => {
    if (downBefore[i]) return;
    const status = statusOf(c);
    if (status.alive && !status.incapacitated) return;
    push({ kind: 'combatantDown', payload: { id: c.id, faction: c.faction, dead: !status.alive } });
    if (!status.alive && c.kind !== null) {
      const kill = recordCommanderKill(morale, c.id, c.kind, config);
      morale = kill.morale;
      if (kill.event !== null) push(kill.event);
    }
  });

  let enemyPower = 0;
  let actionable = 0;
  let enemiesRemain = false;
  combatants.forEach((c, i) => {
    const status = statusOf(c);
    const exited = (runtime[i] as ArenaCombatantRuntime).exited;
    if (c.faction === 'colonist') {
      if (status.alive && !status.incapacitated) actionable += 1;
      return;
    }
    if (exited || !status.alive || c.kind === null) return;
    enemiesRemain = true;
    enemyPower += getRemainingEhp(c.health, status.alive, config.enemies[c.kind].baseEhp, healthConfigOf(c));
  });

  morale = evaluateWaveMorale(morale, enemyPower, config).morale;
  const mopUpTriggered = state.mopUpTriggered || shouldAutoMopUp(enemyPower, actionable, config);

  const nextTick = tick + 1;
  let outcome: CombatArenaOutcome | null = null;
  if (!enemiesRemain) {
    const decided = decideRaidOutcome(morale, mopUpTriggered);
    outcome = decided.outcome;
    push(decided.event);
  } else if (actionable === 0) {
    outcome = 'defeated';
  } else if (nextTick >= options.maxTicks) {
    outcome = 'timeout';
  }

  const nextWorld: CombatArenaWorld = {
    ...world,
    tick: nextTick,
    rng,
    map,
    grid,
    combatants,
    morale,
    supportReadyAtTick: cooldowns,
    smokeAreas,
  };

  return {
    state: { world: nextWorld, runtime, breachRequired, mopUpTriggered, outcome },
    timeline,
    flowCache: nextFlowCache,
  };
}

/** CMB-72 create + step until an outcome. */
export function runCombatArena(
  setup: CombatArenaSetup,
  options: CombatArenaRunOptions,
  deps: CombatArenaDeps,
): CombatArenaRun {
  let state = createCombatArenaRunState(createCombatArenaWorld(setup, deps), options, deps);
  const timeline: CombatArenaTimelineEntry[] = [];
  let flowCache: ArenaFlowCache | null = null;
  while (state.outcome === null) {
    const step = stepCombatArenaInternal(state, options, deps, flowCache);
    state = step.state;
    flowCache = step.flowCache;
    timeline.push(...step.timeline);
  }
  return { final: state, timeline, outcome: state.outcome, ticks: state.world.tick };
}

/** CMB-73 pure timeline aggregate (the BNC-21 KPI input). */
export function summarizeCombatArenaRun(run: CombatArenaRun, config: CombatConfig): CombatArenaSummary {
  const factionOf = new Map(run.final.world.combatants.map((c) => [c.id, c.faction] as const));

  let firstShotTick: number | null = null;
  let allyDamageTaken = 0;
  let alliesDowned = 0;
  let enemiesKilled = 0;
  let enemiesExited = 0;
  let energySpent = 0;
  let breaches = 0;
  const firstHitTick = new Map<string, number>();
  const killTtks: number[] = [];
  const spentByKind = new Map<BaseSupportKind, number>();
  const affectedByKind = new Map<BaseSupportKind, number>();

  for (const { tick, event } of run.timeline) {
    switch (event.kind) {
      case 'shotResolved': {
        if (firstShotTick === null) firstShotTick = tick;
        const { targetId, hit, damage } = event.payload;
        if (hit && !firstHitTick.has(targetId)) firstHitTick.set(targetId, tick);
        if (factionOf.get(targetId) === 'colonist') allyDamageTaken += damage;
        break;
      }
      case 'combatantDown': {
        if (event.payload.faction === 'colonist') {
          alliesDowned += 1;
        } else if (event.payload.dead) {
          enemiesKilled += 1;
          const hitTick = firstHitTick.get(event.payload.id);
          if (hitTick !== undefined) killTtks.push(tick - hitTick);
        }
        break;
      }
      case 'enemyExited':
        enemiesExited += 1;
        break;
      case 'baseSupportUsed': {
        const { supportKind, spent, affectedIds } = event.payload;
        energySpent += spent;
        spentByKind.set(supportKind, (spentByKind.get(supportKind) ?? 0) + spent);
        affectedByKind.set(supportKind, (affectedByKind.get(supportKind) ?? 0) + affectedIds.length);
        break;
      }
      case 'breachDetonated':
        breaches += 1;
        break;
      default:
        break;
    }
  }

  let ttkSum = 0;
  for (const ttk of killTtks) ttkSum += ttk;

  const pulseEfficiency = {} as Record<BaseSupportKind, number | null>;
  for (const kind of BASE_SUPPORT_KINDS) {
    const spent = spentByKind.get(kind);
    pulseEfficiency[kind] =
      spent === undefined || spent <= 0
        ? null
        : ((affectedByKind.get(kind) ?? 0) * config.support.disruption.durationTicks) / spent;
  }

  return {
    outcome: run.outcome,
    ticks: run.ticks,
    engagementTicks: firstShotTick === null ? 0 : run.ticks - firstShotTick,
    meanTtkTicks: killTtks.length > 0 ? ttkSum / killTtks.length : null,
    allyDamageTaken,
    alliesDowned,
    enemiesKilled,
    enemiesExited,
    energySpent,
    pulseEfficiency,
    breaches,
  };
}
