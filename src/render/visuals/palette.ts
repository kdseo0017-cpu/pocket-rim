/**
 * Canvas colour constants of the in-game visuals (ARCH-16). Hex / rgba strings only; no geometry or balance values
 * live here. Every colour a drawer in src/render/visuals uses comes from this file (no colour literal elsewhere).
 *
 * v4.0 tokens (UPPER-case hex): ART_PIPELINE.md v4.0 + art master DB v4.0 (B-01~B-04, B-06~B-08, director-confirmed
 * 2026-12-05) — no-outline 2.5D (top light face + darker side + ground shadow), top-left light / bottom-right shadow.
 * Non-art tokens (lower-case hex): UI overlays (indoor tint, wire, roof, blueprint, designation, preview, selection, path,
 * lenses, zone fills). The pre-v4.0 prototype art tokens (old rock / vein / ruin / tree / berry / crop / beam / hatch /
 * wall / door / facility / crate colours) were removed in PR-2.5B-1 phase 2.
 *
 * PR-2.5B-2 (B-05 v3.4 composite colonist, master DB v4.0 "유닛 공통" + Block 3): the unit tokens (units are the only
 * outlined art: PALETTE.unitOutline) and the appearance palettes SHIRT / PANTS / SKIN / HAIR / HAT_PALETTES.
 * Two-step cell shading: every appearance entry is a { base, shade } pair. [F] DB values: unit common tokens, the 16 shirt
 * bases, the silver hair pair #96938C / #6E6B65 and the end points of the pants (#4C5144 ~ #3E473D) and skin
 * (#E8C09B ~ #D4A57E) ranges. [T] Claude interpretation (1단계, director confirmation pending): shades = base x 0.73 per
 * channel (the ratio of the DB silver pair; skin x 0.86 for a softer face), the 6 pants / 4 skin tones linearly
 * interpolated between the DB end points, the other 7 hair colours, the 8 hat colours and the effect / emote / tool /
 * gear tokens.
 */

