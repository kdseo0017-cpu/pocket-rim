/**
 * Canvas colour constants of the in-game visuals (ARCH-16). Hex / rgba strings only; no geometry or balance values
 * live here. Every colour a drawer in src/render/visuals uses comes from this file (no colour literal elsewhere).
 *
 * v4.0 tokens (UPPER-case hex): ART_PIPELINE.md v4.0 + art master DB v4.0 (B-01~B-04, B-06~B-08, director-confirmed
 * 2026-12-05) — no-outline 2.5D (top light face + darker side + ground shadow), top-left light / bottom-right shadow.
 * Legacy tokens (lower-case hex): the pre-v4.0 prototype visuals still in use; PR-2.5B-1 phase 2 replaces their uses and
 * the obsolete ones are removed afterwards (colonist / unit tokens belong to PR-2.5B-2).
 */

import type { BuildingKindId, GrowingCropId } from '../../sim/map/types';
import type { ItemKindId } from '../../sim/items/types';
import type { GroundResourceGroup, TileObjectId } from '../types';

export const PALETTE = {
  // ---------------------------------------------------------------------------------------------------------------
  // v4.0 — terrain / floor / shadow (B-01 v3.0 완화 지형, ART_PIPELINE §3.2)
  // ---------------------------------------------------------------------------------------------------------------
  soil: '#616A43',
  soilAlt: '#5E6740',
  /** s >= ViewConfig.art.terrainDetailMinTilePx soil grass tufts. */
  soilGrass: 'rgba(72,92,46,0.45)',
  /** s >= ViewConfig.art.terrainDetailMinTilePx soil pebbles. */
  soilPebble: 'rgba(130,134,114,0.34)',
  rockFloor: '#747877',
  rockFloorAlt: '#717574',
  /** Growing furrows (rice / sweet potato). */
  tilledSoil: '#544330',
  tilledFurrow: '#423424',
  floorTile: '#B4AA96',
  floorGrout: '#918775',
  /** The one shadow colour of every asset (Layer 3, top-left light -> bottom-right shadow). */
  shadow: 'rgba(16,20,14,0.36)',

  // ---------------------------------------------------------------------------------------------------------------
  // v4.0 — building structures (B-08) and natural objects (B-04a~g)
  // ---------------------------------------------------------------------------------------------------------------
  wallTop: '#5B5852',
  wallSide: '#322F2B',
  doorTop: '#A87444',
  doorSide: '#634022',
  rockBase: '#7C8280',
  rockSide: '#4E5351',
  rockHi: '#A8AEAC',
  moss: '#4C733B',
  ironCrystal: '#4B5761',
  ironCrystalHi: '#D5E2EC',
  ironOxide: 'rgba(145,76,42,0.72)',
  ruinConcrete: '#918C81',
  ruinConcreteDark: '#59554E',
  wreckRust: '#8F4D2F',
  trunkBark: '#694426',
  treeCanopy: '#446B36',
  treeHi: '#729C52',
  berryRed: '#D93B3B',
  riceRipe: '#E8D27D',
  potatoSkin: '#A8386B',
  potatoLeaf: '#3E7A2E',
  frostTint: 'rgba(198,232,250,0.42)',
  /** Simple LOD colours of B-04b / B-04c (the others reuse their detailed tokens). */
  steelVeinSimple: '#6D7B87',
  ruinSimple: '#8F897E',

  // ---------------------------------------------------------------------------------------------------------------
  // v4.0 — landmarks: 1x1 shelter hatch (B-04h) and 2x2 orbital beam node (B-04i)
  // ---------------------------------------------------------------------------------------------------------------
  hatchCollar: '#7F847D',
  hatchTop: '#969C8B',
  hatchMid: '#787E6F',
  hatchSide: '#494E44',
  hatchDark: '#2D302B',
  /** Shelter hatch 4 o'clock LED. */
  amberGlow: '#FFA733',
  beamConcrete: '#8F9189',
  beamConcreteDark: '#53564F',
  beamGrid: '#2B2D2A',
  beamGridHi: '#474A45',
  beamCopper: '#B86E3B',
  beamVerdigris: '#5D9186',
  beamBeacon: '#F59829',
  /** Simple LOD: square pad + centre circle. */
  beamSimplePad: '#525650',
  beamSimpleCore: '#F5B038',

  // ---------------------------------------------------------------------------------------------------------------
  // v4.0 — facilities v1.6 (B-01~B-03), no outline
  // ---------------------------------------------------------------------------------------------------------------
  facSteelTop: '#949B93',
  facSteelSide: '#474D46',
  facIron: '#3A3E3B',
  facIronDark: '#252826',
  facCopper: '#C2743E',
  facBrass: '#C9A449',
  facBoltYellow: '#F5C83B',
  facAmberGlow: '#F59829',
  /** 'off' state (switched off / unpowered / shed): blackout tint over the facility. */
  facOffTint: 'rgba(18,22,18,0.44)',
  /** 'overdrive' state accent (pulsing). */
  facWarn: '#FF5126',
  /** 'broken' state warning mark. */
  facBroken: '#E03838',
  facLogBark: '#7A4E27',
  facLogCut: '#E2BE89',
  facStackBody: '#C4C6BE',
  facStackBand: '#C94B32',
  facSolarCell: '#254266',
  facSolarGrid: '#6493C7',
  facBatteryBody: '#485952',
  facBatteryOk: '#4CE06F',
  facBatteryLow: '#FF8A2B',
  facApplianceTop: '#D9DDD6',
  facApplianceSide: '#8C9289',
  facCoolBlue: '#2FA8EB',
  facHeatCoil: '#F2622E',
  facWoodTop: '#A8794B',
  facWoodSide: '#634324',
  facBedPillow: '#F2EDE1',
  facBedBlanket: '#537359',
  facStoveTop: '#7B8287',
  facStoveSide: '#40454A',
  facStewWarm: '#D96B27',
  facBoardLight: '#D4A86E',
  facPaperCream: '#F2ECDC',
  facRulerYellow: '#D4A53B',
  facBuretteLiquid: '#4EB5B0',
  facMeterNeedle: '#D43B2C',

  // ---------------------------------------------------------------------------------------------------------------
  // v4.0 — ground resource stacks (B-06): wood logs, stone pile, steel bars
  // ---------------------------------------------------------------------------------------------------------------
  resWood: '#7A4E27',
  resWoodCut: '#E2BE89',
  resStone: '#8A8E8C',
  resStoneDark: '#5A5E5C',
  resSteel: '#8B969E',
  resSteelDark: '#4E565C',

  // ---------------------------------------------------------------------------------------------------------------
  // v4.0 — zone lens outer-edge dashes (B-07)
  // ---------------------------------------------------------------------------------------------------------------
  zoneStockpileBorder: '#DDD0A4',
  zoneGrowingBorder: '#9ED474',

  // ---------------------------------------------------------------------------------------------------------------
  // Legacy prototype tokens (still referenced; see the file comment)
  // ---------------------------------------------------------------------------------------------------------------
  indoorTint: 'rgba(214, 168, 96, 0.16)',

  rockHill: '#8a8d8f',
  rockHillLight: '#b3b6b8',
  steelVein: '#6f7f95',
  steelVeinLight: '#c3d0e0',
  ruin: '#7a6e60',
  ruinDark: '#5f5549',
  treeTrunk: '#5b4430',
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

/** Per-item colour of a CARRIED resource (colonist hauling marker, units.ts — PR-2.5B-2 scope). */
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

/** B-01~B-03 Simple LOD (s < ViewConfig.lod.simpleBelowZoom): one flat colour per facility kind over its footprint. */
export const FACILITY_SIMPLE_COLOURS: Readonly<Record<BuildingKindId, string>> = {
  powerPanel: '#D9B838',
  woodGenerator: '#B86E3B',
  solarPanel: '#2B5380',
  battery: '#439E5C',
  cooler: '#4CB6EB',
  heater: '#E06035',
  vent: '#C4C9C2',
  lamp: '#F2CA52',
  bed: '#8F7B5E',
  table: '#A8794B',
  electricStove: '#747C82',
  researchBench: '#9E8560',
};

/**
 * B-04a~e Simple LOD: one flat tile block per natural object. The shelter hatch (B-04h) is drawn as its own reduced
 * shape (circle PALETTE.hatchTop + square LED PALETTE.amberGlow) — its entry is the circle colour.
 */
export const OBJECT_SIMPLE_COLOURS: Readonly<Record<TileObjectId, string>> = {
  rockHill: PALETTE.rockBase,
  steelVein: PALETTE.steelVeinSimple,
  ruin: PALETTE.ruinSimple,
  tree: PALETTE.treeCanopy,
  berryBush: PALETTE.berryRed,
  shelterHatch: PALETTE.hatchTop,
};

/** B-04f / B-04g Simple LOD colour of a ripe crop marker. */
export const CROP_SIMPLE_COLOURS: Readonly<Record<GrowingCropId, string>> = {
  rice: PALETTE.riceRipe,
  sweetPotato: PALETTE.potatoSkin,
};

/** B-06 Simple LOD: s/2 square marker colour per ground resource group. */
export const RESOURCE_GROUP_SIMPLE_COLOURS: Readonly<Record<GroundResourceGroup, string>> = {
  wood: '#9C6838',
  stone: '#8A8E8C',
  steel: '#8B969E',
  rawFood: '#A8386B',
  meal: '#E88A38',
  parts: '#D4A53B',
};
