/**
 * Day-2 `?renderer=gl` spike (plan 4-A, PR #41): settings of the lightweight WebGL2 world renderer. View-only
 * presentation values (ARCH-16), never a simulation input. Self-contained types (ARCH-01: src/data imports no render /
 * ui code).
 *
 * [F] director (PR #41 independent review, 2026-12-11): 60 deg oblique bake confirmed; GL spike = seamless ground
 *     splat, 60 deg atlas instancing, 1/4 light map + battery glow + bloom + EMP, DPR cap 2, idle 30 fps / combat 60 fps,
 *     context-loss recovery; units 0.9 CSS px display outline; procedural hop / tilt / firing recoil for cut-out
 *     characters (B plan).
 * [T] Claude proposal (spike, director confirmation pending): every other number below.
 * W0 (graphics track, 2026-12-11 brief; Claude technical lead): `ambient` (day / night light + light-map day gains),
 * `vein` (steel vein readability), `fallbackTone` (temporary split toning of the 2D-drawn fallback sprites) are [T]
 * Claude proposals tuned against captures. Director's PR #44 review (2026-12-12): the time-of-day light kept as is;
 * the basalt cliff pattern and the floor cracks dropped; `ground.rockFloorGreyMix` (0 = PR #41 floor) and
 * `vein.streakStrength` are the director's picks ② 0.35 / Ⓑ 0.85 (w0-revise-options.webp).
 */

import type { BuildingKindId, StructureKind } from '../sim/map/types';

/** Glow colour tone of a light (mapped to a GL palette token by the renderer). */
export type GlLightTone = 'warm' | 'cool' | 'hazard' | 'alarm';

/**
 * One keyframe of the time-of-day ambient curve (src/render/gl/lighting.ts `ambientAt`). Between two keys every value
 * eases with smoothstep; the curve wraps from the last key to the first one of the next day.
 */
export interface GlAmbientKey {
  /** Game hour in [0, 24) (hourOfDay of the interpolated world tick). */
  readonly hour: number;
  /** Multiplier (RGB, sRGB-encoded channels) of every lit GL world surface: ground, rock, decals, sprites. */
  readonly tint: readonly [number, number, number];
  /** 0 = full day .. 1 = deepest night: drives the building light / emissive light-map gains. */
  readonly darkness: number;
  /** Multiplier of the ground sun-shadow strength (1 = the full day shadow, ground.shadowStrength). */
  readonly sunShadow: number;
}

export interface GlLightSpec {
  readonly tone: GlLightTone;
  /** Glow radius in tiles (light map). */
  readonly radiusTiles: number;
  /** Peak additive intensity (0..1 per channel before bloom). */
  readonly intensity: number;
  /** Lift of the glow centre above the footprint centre, in tiles of screen height. */
  readonly liftTiles: number;
}

