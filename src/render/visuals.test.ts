/**
 * PR-2.5B-1 detailed in-game visuals (VISUALS) — ART_PIPELINE.md v4.0 §3 + art master DB v4.0 rows B-01~B-04, B-06~B-08
 * (director-confirmed 2026-12-05). Canvas 2D calls are recorded through a fake context; positions go through an offset
 * projection so geometry computed without `env.projection` lands outside the expected box (ARCH-16).
 *
 * The confirmed palette / threshold values are pinned ONLY in the first describe block; every other test reads the
 * tokens by name (PALETTE.x) or the thresholds from VIEW_CONFIG.art.
 */

import { describe, expect, it } from 'vitest';
import { BUILD_CONFIG } from '../data/buildConfig';
import { MAP_CONFIG } from '../data/mapConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { ITEM_KIND_IDS } from '../sim/items/types';
import type { ItemKindId } from '../sim/items/types';
import { BUILDING_KIND_IDS, GROWING_CROP_IDS, ROTATIONS, STOCKPILE_PRIORITIES, TERRAIN_IDS } from '../sim/map/types';
import type { BuildingKindId, GrowingCropId, Rotation, StockpilePriority, ZoneKind } from '../sim/map/types';
import { getPowerRole } from '../sim/power';
import {
  countPrims,
  expectArtInvariants,
  expectInsideBox,
  finalLineDash,
  fullSignature,
  geometrySignature,
  paintedColours,
  paintedShapes,
  record,
  relativeGeometrySignature,
  screenBox,
  OFFSET_X,
  OFFSET_Y,
} from './testHelpers';
import type { CtxCall, Prim, Shape } from './testHelpers';
import type { FacilityLook, GroundResourceGroup, ZoneEdgeMask } from './types';
import { GROUND_RESOURCE_GROUPS, GROUND_RESOURCE_GROUP_BY_ITEM, TILE_OBJECT_IDS } from './types';
import { VISUALS } from './visuals';
import { zoneFill } from './visuals/lens';
import {
  CROP_SIMPLE_COLOURS,
  FACILITY_SIMPLE_COLOURS,
  OBJECT_SIMPLE_COLOURS,
  PALETTE,
  RESOURCE_GROUP_SIMPLE_COLOURS,
} from './visuals/palette';

const ART = VIEW_CONFIG.art;
const PX = 32;
const X0 = 4;
const Y0 = 6;

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('missing value');
  return value;
}

// ---------------------------------------------------------------------------------------------------------------------
// Confirmed values (single place)
// ---------------------------------------------------------------------------------------------------------------------