import type { BuildingKindId, GrowingCropId } from '../../sim/map/types';
import type { ItemKindId } from '../../sim/items/types';
import type { GroundResourceGroup, TileObjectId, UnitTone } from '../types';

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
  /**
   * Antigravity pre-reviewed basalt palette (PR-W3-0 stage 2): indestructible host rock, darker and colder than the
   * mineable rock hill so the band, the canyon walls and the east protrusion read as "cannot be mined".
   */
  bedrockTop: '#3A3F42',
  bedrockSide: '#25292B',
  bedrockHi: '#586064',
  bedrockSimple: '#353A3D',
  /** PR-W3-1 [T] placeholder Simple-LOD colour of the 2x2 combat locker until its art (PR-W3-3 / D-02). */
  bedrockTopAlt: '#353A3D',
  bedrockTopDeep: '#2E3336',
  bedrockRidge: '#464D51',
  bedrockRidgePeak: '#677075',
  bedrockSideEast: '#2B3033',
  bedrockSideDeep: '#1C1F21',
  bedrockFault: '#202426',
  bedrockFaultHi: '#4D5559',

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
  // UI overlays and colonist / unit tokens (non-art; see the file comment)
  // ---------------------------------------------------------------------------------------------------------------
  indoorTint: 'rgba(214, 168, 96, 0.16)',

  /** Dead colonist cross stroke (units.ts, PR-2.5B-2 scope). */
  hazardBlack: '#22221f',

  wire: '#2b2b2b',

  roofHatch: 'rgba(30, 28, 24, 0.15)',

  blueprintFill: 'rgba(70, 130, 220, 0.28)',
  blueprintStroke: '#4b86dc',

  designationMine: '#e08a2c',
  designationChop: '#4faa5a',
  designationDeconstruct: '#9a6fd0',
  designationDemolish: '#d24a4a',

  // CoC build UI (director 2026-12-13): paint-tool preview cyan = valid (wall / wire line handles share it), red = not.
  previewValidFill: 'rgba(60, 210, 232, 0.30)',
  previewValidStroke: '#3fd6ea',
  previewInvalidFill: 'rgba(210, 70, 70, 0.32)',
  previewInvalidStroke: '#e04848',
  // PR-S S2: rampart / gate preview outward (crenel) band — warm amber, readable on the cyan valid fill.
  previewOutward: '#ffb02e',

  // CoC build UI: facility placement floor (deep green / deep red, fill alpha ~0.5 + crisp border).
  placementValidFill: 'rgba(28, 150, 62, 0.5)',
  placementValidStroke: '#52e888',
  placementInvalidFill: 'rgba(186, 28, 28, 0.5)',
  placementInvalidStroke: '#ff5c5c',
  placementValidRim: 'rgba(24, 160, 64, 0.85)',
  placementInvalidRim: 'rgba(196, 30, 30, 0.85)',
  // CoC build UI arrow handles: green move arrows (placement), cyan extend arrows (wall / wire line), dark rims.
  handleMove: '#46e070',
  handleMoveRim: '#0f3d1d',
  handleExtend: '#4fe0f2',
  handleExtendRim: '#0b3440',
  // CoC build UI [줄 선택] picked line.
  lineHighlightFill: 'rgba(255, 238, 160, 0.30)',
  lineHighlightStroke: '#fff1a8',
  // CoC build UI shared range circle (white, no glow).
  rangeFill: 'rgba(255, 255, 255, 0.12)',
  rangeStroke: 'rgba(255, 255, 255, 0.95)',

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
  lensLabelText: '#ffffff',
  lensLabelOutline: 'rgba(20, 20, 20, 0.85)',

  // ---------------------------------------------------------------------------------------------------------------
  // PR-2.5B-2 (B-05 v3.4) — unit common tokens (DB "유닛 공통": OUTLINE_COL / eye / workingArc / gunMetal / muzzleFlash /
  // downMark). The 1.5~2 px outline is for units only (facilities / natural objects have none).
  // ---------------------------------------------------------------------------------------------------------------
  unitOutline: '#2A211C',
  unitEye: '#241B16',
  /** Spinning arc of a working colonist (kept from week 1, v3.4 colour). */
  workingArc: '#F2982E',
  /** Week 3 combat (C-02) weapon metal / muzzle flash; reserved here with the other DB unit tokens. */
  gunMetal: '#2B2F33',
  muzzleFlash: '#FFE680',
  /** Incapacitated colonist '+' mark (replaces the week-1 lifeMark). */
  downMark: '#E03838',
  /** Incapacitated body (detailed torso / simplified circle, DB Simple LOD "쓰러짐 #8B8B8B"). */
  incapacitated: '#8B8B8B',
  /** Dead body (detailed torso / simplified circle); its 'x' mark is PALETTE.hazardBlack. */
  dead: '#4a4a4a',

  // [T] liveliness effects (DB "생동감 연출"): foot dust (s >= art.footDustMinTilePx), cold breath / blush, hot sweat.
  unitDust: 'rgba(176,156,116,0.55)',
  unitBreath: 'rgba(236,244,248,0.82)',
  unitBlush: 'rgba(226,120,110,0.55)',
  unitSweat: '#7CC6EE',
  // [T] gear: goggles / glasses lens, toolbelt / sling leather, shoulder patch, bandaid, freckles.
  unitLens: '#9CC9D6',
  unitLeather: '#6B4E36',
  unitPatch: '#C2A04A',
  unitBandaid: '#E8C9A0',
  unitFreckle: 'rgba(150,92,62,0.55)',
  // [T] four-mood vector emotes (never text): optional bubble backing + one mark colour per mood ('calm' draws none).
  emoteBubble: '#F4EFE4',
  emoteHappy: '#F2C94C',
  emoteTired: '#8FA8C8',
  emoteAlert: '#FF6A3D',
  // [T] job tools (s >= art.toolMinTilePx): only the tool drawing uses these four tokens.
  toolHandle: '#8A5A32',
  toolMetal: '#8E979C',
  toolMetalDark: '#4D555A',
  toolCan: '#4F8A6E',

  // ---------------------------------------------------------------------------------------------------------------
  // PR-W3-3A combat visuals [T] (Claude, ART_PIPELINE v4.0 style — director confirmation pending): raiders are units
  // (outlined with unitOutline, two-step cell shading, dot eyes); defence structures / locker / radar / debris are
  // no-outline 2.5D (top face + darker side). Juice / smoke / blood / overlay tokens are effects (non-art).
  // ---------------------------------------------------------------------------------------------------------------
  /** Raider balaclava + the skin strip of the eyes (the dot eyes are unitEye). */
  raiderMask: '#3B3532',
  raiderMaskShade: '#2A2522',
  raiderEyeBand: '#C9A27E',
  /** Hostile identification armband (every raider line). */
  raiderBand: '#C2342B',
  raiderPants: '#3A3631',
  raiderPantsShade: '#2A2723',
  raiderShooterCoat: '#7D6A48',
  raiderShooterShade: '#5B4D34',
  raiderAssaultPlate: '#5A6067',
  raiderAssaultShade: '#41464B',
  raiderAssaultVisor: '#F08A24',
  raiderSupportCoat: '#4F6B66',
  raiderSupportShade: '#3A4E4A',
  raiderPack: '#6B5A44',
  raiderPackShade: '#4C3F30',
  raiderVagrantCoat: '#7A5A3E',
  raiderVagrantShade: '#59412D',
  raiderCommanderCoat: '#6B2E2E',
  raiderCommanderShade: '#4E2121',
  raiderBeret: '#2E2A28',
  raiderAntenna: '#9AA0A6',
  /** Commander red beacon (blinking with env.timeMs). */
  raiderBeacon: '#FF3B30',
  raiderBeaconGlow: 'rgba(255,59,48,0.35)',
  /** Enemy HP bar: dark back plate + hostile red fill; the commander's bar has the gold rim. */
  enemyHpBack: 'rgba(20,16,14,0.78)',
  enemyHpFill: '#E0533C',
  enemyHpRim: '#F2C94C',
  /** EMP disruption crackle (CMB-22 disrupt, tick < disruptedUntilTick). */
  empSpark: '#7FF3FF',
  empSparkCore: '#E8FDFF',
  /** Simple LOD raider body / commander body. */
  enemySimple: '#C2493A',
  enemyCommanderSimple: '#8E2C2C',
  /** MAP-56 sandbag (C-01 v1.1 passable cover): burlap bags, 4-way connected. */
  sandbagTop: '#C6AD82',
  sandbagSide: '#9B825B',
  sandbagSeam: '#755F3F',
  sandbagCrevice: '#755F3F',
  sandbagHi: '#DFCAA4',
  sandbagSand: '#E4D4AF',
  sandbagTear: '#524028',
  /** MAP-56 barricade (C-01 v1.1 reinforced barricade): steel-faced 4-way connected block + amber tactical stripe. */
  barricadeTop: '#8C948F',
  barricadePlate: '#737B76',
  barricadeSide: '#4D534F',
  barricadeBase: '#383D3A',
  barricadeHi: '#B4BCB6',
  barricadeRivet: '#A8ADA4',
  barricadeStripe: '#C99A44',
  barricadeStripeDark: '#2B2A27',
  /**
   * PR-S S2 MAP-81 rampart / gate grey box (until the S3 art): one colour family per material tier (MAP-75 wood ·
   * wood + stone · stone + steel) — top (walkway / leaf), front face, crenel band (outward edges), tier ticks.
   */
  fortWoodTop: '#8A6A45',
  fortWoodSide: '#563E27',
  fortWoodCrenel: '#B08A5C',
  fortStoneTop: '#8F8D87',
  fortStoneSide: '#55534E',
  fortStoneCrenel: '#B9B6AE',
  fortSteelTop: '#7A8994',
  fortSteelSide: '#45515A',
  fortSteelCrenel: '#AEBDC8',
  fortTick: '#1F1D1A',
  /** Gate passage floor (ground level) and the gate leaf (dark door, tier-coloured brace). */
  gateFloor: '#3D3934',
  gateLeaf: '#2A2622',
  sandbagSimple: '#B89F74',
  barricadeSimple: '#878E89',
  rampartWoodSimple: '#7E6040',
  rampartStoneSimple: '#87857F',
  rampartSteelSimple: '#73828D',
  gateSimple: '#3D3934',
  /** MAP-58 2x4 combat locker: olive steel cabinets + an ammo crate. */
  lockerTop: '#6B7A5E',
  lockerSide: '#46513D',
  lockerDoor: '#5C6A50',
  lockerVent: '#2F3629',
  lockerCrate: '#5A4A2E',
  lockerStencil: '#D9C27A',
  /** MAP-58 alarm radar: mast + rotating dish + warning lamp. */
  radarMast: '#8C9289',
  radarDish: '#D9DDD6',
  radarDishShade: '#9EA39B',
  radarLamp: '#FF3B30',
  radarSweep: 'rgba(120,240,150,0.5)',
  radarSimple: '#9AA59A',
  /** MAP-57 combat debris (C-01 v1.1 rubble cover): broken concrete + rebar + dust. */
  debrisChunk: '#85837A',
  debrisChunkHi: '#9E9B92',
  debrisChunkDark: '#52504A',
  debrisStone: '#6E7270',
  debrisRebar: '#8F4D2F',
  debrisAsh: 'rgba(42,38,32,0.30)',
  debrisSimple: '#7A7972',
  /** CMB-53 tactical smoke screen (C-01 v1.1 layered puffs + dashed radius ring + canister). */
  smokePuff: 'rgba(204,208,204,0.40)',
  smokePuffDark: 'rgba(136,142,138,0.34)',
  tacticalSmokeHi: '#E0E5DF',
  tacticalSmokeMid: '#B6BEB5',
  tacticalSmokeLow: '#899289',
  tacticalSmokeRing: 'rgba(224,230,222,0.50)',
  canisterBody: '#474D46',
  canisterBand: '#C9A449',
  /** C-01 v1.1 dust smoke & repair-lock feedback. */
  dustSmokeHi: '#E2D6BC',
  dustSmokeMid: '#C4B391',
  dustSmokeLow: '#9C8B6A',
  repairLockPulse: '#E87A35',
  /** Small blood dots under a bleeding colonist (HLT bleed rate > 0). */
  blood: '#8E1F1F',
  bloodFresh: '#B52A2A',
  /** ORD-30 formation slot marker. */
  formationSlot: 'rgba(242,201,76,0.92)',
  formationSlotFill: 'rgba(242,201,76,0.16)',
  /**
   * CMB-51 base-support aim ring (cyan = discharge, red = cannot fire). CoC build UI (2026-12-13): hollow — interior
   * alpha <= 0.06, bright core line + wide faint glow.
   */
  aimRing: 'rgba(150,240,255,1)',
  aimGlow: 'rgba(70,220,255,0.28)',
  aimFill: 'rgba(90,230,255,0.05)',
  aimInvalid: 'rgba(255,110,90,1)',
  aimInvalidGlow: 'rgba(240,70,50,0.3)',
  aimInvalidFill: 'rgba(240,80,60,0.05)',
  /** Juice + C-02b combat VFX tokens. */
  tracerColonist: '#FFE680',
  tracerEnemy: '#FF7A4D',
  hitFlash: 'rgba(255,255,255,0.88)',
  impactSpark: '#FFD27A',
  missDust: 'rgba(176,156,116,0.6)',
  empRing: 'rgba(90,230,255,0.9)',
  empRingFill: 'rgba(90,230,255,0.12)',
  breachFlash: '#FFB347',
  breachSmoke: 'rgba(70,64,58,0.55)',
  killPop: '#F2EDE1',

  // ---------------------------------------------------------------------------------------------------------------
  // PR-W3-3V — C-02a/b/c Drive art tokens (2-step cel-shaded enemies, glowing VFX, basalt rim shadow)
  // ---------------------------------------------------------------------------------------------------------------
  c02SkinBase: '#D9B89C',
  c02SkinShade: '#B89274',
  c02CharcoalLight: '#494C52',
  c02CharcoalBase: '#34363B',
  c02CharcoalShade: '#232428',
  c02IronHi: '#7C828A',
  c02IronBase: '#575C63',
  c02IronShade: '#393D42',
  c02RustLight: '#6F5041',
  c02RustBase: '#543A2E',
  c02RustShade: '#3B2820',
  c02PonchoLight: '#7D604D',
  c02PonchoBase: '#634A3B',
  c02PonchoShade: '#473429',
  c02CrimsonBright: '#D93B3B',
  c02CrimsonBase: '#B52C2C',
  c02CrimsonShade: '#7D1D1D',
  c02VisorGlow: '#FF4D4D',
  c02AmberBright: '#FFB636',
  c02AmberCore: '#FFE08A',
  c02DustLight: '#B0A08E',
  c02DustBase: '#8C7B6A',
  c02MuzzleWhite: '#FFFDF2',
  c02MuzzleCore: '#FFE680',
  c02MuzzleOuter: '#FF9E2C',
  c02TracerCore: '#FFF8DC',
  c02TracerBody: '#FFD25A',
  c02TracerGlow: 'rgba(255,198,72,0.36)',
  c02TracerEnemyCore: '#FFE3D6',
  c02TracerEnemyGlow: 'rgba(255,102,48,0.36)',
  c02EmCore: '#E6FFFD',
  c02EmCyan: '#3EE8E0',
  c02EmTeal: '#159994',
  c02EmGlow: 'rgba(62,232,224,0.28)',
  bedrockRimShadow: 'rgba(18,21,23,0.34)',
  bedrockRimShadowSoft: 'rgba(18,21,23,0.16)',

  // ---------------------------------------------------------------------------------------------------------------
  // PR-W3-3V — organic terrain macro-variation, biome edges and canyon trail dusting
  // ---------------------------------------------------------------------------------------------------------------
  soilPatchWarm: 'rgba(128,118,62,0.14)',
  soilPatchCool: 'rgba(54,78,44,0.15)',
  soilPatchDry: 'rgba(146,126,82,0.13)',
  soilGrassHi: 'rgba(116,144,68,0.44)',
  soilMossPatch: 'rgba(62,96,48,0.22)',
  soilPebbleDark: 'rgba(68,70,56,0.26)',
  rockStrataLight: 'rgba(156,162,160,0.13)',
  rockStrataDark: 'rgba(52,56,58,0.16)',
  rockCrack: 'rgba(42,46,48,0.28)',
  rockScree: 'rgba(92,96,94,0.36)',
  terrainEdgeSoil: 'rgba(97,106,67,0.82)',
  terrainEdgeSoilShade: 'rgba(72,82,48,0.45)',
  canyonTrailDust: 'rgba(138,128,104,0.22)',
  canyonTrailRut: 'rgba(78,74,64,0.20)',

  // ---------------------------------------------------------------------------------------------------------------
  // Legacy week-1 colonist tokens. `colonist` stays for the start-setup cards (StartSetup.tsx, D-02);
  // colonistOutline / lifeMark were retired in PR-2.5B-2 phase 2.
  // ---------------------------------------------------------------------------------------------------------------
  colonist: ['#e0b070', '#7fb3d5', '#c98f8f', '#9fc87f', '#b39ddb', '#e6c86e'],
} as const;

