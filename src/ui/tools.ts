import type { ModeId, ToolId, ToolSpec } from './types';
import { TOOL_IDS } from './types';

/**
 * Tool registry (ARCH-18: the tray and the command builder read this table instead of branching on ids).
 * Walls take the drag rectangle's perimeter (draw a room outline); every other tool fills the rectangle.
 * `cancel` lives only in the command (designate) tray: it cancels blueprints and designations alike (UX-07).
 */
export const TOOL_SPECS: Readonly<Record<ToolId, ToolSpec>> = {
  // PR-S S2 [방어 ▸] category tools (FORT_TOOL_IDS, viewConfig): no direct tray slot (modes []), like [구역 ▸].
  // Rampart = the wall tool's outline at ViewConfig.lineHandles.thickness.rampartWood; gate = one 2×2 stamp.
  rampart: { id: 'rampart', action: { kind: 'blueprint', structure: 'rampartWood' }, shape: 'outline', modes: [] },
  gate: { id: 'gate', action: { kind: 'blueprint', structure: 'gateWood' }, shape: 'block2', modes: [] },
  fortUpgrade: { id: 'fortUpgrade', action: { kind: 'upgrade' }, shape: 'filled', modes: [] },
  wall: { id: 'wall', action: { kind: 'blueprint', structure: 'wall' }, shape: 'outline', modes: ['build'] },
  door: { id: 'door', action: { kind: 'blueprint', structure: 'door' }, shape: 'filled', modes: ['build'] },
  floor: { id: 'floor', action: { kind: 'blueprint', structure: 'floor' }, shape: 'filled', modes: ['build'] },
  roof: { id: 'roof', action: { kind: 'blueprint', structure: 'roof' }, shape: 'filled', modes: ['build'] },
  wire: { id: 'wire', action: { kind: 'blueprint', structure: 'wire' }, shape: 'filled', modes: ['build'] },
  // Overhaul R3 MAP-110 card-row tile tools (modes []): a drag fills the rectangle (fields appear at once, MAP-111).
  riceField: { id: 'riceField', action: { kind: 'blueprint', structure: 'riceField' }, shape: 'filled', modes: [] },
  sweetPotatoField: {
    id: 'sweetPotatoField',
    action: { kind: 'blueprint', structure: 'sweetPotatoField' },
    shape: 'filled',
    modes: [],
  },
  storageRack: { id: 'storageRack', action: { kind: 'blueprint', structure: 'storageRack' }, shape: 'filled', modes: [] },
  freezerRack: { id: 'freezerRack', action: { kind: 'blueprint', structure: 'freezerRack' }, shape: 'filled', modes: [] },
  mushroomRack: {
    id: 'mushroomRack',
    action: { kind: 'blueprint', structure: 'mushroomRack' },
    shape: 'filled',
    modes: [],
  },
  mine: { id: 'mine', action: { kind: 'designate', designation: 'mine' }, shape: 'filled', modes: ['designate'] },
  chop: { id: 'chop', action: { kind: 'designate', designation: 'chop' }, shape: 'filled', modes: ['designate'] },
  deconstruct: {
    id: 'deconstruct',
    action: { kind: 'designate', designation: 'deconstruct' },
    shape: 'filled',
    modes: ['designate'],
  },
  demolish: {
    id: 'demolish',
    action: { kind: 'designate', designation: 'demolish' },
    shape: 'filled',
    modes: ['designate'],
  },
  forage: { id: 'forage', action: { kind: 'designate', designation: 'forage' }, shape: 'filled', modes: ['designate'] },
  // W2-2 [구역] category tools (P1a-03): no direct tray slot (modes []); the build tray's [구역 ▸] category lists
  // ZONE_TOOL_IDS (viewConfig) like the [설비 ▸] catalog.
  cancel: { id: 'cancel', action: { kind: 'cancel' }, shape: 'filled', modes: ['designate'] },
};

/** Tools shown in a mode's tray, in TOOL_IDS order. */
export function toolsForMode(mode: ModeId): readonly ToolId[] {
  return TOOL_IDS.filter((id) => TOOL_SPECS[id].modes.includes(mode));
}
