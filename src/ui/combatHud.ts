/**
 * PR-W3-3A minimal combat HUD models (UX-04 raid banner · UX-08 hero one-touch · UX-12 `[기지 지원]` · UX-14 states,
 * P1b-01~03 subset). Pure read-only functions over the world (ARCH-04): no mutation, no clock, no randomness; the
 * commands they build are dispatched by the app through runtime.dispatch. Every number comes from the SimConfig.
 */

import { AMMO_KIND_IDS, BASE_SUPPORT_KINDS } from '../sim/combat/types';
import type { AmmoKindId, BaseSupportKind } from '../sim/combat/types';
import type { TilePos } from '../sim/map/types';
import { getPowerRole, getSupportAvailableEnergy, readPowerSlots } from '../sim/power';
import type { ColonistId, SimCommand, SimConfig, SimEvent, Vec2, WorldState } from '../sim/world/types';
import type { FormationSlotMark } from '../render/types';
import type {
  CombatControlsModel,
  CombatPhase,
  DraftToggleModel,
  RaidBannerModel,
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

/** STY-21 warning of `raidId` issued: its raidWarning event is in eventLog, or the detector tick (always issued) passed. */
export function raidWarningIssued(world: WorldState, raidId: number): boolean {
  const planned = world.storyteller.plannedRaid;
  if (planned !== null && planned.raidId === raidId && world.tick >= planned.detectorWarningTick) return true;
  return world.eventLog.some((e) => e.kind === 'raidWarning' && e.payload.raidId === raidId);
}

/** UX-14 combat state (see CombatPhase). */
export function combatPhase(world: WorldState): CombatPhase {
  if (world.combat.raid !== null || world.combat.enemies.length > 0) return 'combat';
  const planned = world.storyteller.plannedRaid;
  if (planned !== null && raidWarningIssued(world, planned.raidId)) return 'warning';
  return 'peace';
}

/** Centre of the canyon mouth tile (MAP-19 F), null on a map without a canyon. */
export function canyonMouthCentre(world: WorldState): Vec2 | null {
  const canyon = world.map.canyon ?? null;
  return canyon === null ? null : tileCentre(world.map.width, canyon.mouthTile);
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

/** Where combat camera jumps / the aim preview go: raider centroid, else canyon mouth, else the hatch. */
export function combatFocus(world: WorldState): Vec2 {
  return enemyCentroid(world) ?? canyonMouthCentre(world) ?? tileCentre(world.map.width, world.map.hatchIndex);
}

/** The defence line: centroid of the formation preset slots, else the canyon mouth, else the hatch (UX-12 camera). */
export function defenseFocus(world: WorldState): Vec2 {
  const slots = world.battleFormation.preset;
  if (slots.length === 0) return canyonMouthCentre(world) ?? tileCentre(world.map.width, world.map.hatchIndex);
  let x = 0;
  let y = 0;
  for (const slot of slots) {
    x += slot.tile.x + 0.5;
    y += slot.tile.y + 0.5;
  }
  return { x: x / slots.length, y: y / slots.length };
}

/** UX-04 banner: warning countdown + planned wave size, or raiders left + commander state. null in peace. */
export function raidBannerModel(world: WorldState, config: Pick<SimConfig, 'world' | 'combat'>): RaidBannerModel | null {
  const phase = combatPhase(world);
  if (phase === 'peace') return null;
  const mouth = canyonMouthCentre(world) ?? tileCentre(world.map.width, world.map.hatchIndex);
  if (phase === 'warning') {
    const planned = world.storyteller.plannedRaid;
    if (planned === null) return null;
    const ticksLeft = Math.max(0, planned.arrivalTick - world.tick);
    const lead = planned.arrivalTick - raidWarnedAtTick(world, planned.raidId, planned.detectorWarningTick);
    return {
      phase,
      raidId: planned.raidId,
      secondsLeft: Math.ceil(ticksLeft / config.world.ticksPerRealSecond1x),
      warningLeft: lead > 0 ? Math.min(1, ticksLeft / lead) : 0,
      enemies: planned.enemyKinds.length,
      commanderAlive: null,
      at: mouth,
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

/** UX-08 hero tap: muster with the gear swap and evacuation (ORD-36 / ORD-49), or dismiss (ORD-34). */
export function heroCommand(action: 'muster' | 'dismiss'): SimCommand {
  return action === 'muster'
    ? { type: 'musterBattleFormation', skipGearSwap: false, evacuateNonCombatants: true }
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
    ammoOptions: AMMO_KIND_IDS,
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

/** Formation slots to mark on the map: the preset while mustered or in warning / combat; occupied = a colonist on it. */
export function formationSlotMarks(world: WorldState): FormationSlotMark[] {
  const formation = world.battleFormation;
  if (!formation.active && combatPhase(world) === 'peace') return [];
  const occupied = new Set<string>();
  for (const id of world.colonistIds) {
    if ((world.lifeById[id] ?? 'active') === 'dead') continue;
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

/**
 * Raid tally reducer (session UI state): raidStarted opens a tally; enemyKilled / colonist hits / pulse spending add
 * to it; raidEnded closes it with its outcome; an ally wipe while a tally is open closes it as 'wiped'. Pure.
 */
export function reduceRaidTally(tally: RaidTally | null, events: readonly SimEvent[], world: WorldState): RaidTallyStep {
  let current = tally;
  let result: RaidTallyStep['result'] = null;
  const colonists = new Set(world.colonistIds);
  for (const event of events) {
    switch (event.kind) {
      case 'raidStarted':
        current = { raidId: event.payload.raidId, killed: 0, injuredIds: [], energySpent: 0 };
        break;
      case 'enemyKilled':
        if (current !== null && event.payload.raidId === current.raidId) current = { ...current, killed: current.killed + 1 };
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
          result = {
            raidId: current.raidId,
            kind: event.payload.outcome,
            killed: current.killed,
            injured: current.injuredIds.length,
            energySpent: current.energySpent,
          };
          current = null;
        }
        break;
      default:
        break;
    }
  }
  if (current !== null && alliesWiped(world)) {
    result = {
      raidId: current.raidId,
      kind: 'wiped',
      killed: current.killed,
      injured: current.injuredIds.length,
      energySpent: current.energySpent,
    };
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
