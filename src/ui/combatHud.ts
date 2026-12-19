/**
 * PR-W3-3A minimal combat HUD models (UX-04 raid banner · UX-08 hero one-touch · UX-12 `[기지 지원]` · UX-14 states,
 * P1b-01~03 subset). Pure read-only functions over the world (ARCH-04): no mutation, no clock, no randomness; the
 * commands they build are dispatched by the app through runtime.dispatch. Every number comes from the SimConfig.
 */

import { resolveAim } from '../sim/assist';
import { getRaidIntel } from '../sim/storyteller';
import { AMMO_KIND_IDS, BASE_SUPPORT_KINDS } from '../sim/combat/types';
import type { AmmoKindId, BaseSupportKind, SpellKind, SupportKind } from '../sim/combat/types';
import { RESOURCE_IDS } from '../sim/map/types';
import type { ResourceId, TilePos } from '../sim/map/types';
import { computePowerGrid, getConnectedFortSegment, getPowerRole, getSupportAvailableEnergy, readPowerSlots } from '../sim/power';
import {
  estimateMusterTicks,
  getCombatPowerSwitchUi,
  getFortDerived,
  getRaidMainAttackTiles,
  isAlarmRadarOperating,
  hasCompletedCombatLocker,
  isRaidWarningIssued,
  readAmmoStock,
} from '../sim/world';
import type { ColonistId, SimCommand, SimConfig, SimEvent, Vec2, WorldState } from '../sim/world/types';
import type { FormationSlotMark } from '../render/types';
import type {
  AmmoOptionModel,
  CombatControlsModel,
  CombatPhase,
  CombatTipDetail,
  CombatTipsModel,
  MusterChoice,
  MusterSheetModel,
  DraftToggleModel,
  RaidBannerModel,
  RaidResultModel,
  RaidTally,
  RaidTallyStep,
  SupportBlockReason,
  SupportPopupModel,
  SupportPulseOption,
} from './types/combat';

type CombatHudConfig = Pick<SimConfig, 'world' | 'combat' | 'power' | 'build'>;

function tileCentre(width: number, tile: number): Vec2 {
  return { x: (tile % width) + 0.5, y: Math.floor(tile / width) + 0.5 };
}

/** Tick the warning of `raidId` was first issued: its earliest raidWarning in eventLog, else the detector tick. */
export function raidWarnedAtTick(world: WorldState, raidId: number, detectorWarningTick: number): number {
  let first = detectorWarningTick;
  for (const e of world.eventLog) if (e.kind === 'raidWarning' && e.payload.raidId === raidId && e.tick < first) first = e.tick;
  return first;
}

/**
 * STY-21 warning of `raidId` issued: its raidWarning event is in eventLog, or the detector tick (always issued) passed.
 * PR-GAIT 보강 1 (ARCH-01): the HUD keeps no judgement of its own — this is the sim helper `isRaidWarningIssued`
 * (src/sim/world/gait.ts), the same one `getGaitMode` uses, so the warning banner and the gait can never disagree
 * (원칙 ① 보이는 것 = 실제). Behaviour unchanged.
 */
export const raidWarningIssued: (world: WorldState, raidId: number) => boolean = isRaidWarningIssued;

/** UX-14 combat state (see CombatPhase). */
export function combatPhase(world: WorldState): CombatPhase {
  if (world.combat.raid !== null || world.combat.enemies.length > 0) return 'combat';
  const planned = world.storyteller.plannedRaid;
  if (planned !== null && isRaidWarningIssued(world, planned.raidId)) return 'warning';
  return 'peace';
}

/** Mean tile centre of the raiders on the map, null when there are none. */
export function enemyCentroid(world: WorldState): Vec2 | null {
  const enemies = world.combat.enemies;
  if (enemies.length === 0) return null;
  let x = 0;
  let y = 0;
  for (const enemy of enemies) {
    const c = tileCentre(world.map.width, enemy.tile);
    x += c.x;
    y += c.y;
  }
  return { x: x / enemies.length, y: y / enemies.length };
}

/** Where combat camera jumps / the aim preview go: raider centroid, else the hatch (overhaul R0: no canyon mouth). */
export function combatFocus(world: WorldState): Vec2 {
  return enemyCentroid(world) ?? tileCentre(world.map.width, world.map.hatchIndex);
}

