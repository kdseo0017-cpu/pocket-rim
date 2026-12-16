import type { ResourceAmounts, StructureKind, TileIndex } from './structures';

/** MAP-50 buildings (설비·가구, 2주차 메타데이터). Properties live in `BuildConfig.buildings` (ARCH-18). */
export type BuildingKindId =
  | 'powerPanel'
  | 'woodGenerator'
  | 'solarPanel'
  | 'battery'
  | 'cooler'
  | 'heater'
  | 'vent'
  | 'electricStove'
  | 'researchBench'
  /** (Overhaul R0: `lamp` and `table` are deleted.) */
  | 'bed'
  /**
   * Shared combat locker (ORD-36): PR-W3-2A 2x4, rotatable (director 2026-12-08 — 8 colonists swap in 1~2 turns).
   * Gear swap = WLD-134.
   */
  | 'combatLocker'
  /** PR-W3-2A MAP-58 alarm radar ⚡[T 2] (OQ-307): raid warning 6~8 game hours ahead while operating (STY-21). */
  | 'alarmRadar';
export const BUILDING_KIND_IDS: readonly BuildingKindId[] = [
  'powerPanel',
  'woodGenerator',
  'solarPanel',
  'battery',
  'cooler',
  'heater',
  'vent',
  'electricStove',
  'researchBench',
  'bed',
  'combatLocker',
  'alarmRadar',
];

/** Anything a blueprint can become: a structure (one tile) or a building (its footprint, MAP-51). */
export type BlueprintKind = StructureKind | BuildingKindId;

/**
 * MAP-51 rotation: 0 north, 1 east, 2 south, 3 west (the facing direction). Odd rotations swap the footprint's
 * width and height. Structures always have rotation 0.
 */
export type Rotation = 0 | 1 | 2 | 3;
export const ROTATIONS: readonly Rotation[] = [0, 1, 2, 3];

/** MAP-51 building instance id: `MapState.nextBuildingSeq` at completion (1, 2, 3, ...). */
export type BuildingId = number;

/** MAP-53 building blueprint rejection reasons, checked in this order (first failing reason only). */
export type BuildingPlacementRejectReason =
  | 'invalidRotation'
  | 'outOfBounds'
  | 'naturalObject'
  | 'layerOccupied'
  | 'blueprintExists'
  | 'maxPerBase'
  | 'embedSideBlocked';

export interface Blueprint {
  readonly kind: BlueprintKind;
  /** Structure: its tile. Building: the anchor = top-left tile of the rotated footprint (MAP-51). */
  readonly tile: TileIndex;
  /** MAP-51. Always 0 for a structure. */
  readonly rotation: Rotation;
  /** Resources already delivered (missing key = 0). */
  readonly delivered: ResourceAmounts;
  /** Accumulated work (work speed 1.0 for 1 tick = 1). */
  readonly workDone: number;
  /**
   * PR-S S2 MAP-21 / MAP-76: outward mask (CARDINAL_BIT, 0..15) of a NEW fortification blueprint, computed at placement
   * by computeOutwardMasks (MAP-77) and copied to MapState.facingByTile on completion. Absent on every other blueprint
   * (an upgrade blueprint has none — the tile already has its mask). Saved (v13~).
   */
  readonly facing?: number;
}

/** Flat JSON value of a building's runtime state slot (MAP-51). */
export type BuildingStateValue = number | boolean | string | null;

/** MAP-51 a completed building (설비·가구). Plain JSON (saved). */
export interface BuildingInstance {
  readonly id: BuildingId;
  readonly kind: BuildingKindId;
  /** Top-left tile of the rotated footprint. */
  readonly anchorTile: TileIndex;
  readonly rotation: Rotation;
  /** Switched on (W2-1 power / 절전령 read it). true at completion. */
  readonly enabled: boolean;
  /** Minimal per-building runtime slots owned by later domains (e.g. stored energy). `{}` at completion. */
  readonly state: Readonly<Record<string, BuildingStateValue>>;
}
