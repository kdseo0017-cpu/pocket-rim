/**
 * CMB-72 arena tick stepping · CMB-73 run summary (PR-W3-2A). SSOT: docs/spec/combat.md, BALANCE_BENCH §4-1.
 *
 * Pure and deterministic: the run state is never mutated (every step builds new objects) and the only randomness is
 * the world's injected `combat` RNG stream.
 *
 * PR-R: the contact breach (CMB-40~42) is gone; enemies path over the CMB-46 enemy path grid and break a breakable next
 * tile one attack cycle at a time (CMB-47, per-tile run state `structureHp`; no rng is consumed).
 */

import { advanceHealth, evaluateHealth, scaleHealthConfig, shouldVagrantRetreat } from '../health';
import type { HealthConfig, HealthContext, HealthStatus } from '../health/types';
import { computeFlowField } from '../pathfinding';
import type { FlowField } from '../pathfinding/types';
import type { RngState } from '../rng/types';
import { createCombatArenaWorld } from './arena';
import { buildEnemyPathGrid, createStructureAttackEvents, planStructureAttack } from './breach';
import { computeArmorProfile, getAmmoHitDisruptTicks } from './damage';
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

/** CMB-72 create: enemies 'approach', colonists null, no damaged structure (PR-R). */
export function createCombatArenaRunState(
  world: CombatArenaWorld,
  _options: CombatArenaRunOptions,
  _deps: CombatArenaDeps,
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
    structureHp: {},
    mopUpTriggered: false,
    outcome: null,
  };
}

/** Plain-bio EMP tag list of colonists (week-3 targets are all 'bio'). */
const BIO_TAGS: readonly EmpTargetTag[] = ['bio'];

/** CMB-72 2: every open tile costs 1 on the enemy path grid (the arena has no world nav cost). */
function enemyPathGridOf(grid: CombatGrid, config: CombatConfig): ReturnType<typeof buildEnemyPathGrid> {
  return buildEnemyPathGrid(grid, new Float64Array(grid.width * grid.height).fill(1), config);
}

/** CMB-43: a copy of the grid whose `tile` is the debris row (walkable, enemyBreakMaxHp 0). */
function withDebrisAt(grid: CombatGrid, tile: TileIndex, config: CombatConfig): CombatGrid {
  const row = config.grid.objects.debris;
  const passable = Float64Array.from(grid.passable as ArrayLike<number>);
  const blocksSight = Float64Array.from(grid.blocksSight as ArrayLike<number>);
  const cover = Float64Array.from(grid.cover);
  const standCover = Float64Array.from(grid.standCover);
  const standAccuracyBonus = Float64Array.from(grid.standAccuracyBonus);
  const enemyBreakMaxHp = Float64Array.from(grid.enemyBreakMaxHp);
  passable[tile] = 1;
  blocksSight[tile] = row?.blocksSight ? 1 : 0;
  cover[tile] = row !== undefined && row.cover !== null ? config.cover[row.cover] : 0;
  standCover[tile] = row?.standPlatform ? config.cover.platform : 0;
  standAccuracyBonus[tile] = row?.standPlatform ? config.cover.platformAccuracyBonus : 0;
  enemyBreakMaxHp[tile] = 0;
  return { width: grid.width, height: grid.height, passable, blocksSight, cover, standCover, standAccuracyBonus, enemyBreakMaxHp };
}

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Run-local flow-field memo (never module state — ARCH-03). Both fields depend only on the grid (replaced by a new
 * object when it changes, never mutated) and the run's fixed goal / exit tiles.
 */
interface ArenaFlowCache {
  readonly grid: CombatGrid;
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

/** stepCombatArena body; `flowCache` (valid for the same options) is reused while the grid matches. */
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
  let rng: RngState = world.rng;
  let cooldowns: SupportCooldowns = world.supportReadyAtTick;
  let smokeAreas: readonly SmokeArea[] = world.smokeAreas;
  let morale = world.morale;
  let grid: CombatGrid = world.grid;
  let structureHp: Readonly<Record<string, number>> = state.structureHp;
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
    const context: HealthContext = { faction: c.faction, activity: 'combat', hoursSinceCombatEnded: null, downed: false };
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

