/**
 * AST — 알잘딱 보정층 계약 (docs/spec/assist.md, 개편 R6).
 *
 * The three assist cores are always on (SSOT Q12-2): magnetic aim, player-side PRD (owned by sim/combat/prd.ts) and
 * personal-support auto-reflex. AST-07 advanced OFF toggles / settings / save keys are deleted.
 *
 * Pure, deterministic and independent of the world (ARCH-01: assist imports only its own modules and domain types).
 */

export type AimShape = 'circleAttack' | 'circleDefense' | 'line' | 'single' | 'rampartSegment';
export const AIM_SHAPES: readonly AimShape[] = ['circleAttack', 'circleDefense', 'line', 'single', 'rampartSegment'];

export type AimFaction = 'colonist' | 'enemy';

/** Minimal snapshot of one snap candidate (ARCH-02 — never a full Pawn). */
export interface AimCandidate {
  readonly id: string;
  readonly faction: AimFaction;
  /** Tile index (row-major, y * width + x). */
  readonly tile: number;
  /** AST-16 threat rank (higher = more threatening; 0 when unknown). */
  readonly threatRank?: number;
  readonly alive?: boolean;
  readonly incapacitated?: boolean;
}

/** Continuous tile coordinate (tile centre = integer + 0.5). */
export interface AimPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * AST-03 recorded resolution — the only thing a SimCommand carries. The simulation never recomputes aim.
 * `tile` is the snapped centre / nearest powered fortification tile (null when unconfirmable), `targetId` the snapped
 * entity (null when none), `dir` the line direction (or null), `segment` the connected fortification segment.
 */
export interface AimResolution {
  readonly shape: AimShape;
  readonly tile: number | null;
  readonly targetId: string | null;
  readonly dir: AimPoint | null;
  readonly segment: readonly number[] | null;
}

export interface AimConfig {
  readonly magnet: {
    /** [T 44] screen px snap radius (converted to tiles by the caller with the current zoom, AST-10). */
    readonly snapRadiusPx: number;
    /** [T 30] line snap angle in degrees (AST-13). */
    readonly snapAngleDeg: number;
    /** [T 150] hold grace in real-time ms while aiming (UI only, AST-15). */
    readonly holdGraceMs: number;
  };
}

export interface ResolveAimInput {
  readonly shape: AimShape;
  /** Input point in continuous tile coordinates. */
  readonly point: AimPoint;
  readonly width: number;
  readonly height?: number;
  /** Snap / effect radius in tiles (AST-10). */
  readonly radiusTiles: number;
  /** Ability range in tiles (line / ranged circle clamp). */
  readonly rangeTiles?: number;
  readonly candidates: readonly AimCandidate[];
  /**
   * Powered rampart / gate tile indices for the R6 spells: the emp pulse is clamped within `rangeTiles` of the nearest
   * one; rampart spells snap to the nearest one inside `snapRadiusTiles`.
   */
  readonly origins?: readonly number[];
  readonly snapRadiusTiles?: number;
  /** Connected segment per powered fortification tile (precomputed by power grid helpers; world forbidden here). */
  readonly segmentsByTile?: Readonly<Record<number, readonly number[]>>;
  /** Line origin tile (AST-13). */
  readonly originTile?: number;
  /** Line input direction (unit vector); defaults to point - origin. */
  readonly direction?: AimPoint;
}

export interface AssistApi {
  resolveAim(input: ResolveAimInput, config: AimConfig): AimResolution;
  applyHoldGrace(
    previous: AimResolution | null,
    next: AimResolution,
    elapsedMs: number,
    config: AimConfig,
  ): AimResolution;
}
