/**
 * Ground shader colour uniforms -> GL palette tokens (glWorld.ts uploads each token as `uniform vec3 <name>` of
 * GROUND_FS). Its own module so the mapping is unit-tested headless (no GL).
 *
 * Contract (W0, PR #41 handover fix 4 — rockFloor floor colour unified): the bare rock floor material of GROUND_FS
 * (terrain data R = 0) is drawn ONLY from the rockFloor family — cRockFloor / cRockFloorDark / cRockFloorLight /
 * cRockFloorPebble / cRockFloorCrack -> GL_PALETTE.rockFloor* (the frozen 2D rockFloor tokens) — and no uniform maps to a
 * bake 'dirt*' token; steel veins use cVein / cVeinDark / cVeinHi / cVeinOxide -> steelVein / veinDark / veinHi /
 * veinOxide.
 * STAGE-1 STUB (CLAUDE.md 1B): the table below is still the PR #41 mapping (moved out of glWorld.ts unchanged); stage 2
 * replaces it together with GROUND_FS.
 */

import type { GlPaletteToken } from '../visuals/palette';

export const GROUND_COLOURS: ReadonlyArray<readonly [string, GlPaletteToken]> = [
  ['cVoid', 'void'],
  ['cDirt', 'dirt'],
  ['cDirtDark', 'dirtDark'],
  ['cDirtLight', 'dirtLight'],
  ['cPebble', 'dirtPebble'],
  ['cDirtGrass', 'dirtGrass'],
  ['cSoil', 'soil'],
  ['cSoilDark', 'soilDark'],
  ['cSoilLight', 'soilLight'],
  ['cSoilGrass', 'soilGrass'],
  ['cRock', 'rock'],
  ['cRockDark', 'rockDark'],
  ['cRockLight', 'rockLight'],
  ['cVein', 'steelVein'],
  ['cFloor', 'floorTile'],
  ['cSeam', 'floorSeam'],
  ['cShadowTint', 'shadowTint'],
];