/** The defence line: centroid of the formation preset slots, else the hatch (UX-12 camera). */
export function defenseFocus(world: WorldState): Vec2 {
  const slots = world.battleFormation.preset;
  if (slots.length === 0) return tileCentre(world.map.width, world.map.hatchIndex);
  let x = 0;
  let y = 0;
  for (const slot of slots) {
    x += slot.tile.x + 0.5;
    y += slot.tile.y + 0.5;
  }
  return { x: x / slots.length, y: y / slots.length };
}

/**
 * 개편 R7 STY-74 / Q10-2 (R7 독립 검수 B2) what the player may know of the planned raid now: `scan` (an operating
 * radar) shows the countdown, the wave size and the main attack tile; a sign shows none of them until the detector
 * alert (`imminent`), then only the seconds left. Every warning surface (banner, muster sheet, combat top band) reads
 * this one view.
 */
export function raidWarningView(
  world: WorldState,
  planned: NonNullable<WorldState['storyteller']['plannedRaid']>,
  config: SimConfig,
): { readonly scan: boolean; readonly imminent: boolean } {
  const intel = getRaidIntel(planned, world.tick, isAlarmRadarOperating(world, config));
  return { scan: intel?.level === 'scan', imminent: world.tick >= planned.detectorWarningTick };
}

/** UX-04 banner: warning countdown + planned wave size, or raiders left + commander state. null in peace. */
export function raidBannerModel(world: WorldState, config: SimConfig): RaidBannerModel | null {
  const phase = combatPhase(world);
  if (phase === 'peace') return null;
  const mouth = tileCentre(world.map.width, world.map.hatchIndex);
  if (phase === 'warning') {
    const planned = world.storyteller.plannedRaid;
    if (planned === null) return null;
    const ticksLeft = Math.max(0, planned.arrivalTick - world.tick);
    // 개편 R7 STY-74: what the radar lets the player see (a sign without one; the detector reveals the last seconds).
    const { scan, imminent } = raidWarningView(world, planned, config);
    // The ring is a countdown too: scan = from the first issued warning; a sign = fixed (null) until the detector,
    // then over the detector window only (R7 독립 검수 B2 — a 24h ring would give the exact time away).
    const lead = scan
      ? planned.arrivalTick - raidWarnedAtTick(world, planned.raidId, planned.detectorWarningTick)
      : planned.arrivalTick - planned.detectorWarningTick;
    const ring = lead > 0 ? Math.min(1, ticksLeft / lead) : 0;
    const main = scan ? getRaidMainAttackTiles(world, config)[0] : undefined;
    return {
      phase,
      raidId: planned.raidId,
      secondsLeft: scan || imminent ? Math.ceil(ticksLeft / config.world.ticksPerRealSecond1x) : null,
      warningLeft: scan || imminent ? ring : null,
      enemies: scan ? planned.enemyKinds.length : null,
      commanderAlive: null,
      at: main === undefined ? mouth : tileCentre(world.map.width, main),
      intel: scan ? 'scan' : 'sign',
      directions: planned.directions,
    };
  }
  const enemies = world.combat.enemies;
  const raid = world.combat.raid;
  const commanderOnMap = enemies.some((e) => config.combat.enemies[e.kind].commander);
  const commanderKilled = raid !== null && raid.morale.commanderKillIds.length > 0;
  return {
    phase,
    raidId: raid?.raidId ?? enemies[0]?.raidId ?? 0,
    secondsLeft: null,
    warningLeft: null,
    enemies: enemies.length,
    commanderAlive: commanderOnMap ? true : commanderKilled ? false : null,
    at: enemyCentroid(world) ?? mouth,
    intel: null,
    directions: [],
  };
}

/** UX-08 / UX-12 bottom-right group (see CombatControlsModel). */
export function combatControlsModel(world: WorldState, config: CombatHudConfig): CombatControlsModel {
  const phase = combatPhase(world);
  const formation = world.battleFormation;
  const shown = phase !== 'peace' || formation.preset.length > 0 || formation.drafted.length > 0 || formation.active;
  const hero = !shown ? null : formation.active ? 'dismiss' : 'muster';
  const support = phase !== 'peace';
  return {
    hero,
    heroUrgent: hero === 'muster' && phase !== 'peace',
    support,
    supportReady: support && supportPopupModel(world, config).pulses.some((p) => p.available),
  };
}

