import type { ResourceAmounts, StructureKind, TileIndex } from './structures';

/** MAP-50 buildings (설비·가구, 2주차 메타데이터). Properties live in `BuildConfig.buildings` (ARCH-18). */
export type BuildingKindId =
  | 'powerPanel'
  | 'woodGenerator'
  | 'solarPanel'
  | 'battery'
  | 'hvac'
  | 'electricStove'
  | 'researchBench'
  /** (Overhaul R0: `lamp` and `table` are deleted.) */
  | 'bed'
  | 'medicalBed'
  /**
   * Shared combat locker (ORD-36): PR-W3-2A 2x4, rotatable (director 2026-12-08 — 8 colonists swap in 1~2 turns).
   * Gear swap = WLD-134.
   */
  | 'combatLocker'
  /** PR-W3-2A MAP-58 alarm radar ⚡20 (OQ-307): raid warning 6~8 game hours ahead while operating (STY-21). */
  | 'alarmRadar'
  /** 개편 R7 MAP-127 the act-1 old-world relay (⚡100 while activated, latchActivation — SSOT Q10-1). */
  | 'oldWorldRelay';
export const BUILDING_KIND_IDS: readonly BuildingKindId[] = [
  'powerPanel',
  'woodGenerator',
  'solarPanel',
  'battery',
  'hvac',
  'electricStove',
  'researchBench',
  'bed',
  'medicalBed',
  'combatLocker',
  'alarmRadar',
  'oldWorldRelay',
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
  | 'requiresIndoorFloor';

/**
 * 개편 R5 MAP-123 `[이설]` blueprint rejection reasons (placeRelocationBlueprint), checked in this order (first failing
 * reason only): notRelocatable (no completed building with that id, or its spec has no `relocatableOnly`) -> hubBusy
 * (a relocation / upgrade blueprint already points at that building) -> invalidRotation -> outOfBounds -> overlapsSource
 * (the new footprint shares >= 1 tile with the current footprint) -> naturalObject -> layerOccupied -> blueprintExists ->
 * requiresIndoorFloor (the MAP-53 meanings; maxPerBase is never checked).
 */
export type RelocationRejectReason =
  | 'notRelocatable'
  | 'hubBusy'
  | 'invalidRotation'
  | 'outOfBounds'
  | 'overlapsSource'
  | 'naturalObject'
  | 'layerOccupied'
  | 'blueprintExists'
  | 'requiresIndoorFloor';

/**
 * 개편 R5 MAP-125 hub upgrade rejection reasons (placeHubUpgradeBlueprint), checked in this order: notUpgradable (no
 * completed building with that id, or its kind is not in buildConfig.lockerTiers.kinds) -> hubBusy -> tierMax
 * (tier >= lockerTiers.maxTierAct1) -> requiresPowerPanel (next tier listed in lockerTiers.requiresPowerPanelTiers and
 * ctx.powerPanelCompleted false).
 */
export type HubUpgradeRejectReason = 'notUpgradable' | 'hubBusy' | 'tierMax' | 'requiresPowerPanel';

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
  /**
   * 개편 R5 MAP-123 `[이설]` blueprint: the id of the completed `relocatableOnly` building it moves (DAG 기교 ⑥). Its
   * `kind` = that building's kind, `tile` / `rotation` = the NEW anchor / rotation, cost {} (getMissingCost = {}), work =
   * spec.workTicks × buildConfig.relocation.workRatio. Completion = completeHubBlueprint (MAP-124). Saved.
   */
  readonly relocateFromBuildingId?: BuildingId;
  /**
   * 개편 R5 MAP-125 hub upgrade blueprint: the id of the completed locker it upgrades; `tile` / `rotation` = that
   * building's anchor / rotation (same footprint). Always together with `upgradeTier`. Saved.
   */
  readonly upgradeBuildingId?: BuildingId;
  /**
   * 개편 R5 MAP-125 the tier the upgrade blueprint builds (= the building's tier + 1 at placement): cost / work =
   * buildConfig.lockerTiers.tiers[upgradeTier] (getMissingCost / getBlueprintWork read it — they get no map). Saved.
   */
  readonly upgradeTier?: number;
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
  /**
   * Minimal per-building runtime slots owned by later domains (e.g. stored energy). At completion = a copy of the
   * spec's `initialState` (개편 R5: combatLocker tier 1 + the 6 craft-slot keys), `{}` when the spec has none.
   */
  readonly state: Readonly<Record<string, BuildingStateValue>>;
}
