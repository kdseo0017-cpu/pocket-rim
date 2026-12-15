/**
 * Map domain contract (headless). SSOT: `docs/spec/map.md` (MAP-xx).
 *
 * Tile grid (160x120 by default, MAP-01), terrain, natural objects, built structures (walls / doors / floors /
 * roofs / wires), multi-tile buildings (설비·가구, MAP-50~54), zones (MAP-60~61), blueprints, designations,
 * passability / movement multipliers, change flags (MAP-28) and room detection. The map knows nothing about
 * colonists, ground items, reservations or storage (those belong to `sim/world`).
 *
 * Every function is pure: inputs are never mutated. Structural sharing (MAP-29, ARCH-03): only the
 * arrays / records whose contents change are copied; everything else keeps the same reference.
 * All balance numbers come from MapConfig / BuildConfig / MovementConfig (src/data).
 */

export * from './types/structures';
export * from './types/buildings';
export * from './types/zones';
export * from './types/state';
export * from './types/config';
export * from './types/radial';
export * from './types/api';