export interface GlRendererConfig {
  /** [F 2] backing-store scale cap (device px per CSS px) of BOTH canvases in GL mode. */
  readonly dprCap: number;
  /** [F 30] frames per second while no raid is active and nothing animates on the GL layer. */
  readonly idleFps: number;
  /** [F 60] frames per second during a raid / live combat juice. */
  readonly combatFps: number;
  /** A frame is due once (fps interval - slack) ms passed (absorbs vsync jitter). */
  readonly pacingSlackMs: number;
  /** [F 1/2] sprite shadow buffer resolution (of the drawing buffer). */
  readonly shadowScale: number;
  /** [F 1/4] light map / bloom resolution (of the drawing buffer). */
  readonly lightScale: number;
  readonly bloom: {
    /** Additive gain of the blurred light map. */
    readonly gain: number;
    /** Additive gain of the sharp light map (the glow core). */
    readonly coreGain: number;
    /** Blur tap spacing in light-map texels. */
    readonly spreadTexels: number;
  };
  /** Ground ("splat") shader. */
  readonly ground: {
    /** Base noise frequency per tile (fbm octave 0). */
    readonly noisePerTile: number;
    /** Soil / dirt boundary noise warp (tiles). */
    readonly edgeWarpTiles: number;
    /** Pebble density threshold (0..1, higher = fewer). */
    readonly pebbleThreshold: number;
    /** Grass tuft density threshold on soil (0..1, higher = fewer). */
    readonly grassThreshold: number;
    /** Floor plate seam width (tiles). */
    readonly floorSeamTiles: number;
    /** Ground darkening by the sprite contact-AO channel (compose.shade_ground: 0.38). */
    readonly contactDarken: number;
    /** Sun-shadow strength on the ground (compose.shade_ground: 0.88). */
    readonly shadowStrength: number;
    /**
     * W0 (director's PR #44 review): the bare rock floor keeps the PR #41 red-brown "barren dirt" (bake dirt set); grey
     * rock dust only seasons it within about two tiles of shader rock (rock hills, steel veins, bedrock — terrain data G),
     * broken up by noise. 0 = exactly the PR #41 floor, 1 = the most grey (0..1).
     */
    readonly rockFloorGreyMix: number;
  };
  /** Bedrock / rock hill heightfield (oblique ray march in the ground shader). */
  readonly rock: {
    readonly bedrockHeightTiles: number;
    readonly hillHeightTiles: number;
    /** Occupancy smoothstep edges of the bilinear rock mask (0.5 = tile edge). */
    readonly edgeLo: number;
    readonly edgeHi: number;
    /** Top-surface noise bumps (tiles). */
    readonly bumpTiles: number;
    /** Ray march steps (+ 4 bisection refinements). */
    readonly marchSteps: number;
    /** Sun-shadow taps cast by rocks onto the ground. */
    readonly shadowTaps: number;
    /** Silhouette / crease line darkening (develop.py lineDarken). */
    readonly lineDarken: number;
  };
  /**
   * W0 steel veins inside the rock heightfield (terrain data B = TERRAIN_VEIN, soft per-tile mask). Director's PR #44
   * review, "grey blotches + iron streaks": the PR #41 blue-grey blotches lead at every zoom; a few short thin dark iron
   * streaks with a faint rust halo sit on top from zoom ~32 (sub-pixel streaks fade to their mean colour, so a zoomed
   * out vein is the blotches only), and rare glints (deterministic: WorldDrawList.glintPhase, no randomness).
   */
  readonly vein: {
    /** Blotch mix toward GL_PALETTE.steelVein at a blotch centre (0..1; PR #41 drew 0.65). */
    readonly blotchMix: number;
    /** Iron streak strength (0..1): 0 = blotches only, 1 = full dark iron cores and rust halos. */
    readonly streakStrength: number;
    /**
     * Iron streaks: cells per tile (a cell centred on a blotch may hold one short segment), segment width as a share
     * of a cell (0..1), domain warp (tiles).
     */
    readonly streaksPerTile: number;
    readonly streakWidth: number;
    readonly warpTiles: number;
    /** Rust halo (GL_PALETTE.veinOxide) mix at the streak edges (0..1, x streakStrength). */
    readonly oxide: number;
    /** Glints: cells per tile, share of cells that glint (0..1), period, peak additive gain, pulse sharpness exponent. */
    readonly glintCellsPerTile: number;
    readonly glintShare: number;
    readonly glintPeriodMs: number;
    readonly glintGain: number;
    readonly glintSharpness: number;
  };
  /**
   * W0 time-of-day light. Lit surfaces (ground, rock, decals, blood, depth sprites) = colour x (tint + light map x
   * lightPickup); the light map, its bloom, HP bars, tracer cores / EMP rings (over prims) and the 2D overlay canvas
   * are never multiplied by the tint.
   */
  readonly ambient: {
    /** Keyframes, hours strictly ascending in [0, 24). */
    readonly keys: readonly GlAmbientKey[];
    /** Mobile readability floor: the Rec.709 luma of the tint never drops below this (tint scaled up, hue kept). */
    readonly minLuma: number;
    /** How strongly the light map lights the lit surfaces (see above). */
    readonly lightPickup: number;
    /** Building lights (`lights` glow blobs) gain at darkness 0; 1 at darkness 1, linear between. */
    readonly buildingLightDayGain: number;
    /** Baked emissive parts (atlas fx quads: battery / unit glow) gain at darkness 0; 1 at darkness 1, linear between. */
    readonly emissiveDayGain: number;
  };
  /**
   * W0 temporary split toning of the 2D-drawn fallback sprites (until their bake): darker texels lean toward the
   * DEVELOP cool shadow hue, brighter ones toward the warm light hue (toon.shadowMul / toon.litMul normalised to luma
   * 1, lighting.ts `fallbackToneHues`). multiplier = mix(1, mix(cool, warm, smoothstep(pivot - width, pivot + width,
   * luma)), strength).
   */
  readonly fallbackTone: {
    readonly strength: number;
    readonly pivot: number;
    readonly width: number;
  };
  /** Toon bands (tools/art/studio/config.py DEVELOP). */
  readonly toon: {
    readonly band1: number;
    readonly band2: number;
    readonly bandSoft: number;
    readonly midLevel: number;
    /** Painted cool shadow / warm light multipliers (RGB). */
    readonly shadowMul: readonly [number, number, number];
    readonly litMul: readonly [number, number, number];
  };
  /** Sun (tools/art/studio/config.py): azimuth from east toward north, elevation. */
  readonly sun: { readonly azimuthDeg: number; readonly elevationDeg: number };
  /** Kit families that connect (tools/art/studio/kit_layout.py FAMILY + walls meet doors). */
  readonly kitFamily: Readonly<Partial<Record<StructureKind, string>>>;
  /** Unit sprites (60 deg atlas or B-plan cut-outs). */
  readonly units: {
    /** Fixed walk picture time of units without gait pacing (the raiders' bpy art). */
    readonly walkFrameMs: number;
    /**
     * W2 (가속 W2 시험, director 2026-12-13, plan A "발 미끄러짐을 조금 허용, 속도 ÷ 보폭"): picture time of a moving
     * colonist's gait cycle = slip x strideTiles[picture set] / (pictures per cycle x the gait's speed), clamped to
     * [minFrameMs, maxFrameMs]. Speed = getGaitTilesPerTick(getGaitMode(...)) x ticks per second (stroll / walk use the
     * walk pictures, run the run pictures). The clock is the interpolated game time, so 2x / 3x speed also speeds up
     * the legs and a paused game holds them.
     */
    readonly gaitPacing: {
      /** One 4-picture cycle's stride along the screen x of the side view (tiles; tools/art otter_w2 report). */
      readonly strideTiles: { readonly walk: number; readonly run: number };
      /** Allowed foot slip (1 = no slip, which would need 6~11 ms pictures: faster than a 60 Hz screen). */
      readonly slip: number;
      readonly minFrameMs: number;
      readonly maxFrameMs: number;
    };
    /** Recoil (aim frame 1 + push back) window after a shot leaves this unit. */
    readonly recoilMs: number;
    readonly recoilTiles: number;
    /** Distance (tiles) within which a shot's `from` belongs to a unit. */
    readonly shooterMatchTiles: number;
    readonly downTiltRad: number;
    /** Procedural ('procedural' individuals) walk hop and sway. */
    readonly hopTiles: number;
    readonly hopPeriodMs: number;
    readonly swayRad: number;
    /** Gun height (tracer start) and body height (tracer end / hit flash) above the foot, in tiles of screen height. */
    readonly muzzleLiftTiles: number;
    readonly bodyLiftTiles: number;
    /** HP bar above raiders. */
    readonly hpBarWidthTiles: number;
    readonly hpBarHeightTiles: number;
    readonly hpBarGapTiles: number;
  };
  /** Sprites drawn through the 2D registry into a GL texture cache (everything the atlas does not cover yet). */
  readonly fallback: {
    readonly pageSize: number;
    /** Device px per tile buckets of the cached drawings. */
    readonly pptBuckets: readonly number[];
    /** Cell margin around the footprint (tiles) and extra room above it (tiles). */
    readonly marginTiles: number;
    readonly topTiles: number;
    /** Tile-hash variants per kind (canonical draw positions keep the per-tile details varied). */
    readonly variants: number;
    readonly maxRendersPerFrame: number;
    /** Blob shadow under fallback sprites: offset (tiles, toward the shadow side) and strength. */
    readonly blobOffsetX: number;
    readonly blobOffsetY: number;
    readonly blobStrength: number;
  };
  /** Building lights on the light map (running facilities only). */
  readonly lights: Readonly<Partial<Record<BuildingKindId, GlLightSpec>>>;
  /** 개편 R8 WRP-20 [T] one automatic room lamp glow (lit rooms, `lampCount` lamps spread over the room tiles). */
  readonly roomLight: GlLightSpec;
  /** Combat juice on the GL layer. */
  readonly juice: {
    readonly tracerWidthTiles: number;
    readonly tracerGlowTiles: number;
    readonly muzzleGlowTiles: number;
    readonly empRingWidthTiles: number;
    readonly hitFlashGain: number;
  };
  /** Blood decals under bleeding colonists. */
  readonly bleed: { readonly dots: number; readonly spreadTiles: number; readonly dotTiles: number };
}

