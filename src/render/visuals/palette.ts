/**
 * Canvas colour constants for the prototype visuals (ARCH-16). Hex / rgba strings only; no geometry
 * or balance values live here.
 */

import type { ItemKindId } from '../../sim/items/types';

export const PALETTE = {
  soil: '#6d6d43',
  soilAlt: '#66663d',
  rockFloor: '#7c7e82',
  rockFloorAlt: '#737579',

  floorTile: '#b8b1a1',
  floorGrout: '#8d8678',
  indoorTint: 'rgba(214, 168, 96, 0.16)',

  shadow: 'rgba(0, 0, 0, 0.22)',

  rockHill: '#8a8d8f',
  rockHillLight: '#b3b6b8',
  steelVein: '#6f7f95',
  steelVeinLight: '#c3d0e0',
  ruin: '#7a6e60',
  ruinDark: '#5f5549',
  treeTrunk: '#5b4430',
  treeCanopy: '#4f7a3a',
  berryBush: '#4c7a37',
  berry: '#c43b3b',
  cropStem: '#4a6b2f',
  cropRice: '#6fa544',
  cropRiceRipe: '#e8dca8',
  cropSweetPotato: '#5d8a3c',
  cropSweetPotatoRipe: '#b5652f',
  cropFrost: '#cfe8f5',
  beamPad: '#2f3b42',
  beamPadEdge: '#5f737d',
  beamCore: '#4fe3d8',
  beamGlow: '#4fe3d8',
  beamRing: '#9ff5ec',
  shelterSteel: '#8d949b',
  hazardYellow: '#d9b02b',
  hazardBlack: '#22221f',

  wall: '#4d4a46',
  wallBevel: '#6f6b64',
  wallDark: '#3a3733',
  door: '#9a6b3f',
  doorDark: '#7a5230',
  doorKnob: '#e0c060',

  wire: '#2b2b2b',

  facility: '#8f8a80',
  facilityBorder: '#5d5952',

  crateLine: '#3a352c',

  roofHatch: 'rgba(30, 28, 24, 0.15)',

  blueprintFill: 'rgba(70, 130, 220, 0.28)',
  blueprintStroke: '#4b86dc',

  designationMine: '#e08a2c',
  designationChop: '#4faa5a',
  designationDeconstruct: '#9a6fd0',
  designationDemolish: '#d24a4a',

  previewValidFill: 'rgba(70, 190, 100, 0.28)',
  previewValidStroke: '#3cb060',
  previewInvalidFill: 'rgba(210, 70, 70, 0.28)',
  previewInvalidStroke: '#d24646',

  selection: '#ffd54a',
  path: '#ffffff',

  lensNetOk: 'rgba(70, 160, 230, 0.30)',
  lensNetDeficit: 'rgba(230, 110, 60, 0.38)',
  lensProducing: '#7ac74f',
  lensConsuming: '#4b86dc',
  lensShed: '#e08a2c',
  lensBroken: '#d23b3b',
  lensOff: '#7d7d7d',
  lensIdle: '#c9c9c9',
  lensBattery: '#9a6fd0',
  lensCold: 'rgba(90, 170, 250, 0.30)',
  lensComfort: 'rgba(110, 200, 130, 0.30)',
  lensHot: 'rgba(240, 90, 70, 0.32)',
  zoneStockpileLow: 'rgba(160, 160, 160, 0.30)',
  zoneStockpileNormal: 'rgba(90, 170, 250, 0.30)',
  zoneStockpileHigh: 'rgba(240, 150, 40, 0.35)',
  zoneGrowingRice: 'rgba(232, 220, 168, 0.35)',
  zoneGrowingSweetPotato: 'rgba(181, 101, 47, 0.35)',
  zoneGrowingFallow: 'rgba(120, 120, 120, 0.30)',
  lensFront: '#4b86dc',
  lensBack: '#d23b3b',
  lensLabelText: '#ffffff',
  lensLabelOutline: 'rgba(20, 20, 20, 0.85)',

  colonistOutline: '#ffffff',
  workingArc: '#f0912f',
  incapacitated: '#8b8b8b',
  dead: '#4a4a4a',
  lifeMark: '#d63b3b',

  colonist: ['#e0b070', '#7fb3d5', '#c98f8f', '#9fc87f', '#b39ddb', '#e6c86e'],
} as const;

export const RESOURCE_COLOURS: Readonly<Record<ItemKindId, string>> = {
  wood: PALETTE.door,
  stone: PALETTE.rockFloor,
  steel: PALETTE.steelVein,
  parts: PALETTE.designationMine,
  rice: '#e8dca8',
  sweetPotato: '#b5652f',
  wildBerry: '#a8334b',
  simpleMeal: '#c9a35a',
  fineMeal: '#e0b84e',
  preservedMeal: '#7f9b62',
};
