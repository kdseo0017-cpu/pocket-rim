/**
 * Battle formation muster order (combat).
 *
 * A single fixed peacetime preset maps colonists to kill-zone tiles. Muster drafts
 * every present, non-patient colonist that has a preset slot, skipping unassigned
 * recruits. Deployed tiles can be repositioned by hand while the order is active.
 * One draft flag per colonist is shared with the individual draft toggle (ORD-38).
 */

import type {
  BattleFormationState,
  ColonistId,
  DeployedColonist,
  MusterCandidate,
  MusterGear,
  MusterOptions,
  TilePos,
} from './types';

function copyTile(tile: TilePos): TilePos {
  return { x: tile.x, y: tile.y };
}

export function assignFormationSlot(
  state: BattleFormationState,
  colonistId: ColonistId,
  tile: TilePos,
): BattleFormationState {
  const index = state.preset.findIndex((slot) => slot.colonistId === colonistId);

  if (index === -1) {
    return {
      ...state,
      preset: [...state.preset, { colonistId, tile: copyTile(tile) }],
    };
  }

  const preset = state.preset.map((slot, slotIndex) =>
    slotIndex === index ? { ...slot, tile: copyTile(tile) } : slot,
  );

  return { ...state, preset };
}

export function clearFormationSlot(
  state: BattleFormationState,
  colonistId: ColonistId,
): BattleFormationState {
  const exists = state.preset.some((slot) => slot.colonistId === colonistId);
  if (!exists) {
    return state;
  }

  return {
    ...state,
    preset: state.preset.filter((slot) => slot.colonistId !== colonistId),
  };
}

// PHASE-1 COMPILE STUB (PR-W3-2A 1B): `_options` (ORD-37 skipGearSwap) is accepted but not used yet — stage 2.
export function musterBattleFormation(
  state: BattleFormationState,
  colonists: readonly MusterCandidate[],
  gear: MusterGear,
  _options: MusterOptions = {},
): BattleFormationState {
  if (state.active) {
    return state;
  }

  const presetTileByColonist = new Map<ColonistId, TilePos>();
  for (const slot of state.preset) {
    presetTileByColonist.set(slot.colonistId, slot.tile);
  }

  const deployment: DeployedColonist[] = [];
  for (const candidate of colonists) {
    if (candidate.isPatient) {
      continue;
    }
    const tile = presetTileByColonist.get(candidate.id);
    if (tile === undefined) {
      continue;
    }
    deployment.push({
      colonistId: candidate.id,
      tile: copyTile(tile),
      needsGearSwap: gear.hasCombatLocker && candidate.hasCombatOutfit,
    });
  }

  const drafted = [...state.drafted];
  for (const entry of deployment) {
    if (!drafted.includes(entry.colonistId)) {
      drafted.push(entry.colonistId);
    }
  }

  return { ...state, active: true, deployment, drafted };
}

export function repositionDeployedColonist(
  state: BattleFormationState,
  colonistId: ColonistId,
  tile: TilePos,
): BattleFormationState {
  if (!state.active) {
    return state;
  }

  const index = state.deployment.findIndex((entry) => entry.colonistId === colonistId);
  if (index === -1) {
    return state;
  }

  const deployment = state.deployment.map((entry, entryIndex) =>
    entryIndex === index ? { ...entry, tile: copyTile(tile), needsGearSwap: false } : entry,
  );

  return { ...state, deployment };
}

export function dismissBattleFormation(state: BattleFormationState): BattleFormationState {
  if (!state.active) {
    return state;
  }

  return { preset: state.preset, active: false, deployment: [], drafted: [] };
}

export function setColonistDrafted(
  state: BattleFormationState,
  colonistId: ColonistId,
  drafted: boolean,
): BattleFormationState {
  const isDrafted = state.drafted.includes(colonistId);
  if (drafted === isDrafted) {
    return state;
  }

  if (drafted) {
    return { ...state, drafted: [...state.drafted, colonistId] };
  }

  return {
    ...state,
    drafted: state.drafted.filter((id) => id !== colonistId),
    deployment: state.deployment.filter((entry) => entry.colonistId !== colonistId),
  };
}