/**
 * B-05 16 free shirt colours (DB Block 3 SHIRT_PALETTES order: 올리브 · 샌드 · 슬레이트 · 테라코타 · 머스타드 · 세이지 ·
 * 인디고 · 오트밀 · 러스트 · 플럼브라운 · 포레스트 · 데님그레이 · 카키그린 · 더스티블루 · 코코아 · 페일민트). Colour and job are
 * fully separate; a squad of <= 16 never shares one (ColonistAppearance).
 */
export const SHIRT_PALETTES: readonly UnitTone[] = [
  { base: '#768F54', shade: '#56683D' },
  { base: '#9D8262', shade: '#735F48' },
  { base: '#5A7889', shade: '#425864' },
  { base: '#A65E4A', shade: '#794536' },
  { base: '#B89348', shade: '#866B35' },
  { base: '#5E8A7A', shade: '#456559' },
  { base: '#55648A', shade: '#3E4965' },
  { base: '#B8AD98', shade: '#867E6F' },
  { base: '#965232', shade: '#6E3C24' },
  { base: '#805660', shade: '#5D3F46' },
  { base: '#44664A', shade: '#324A36' },
  { base: '#69737A', shade: '#4D5459' },
  { base: '#7B7E5B', shade: '#5A5C42' },
  { base: '#6E8599', shade: '#506170' },
  { base: '#6E584B', shade: '#504037' },
  { base: '#819C8A', shade: '#5E7265' },
];

