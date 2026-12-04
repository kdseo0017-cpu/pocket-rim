import type { ModeId, ToolId, ToolSpec } from './types';
import { TOOL_IDS } from './types';

/**
 * Tool registry (ARCH-18: the tray and the command builder read this table instead of branching on ids).
 * Walls take the drag rectangle's perimeter (draw a room outline); every other tool fills the rectangle.
 * `cancel` lives only in the command (designate) tray: it cancels blueprints and designations alike (UX-07).
 */
export const TOOL_SPECS: Readonly<Record<ToolId, ToolSpec>> = {
  wall: { id: 'wall', action: { kind: 'blueprint', structure: 'wall' }, shape: 'outline', modes: ['build'] },
  door: { id: 'door', action: { kind: 'blueprint', structure: 'door' }, shape: 'filled', modes: ['build'] },
  floor: { id: 'floor', action: { kind: 'blueprint', structure: 'floor' }, shape: 'filled', modes: ['build'] },
  roof: { id: 'roof', action: { kind: 'blueprint', structure: 'roof' }, shape: 'filled', modes: ['build'] },
  wire: { id: 'wire', action: { kind: 'blueprint', structure: 'wire' }, shape: 'filled', modes: ['build'] },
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
  stockpile: { id: 'stockpile', action: { kind: 'zone', zone: 'stockpile' }, shape: 'filled', modes: [] },
  growing: { id: 'growing', action: { kind: 'zone', zone: 'growing' }, shape: 'filled', modes: [] },
  zoneErase: { id: 'zoneErase', action: { kind: 'zoneErase' }, shape: 'filled', modes: [] },
  cancel: { id: 'cancel', action: { kind: 'cancel' }, shape: 'filled', modes: ['designate'] },
};

/** Tools shown in a mode's tray, in TOOL_IDS order. */
export function toolsForMode(mode: ModeId): readonly ToolId[] {
  return TOOL_IDS.filter((id) => TOOL_SPECS[id].modes.includes(mode));
}
