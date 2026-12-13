/**
 * Visual registry assembly (ARCH-16). The renderer only ever talks to this registry, so a future
 * 2.5D sprite set replaces these Canvas 2D drawers without touching the render loop.
 */

import type { ViewConfig } from '../../data/viewConfig';
import type { LodLevel, VisualRegistry } from '../types';
import { groundItem, objects, orbitalBeamNode, berryBushRegrowing, crop, shadowObject } from './objects';
import { designation, handleArrow, lineHighlight, makePlacementGhost, placementTile, preview, rangeCircle } from './overlays';
import { lens } from './lens';
import { VISUALS_SIMPLE } from './simple';
import { blueprint, buildings, facility, roof, shadowBuilding, wire } from './structures';
import { floor, indoorRoom, terrain, terrainOverlay } from './terrain';
import { colonist, path, selection, shadowColonist } from './units';
import { bleed, formationSlot, juice, smoke, supportAim } from './combat';
import { enemy, shadowEnemy } from './enemies';

export const VISUALS: VisualRegistry = {
  terrain,
  terrainOverlay,
  floor,
  wire,
  indoorRoom,
  crop,
  orbitalBeamNode,
  shadow: {
    object: shadowObject,
    building: shadowBuilding,
    colonist: shadowColonist,
    enemy: shadowEnemy,
  },
  bleed,
  objects,
  berryBushRegrowing,
  buildings,
  facility,
  groundItem,
  colonist,
  enemy,
  roof,
  blueprint,
  designation,
  preview,
  selection,
  path,
  smoke,
  formationSlot,
  supportAim,
  rangeCircle,
  placementTile,
  placementGhost: makePlacementGhost(facility),
  handleArrow,
  lineHighlight,
  juice,
  lens,
};

/** The simplified strategic-overview registry (flat blocks / dots, no text). */
export { VISUALS_SIMPLE };

export const VISUALS_BY_LOD: Readonly<Record<LodLevel, VisualRegistry>> = {
  detailed: VISUALS,
  simple: VISUALS_SIMPLE,
};

/** Zoom below ViewConfig.lod.simpleBelowZoom uses the simplified registry. */
export function lodForZoom(zoom: number, view: ViewConfig): LodLevel {
  return zoom < view.lod.simpleBelowZoom ? 'simple' : 'detailed';
}
