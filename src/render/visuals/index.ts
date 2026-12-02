/**
 * Visual registry assembly (ARCH-16). The renderer only ever talks to this registry, so a future
 * 2.5D sprite set replaces these Canvas 2D drawers without touching the render loop.
 */

import type { ViewConfig } from '../../data/viewConfig';
import type { LodLevel, VisualRegistry } from '../types';
import { groundItem, objects, shadowObject } from './objects';
import { designation, preview } from './overlays';
import { VISUALS_SIMPLE } from './simple';
import { blueprint, buildings, roof, shadowBuilding } from './structures';
import { floor, indoorRoom, terrain } from './terrain';
import { colonist, path, selection, shadowColonist } from './units';

export const VISUALS: VisualRegistry = {
  terrain,
  floor,
  indoorRoom,
  shadow: {
    object: shadowObject,
    building: shadowBuilding,
    colonist: shadowColonist,
  },
  objects,
  buildings,
  groundItem,
  colonist,
  roof,
  blueprint,
  designation,
  preview,
  selection,
  path,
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
