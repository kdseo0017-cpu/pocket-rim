/**
 * Day-2 `?renderer=gl`: the registry handed to the unchanged Canvas 2D renderer (renderer.ts) on the overlay canvas in
 * front of the WebGL2 world. Every world drawer the GL layer owns becomes a no-op, so the 2D pass keeps only the UI
 * overlays (roofs, smoke, blueprints, designations, build preview, selection / path, formation slots, support aim,
 * impact / burst juice, lenses, placement sides) with their exact current behaviour and input mapping.
 */

import type { TerrainId } from '../../sim/map/types';
import type { TileDrawer, TileObjectId, VisualRegistry } from '../types';

const noop = (): void => {};

function noopRecord<K extends string>(source: Readonly<Record<K, unknown>>): Readonly<Record<K, TileDrawer>> {
  const out = {} as Record<K, TileDrawer>;
  for (const key of Object.keys(source) as K[]) out[key] = noop;
  return out;
}

/** Same registry with the GL-owned world layers (ground, floors, wires excluded, shadows, depth sprites, GL juice) muted. */
export function overlayRegistryFor(registry: VisualRegistry): VisualRegistry {
  return {
    ...registry,
    terrain: noopRecord<TerrainId>(registry.terrain),
    terrainOverlay: noop,
    floor: noop,
    indoorRoom: noop,
    crop: noop,
    orbitalBeamNode: noop,
    shadow: { object: noop, building: noop, colonist: noop, enemy: noop },
    bleed: noop,
    objects: noopRecord<TileObjectId>(registry.objects),
    berryBushRegrowing: noop,
    buildings: noopRecord(registry.buildings as Readonly<Record<string, unknown>>),
    facility: noop,
    groundItem: noop,
    colonist: noop,
    enemy: noop,
    juice: { ...registry.juice, tracer: noop, muzzleFlash: noop, hitFlash: noop, empRing: noop },
  };
}

/** The world drawers `overlayRegistryFor` mutes (diagnostics / tests). */
export const GL_OWNED_DRAWERS: readonly string[] = [
  'terrain',
  'terrainOverlay',
  'floor',
  'indoorRoom',
  'crop',
  'orbitalBeamNode',
  'shadow',
  'bleed',
  'objects',
  'berryBushRegrowing',
  'buildings',
  'facility',
  'groundItem',
  'colonist',
  'enemy',
  'juice.tracer',
  'juice.muzzleFlash',
  'juice.hitFlash',
  'juice.empRing',
];
