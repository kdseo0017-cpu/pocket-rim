/**
 * Ground shader colour uniforms -> GL palette tokens (glWorld.ts uploads each token as `uniform vec3 <name>` of
 * GROUND_FS). Its own module so the mapping is unit-tested headless (no GL).
 *
 * Contract (W0, director's PR #44 review): the bare rock floor of GROUND_FS (terrain data R = 0) is the PR #41 barren
 * dirt — cDirt / cDirtDark / cDirtLight / cPebble / cDirtGrass -> the bake dirt set, as PR #41 mapped it; the grey rock
 * dust seasoning next to shader rock is cDust / cDustDark / cDustLight / cDustPebble -> GL_PALETTE.rockFloor* (the frozen
 * 2D rockFloor family); steel veins use cVein / cVeinDark / cVeinHi / cVeinOxide -> steelVein (PR #41 blotch colour) /
 * veinDark / veinHi / veinOxide (2D vein materials).
 */

import type { GlPaletteToken } from '../visuals/palette';

export const GROUND_COLOURS: ReadonlyArray<readonly [string, GlPaletteToken]> = [
  ['cVoid', 'void'],
  ['cDirt', 'dirt'],
  ['cDirtDark', 'dirtDark'],
  ['cDirtLight', 'dirtLight'],
  ['cPebble', 'dirtPebble'],
  ['cDirtGrass', 'dirtGrass'],
  ['cDust', 'rockFloor'],
  ['cDustDark', 'rockFloorDark'],
  ['cDustLight', 'rockFloorLight'],
  ['cDustPebble', 'rockFloorPebble'],
  ['cSoil', 'soil'],
  ['cSoilDark', 'soilDark'],
  ['cSoilLight', 'soilLight'],
  ['cSoilGrass', 'soilGrass'],
  ['cRock', 'rock'],
  ['cRockDark', 'rockDark'],
  ['cRockLight', 'rockLight'],
  ['cVein', 'steelVein'],
  ['cVeinDark', 'veinDark'],
  ['cVeinHi', 'veinHi'],
  ['cVeinOxide', 'veinOxide'],
  ['cFloor', 'floorTile'],
  ['cSeam', 'floorSeam'],
  ['cShadowTint', 'shadowTint'],
];
