/**
 * Battle formation muster order (combat).
 *
 * A single fixed peacetime preset maps colonists to kill-zone tiles. Muster drafts
 * every present, non-patient colonist that has a preset slot, skipping unassigned
 * recruits. Deployed tiles can be repositioned by hand while the order is active.
 */

import type {
  BattleFormationState,
  ColonistId,
  FormationSlot,
  MusterCandidate,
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

export function musterBattleFormation(
  state: BattleFormationState,
  colonists: readonly MusterCandidate[],
): BattleFormationState {
  if (state.active) {
    return state;
  }

  const presetTileByColonist = new Map<ColonistId, TilePos>();
  for (const slot of state.preset) {
    presetTileByColonist.set(slot.colonistId, slot.tile);
  }

  const deployment: FormationSlot[] = [];
  for (const candidate of colonists) {
    if (candidate.isPatient) {
      continue;
    }
    const tile = presetTileByColonist.get(candidate.id);
    if (tile === undefined) {
      continue;
    }
    deployment.push({ colonistId: candidate.id, tile: copyTile(tile) });
  }

  return { ...state, active: true, deployment };
}

export function repositionDeployedColonist(
  state: BattleFormationState,
  colonistId: ColonistId,
  tile: TilePos,
): BattleFormationState {
  if (!state.active) {
    return state;
  }

  const index = state.deployment.findIndex((slot) => slot.colonistId === colonistId);
  if (index === -1) {
    return state;
  }

  const deployment = state.deployment.map((slot, slotIndex) =>
    slotIndex === index ? { ...slot, tile: copyTile(tile) } : slot,
  );

  return { ...state, deployment };
}

export function dismissBattleFormation(state: BattleFormationState): BattleFormationState {
  if (!state.active) {
    return state;
  }

  return { preset: state.preset, active: false, deployment: [] };
}