/**
 * UX-08 hero tap: muster with evacuation (ORD-70 / ORD-49; combatPowerSwitch false — the world forces it on for a T2+
 * locker, WLD-202), or dismiss (ORD-34).
 */
export function heroCommand(action: 'muster' | 'dismiss'): SimCommand {
  return action === 'muster'
    ? { type: 'musterBattleFormation', evacuateNonCombatants: true, combatPowerSwitch: false }
    : { type: 'dismissBattleFormation' };
}

/** PWR-35 battery bar over the working batteries (role battery, enabled, not broken). */
function batteryTotals(world: WorldState, config: Pick<SimConfig, 'power' | 'build'>): {
  stored: number;
  capacity: number;
  reserve: number;
} {
  let stored = 0;
  let capacity = 0;
  let reserve = 0;
  for (const building of Object.values(world.map.buildingsById)) {
    if (!building.enabled) continue;
    if (getPowerRole(building.kind, config.power, config.build) !== 'battery') continue;
    const spec = config.power.batteries[building.kind];
    if (spec === undefined) continue;
    const slots = readPowerSlots(building, config.power);
    if (slots.broken) continue;
    stored += slots.stored;
    capacity += spec.capacity;
    reserve += spec.capacity * spec.supportReserveRatio;
  }
  return { stored, capacity, reserve };
}

/** `[기지 지원]` popup model: battery bar, both pulses with their block reason, the shared ammo toggle. */
export function supportPopupModel(world: WorldState, config: CombatHudConfig): SupportPopupModel {
  const totals = batteryTotals(world, config);
  const available = getSupportAvailableEnergy(world.map, config.power, config.build);
  const pulses: SupportPulseOption[] = BASE_SUPPORT_KINDS.map((kind) => {
    const spec = config.combat.support.pulses[kind];
    const readyAt = world.combat.supportReadyAtTick[kind];
    const ticksLeft = Math.max(0, readyAt - world.tick);
    const reason: SupportBlockReason | null =
      ticksLeft > 0 ? 'coolingDown' : spec.cost > available ? 'insufficientEnergy' : null;
    return {
      kind,
      cost: spec.cost,
      radius: spec.radius,
      available: reason === null,
      reason,
      cooldownSeconds: Math.ceil(ticksLeft / config.world.ticksPerRealSecond1x),
    };
  });
  return {
    stored: totals.stored,
    capacity: totals.capacity,
    reserve: totals.reserve,
    available,
    pulses,
    ammo: world.combat.ammoKind,
    ammoOptions: ammoOptionsModel(world, config),
  };
}

/** PR-W3-3B shared ammo choices (AMMO_KIND_IDS order) with the CMB-27 stock of the stocked kinds. */
export function ammoOptionsModel(world: WorldState, config: Pick<SimConfig, 'combat'>): AmmoOptionModel[] {
  return AMMO_KIND_IDS.map((kind) => {
    const stock = config.combat.ammo[kind].stocked ? readAmmoStock(world.combat, kind) : null;
    return { kind, stock, enabled: stock === null || stock >= 1 };
  });
}

/** Whole real seconds at 1× (ceil) of a tick estimate; null stays null. */
function realSeconds(ticks: number | null, config: Pick<SimConfig, 'world'>): number | null {
  return ticks === null ? null : Math.ceil(ticks / config.world.ticksPerRealSecond1x);
}

/**
 * UX-08 / PR-W3-3B [전투 준비 시트]: wave summary (warning: planned size / commander in the kinds / seconds left;
 * combat: raiders on the map / commander alive), the standard (gear swap) and emergency estimates, the ammo choices.
 */
export function musterSheetModel(world: WorldState, config: SimConfig): MusterSheetModel {
  const banner = raidBannerModel(world, config);
  let wave: MusterSheetModel['wave'] = null;
  if (banner !== null) {
    const planned = world.storyteller.plannedRaid;
    // 개편 R7 STY-74: a sign-only warning hides the wave make-up (size / commander) and the countdown.
    const commander =
      banner.phase === 'warning'
        ? banner.intel === 'scan' && (planned?.enemyKinds ?? []).some((kind) => config.combat.enemies[kind].commander)
        : banner.commanderAlive === true;
    wave = { phase: banner.phase, enemies: banner.enemies, commander, secondsLeft: banner.secondsLeft };
  }
  const canMuster = hasCompletedCombatLocker(world, config);
  const powerSwitch = getCombatPowerSwitchUi(world, config);
  return {
    wave,
    canMuster,
    powerSwitch,
    seconds: {
      powerOff: canMuster
        ? realSeconds(estimateMusterTicks(world, config, powerSwitch === 'locked'), config)
        : null,
      powerOn: canMuster ? realSeconds(estimateMusterTicks(world, config, true), config) : null,
    },
    ammo: world.combat.ammoKind,
    ammoOptions: ammoOptionsModel(world, config),
  };
}