  // --- 3. enemy FSM: movement · pressure (colonists hold their tiles) ---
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
    if (nextFlowCache === null || nextFlowCache.grid !== grid) {
      nextFlowCache = {
        grid,
        approachField: computeFlowField(enemyPathGridOf(grid, config), options.goalTiles),
        exitField: computeFlowField(enemyPathGridOf(grid, config), options.exitTiles),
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

    /** Walks one tile toward `next` (the caller has already handled a breakable tile). */
    const stepToward = (i: number, next: TileIndex): 'moved' | 'blocked' => {
      const c = combatants[i] as ArenaCombatant;
      if (Boolean(grid.passable[next])) {
        combatants[i] = { ...c, tile: next };
        return 'moved';
      }
      return 'blocked';
    };

    /** CMB-47: one attack beat of enemy `i` on the breakable `tile`; returns the enemy's new nextShotTick. */
    const attackTile = (i: number, tile: TileIndex, nextShotTick: number): number => {
      const c = combatants[i] as ArenaCombatant;
      const plan = planStructureAttack(c.weapon, tick, nextShotTick, config);
      if (!plan.fired) return plan.nextShotTick;
      const key = String(tile);
      const hp = structureHp[key] ?? (grid.enemyBreakMaxHp[tile] as number);
      const applied = Math.min(plan.damage, hp);
      const hpLeft = hp - applied;
      const destroyed = hpLeft <= 0;
      const { [key]: _removed, ...rest } = structureHp;
      structureHp = destroyed ? rest : { ...structureHp, [key]: hpLeft };
      if (destroyed) grid = withDebrisAt(grid, tile, config);
      for (const event of createStructureAttackEvents({
        enemyId: c.id,
        tile,
        applied,
        hpLeft: destroyed ? 0 : hpLeft,
        destroyed: destroyed ? { kind: 'wall', tiles: [tile] } : null,
      })) {
        push(event);
      }
      return plan.nextShotTick;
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
      let nextShotTick = r.nextShotTick;
      /** CMB-47: a breakable next tile is not entered; the enemy attacks it (move progress 0). */
      const attackIfBreakable = (next: TileIndex): boolean => {
        if (!((grid.enemyBreakMaxHp[next] as number) > 0)) return false;
        progress = 0;
        nextShotTick = attackTile(i, next, nextShotTick);
        return true;
      };

      if (decision.state === 'retreat') {
        if (exitSet.has((combatants[i] as ArenaCombatant).tile)) {
          exited = true;
        } else {
          const first: TileIndex | undefined = exitField.nextTile[(combatants[i] as ArenaCombatant).tile];
          if (first !== undefined && first >= 0 && attackIfBreakable(first)) progress = 0;
          else progress += options.tilesPerTick;
          while (progress >= 1) {
            const here: TileIndex = (combatants[i] as ArenaCombatant).tile;
            const next: TileIndex | undefined = exitField.nextTile[here];
            if (next === undefined || next < 0) break;
            if (attackIfBreakable(next)) break;
            progress -= 1;
            combatants[i] = { ...(combatants[i] as ArenaCombatant), tile: next };
            if (exitSet.has(next)) {
              exited = true;
              break;
            }
          }
        }
      } else if (decision.state === 'approach' || decision.state === 'assault') {
        const nextOf = (here: TileIndex): TileIndex | undefined =>
          decision.state === 'assault' ? path[0] : approachField.nextTile[here];
        const first = nextOf((combatants[i] as ArenaCombatant).tile);
        if (first !== undefined && first >= 0 && attackIfBreakable(first)) progress = 0;
        else progress += options.tilesPerTick;
        while (progress >= 1) {
          const here: TileIndex = (combatants[i] as ArenaCombatant).tile;
          const next: TileIndex | undefined = nextOf(here);
          if (next === undefined || next < 0) {
            if (decision.state === 'assault') path = [];
            break;
          }
          if (attackIfBreakable(next)) break;
          const outcome = stepToward(i, next);
          if (outcome === 'blocked') {
            if (decision.state === 'assault') path = [];
            break;
          }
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
        nextShotTick,
        exited,
      };
      if (exited) push({ kind: 'enemyExited', payload: { id: c.id } });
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
            injuryAccuracyPenalty: shooterStatus.injuryEffect.accuracy,
            fireRatePenalty: shooterStatus.injuryEffect.fireRate,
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
            armor: computeArmorProfile(target.armor, config),
            giant: target.kind !== null && config.enemies[target.kind].giant,
          },
          health: target.health,
          healthConfig: healthConfigOf(target),
          traits: [],
          context: { faction: target.faction, activity: 'combat', hoursSinceCombatEnded: null, downed: false },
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
    combatants[i] = { ...c, health: advanceHealth(c.health, hours, { faction: c.faction, rest: 'none' }, healthConfigOf(c)) };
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
    state: { world: nextWorld, runtime, structureHp, mopUpTriggered, outcome },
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
  let structuresDestroyed = 0;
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
      case 'structureDestroyed':
        structuresDestroyed += 1;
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
    structuresDestroyed,
  };
}
