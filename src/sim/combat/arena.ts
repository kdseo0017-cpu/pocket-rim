/**
 * CMB-71 2nd-layer combat arena entry point (BALANCE_BENCH §5, PR-W3-1). Tick stepping / KPIs / `sim:combat` are
 * PR-W3-2+.
 *
 * Pure and deterministic: the setup (and its map / grid / arrays) is never mutated and the only randomness is the
 * injected `combat` RNG stream of the seed.
 */

import { createHealthState, scaleHealthConfig } from '../health';
import type { BuildingId, BuildingInstance, MapState } from '../map/types';
import { getPowerRole, readPowerSlots, writePowerSlots } from '../power';
import { createRngStreams } from '../rng';
import { createWaveMorale } from './morale';
import {
  BASE_SUPPORT_KINDS,
  type ArenaCombatant,
  type BaseSupportKind,
  type CombatArenaDeps,
  type CombatArenaSetup,
  type CombatArenaWorld,
  type CombatantId,
  type SupportCooldowns,
} from './types';

/** PWR-35 working battery: enabled, role battery of a registered kind and not broken. */
interface WorkingBattery {
  readonly id: BuildingId;
  readonly building: BuildingInstance;
  readonly capacity: number;
}

/** The working batteries of the map in id ascending order (CMB-71 2). */
function workingBatteries(map: MapState, deps: CombatArenaDeps): readonly WorkingBattery[] {
  const batteries: WorkingBattery[] = [];
  for (const building of Object.values(map.buildingsById)) {
    if (!building.enabled) continue;
    if (getPowerRole(building.kind, deps.powerConfig, deps.buildConfig) !== 'battery') continue;
    const spec = deps.powerConfig.batteries[building.kind];
    if (spec === undefined) continue;
    if (readPowerSlots(building, deps.powerConfig).broken) continue;
    batteries.push({ id: building.id, building, capacity: spec.capacity });
  }
  batteries.sort((a, b) => a.id - b.id);
  return batteries;
}

/** CMB-71 fills the working batteries with the starting 🔋 (id ascending, min(capacity, rest)). */
function fillBatteries(
  map: MapState,
  batteries: readonly WorkingBattery[],
  startingEnergy: number,
): MapState {
  const buildingsById: Record<BuildingId, BuildingInstance> = { ...map.buildingsById };
  let rest = startingEnergy;
  for (const battery of batteries) {
    const stored = Math.min(battery.capacity, rest);
    rest -= stored;
    buildingsById[battery.id] = writePowerSlots(battery.building, { stored });
  }
  return { ...map, buildingsById };
}

/** CMB-71 arena entry: batteries, combatants, morale and the raidStarted draft (throws RangeError on bad input). */
export function createCombatArenaWorld(setup: CombatArenaSetup, deps: CombatArenaDeps): CombatArenaWorld {
  const batteries = workingBatteries(setup.map, deps);

  let totalCapacity = 0;
  for (const battery of batteries) totalCapacity += battery.capacity;
  const startingEnergy = setup.startingEnergy;
  if (!Number.isFinite(startingEnergy) || startingEnergy < 0 || startingEnergy > totalCapacity) {
    throw new RangeError(`startingEnergy ${startingEnergy} is outside [0, ${totalCapacity}]`);
  }

  const seenIds = new Set<CombatantId>();
  for (const preset of setup.loadout) {
    if (seenIds.has(preset.id)) throw new RangeError(`duplicate combatant id '${preset.id}'`);
    seenIds.add(preset.id);
  }
  for (const member of setup.wave) {
    if (seenIds.has(member.id)) throw new RangeError(`duplicate combatant id '${member.id}'`);
    seenIds.add(member.id);
  }

  const combatants: ArenaCombatant[] = [];
  for (const preset of setup.loadout) {
    combatants.push({
      id: preset.id,
      faction: 'colonist',
      kind: null,
      tile: preset.tile,
      weapon: preset.weapon,
      ammo: preset.ammo,
      armor: preset.armor,
      shootingLevel: preset.shootingLevel,
      healthScale: 1,
      health: createHealthState(deps.healthConfig),
      prdStreak: 0,
      smokeCharges: preset.smokeCharges,
      disruptedUntilTick: 0,
      pressure: { noTargetTicks: 0 },
    });
  }

  const enemyKinds = setup.wave.map((member) => member.kind);
  for (const member of setup.wave) {
    const roster = deps.config.enemies[member.kind];
    combatants.push({
      id: member.id,
      faction: 'enemy',
      kind: member.kind,
      tile: member.tile,
      weapon: roster.weapon,
      ammo: roster.ammo,
      armor: roster.armor,
      shootingLevel: roster.shootingLevel,
      healthScale: roster.healthScale,
      health: createHealthState(
        roster.healthScale !== 1 ? scaleHealthConfig(deps.healthConfig, roster.healthScale) : deps.healthConfig,
      ),
      prdStreak: 0,
      smokeCharges: 0,
      disruptedUntilTick: 0,
      pressure: { noTargetTicks: 0 },
    });
  }

  const supportReadyAtTick = {} as Record<BaseSupportKind, number>;
  for (const kind of BASE_SUPPORT_KINDS) supportReadyAtTick[kind] = 0;
  const ready: SupportCooldowns = supportReadyAtTick;

  return {
    tick: 0,
    raidId: setup.raidId,
    rng: createRngStreams(setup.seed).combat,
    map: fillBatteries(setup.map, batteries, startingEnergy),
    grid: setup.grid,
    combatants,
    morale: createWaveMorale(setup.raidId, enemyKinds, deps.config),
    supportReadyAtTick: ready,
    smokeAreas: [],
    events: [{ kind: 'raidStarted', payload: { raidId: setup.raidId, enemyKinds } }],
  };
}