/** 개편 R5 WLD-213 the single [전투 소집] with the sheet's two checkboxes (ORD-72 / ORD-49). */
export function musterCommand(choice: MusterChoice): SimCommand {
  return {
    type: 'musterBattleFormation',
    evacuateNonCombatants: choice.evacuateNonCombatants,
    combatPowerSwitch: choice.combatPowerSwitch,
  };
}

/** PR-W3-3B layer-2 numbers of the [전투준비] hero tooltip. */
export function musterTipDetail(world: WorldState, config: SimConfig): CombatTipDetail {
  const sheet = musterSheetModel(world, config);
  return {
    kind: 'muster',
    swapSeconds: config.combatWorld.gearSwapTicks / config.world.ticksPerRealSecond1x,
    seconds: sheet.seconds.powerOff,
  };
}

/** PR-W3-3B layer-2 numbers of a pulse (CMB-51 cost / radius / cooldown, CMB-52 disruption). */
export function pulseTipDetail(kind: BaseSupportKind, config: Pick<SimConfig, 'world' | 'combat'>): CombatTipDetail {
  const spec = config.combat.support.pulses[kind];
  const disruption = config.combat.support.disruption;
  const tps = config.world.ticksPerRealSecond1x;
  return {
    kind: 'pulse',
    cost: spec.cost,
    radius: spec.radius,
    cooldownSeconds: spec.cooldownTicks / tps,
    disruptSeconds: disruption.durationTicks / tps,
    accuracyPenaltyPct: Math.round(disruption.accuracyPenalty * 100),
  };
}

/** PR-W3-3B layer-2 numbers of both pulses and every ammo kind. */
export function combatTipsModel(world: WorldState, config: Pick<SimConfig, 'world' | 'combat'>): CombatTipsModel {
  return {
    pulses: Object.fromEntries(BASE_SUPPORT_KINDS.map((kind) => [kind, pulseTipDetail(kind, config)])) as Record<
      BaseSupportKind,
      CombatTipDetail
    >,
    ammo: Object.fromEntries(AMMO_KIND_IDS.map((kind) => [kind, ammoTipDetail(kind, world, config)])) as Record<
      AmmoKindId,
      CombatTipDetail
    >,
  };
}

/** PR-W3-3B layer-2 numbers of an ammo kind (CMB-20 multipliers, CMB-27 on-hit disruption and stock). */
export function ammoTipDetail(
  kind: AmmoKindId,
  world: WorldState,
  config: Pick<SimConfig, 'world' | 'combat'>,
): CombatTipDetail {
  const spec = config.combat.ammo[kind];
  return {
    kind: 'ammo',
    damageMultiplier: spec.damageMultiplier,
    penetrationPct: Math.round(spec.penetrationBonus * 100),
    disruptSeconds: spec.disruptTicks / config.world.ticksPerRealSecond1x,
    accuracyPenaltyPct: Math.round(config.combat.support.disruption.accuracyPenalty * 100),
    stock: spec.stocked ? readAmmoStock(world.combat, kind) : null,
  };
}

/** The next ammo kind of the toggle (AMMO_KIND_IDS order, wrapping). */
export function nextAmmoKind(current: AmmoKindId): AmmoKindId {
  const i = AMMO_KIND_IDS.indexOf(current);
  return AMMO_KIND_IDS[(i + 1) % AMMO_KIND_IDS.length] ?? current;
}

/** WLD-135 one-tap pulse at a map tile. */
export function supportCommand(kind: BaseSupportKind, tile: TilePos): SimCommand {
  return { type: 'activateBaseSupport', kind, center: { x: tile.x, y: tile.y } };
}