/** B-05 six trouser tones: DB range #4C5144 ~ #3E473D, linearly interpolated [T]. */
export const PANTS_PALETTES: readonly UnitTone[] = [
  { base: '#4C5144', shade: '#373B32' },
  { base: '#494F43', shade: '#353A31' },
  { base: '#464D41', shade: '#33382F' },
  { base: '#444B40', shade: '#32372F' },
  { base: '#41493E', shade: '#2F352D' },
  { base: '#3E473D', shade: '#2D342D' },
];

/** B-05 four skin tones: DB range #E8C09B ~ #D4A57E, linearly interpolated [T]; shade x 0.86 [T]. */
export const SKIN_PALETTES: readonly UnitTone[] = [
  { base: '#E8C09B', shade: '#C8A585' },
  { base: '#E1B791', shade: '#C29D7D' },
  { base: '#DBAE88', shade: '#BD9675' },
  { base: '#D4A57E', shade: '#B68E6C' },
];

/** B-05 eight hair colours: the DB silver pair (last) + seven [T] natural tones. */
export const HAIR_PALETTES: readonly UnitTone[] = [
  { base: '#2E2622', shade: '#221C19' },
  { base: '#4B3427', shade: '#37261C' },
  { base: '#6E4C33', shade: '#503725' },
  { base: '#8C4A2F', shade: '#663622' },
  { base: '#B0673A', shade: '#804B2A' },
  { base: '#9C7752', shade: '#72573C' },
  { base: '#C9A86E', shade: '#937B50' },
  { base: '#96938C', shade: '#6E6B65' },
];

