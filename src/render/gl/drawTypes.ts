/**
 * Day-2 `?renderer=gl` spike: the pure world draw list (ARCH-16 "buildDrawList" split). `buildWorldDrawList` turns one
 * RenderFrame into this plain data in TILE space; the WebGL2 layer (glWorld.ts) only uploads and draws it. No GL, DOM
 * or canvas types here, so the list is unit-tested headless.
 */

import type { BuildingKindId, GrowingCropId, StructureKind } from '../../sim/map/types';
import type { ItemKindId } from '../../sim/items/types';
import type { FacilityLook, TileObjectId } from '../types';
import type { AtlasLayer } from './atlasTypes';

/** Straight-alpha colour, channels 0..1. */
export type Rgba = readonly [number, number, number, number];

/** One quad of an atlas page. Tile space: (x, y) = top-left, (w, h) = size, rotated by `rot` about the pivot. */
export interface AtlasQuad {
  readonly kind: 'atlas';
  readonly layer: AtlasLayer;
  readonly page: number;
  /** Page pixel rect. */
  readonly px: number;
  readonly py: number;
  readonly pw: number;
  readonly ph: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly pivotX: number;
  readonly pivotY: number;
  readonly rot: number;
  /** Display-time unit outline (constant CSS width). */
  readonly outline: boolean;
  /** White hit flash 0..1. */
  readonly flash: number;
  /** Multiplier of the sampled texel (fx gain, dimmed glow). */
  readonly gain: number;
}

/** What the 2D registry draws into the fallback cache for an entity the atlas does not cover yet. */
export type FallbackDraw =
  | { readonly kind: 'object'; readonly object: TileObjectId; readonly mask: number; readonly regrowing: boolean }
  | { readonly kind: 'structure'; readonly structure: StructureKind; readonly mask: number; readonly flags: number }
  | {
      readonly kind: 'facility';
      readonly building: BuildingKindId;
      readonly look: FacilityLook;
    }
  | { readonly kind: 'item'; readonly item: ItemKindId; readonly amount: number }
  | { readonly kind: 'crop'; readonly crop: GrowingCropId; readonly growth: number; readonly frost: number }
  | { readonly kind: 'beamNode' };

/**
 * One entity drawn by the 2D registry into the GL fallback cache: footprint (x, y, w, h) in tiles; the cache cell is
 * the footprint grown by the configured margin (and extra room on top). `key` identifies the drawing (state quantized,
 * tile-hash variant included); the pixel density is added by the cache.
 */
export interface FallbackSprite {
  readonly kind: 'fallback';
  readonly key: string;
  readonly draw: FallbackDraw;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Tile-hash variant in [0, variants): picks the canonical tile the drawer is run at. */
  readonly variant: number;
}

export type SpriteItem = AtlasQuad | FallbackSprite;

/** Procedural shapes (tile space). */
export type Prim =
  | {
      readonly kind: 'blob';
      readonly x: number;
      readonly y: number;
      readonly rx: number;
      readonly ry: number;
      readonly rgba: Rgba;
    }
  | {
      readonly kind: 'ring';
      readonly x: number;
      readonly y: number;
      readonly r: number;
      readonly width: number;
      readonly rgba: Rgba;
    }
  | {
      readonly kind: 'beam';
      readonly x0: number;
      readonly y0: number;
      readonly x1: number;
      readonly y1: number;
      readonly width: number;
      readonly rgba: Rgba;
    }
  | {
      readonly kind: 'bar';
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly rgba: Rgba;
    };

/**
 * W0 time-of-day light of one frame (lighting.ts `ambientAt` of the interpolated world clock), uniform over the GL
 * world. Lit by `tint` (+ the light map): the ground / rock pass, `decals`, `decalPrims`, `sprites`. Never lit: the
 * light map itself and its bloom, `overPrims` (HP bars, tracer cores, EMP rings) and the 2D overlay canvas.
 */
export interface GlAmbient {
  /** Game hour in [0, 24) the values belong to. */
  readonly hour: number;
  /** Multiplier of every lit surface (RGB); its Rec.709 luma >= GlRendererConfig.ambient.minLuma. */
  readonly tint: readonly [number, number, number];
  /** 0 = full day .. 1 = deepest night. */
  readonly darkness: number;
  /** Multiplier of the ground sun-shadow strength. */
  readonly sunShadow: number;
  /** Gain already applied to the building light glows (`lights`) in `glowPrims`: buildingLightDayGain .. 1. */
  readonly lightGain: number;
  /** Gain already applied to the baked emissive fx quads in `glowQuads`: emissiveDayGain .. 1. */
  readonly emissiveGain: number;
}

export interface WorldDrawList {
  /** Flat ground pieces after the ground pass (fallback crops / beam pads, in tile order). */
  readonly decals: readonly SpriteItem[];
  /** Blood and other flat prims over the decals. */
  readonly decalPrims: readonly Prim[];
  /** Depth-sorted (painter's order) sprites. */
  readonly sprites: readonly SpriteItem[];
  /** Shadow buffer (R = sun shadow, G = contact AO, MAX blend): atlas shadow quads. */
  readonly shadowQuads: readonly AtlasQuad[];
  /** Shadow buffer blobs: rgba = (sun, contact, 0, 1). */
  readonly shadowPrims: readonly Prim[];
  /** Light map (additive): atlas fx quads (gain x ambient.emissiveGain). */
  readonly glowQuads: readonly AtlasQuad[];
  /**
   * Light map (additive) prims: building lights (alpha x ambient.lightGain), muzzle flashes, tracer / EMP glow (combat
   * effects keep their full strength day and night).
   */
  readonly glowPrims: readonly Prim[];
  /** Over everything on the GL layer, never lit by the ambient: tracer cores, EMP rings, HP bars. */
  readonly overPrims: readonly Prim[];
  /** A raid / live juice is running (combat frame rate). */
  readonly animating: boolean;
  /** W0 time-of-day light of this frame. */
  readonly ambient: GlAmbient;
  /** W0 steel vein glint clock in [0, 1): frame.timeMs over vein.glintPeriodMs, wrapped (shader float precision). */
  readonly glintPhase: number;
}