/** Legacy weak/strong pulse kinds (arena / domestic support popup). */
export function isLegacyPulseKind(kind: SupportKind): kind is BaseSupportKind {
  return kind === 'weakPulse' || kind === 'strongPulse';
}

/** Aim preview radius / availability of a legacy pulse or an act-1 spell (R6 spell cards). */
export function aimPreviewModel(
  world: WorldState,
  kind: SupportKind,
  config: CombatHudConfig,
): { readonly radius: number; readonly available: boolean } | null {
  if (isLegacyPulseKind(kind)) {
    const option = supportPopupModel(world, config).pulses.find((p) => p.kind === kind);
    return option === undefined ? null : { radius: option.radius, available: option.available };
  }
  const spec = config.combat.spells[kind];
  const readyAt = world.combat.spellReadyAtTick[kind];
  // Q8-1 (review B-7-1): no powered rampart / gate → the spell is unavailable.
  const available =
    world.tick >= readyAt &&
    getFortDerived(world, config).poweredTiles.length > 0 &&
    spec.cost <= getSupportAvailableEnergy(world.map, config.power, config.build);
  const radius =
    kind === 'empPulse'
      ? config.combat.spells.empPulse.radius
      : kind === 'rampartPulse'
        ? config.combat.spells.rampartPulse.effectRadius
        : 1;
  return { radius, available };
}

/**
 * 개편 R6 AST-03: resolve the spell aim on the UI side and record it in the Command. The simulation never recomputes
 * the aim. `snapRadiusTiles` = assistConfig.magnet.snapRadiusPx / current zoom.
 */
export function spellCommand(
  world: WorldState,
  config: Pick<SimConfig, 'world' | 'combat' | 'power' | 'build' | 'assist'>,
  kind: SpellKind,
  tile: TilePos,
  snapRadiusTiles: number,
): SimCommand {
  const point = { x: tile.x + 0.5, y: tile.y + 0.5 };
  const width = world.map.width;
  const height = world.map.height;
  // 개편 R6 B-6 (ARCH-09): the derived caches (world.powerGrid + WLD-230 fortCache), recomputed only while stale.
  const grid = world.map.dirtyFlags.power ? computePowerGrid(world.map, config.build, config.power) : world.powerGrid;
  const fort = getFortDerived(world, config);
  if (kind === 'empPulse') {
    const spec = config.combat.spells.empPulse;
    const candidates = world.combat.enemies
      .filter((e) => e.health.hp > 0)
      .map((e) => ({
        id: e.id,
        faction: 'enemy' as const,
        tile: e.tile,
        threatRank: config.combat.enemies[e.kind].threatRank,
        alive: true,
        incapacitated: false,
      }));
    const aim = resolveAim(
      {
        shape: 'circleAttack',
        point,
        width,
        height,
        radiusTiles: spec.radius,
        rangeTiles: spec.rangeTiles,
        candidates,
        origins: fort.poweredTiles,
      },
      config.assist,
    );
    return { type: 'activateSpell', kind, aim };
  }
  const spec = kind === 'rampartPulse' ? config.combat.spells.rampartPulse : config.combat.spells.emergencyReinforce;
  // Review B-3: rampartPulse snaps to powered RAMPART tiles only (a gate has no rampartPulse segment);
  // emergencyReinforce covers ramparts + gates.
  const origins = kind === 'rampartPulse' ? fort.poweredRampartTiles : fort.poweredTiles;
  const segmentsByTile: Record<number, readonly number[]> = {};
  for (const tileIndex of origins) {
    segmentsByTile[tileIndex] = getConnectedFortSegment(
      world.map,
      grid,
      config.build,
      tileIndex,
      spec.segmentLength,
      kind === 'emergencyReinforce',
    );
  }
  const aim = resolveAim(
    {
      shape: 'rampartSegment',
      point,
      width,
      height,
      radiusTiles: 1,
      candidates: [],
      snapRadiusTiles,
      origins,
      segmentsByTile,
    },
    config.assist,
  );
  return { type: 'activateSpell', kind, aim };
}