/** B-05 eight hat colours (beanie · cap · bandana · goggles strap · hardhat, and the cold scarf) [T]. */
export const HAT_PALETTES: readonly UnitTone[] = [
  { base: '#C9A23F', shade: '#93762E' },
  { base: '#D9772E', shade: '#9E5722' },
  { base: '#A8483A', shade: '#7B352A' },
  { base: '#4E6F8C', shade: '#395166' },
  { base: '#5C7A4A', shade: '#435936' },
  { base: '#7A5068', shade: '#593A4C' },
  { base: '#D8D0BC', shade: '#9E9889' },
  { base: '#45494C', shade: '#323537' },
];

/**
 * Per-item colour of a CARRIED resource (the hauling marker above a colonist's head). PR-2.5B-2: aligned with the v4.0
 * B-06 ground resource tokens (DB "RESOURCE_COLOURS (6그룹)"): wood / stone / steel = the stack body colours, parts = its
 * brass bolt, raw food = the produce colour, meals = stew / tray / green of the meal group.
 */
export const RESOURCE_COLOURS: Readonly<Record<ItemKindId, string>> = {
  wood: PALETTE.resWood,
  stone: PALETTE.resStone,
  steel: PALETTE.resSteel,
  parts: PALETTE.facRulerYellow,
  // PHASE-1 COMPILE STUB (PR-W3-2A): placeholder colours until the visual pass.
  textile: PALETTE.facRulerYellow,
  rice: PALETTE.riceRipe,
  sweetPotato: PALETTE.potatoSkin,
  wildBerry: PALETTE.berryRed,
  simpleMeal: PALETTE.facStewWarm,
  fineMeal: '#E88A38',
  preservedMeal: '#5CA650',
  emergencySmoke: PALETTE.facRulerYellow,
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
  combatLocker: PALETTE.lockerTop,
  alarmRadar: PALETTE.radarSimple,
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
  bedrock: PALETTE.bedrockSimple,
  debris: PALETTE.debrisSimple,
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

/** One '#RRGGBB' / 'rgba(r,g,b,a)' token -> [r, g, b, a] (0..255 channels, alpha 0..1). */
function parseToken(token: string): readonly [number, number, number, number] {
  const hex = /^#([0-9a-fA-F]{6})$/.exec(token);
  if (hex !== null) {
    const v = parseInt(hex[1] as string, 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255, 1];
  }
  const rgba = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(token.replace(/\s+/g, ''));
  if (rgba === null) throw new Error(`paletteToken: ${token}`);
  return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), Number(rgba[4])];
}