export const GL_RENDERER_CONFIG: GlRendererConfig = {
  dprCap: 2,
  idleFps: 30,
  combatFps: 60,
  pacingSlackMs: 4,
  shadowScale: 0.5,
  lightScale: 0.25,
  bloom: { gain: 0.9, coreGain: 0.35, spreadTexels: 1.6 },
  ground: {
    noisePerTile: 0.55,
    edgeWarpTiles: 0.45,
    pebbleThreshold: 0.86,
    grassThreshold: 0.78,
    floorSeamTiles: 0.035,
    contactDarken: 0.38,
    shadowStrength: 0.88,
    rockFloorGreyMix: 0.35,
  },
  rock: {
    bedrockHeightTiles: 1.0,
    hillHeightTiles: 0.55,
    edgeLo: 0.32,
    edgeHi: 0.62,
    bumpTiles: 0.08,
    marchSteps: 14,
    shadowTaps: 3,
    lineDarken: 0.34,
  },
  vein: {
    blotchMix: 0.65,
    streakStrength: 0.85,
    streaksPerTile: 2,
    streakWidth: 0.08,
    warpTiles: 0.2,
    oxide: 0.3,
    glintCellsPerTile: 3,
    glintShare: 0.06,
    glintPeriodMs: 2400,
    glintGain: 0.85,
    glintSharpness: 12,
  },
  ambient: {
    keys: [
      { hour: 4.5, tint: [0.5, 0.57, 0.8], darkness: 1, sunShadow: 0.25 },
      { hour: 6, tint: [1, 0.86, 0.74], darkness: 0.35, sunShadow: 0.6 },
      { hour: 7.5, tint: [1, 1, 1], darkness: 0, sunShadow: 1 },
      { hour: 16.5, tint: [1, 1, 1], darkness: 0, sunShadow: 1 },
      { hour: 18, tint: [1, 0.8, 0.66], darkness: 0.45, sunShadow: 0.6 },
      { hour: 19.5, tint: [0.5, 0.57, 0.8], darkness: 1, sunShadow: 0.25 },
    ],
    minLuma: 0.55,
    lightPickup: 0.9,
    buildingLightDayGain: 0.15,
    emissiveDayGain: 0.55,
  },
  fallbackTone: { strength: 0.6, pivot: 0.45, width: 0.3 },
  toon: {
    band1: 0.1,
    band2: 0.42,
    bandSoft: 0.06,
    midLevel: 0.58,
    shadowMul: [0.62, 0.61, 0.73],
    litMul: [1.06, 1.01, 0.95],
  },
  sun: { azimuthDeg: 22, elevationDeg: 56 },
  kitFamily: { wall: 'wall', door: 'wall', barricade: 'defence' },
  units: {
    walkFrameMs: 110,
    // W2 plan A: strides measured by tools/art/otter_w2.py (= PR #48 C table: walk B 0.059, run A' 0.148 screen-x per
    // cycle). [T] slip 10 -> walk 2.5 t/s 59 ms · stroll 2.0 t/s 74 ms · run 3.25 t/s 114 ms per picture (director
    // tunes on the phone); min 33 ms = two 60 Hz frames (no strobing), max 250 ms (very slow walkers still step).
    gaitPacing: {
      strideTiles: { walk: 0.0594, run: 0.1477 },
      slip: 10,
      minFrameMs: 33,
      maxFrameMs: 250,
    },
    recoilMs: 90,
    recoilTiles: 0.05,
    shooterMatchTiles: 0.6,
    downTiltRad: 1.1,
    hopTiles: 0.06,
    hopPeriodMs: 300,
    swayRad: 0.06,
    muzzleLiftTiles: 0.55,
    bodyLiftTiles: 0.45,
    hpBarWidthTiles: 0.62,
    hpBarHeightTiles: 0.075,
    hpBarGapTiles: 0.1,
  },
  fallback: {
    pageSize: 2048,
    pptBuckets: [24, 32, 48, 64, 96, 128],
    marginTiles: 0.5,
    topTiles: 1.0,
    variants: 4,
    maxRendersPerFrame: 16,
    blobOffsetX: -0.14,
    blobOffsetY: 0.1,
    blobStrength: 0.55,
  },
  roomLight: { tone: 'warm', radiusTiles: 2.2, intensity: 0.28, liftTiles: 0.4 },
  lights: {
    hvac: { tone: 'hazard', radiusTiles: 1.3, intensity: 0.4, liftTiles: 0.3 },
    electricStove: { tone: 'hazard', radiusTiles: 1.0, intensity: 0.3, liftTiles: 0.3 },
    alarmRadar: { tone: 'alarm', radiusTiles: 0.9, intensity: 0.45, liftTiles: 0.8 },
    solarPanel: { tone: 'cool', radiusTiles: 0.8, intensity: 0.12, liftTiles: 0.2 },
  },
  juice: {
    tracerWidthTiles: 0.045,
    tracerGlowTiles: 0.28,
    muzzleGlowTiles: 0.7,
    empRingWidthTiles: 0.14,
    hitFlashGain: 0.85,
  },
  bleed: { dots: 5, spreadTiles: 0.28, dotTiles: 0.07 },
};