/** Formation slots to mark on the map: the preset while mustered or in warning / combat; occupied = a colonist on it. */
export function formationSlotMarks(world: WorldState): FormationSlotMark[] {
  const formation = world.battleFormation;
  if (!formation.active && combatPhase(world) === 'peace') return [];
  const occupied = new Set<string>();
  for (const id of world.colonistIds) {
    const pos = world.positionById[id];
    if (pos !== undefined) occupied.add(`${Math.floor(pos.x)},${Math.floor(pos.y)}`);
  }
  return formation.preset.map((slot) => ({
    x: slot.tile.x,
    y: slot.tile.y,
    occupied: occupied.has(`${slot.tile.x},${slot.tile.y}`),
  }));
}

/** ORD-38 colonist sheet toggle. */
export function draftToggleModel(world: WorldState, colonistId: ColonistId): DraftToggleModel {
  return {
    drafted: world.battleFormation.drafted.includes(colonistId),
    enabled: world.colonistIds.includes(colonistId) && (world.lifeById[colonistId] ?? 'active') === 'active',
  };
}

export function draftCommand(world: WorldState, colonistId: ColonistId): SimCommand {
  return { type: 'setColonistDrafted', colonistId, drafted: !world.battleFormation.drafted.includes(colonistId) };
}

/** Every colonist incapacitated or dead (no one left to fight). */
export function alliesWiped(world: WorldState): boolean {
  return world.colonistIds.length > 0 && world.colonistIds.every((id) => (world.lifeById[id] ?? 'active') !== 'active');
}

function resultOf(tally: RaidTally, kind: RaidResultModel['kind']): RaidResultModel {
  const loot: { resource: ResourceId; amount: number }[] = [];
  for (const resource of RESOURCE_IDS) {
    const amount = tally.loot[resource] ?? 0;
    if (amount > 0) loot.push({ resource, amount });
  }
  return {
    raidId: tally.raidId,
    kind,
    killed: tally.killed,
    injured: tally.injuredIds.length,
    energySpent: tally.energySpent,
    loot,
  };
}

/**
 * Raid tally reducer (session UI state): raidStarted opens a tally; enemyKilled (+ its WLD-131 loot, PR-W3-3B) /
 * colonist hits / pulse spending add to it; raidEnded closes it with its outcome; an ally wipe while a tally is open
 * closes it as 'wiped'. Pure.
 */
export function reduceRaidTally(
  tally: RaidTally | null,
  events: readonly SimEvent[],
  world: WorldState,
  config: Pick<SimConfig, 'combatWorld'>,
): RaidTallyStep {
  let current = tally;
  let result: RaidTallyStep['result'] = null;
  const colonists = new Set(world.colonistIds);
  for (const event of events) {
    switch (event.kind) {
      case 'raidStarted':
        current = { raidId: event.payload.raidId, killed: 0, injuredIds: [], energySpent: 0, loot: {} };
        break;
      case 'enemyKilled':
        if (current !== null && event.payload.raidId === current.raidId) {
          const loot: Partial<Record<ResourceId, number>> = { ...current.loot };
          for (const [resource, amount] of Object.entries(config.combatWorld.loot[event.payload.kind])) {
            if (amount !== undefined && amount > 0) loot[resource as ResourceId] = (loot[resource as ResourceId] ?? 0) + amount;
          }
          current = { ...current, killed: current.killed + 1, loot };
        }
        break;
      case 'shotResolved': {
        const target = event.payload.targetId;
        if (current !== null && event.payload.hit && colonists.has(target) && !current.injuredIds.includes(target)) {
          current = { ...current, injuredIds: [...current.injuredIds, target] };
        }
        break;
      }
      case 'baseSupportUsed':
        if (current !== null) current = { ...current, energySpent: current.energySpent + event.payload.spent };
        break;
      case 'raidEnded':
        if (current !== null && event.payload.raidId === current.raidId) {
          result = resultOf(current, event.payload.outcome);
          current = null;
        }
        break;
      default:
        break;
    }
  }
  if (current !== null && alliesWiped(world)) {
    result = resultOf(current, 'wiped');
    current = null;
  }
  return { tally: current, result };
}

/** UX-06: a raid warning / start drops the speed back to the first gear (1×); the pause is left as it is. */
export function raidSpeedCommands(events: readonly SimEvent[], world: WorldState, speedOptions: readonly number[]): SimCommand[] {
  const first = speedOptions[0];
  if (first === undefined || world.speed === first) return [];
  return events.some((e) => e.kind === 'raidWarning' || e.kind === 'raidStarted') ? [{ type: 'setSpeed', speed: first }] : [];
}
