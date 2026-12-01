/**
 * Visual registry assembly (ARCH-16). The renderer only ever talks to this registry, so a future
 * 2.5D sprite set replaces these Canvas 2D drawers without touching the render loop.
 */

import type { VisualRegistry } from '../types';
import { groundItem, objects, shadowObject } from './objects';
import { designation, preview } from './overlays';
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