describe('PR-2.5B-1 confirmed v4.0 values (ART_PIPELINE v4.0 / art master DB v4.0) — the only place they are pinned', () => {
  it('palette: terrain / floor / shadow, structures and natural objects', () => {
    expect(PALETTE).toMatchObject({
      soil: '#616A43',
      soilAlt: '#5E6740',
      soilGrass: 'rgba(72,92,46,0.45)',
      soilPebble: 'rgba(130,134,114,0.34)',
      rockFloor: '#747877',
      rockFloorAlt: '#717574',
      tilledSoil: '#544330',
      tilledFurrow: '#423424',
      floorTile: '#B4AA96',
      floorGrout: '#918775',
      shadow: 'rgba(16,20,14,0.36)',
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
      steelVeinSimple: '#6D7B87',
      ruinSimple: '#8F897E',
    });
  });

  it('palette: landmarks (B-04h shelter hatch, B-04i orbital beam node)', () => {
    expect(PALETTE).toMatchObject({
      hatchCollar: '#7F847D',
      hatchTop: '#969C8B',
      hatchMid: '#787E6F',
      hatchSide: '#494E44',
      hatchDark: '#2D302B',
      amberGlow: '#FFA733',
      beamConcrete: '#8F9189',
      beamConcreteDark: '#53564F',
      beamGrid: '#2B2D2A',
      beamGridHi: '#474A45',
      beamCopper: '#B86E3B',
      beamVerdigris: '#5D9186',
      beamBeacon: '#F59829',
      beamSimplePad: '#525650',
      beamSimpleCore: '#F5B038',
    });
  });

  it('palette: facilities v1.6 (B-01~B-03)', () => {
    expect(PALETTE).toMatchObject({
      facSteelTop: '#949B93',
      facSteelSide: '#474D46',
      facIron: '#3A3E3B',
      facIronDark: '#252826',
      facCopper: '#C2743E',
      facBrass: '#C9A449',
      facBoltYellow: '#F5C83B',
      facAmberGlow: '#F59829',
      facOffTint: 'rgba(18,22,18,0.44)',
      facWarn: '#FF5126',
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
    });
  });

  it('palette: ground resources (B-06) and zone borders (B-07)', () => {
    expect(PALETTE).toMatchObject({
      resWood: '#7A4E27',
      resWoodCut: '#E2BE89',
      resStone: '#8A8E8C',
      resStoneDark: '#5A5E5C',
      resSteel: '#8B969E',
      resSteelDark: '#4E565C',
      zoneStockpileBorder: '#DDD0A4',
      zoneGrowingBorder: '#9ED474',
    });
  });

  it('Simple LOD colour maps', () => {
    expect(FACILITY_SIMPLE_COLOURS).toEqual({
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
    });
    expect(OBJECT_SIMPLE_COLOURS).toEqual({
      rockHill: '#7C8280',
      steelVein: '#6D7B87',
      ruin: '#8F897E',
      tree: '#446B36',
      berryBush: '#D93B3B',
      shelterHatch: '#969C8B',
    });
    expect(CROP_SIMPLE_COLOURS).toEqual({ rice: '#E8D27D', sweetPotato: '#A8386B' });
    expect(RESOURCE_GROUP_SIMPLE_COLOURS).toEqual({
      wood: '#9C6838',
      stone: '#8A8E8C',
      steel: '#8B969E',
      rawFood: '#A8386B',
      meal: '#E88A38',
      parts: '#D4A53B',
    });
  });

  it('B-06 item -> ground resource group mapping and the art thresholds', () => {
    expect(GROUND_RESOURCE_GROUP_BY_ITEM).toEqual({
      wood: 'wood',
      stone: 'stone',
      steel: 'steel',
      parts: 'parts',
      rice: 'rawFood',
      sweetPotato: 'rawFood',
      wildBerry: 'rawFood',
      simpleMeal: 'meal',
      fineMeal: 'meal',
      preservedMeal: 'meal',
    });
    expect(GROUND_RESOURCE_GROUPS).toEqual(['wood', 'stone', 'steel', 'rawFood', 'meal', 'parts']);
    expect(VIEW_CONFIG.art).toEqual({
      terrainDetailMinTilePx: 16,
      zoneBorderMinTilePx: 14,
      hatchLedMinRadiusPx: 1.8,
      simpleHatchLedPx: 2.5,
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Facilities (B-01~B-03)
// ---------------------------------------------------------------------------------------------------------------------

/** Master DB "크기·회전": the six kinds marked 회전 face their rotation; the other six are 고정. */
const ROTATING_KINDS: readonly BuildingKindId[] = ['battery', 'cooler', 'vent', 'bed', 'electricStove', 'researchBench'];
const FIXED_KINDS: readonly BuildingKindId[] = BUILDING_KIND_IDS.filter((k) => !ROTATING_KINDS.includes(k));

/** Master DB B-01~B-03 "확정 규격 요약": tokens each kind's running drawing must paint. */
const KEY_TOKENS: Readonly<Partial<Record<BuildingKindId, readonly string[]>>> = {
  powerPanel: [PALETTE.facBoltYellow], // B-01a large yellow bolt on the steel box
  woodGenerator: [PALETTE.facLogBark, PALETTE.facLogCut, PALETTE.facStackBand], // B-01b logs + chimney red band
  solarPanel: [PALETTE.facSolarCell, PALETTE.facSolarGrid], // B-01c navy 2x3 cell grid
  battery: [PALETTE.facBatteryBody], // B-01d
  cooler: [PALETTE.facCoolBlue], // B-02a
  heater: [PALETTE.facHeatCoil], // B-02b three orange coils
  vent: [PALETTE.facApplianceTop], // B-02c off-white frame
  bed: [PALETTE.facBedPillow, PALETTE.facBedBlanket], // B-02e pillow + olive blanket
  table: [PALETTE.facWoodTop], // B-02f warm wooden top
  electricStove: [PALETTE.facStoveTop, PALETTE.facStewWarm], // B-03a burner + stew pot
  researchBench: [PALETTE.facBoardLight, PALETTE.facPaperCream, PALETTE.facMeterNeedle], // B-03b
};

const STATE_TOKENS: readonly string[] = [PALETTE.facOffTint, PALETTE.facWarn, PALETTE.facBroken];

function fillRatioFor(kind: BuildingKindId, value: number): number | null {
  const role = getPowerRole(kind, SIM_CONFIG.power, SIM_CONFIG.build);
  return role === 'fuelGenerator' || role === 'battery' ? value : null;
}

function runningLook(kind: BuildingKindId, rotation: Rotation = 0): FacilityLook {
  return {
    rotation,
    enabled: true,
    powered: true,
    shed: false,
    broken: false,
    overdrive: false,
    fillRatio: fillRatioFor(kind, 1),
    working: false,
  };
}

function footprint(kind: BuildingKindId, rotation: Rotation): { readonly w: number; readonly h: number } {
  const size = BUILD_CONFIG.buildings[kind].size;
  return rotation % 2 === 1 ? { w: size.h, h: size.w } : { w: size.w, h: size.h };
}

function drawFacility(kind: BuildingKindId, over: Partial<FacilityLook> = {}, timeMs = 0, px = PX): CtxCall[] {
  const look: FacilityLook = { ...runningLook(kind, over.rotation ?? 0), ...over };
  const { w, h } = footprint(kind, look.rotation);
  return record(px, (env) => VISUALS.facility(env, X0, Y0, w, h, kind, look), timeMs);
}

const STATE_LOOKS: Readonly<Record<'running' | 'off' | 'overdrive' | 'broken', Partial<FacilityLook>>> = {
  running: {},
  off: { enabled: false },
  overdrive: { overdrive: true },
  broken: { broken: true },
};

describe('PR-2.5B-1 facilities v1.6 (B-01~B-03): no-outline 2.5D, 12 kinds, rotation, four signals', () => {
  it('every kind x rotation x state stays inside its rotated footprint (through the projection), palette colours only, no text / image / gradient / transform / shadowBlur', () => {
    for (const kind of BUILDING_KIND_IDS) {
      for (const rotation of ROTATIONS) {
        for (const [name, over] of Object.entries(STATE_LOOKS)) {
          for (const px of [12, PX]) {
            const calls = drawFacility(kind, { ...over, rotation }, 0, px);
            const label = `${kind} r${rotation} ${name} px${px}`;
            expectArtInvariants(calls, label);
            const { w, h } = footprint(kind, rotation);
            expectInsideBox(calls, screenBox(px, X0, Y0, w, h), label);
          }
        }
      }
    }
  });

  it('no placeholder box and no shadow of its own (Layer 3 casts the building shadow, ART_PIPELINE §3.4)', () => {
    for (const kind of BUILDING_KIND_IDS) {
      for (const over of Object.values(STATE_LOOKS)) {
        const colours = paintedColours(drawFacility(kind, over));
        for (const token of [PALETTE.facility, PALETTE.facilityBorder, PALETTE.shadow]) {
          expect(colours.has(token), `${kind} paints ${token}`).toBe(false);
        }
      }
    }
  });

  it('2.5D: every running facility paints at least two fill colours (top light face + darker side)', () => {
    for (const kind of BUILDING_KIND_IDS) {
      const fills = new Set(paintedShapes(drawFacility(kind)).filter((s) => s.op === 'fill').map((s) => s.colour));
      expect(fills.size, kind).toBeGreaterThanOrEqual(2);
    }
  });

  it('each kind paints its key v4.0 tokens (master DB B-01~B-03 spec summary)', () => {
    for (const [kind, tokens] of Object.entries(KEY_TOKENS) as [BuildingKindId, readonly string[]][]) {
      const colours = paintedColours(drawFacility(kind));
      for (const token of tokens) expect(colours.has(token), `${kind} paints ${token}`).toBe(true);
    }
  });

  it('the 12 kinds are told apart by shape, not only colour: kinds sharing a footprint size draw different geometry', () => {
    const byKind = new Map(BUILDING_KIND_IDS.map((kind) => [kind, drawFacility(kind)] as const));
    expect(new Set([...byKind.values()].map(fullSignature)).size).toBe(BUILDING_KIND_IDS.length);
    for (const a of BUILDING_KIND_IDS) {
      for (const b of BUILDING_KIND_IDS) {
        if (a >= b) continue;
        const fa = footprint(a, 0);
        const fb = footprint(b, 0);
        if (fa.w !== fb.w || fa.h !== fb.h) continue;
        expect(geometrySignature(must(byKind.get(a))), `${a} vs ${b}`).not.toBe(geometrySignature(must(byKind.get(b))));
      }
    }
  });

  it('four signals: running / off / overdrive / broken draw four different pictures with their state colours', () => {
    for (const kind of BUILDING_KIND_IDS) {
      const pictures = Object.fromEntries(
        Object.entries(STATE_LOOKS).map(([name, over]) => [name, drawFacility(kind, over)] as const),
      ) as Record<keyof typeof STATE_LOOKS, CtxCall[]>;
      expect(new Set(Object.values(pictures).map(fullSignature)).size, kind).toBe(4);
      const running = paintedColours(pictures.running);
      for (const token of STATE_TOKENS) expect(running.has(token), `${kind} running paints ${token}`).toBe(false);
      expect(paintedColours(pictures.off).has(PALETTE.facOffTint), `${kind} off`).toBe(true);
      expect(paintedColours(pictures.overdrive).has(PALETTE.facWarn), `${kind} overdrive`).toBe(true);
      expect(paintedColours(pictures.broken).has(PALETTE.facBroken), `${kind} broken`).toBe(true);
    }
  });

  it('off covers every cause: switched off, unpowered or shed all paint the blackout tint', () => {
    for (const kind of BUILDING_KIND_IDS) {
      for (const over of [{ enabled: false }, { powered: false }, { shed: true }] as const) {
        expect(paintedColours(drawFacility(kind, over)).has(PALETTE.facOffTint), `${kind} ${JSON.stringify(over)}`).toBe(true);
      }
    }
  });

  it('overdrive pulses with env.timeMs (the wood generator in overdrive is not a still picture)', () => {
    const pictures = [0, 137, 411, 777, 1234].map((t) => fullSignature(drawFacility('woodGenerator', { overdrive: true }, t)));
    expect(new Set(pictures).size).toBeGreaterThan(1);
  });

  it('rotation: the six 회전 kinds draw four different facings; the six 고정 kinds (square footprints) look the same for every rotation', () => {
    expect(ROTATING_KINDS.every((k) => BUILDING_KIND_IDS.includes(k))).toBe(true);
    for (const kind of ROTATING_KINDS) {
      const pictures = ROTATIONS.map((rotation) => fullSignature(drawFacility(kind, { rotation })));
      expect(new Set(pictures).size, kind).toBe(4);
    }
    for (const kind of FIXED_KINDS) {
      const size = BUILD_CONFIG.buildings[kind].size;
      expect(size.w, `${kind} is square`).toBe(size.h);
      const pictures = ROTATIONS.map((rotation) => fullSignature(drawFacility(kind, { rotation })));
      expect(new Set(pictures).size, kind).toBe(1);
    }
  });

  it('B-01b wood generator: the log count follows the fuel (fillRatio)', () => {
    const logs = [0, 0.25, 0.5, 0.75, 1].map((fillRatio) =>
      countPrims(drawFacility('woodGenerator', { fillRatio }), [PALETTE.facLogCut], ['arc', 'ellipse', 'rect']),
    );
    for (let i = 1; i < logs.length; i++) expect(must(logs[i]), `logs ${logs.join(',')}`).toBeGreaterThanOrEqual(must(logs[i - 1]));
    expect(must(logs[4])).toBeGreaterThan(must(logs[0]));
  });

  it('B-01d battery: the 4-cell charge gauge lights 0 cells when empty, 4 when full, never fewer as the charge grows', () => {
    const lit = (fillRatio: number): number =>
      countPrims(drawFacility('battery', { fillRatio }), [PALETTE.facBatteryOk, PALETTE.facBatteryLow], ['rect']);
    const counts = [0, 0.25, 0.5, 0.75, 1].map(lit);
    expect(counts[0], `cells ${counts.join(',')}`).toBe(0);
    expect(counts[4], `cells ${counts.join(',')}`).toBe(4);
    for (let i = 1; i < counts.length; i++) expect(must(counts[i])).toBeGreaterThanOrEqual(must(counts[i - 1]));
  });

  it('working: the electric stove and the research bench show the colonist at work (stew steam / active bench)', () => {
    for (const kind of ['electricStove', 'researchBench'] as const) {
      expect(fullSignature(drawFacility(kind, { working: true })), kind).not.toBe(fullSignature(drawFacility(kind, { working: false })));
    }
  });

  it('B-01a / B-08: the power panel is a facility; the outdoor wire stays its own registry drawer', () => {
    expect(VISUALS.wire).not.toBe(VISUALS.facility);
    const wire = record(PX, (env) => VISUALS.wire(env, X0, Y0));
    const panel = drawFacility('powerPanel');
    expect(fullSignature(wire)).not.toBe(fullSignature(panel));
    expect(paintedColours(wire).has(PALETTE.facBoltYellow)).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Basic structures (B-08)
// ---------------------------------------------------------------------------------------------------------------------

describe('PR-2.5B-1 basic structures (B-08): 2.5D wall and wooden door', () => {
  const draw = (kind: 'wall' | 'door', px = PX): CtxCall[] => record(px, (env) => must(VISUALS.buildings[kind])(env, X0, Y0));

  it('wall paints wallTop + wallSide, door paints doorTop + doorSide, inside the tile, palette only, no legacy tokens', () => {
    const expected = { wall: [PALETTE.wallTop, PALETTE.wallSide], door: [PALETTE.doorTop, PALETTE.doorSide] } as const;
    const legacy = [PALETTE.wall, PALETTE.wallBevel, PALETTE.wallDark, PALETTE.door, PALETTE.doorDark, PALETTE.shadow];
    for (const kind of ['wall', 'door'] as const) {
      for (const px of [12, PX]) {
        const calls = draw(kind, px);
        expectArtInvariants(calls, `${kind} px${px}`);
        expectInsideBox(calls, screenBox(px, X0, Y0, 1, 1), `${kind} px${px}`);
        const colours = paintedColours(calls);
        for (const token of expected[kind]) expect(colours.has(token), `${kind} paints ${token}`).toBe(true);
        for (const token of legacy) expect(colours.has(token), `${kind} paints legacy ${token}`).toBe(false);
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Natural objects (B-04a~g)
// ---------------------------------------------------------------------------------------------------------------------

const LEGACY_OBJECT_TOKENS: readonly string[] = [
  PALETTE.rockHill,
  PALETTE.rockHillLight,
  PALETTE.steelVein,
  PALETTE.steelVeinLight,
  PALETTE.ruin,
  PALETTE.ruinDark,
  PALETTE.treeTrunk,
  PALETTE.berryBush,
  PALETTE.berry,
  PALETTE.shelterSteel,
  PALETTE.hazardYellow,
  PALETTE.shadow,
];

describe('PR-2.5B-1 natural objects (B-04a~e) and crops (B-04f/g)', () => {
  const drawObject = (id: (typeof TILE_OBJECT_IDS)[number], px = PX, timeMs = 0): CtxCall[] =>
    record(px, (env) => VISUALS.objects[id](env, X0, Y0), timeMs);

  it('every tile object and the regrowing bush: inside the tile, palette only, no legacy tokens, no shadow of its own', () => {
    const drawers: Array<[string, (px: number) => CtxCall[]]> = [
      ...TILE_OBJECT_IDS.map((id) => [id, (px: number) => drawObject(id, px)] as [string, (px: number) => CtxCall[]]),
      ['berryBushRegrowing', (px: number) => record(px, (env) => VISUALS.berryBushRegrowing(env, X0, Y0))],
    ];
    for (const [name, draw] of drawers) {
      // From 20 px per tile (the hatch LED keeps a 1.8 px minimum radius, see B-04h below).
      for (const px of [20, PX]) {
        const calls = draw(px);
        expectArtInvariants(calls, `${name} px${px}`);
        expectInsideBox(calls, screenBox(px, X0, Y0, 1, 1), `${name} px${px}`);
        const colours = paintedColours(calls);
        for (const token of LEGACY_OBJECT_TOKENS) expect(colours.has(token), `${name} paints legacy ${token}`).toBe(false);
      }
    }
  });

  it('key tokens: rock hill (rock + light face + moss), steel vein (host rock + crystals + oxide), ruin (concrete + rust), tree (bark + canopy + highlight)', () => {
    const expected: Readonly<Record<'rockHill' | 'steelVein' | 'ruin' | 'tree', readonly string[]>> = {
      rockHill: [PALETTE.rockBase, PALETTE.rockHi, PALETTE.moss],
      steelVein: [PALETTE.rockBase, PALETTE.ironCrystal, PALETTE.ironOxide],
      ruin: [PALETTE.ruinConcrete, PALETTE.wreckRust],
      tree: [PALETTE.trunkBark, PALETTE.treeCanopy, PALETTE.treeHi],
    };
    for (const [id, tokens] of Object.entries(expected) as ['rockHill' | 'steelVein' | 'ruin' | 'tree', readonly string[]][]) {
      const colours = paintedColours(drawObject(id));
      for (const token of tokens) expect(colours.has(token), `${id} paints ${token}`).toBe(true);
    }
  });

  it('B-04e berry bush: five red berries; the regrowing bush shows no berry and differs from the ripe bush', () => {
    const ripe = drawObject('berryBush');
    expect(countPrims(ripe, [PALETTE.berryRed], ['arc', 'ellipse'])).toBe(5);
    const regrowing = record(PX, (env) => VISUALS.berryBushRegrowing(env, X0, Y0));
    expect(paintedColours(regrowing).has(PALETTE.berryRed)).toBe(false);
    expect(fullSignature(regrowing)).not.toBe(fullSignature(ripe));
  });

  it('crops: furrows on tilled soil, ripe rice ears, ripe purple sweet potatoes between leaves, frost tint only when frosted', () => {
    const legacy = [PALETTE.cropStem, PALETTE.cropRice, PALETTE.cropRiceRipe, PALETTE.cropSweetPotato, PALETTE.cropSweetPotatoRipe, PALETTE.cropFrost];
    const drawCrop = (crop: GrowingCropId, growth: number, frost: number, px = PX): CtxCall[] =>
      record(px, (env) => VISUALS.crop(env, X0, Y0, crop, growth, frost));
    for (const crop of GROWING_CROP_IDS) {
      for (const growth of [0, 0.2, 0.6, 1]) {
        for (const frost of [0, 0.5]) {
          for (const px of [12, PX]) {
            const calls = drawCrop(crop, growth, frost, px);
            const label = `${crop} g${growth} f${frost} px${px}`;
            expectArtInvariants(calls, label);
            expectInsideBox(calls, screenBox(px, X0, Y0, 1, 1), label);
            const colours = paintedColours(calls);
            expect(colours.has(PALETTE.tilledSoil) || colours.has(PALETTE.tilledFurrow), `${label} furrows`).toBe(true);
            expect(colours.has(PALETTE.frostTint), `${label} frost`).toBe(frost > 0);
            for (const token of legacy) expect(colours.has(token), `${label} legacy ${token}`).toBe(false);
          }
        }
      }
      expect(fullSignature(drawCrop(crop, 0.2, 0)), `${crop} grows`).not.toBe(fullSignature(drawCrop(crop, 1, 0)));
    }
    expect(paintedColours(drawCrop('rice', 1, 0)).has(PALETTE.riceRipe)).toBe(true);
    const potato = paintedColours(drawCrop('sweetPotato', 1, 0));
    expect(potato.has(PALETTE.potatoSkin)).toBe(true);
    expect(potato.has(PALETTE.potatoLeaf)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Landmarks (B-04h, B-04i)
// ---------------------------------------------------------------------------------------------------------------------

describe('PR-2.5B-1 landmarks: 1x1 shelter hatch (B-04h) and 2x2 orbital beam node (B-04i)', () => {
  /** Filled arcs of `colour`. */
  const filledArcs = (shapes: readonly Shape[], colour: string): Array<Extract<Prim, { kind: 'arc' }>> =>
    shapes
      .filter((s) => s.op === 'fill' && s.colour === colour)
      .flatMap((s) => s.prims.filter((p): p is Extract<Prim, { kind: 'arc' }> => p.kind === 'arc'));

  it('B-04h: four concentric body circles (side 0.45s -> collar 0.43s -> mid 0.35s -> top 0.24s) centred on the tile, in that order', () => {
    const rings: ReadonlyArray<readonly [string, number]> = [
      [PALETTE.hatchSide, 0.45],
      [PALETTE.hatchCollar, 0.43],
      [PALETTE.hatchMid, 0.35],
      [PALETTE.hatchTop, 0.24],
    ];
    for (const px of [20, PX, 64]) {
      const calls = record(px, (env) => VISUALS.objects.shelterHatch(env, X0, Y0));
      const shapes = paintedShapes(calls);
      const cx = (X0 + 0.5) * px + OFFSET_X;
      const cy = (Y0 + 0.5) * px + OFFSET_Y;
      const firstIndex: number[] = [];
      for (const [colour, ratio] of rings) {
        const index = shapes.findIndex(
          (s) =>
            s.op === 'fill' &&
            s.colour === colour &&
            s.prims.some((p) => p.kind === 'arc' && Math.abs(p.cx - cx) < 1e-6 && Math.abs(p.cy - cy) < 1e-6 && Math.abs(p.r - ratio * px) < 1e-6),
        );
        expect(index, `px${px} ${colour} r=${ratio}s`).toBeGreaterThanOrEqual(0);
        firstIndex.push(index);
      }
      for (let i = 1; i < firstIndex.length; i++) expect(must(firstIndex[i]), `px${px} ring order`).toBeGreaterThan(must(firstIndex[i - 1]));
    }
  });

  it("B-04h: a round amber LED at 4 o'clock, radius max(art.hatchLedMinRadiusPx, 0.055s)", () => {
    for (const px of [20, PX, 64]) {
      const shapes = paintedShapes(record(px, (env) => VISUALS.objects.shelterHatch(env, X0, Y0)));
      const ledRadius = Math.max(ART.hatchLedMinRadiusPx, px * 0.055);
      const led = must(filledArcs(shapes, PALETTE.amberGlow).find((a) => Math.abs(a.r - ledRadius) < 1e-9));
      const dx = led.cx - ((X0 + 0.5) * px + OFFSET_X);
      const dy = led.cy - ((Y0 + 0.5) * px + OFFSET_Y);
      const distance = Math.hypot(dx, dy);
      expect(distance, `px${px} LED off centre`).toBeGreaterThan(0);
      expect(distance, `px${px} LED on the hatch`).toBeLessThanOrEqual(0.45 * px + 1e-9);
      // 4 o'clock: 30 degrees below the 3 o'clock direction (screen y grows downwards).
      expect(Math.abs(Math.atan2(dy, dx) - Math.PI / 6), `px${px} LED angle`).toBeLessThanOrEqual(0.2);
    }
  });

  it('B-04h: inside the tile, palette only, no shadow colour (no double shadow over Layer 3)', () => {
    // From 20 px per tile: below it the 1.8 px LED minimum (art.hatchLedMinRadiusPx) may reach past the tile edge.
    for (const px of [20, PX]) {
      const calls = record(px, (env) => VISUALS.objects.shelterHatch(env, X0, Y0));
      expectArtInvariants(calls, `hatch px${px}`);
      expectInsideBox(calls, screenBox(px, X0, Y0, 1, 1), `hatch px${px}`);
      expect(paintedColours(calls).has(PALETTE.shadow)).toBe(false);
    }
  });

  it('B-04i: an abandoned concrete rectifier pad (concrete, copper, verdigris grid, amber beacon) inside the 2x2 / legacy 1x1 footprint', () => {
    const { w: W2, h: H2 } = MAP_CONFIG.orbitalBeamNodes.size;
    const legacy = [PALETTE.beamPad, PALETTE.beamPadEdge, PALETTE.beamCore, PALETTE.beamGlow, PALETTE.beamRing, PALETTE.shadow];
    for (const [w, h] of [[W2, H2], [1, 1]] as const) {
      for (const timeMs of [0, 777, 123_456]) {
        for (const px of [12, PX]) {
          const calls = record(px, (env) => VISUALS.orbitalBeamNode(env, X0, Y0, w, h), timeMs);
          const label = `node ${w}x${h} t${timeMs} px${px}`;
          expectArtInvariants(calls, label);
          expectInsideBox(calls, screenBox(px, X0, Y0, w, h), label);
          const colours = paintedColours(calls);
          for (const token of [PALETTE.beamConcrete, PALETTE.beamCopper, PALETTE.beamVerdigris, PALETTE.beamBeacon]) {
            expect(colours.has(token), `${label} paints ${token}`).toBe(true);
          }
          for (const token of legacy) expect(colours.has(token), `${label} legacy ${token}`).toBe(false);
        }
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Ground resources (B-06)
// ---------------------------------------------------------------------------------------------------------------------

describe('PR-2.5B-1 ground resource stacks (B-06): 10 items drawn as 6 groups', () => {
  const drawItem = (item: ItemKindId, px = PX, amount = 10): CtxCall[] => record(px, (env) => VISUALS.groundItem(env, X0, Y0, item, amount));

  it('every item: inside the tile, palette only, no legacy crate outline, no shadow colour', () => {
    for (const item of ITEM_KIND_IDS) {
      for (const px of [12, PX]) {
        for (const amount of [1, 75]) {
          const calls = drawItem(item, px, amount);
          const label = `${item} px${px} x${amount}`;
          expectArtInvariants(calls, label);
          expectInsideBox(calls, screenBox(px, X0, Y0, 1, 1), label);
          const colours = paintedColours(calls);
          expect(colours.has(PALETTE.crateLine), `${label} crate line`).toBe(false);
          expect(colours.has(PALETTE.shadow), `${label} shadow`).toBe(false);
        }
      }
    }
  });

  it('group tokens: wood logs, stone pile, steel bars; the rawFood basket shows its produce', () => {
    const expected: Readonly<Partial<Record<ItemKindId, readonly string[]>>> = {
      wood: [PALETTE.resWood, PALETTE.resWoodCut],
      stone: [PALETTE.resStone, PALETTE.resStoneDark],
      steel: [PALETTE.resSteel, PALETTE.resSteelDark],
      rice: [PALETTE.riceRipe],
      sweetPotato: [PALETTE.potatoSkin],
      wildBerry: [PALETTE.berryRed],
    };
    for (const [item, tokens] of Object.entries(expected) as [ItemKindId, readonly string[]][]) {
      const colours = paintedColours(drawItem(item));
      for (const token of tokens) expect(colours.has(token), `${item} paints ${token}`).toBe(true);
    }
  });

  it('the six groups are told apart by shape: items of different groups draw different geometry', () => {
    const geometry = new Map<ItemKindId, string>(ITEM_KIND_IDS.map((item) => [item, geometrySignature(drawItem(item))]));
    for (const a of ITEM_KIND_IDS) {
      for (const b of ITEM_KIND_IDS) {
        if (a >= b) continue;
        const ga: GroundResourceGroup = GROUND_RESOURCE_GROUP_BY_ITEM[a];
        const gb: GroundResourceGroup = GROUND_RESOURCE_GROUP_BY_ITEM[b];
        if (ga === gb) continue;
        expect(geometry.get(a), `${a} (${ga}) vs ${b} (${gb})`).not.toBe(geometry.get(b));
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Terrain (v3.0 low-contrast ground + s >= terrainDetailMinTilePx deterministic details)
// ---------------------------------------------------------------------------------------------------------------------

describe('PR-2.5B-1 terrain: low-contrast checker, deterministic details from art.terrainDetailMinTilePx', () => {
  const BASE: Readonly<Record<(typeof TERRAIN_IDS)[number], readonly [string, string]>> = {
    soil: [PALETTE.soil, PALETTE.soilAlt],
    rockFloor: [PALETTE.rockFloor, PALETTE.rockFloorAlt],
  };
  const drawTile = (terrain: (typeof TERRAIN_IDS)[number], x: number, y: number, px: number, timeMs = 0): CtxCall[] =>
    record(px, (env) => VISUALS.terrain[terrain](env, x, y), timeMs);
  const TILES: ReadonlyArray<readonly [number, number]> = Array.from({ length: 144 }, (_, i) => [i % 12, Math.floor(i / 12)] as const);

  it('below the threshold: one full-tile fill of the checker colour ((x + y) even = base, odd = alt), nothing else', () => {
    const px = ART.terrainDetailMinTilePx - 1;
    for (const terrain of TERRAIN_IDS) {
      for (const [x, y] of TILES.slice(0, 16)) {
        const calls = drawTile(terrain, x, y, px);
        expectArtInvariants(calls, `${terrain} ${x},${y}`);
        const shapes = paintedShapes(calls);
        expect(shapes, `${terrain} ${x},${y}`).toHaveLength(1);
        const box = screenBox(px, x, y, 1, 1);
        expect(shapes[0]).toMatchObject({
          op: 'fill',
          colour: BASE[terrain][(x + y) % 2],
          prims: [{ kind: 'rect', x: box.x0, y: box.y0, w: px, h: px }],
        });
      }
    }
  });

  it('at / above the threshold: the checker fill first, then per-tile details (soil grass + pebbles, rock specks) that vary between tiles', () => {
    for (const px of [ART.terrainDetailMinTilePx, 40]) {
      for (const terrain of TERRAIN_IDS) {
        const colours = new Set<unknown>();
        const layouts = new Set<string>();
        let detailed = 0;
        for (const [x, y] of TILES) {
          const calls = drawTile(terrain, x, y, px);
          const label = `${terrain} ${x},${y} px${px}`;
          expectArtInvariants(calls, label);
          const box = screenBox(px, x, y, 1, 1);
          expectInsideBox(calls, box, label);
          const shapes = paintedShapes(calls);
          expect(shapes[0], label).toMatchObject({
            op: 'fill',
            colour: BASE[terrain][(x + y) % 2],
            prims: [{ kind: 'rect', x: box.x0, y: box.y0, w: px, h: px }],
          });
          if (shapes.length > 1) detailed++;
          for (const s of shapes) colours.add(s.colour);
          layouts.add(relativeGeometrySignature(calls, box.x0, box.y0));
        }
        expect(detailed, `${terrain} px${px} tiles with details`).toBeGreaterThan(0);
        expect(layouts.size, `${terrain} px${px} distinct layouts`).toBeGreaterThan(1);
        if (terrain === 'soil') {
          expect(colours.has(PALETTE.soilGrass), `px${px} grass`).toBe(true);
          expect(colours.has(PALETTE.soilPebble), `px${px} pebbles`).toBe(true);
        }
      }
    }
  });

  it('deterministic: the same tile draws the same picture at any time (hash of x, y — never Math.random or the clock)', () => {
    for (const terrain of TERRAIN_IDS) {
      for (const [x, y] of TILES.slice(0, 24)) {
        const a = drawTile(terrain, x, y, 40, 0);
        const b = drawTile(terrain, x, y, 40, 98_765);
        expect(fullSignature(b), `${terrain} ${x},${y}`).toBe(fullSignature(a));
      }
    }
  });

  it('indoor floor keeps its tile + grout tokens', () => {
    const colours = paintedColours(record(PX, (env) => VISUALS.floor(env, X0, Y0)));
    expect(colours.has(PALETTE.floorTile)).toBe(true);
    expect(colours.has(PALETTE.floorGrout)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Zone lens (B-07)
// ---------------------------------------------------------------------------------------------------------------------

type Side = keyof ZoneEdgeMask;
const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];
const ALL_MASKS: readonly ZoneEdgeMask[] = Array.from({ length: 16 }, (_, bits) => ({
  top: (bits & 1) !== 0,
  right: (bits & 2) !== 0,
  bottom: (bits & 4) !== 0,
  left: (bits & 8) !== 0,
}));
const NO_EDGES: ZoneEdgeMask = { top: false, right: false, bottom: false, left: false };
const ZONE_CASES: ReadonlyArray<readonly [ZoneKind, StockpilePriority | null, GrowingCropId | null]> = [
  ...STOCKPILE_PRIORITIES.map((p) => ['stockpile', p, null] as const),
  ['growing', null, 'rice'],
  ['growing', null, 'sweetPotato'],
  ['growing', null, null],
];

describe('PR-2.5B-1 zone lens (B-07): face fill kept, dashed border on outer edges only from art.zoneBorderMinTilePx', () => {
  const drawZone = (
    zone: ZoneKind,
    priority: StockpilePriority | null,
    crop: GrowingCropId | null,
    edges: ZoneEdgeMask,
    px: number,
  ): CtxCall[] => record(px, (env) => VISUALS.lens.zoneTile(env, X0, Y0, zone, priority, crop, edges));

  /** Sides covered by the dashed stroked line segments; fails on any dashed primitive that is not on a tile side. */
  function dashedSides(calls: readonly CtxCall[], px: number, label: string): Map<Side, number> {
    const box = screenBox(px, X0, Y0, 1, 1);
    const near = px * 0.15;
    const covered = new Map<Side, number>();
    const add = (side: Side, length: number): void => {
      covered.set(side, (covered.get(side) ?? 0) + length);
    };
    for (const shape of paintedShapes(calls)) {
      if (shape.op !== 'stroke' || shape.dash.length === 0) continue;
      for (const p of shape.prims) {
        expect(p.kind, `${label}: dashed primitive`).toBe('line');
        if (p.kind !== 'line') continue;
        const horizontal = Math.abs(p.y1 - p.y0) < 1e-6;
        const vertical = Math.abs(p.x1 - p.x0) < 1e-6;
        let side: Side | null = null;
        if (horizontal && Math.abs(p.y0 - box.y0) <= near) side = 'top';
        else if (horizontal && Math.abs(p.y0 - box.y1) <= near) side = 'bottom';
        else if (vertical && Math.abs(p.x0 - box.x0) <= near) side = 'left';
        else if (vertical && Math.abs(p.x0 - box.x1) <= near) side = 'right';
        expect(side, `${label}: dashed line (${p.x0},${p.y0})-(${p.x1},${p.y1}) not on a tile side`).not.toBeNull();
        if (side !== null) add(side, Math.hypot(p.x1 - p.x0, p.y1 - p.y0));
      }
    }
    return covered;
  }

  it('the face fill of every zone colour is kept as the first painted shape (6-colour branch, any zoom, any mask)', () => {
    for (const [zone, priority, crop] of ZONE_CASES) {
      for (const px of [ART.zoneBorderMinTilePx - 1, ART.zoneBorderMinTilePx, 40]) {
        for (const edges of [NO_EDGES, { top: true, right: true, bottom: true, left: true }]) {
          const calls = drawZone(zone, priority, crop, edges, px);
          const label = `${zone}/${priority}/${crop} px${px}`;
          expectArtInvariants(calls, label);
          expectInsideBox(calls, screenBox(px, X0, Y0, 1, 1), label);
          const box = screenBox(px, X0, Y0, 1, 1);
          expect(paintedShapes(calls)[0], label).toMatchObject({
            op: 'fill',
            colour: zoneFill(zone, priority, crop),
            prims: [{ kind: 'rect', x: box.x0, y: box.y0, w: px, h: px }],
          });
        }
      }
    }
  });

  it('below the threshold: the face fill only — no stroke and no dash even with every edge outer', () => {
    const px = ART.zoneBorderMinTilePx - 1;
    for (const [zone, priority, crop] of ZONE_CASES) {
      const calls = drawZone(zone, priority, crop, { top: true, right: true, bottom: true, left: true }, px);
      expect(paintedShapes(calls).filter((s) => s.op === 'stroke'), `${zone}/${crop}`).toEqual([]);
      expect(paintedShapes(calls)).toHaveLength(1);
    }
  });

  it('at / above the threshold: a dashed line along exactly the outer sides, in the zone kind border colour; dash reset afterwards', () => {
    for (const [zone, priority, crop] of ZONE_CASES) {
      const border = zone === 'stockpile' ? PALETTE.zoneStockpileBorder : PALETTE.zoneGrowingBorder;
      for (const px of [ART.zoneBorderMinTilePx, 40]) {
        for (const edges of ALL_MASKS) {
          const label = `${zone}/${priority}/${crop} px${px} ${JSON.stringify(edges)}`;
          const calls = drawZone(zone, priority, crop, edges, px);
          const covered = dashedSides(calls, px, label);
          for (const side of SIDES) {
            if (edges[side]) expect(covered.get(side) ?? 0, `${label}: ${side} covered`).toBeGreaterThanOrEqual(0.8 * px);
            else expect(covered.has(side), `${label}: inner ${side} dashed`).toBe(false);
          }
          const dashed = paintedShapes(calls).filter((s) => s.op === 'stroke' && s.dash.length > 0);
          for (const s of dashed) expect(s.colour, label).toBe(border);
          if (!SIDES.some((side) => edges[side])) expect(dashed, label).toEqual([]);
          expect(finalLineDash(calls), `${label}: dash reset`).toEqual([]);
        }
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Drawing determinism of the whole registry
// ---------------------------------------------------------------------------------------------------------------------

describe('PR-2.5B-1 static art is deterministic (same inputs, same picture)', () => {
  it('objects, ground items and facilities (running, not overdrive) do not depend on Math.random', () => {
    const twice = (draw: () => CtxCall[]): void => {
      expect(fullSignature(draw())).toBe(fullSignature(draw()));
    };
    for (const id of TILE_OBJECT_IDS) twice(() => record(PX, (env) => VISUALS.objects[id](env, X0, Y0), 500));
    for (const item of ITEM_KIND_IDS) twice(() => record(PX, (env) => VISUALS.groundItem(env, X0, Y0, item, 10), 500));
    for (const kind of BUILDING_KIND_IDS) twice(() => drawFacility(kind, {}, 500));
  });
});