/** '#RRGGBB' of `top` (any token, its alpha) painted over the opaque `base` token (rounded per channel). */
function paintedOver(top: string, base: string): string {
  const t = parseToken(top);
  const b = parseToken(base);
  const a = t[3];
  const channel = (k: 0 | 1 | 2): string =>
    Math.round(t[k] * a + b[k] * (1 - a))
      .toString(16)
      .padStart(2, '0');
  return `#${channel(0)}${channel(1)}${channel(2)}`.toUpperCase();
}

/** '#RRGGBB' of a token's colour with its alpha dropped. */
function opaqueOf(token: string): string {
  const [r, g, b] = parseToken(token);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/**
 * Day-2 `?renderer=gl` spike (plan 4-A) colour tokens of the WebGL2 world layer, '#RRGGBB' only (parsed to linear-free
 * 0..1 floats by src/render/gl). Rock / floor / glow tokens follow the bake palette (tools/art/studio/palette.py) so
 * the shader-drawn ground meets the baked sprites; effect tokens reuse the PALETTE combat colours.
 * [T] Claude proposal (spike): the olive soil set, the light tones, the bake ground-shadow tint (compose.shade_ground
 * (0.56, 0.47, 0.53)) and the void colour outside the map.
 * W0, director's PR #44 review (2026-12-12): the bare rock floor (terrain 'rockFloor' = barren, unfarmable land) keeps
 * the PR #41 bake 'dirt' red-brown set; the frozen 2D rockFloor grey family (base + the strata / scree overlays
 * composited over it, as the 2D renderer paints them) is only the grey rock-dust seasoning next to shader rock
 * (GlRendererConfig.ground.rockFloorGreyMix). Steel veins keep the PR #41 blue-grey blotch colour and take their iron
 * streak / glint / rust colours from the 2D vein materials (iron crystal, its highlight, oxide).
 */
export const GL_PALETTE = {
  void: '#1B1614',
  dirt: '#A8694B',
  dirtDark: '#8E553F',
  dirtLight: '#BD7C59',
  dirtPebble: '#6F4A3A',
  dirtGrass: '#8F7F4E',
  rockFloor: PALETTE.rockFloor,
  rockFloorDark: paintedOver(PALETTE.rockStrataDark, PALETTE.rockFloor),
  rockFloorLight: paintedOver(PALETTE.rockStrataLight, PALETTE.rockFloor),
  rockFloorPebble: paintedOver(PALETTE.rockScree, PALETTE.rockFloor),
  soil: '#7D6A45',
  soilDark: '#665634',
  soilLight: '#8F7D52',
  soilGrass: '#7F8A48',
  rock: '#5B4C46',
  rockDark: '#3C3330',
  rockLight: '#7A675D',
  steelVein: '#7F8C96',
  veinDark: PALETTE.ironCrystal,
  veinHi: PALETTE.ironCrystalHi,
  veinOxide: opaqueOf(PALETTE.ironOxide),
  floorTile: '#BCB9B1',
  floorSeam: '#A5A29A',
  shadowTint: '#8F7887',
  outline: PALETTE.unitOutline,
  glowCyan: '#52E4FF',
  glowCore: '#B4F6FF',
  lightWarm: '#FFC873',
  lightCool: '#8FD8FF',
  lightHazard: '#FF8A3D',
  lightAlarm: '#FF4A3A',
  muzzle: PALETTE.muzzleFlash,
  tracerColonist: PALETTE.tracerColonist,
  tracerEnemy: PALETTE.tracerEnemy,
  emp: PALETTE.empSpark,
  empCore: PALETTE.empSparkCore,
  hpBack: '#18120F',
  hpFill: PALETTE.enemyHpFill,
  hpRim: PALETTE.enemyHpRim,
  blood: PALETTE.blood,
  hitFlash: '#FFFFFF',
} as const;

export type GlPaletteToken = keyof typeof GL_PALETTE;
