import type { BuildingKindId, BuildingStateValue } from './buildings';
import type { GrowingCropId } from './crops';
import type {
  FortificationRole,
  MapObjectId,
  MapZoneId,
  ObjectDesignationKind,
  ResourceAmounts,
  RoomFixture,
  StructureKind,
  StructureLayer,
  TerrainId,
} from './structures';

// ---------------------------------------------------------------------------
// Config (values live in src/data/mapConfig.ts, buildConfig.ts, movementConfig.ts)
// ---------------------------------------------------------------------------

/** Inclusive integer range. */
export interface IntRange {
  readonly min: number;
  readonly max: number;
}

export interface HarvestSpec {
  readonly designation: ObjectDesignationKind;
  /** Work required (work speed 1.0 for 1 tick = 1), MAP-25. */
  readonly workTicks: number;
  readonly yield: ResourceAmounts;
}

export interface MapObjectSpec {
  readonly passable: boolean;
  /** null = cannot be designated in week 1. */
  readonly harvest: HarvestSpec | null;
  /**
   * PR-R MAP-72 ③: true = a roof support (impassable rock: rockHill · steelVein · bedrock). Missing = false.
   * Natural objects never have HP (MAP-70) and are `blocked` for both factions (MAP-74).
   */
  readonly roofSupport?: boolean;
  /**
   * PR-AC MAP-82: true = a blueprint may cover this object; placing one designates the object's own
   * `harvest.designation` with `autoClear: true` (tree -> chop, berry bush -> forage) and construction waits until the
   * object is gone. Missing = false (`naturalObject` rejection, MAP-21 / 53). Config test: every clearForBuild object is
   * passable and has a harvest.
   */
  readonly clearForBuild?: boolean;
}

/** MAP-06 organic rock hills of one zone. */
export interface RockHillZoneSpec {
  readonly count: IntRange;
  /** Main disc radius r0 (integer tiles). min >= 2 so every disc has cut corners. */
  readonly radius: IntRange;
  /** Extra lobe discs per hill (centre inside the main disc, radius in [radius.min, r0]). */
  readonly lobes: IntRange;
}

/** MAP-12 vegetation chances of one zone (outside ruin forests, see `ruins.forestTreeChance`). */
export interface VegetationZoneSpec {
  readonly treeChance: number;
  readonly berryChance: number;
}

export interface MapConfig {
  readonly width: number;
  readonly height: number;
  /** [F 3] MAP-09. */
  readonly minPassageWidth: number;
  /** Random placement attempts per feature / cluster / orbital beam node before giving up (MAP-06 ~ MAP-10). */
  readonly maxPlacementAttempts: number;
  readonly hatch: {
    /** Overhaul R0 MAP-90: the hatch is always the map centre (floor(W / 2), floor(H / 2)); start clearing = Chebyshev radius. */
    readonly clearRadius: number;
  };
  /** MAP-14 zone boundaries (Euclidean tiles from the hatch). innerRadius < middleRadius. */
  readonly zones: {
    readonly innerRadius: number;
    readonly middleRadius: number;
  };
  /** MAP-06 organic rock hills per zone. */
  readonly rockHills: Readonly<Record<MapZoneId, RockHillZoneSpec>>;
  /** MAP-07 solid rectangles, width and height each drawn from `size`, every tile outside the inner zone. */
  readonly steelVeins: { readonly count: IntRange; readonly size: IntRange };
  /** MAP-08 ruin clusters. */
  readonly ruins: {
    /** Cluster count per zone (cluster centre inside the zone). */
    readonly clusters: Readonly<Record<MapZoneId, IntRange>>;
    /** Pieces per cluster; a cluster that ends with fewer than min pieces is rolled back. */
    readonly piecesPerCluster: IntRange;
    /** Piece rectangle width and height (each drawn). */
    readonly pieceSize: IntRange;
    /** A piece's top-left tile is within this Chebyshev distance of the cluster centre (each axis drawn). */
    readonly clusterRadius: number;
    /** Minimum Chebyshev distance between two cluster centres. */
    readonly clusterSpacing: number;
    /** Placement attempts per piece. */
    readonly pieceAttempts: number;
    /** Tiles within this Euclidean distance of a cluster centre use `forestTreeChance` (MAP-12). */
    readonly forestRadius: number;
    readonly forestTreeChance: number;
    readonly partsChance: number;
    readonly partsAmount: IntRange;
    /**
     * Overhaul R0 MAP-93 [T 20~30] textile budget B = nextInt(min, max) spread over the ruin tiles (row-major, floor(B / c)
     * each, the first B mod c tiles +1, zero entries omitted) into `map.ruinTextile`. Starting storage textile [T 20] + B
     * stays inside the Q11-1 total 40~50 (config test).
     */
    readonly textile: IntRange;
  };
  /** MAP-10 orbital beam nodes (2x2 late-game fixed power sites; MAP-17 orbitalReceiver is weeks 3~4). */
  readonly orbitalBeamNodes: {
    /** Overhaul R0 MAP-92 [F 2] (Q9-1). */
    readonly count: number;
    /** 2x2 footprint (MAP-10 / MAP-16), anchor = top-left tile. */
    readonly size: { readonly w: number; readonly h: number };
    /** Every footprint tile keeps this margin from the map edge: edgeMargin <= x and x + w - 1 <= W - 1 - edgeMargin (same for y). */
    readonly edgeMargin: number;
    /** MAP-92 [F 28~36] Euclidean distance (inclusive) from the hatch tile to the footprint centre (ax + (w - 1) / 2, ay + (h - 1) / 2). */
    readonly hatchDistance: IntRange;
    /** MAP-92 [T 150] the two hatch -> node direction vectors form an angle >= this (degrees): "opposite sides". */
    readonly minOppositeAngleDeg: number;
  };
  /** MAP-11 rock floor = hill / vein footprints + natural spread around them. */
  readonly rockFloor: {
    readonly targetRatio: number;
    readonly tolerance: number;
  };
  /** MAP-12 per zone. */
  readonly vegetation: Readonly<Record<MapZoneId, VegetationZoneSpec>>;
  readonly objects: Readonly<Record<MapObjectId, MapObjectSpec>>;
  readonly rooms: {
    /** [F 0.75] MAP-40. */
    readonly indoorRoofRatio: number;
  };
}

/**
 * Overhaul R3 WLD-191 shelf tile (물류안 A, no filter UI): the rank a stack on this tile gets per class, null = the class
 * is never hauled here (and a stack of that class on this tile has rank 0). `cooling` = binary spoilage 0× while
 * `world.coolingBuffer[tile] > 0` (FOOD-53). Freezer rack { 3, null, true } · storage rack { 1, 2, false }.
 */
export interface ShelfSpec {
  readonly perishableRank: number | null;
  readonly nonPerishableRank: number | null;
  readonly cooling: boolean;
}

/**
 * Overhaul R3 PWR-60 per-tile power consumer (`tileModule`). `demand` ⚡ per game hour per tile; `shedKey` =
 * `PowerConfig.loadShed.priority` key (freezer 2 · mushroom 3); `manualToggle` = the player can switch it off
 * (`setTileModuleEnabled`).
 */
export interface TilePowerSpec {
  readonly demand: number;
  readonly shedKey: 'freezerRack' | 'mushroomRack';
  readonly manualToggle: boolean;
}

export interface StructureSpec {
  readonly layer: StructureLayer;
  readonly cost: ResourceAmounts;
  readonly workTicks: number;
  /** Minimum construction skill level to build (WLD-41). */
  readonly skillHurdle: number;
  /** Only meaningful on the building layer (MAP-30). */
  readonly passable: boolean;
  /** MAP-40. */
  readonly roomBoundary: boolean;
  /** OQ-120: walls, floors, doors and wires conduct power to their 4 neighbours; roofs do not (read by W2-1). */
  readonly conductsPower: boolean;
  /**
   * PR-W3-2A MAP-20: research node id that unlocks this structure; missing / null = tier 0. The map never reads it —
   * the world command front checks it (WLD-115 / WLD-139 `researchLocked`).
   */
  readonly requiredResearch?: string | null;
  /** PR-W3-2A MAP-20 / OQ-303: true = defence structure, excluded from the storyteller base assets (STY-30). */
  readonly defense?: boolean;
  /**
   * PR-R MAP-20 / MAP-70 maximum HP (integer >= 1). REQUIRED for every `building`-layer structure (config test)
   * except `fieldSite` ones (overhaul R3 MAP-110: fields have NO maxHp — never attacked, no structureHp entry, enemy
   * break cost 0); never set on floor / roof / wire (they have no HP — interpretation a).
   */
  readonly maxHp?: number;
  /**
   * PR-R MAP-20 / MAP-74: an enemy walks through WITHOUT breaking it. Missing = `passable`. Door = false (colonists
   * pass, enemies must break it — interpretation c′). Never true when `passable` is false (config test, CMB-05).
   */
  readonly enemyPassable?: boolean;
  /** PR-R MAP-72 ①: true = a roof support (wall · door). Missing = false. */
  readonly roofSupport?: boolean;
  /**
   * PR-S S2 MAP-75: fortification role (rampart 방벽 / gate 성문). Missing = an ordinary structure. Every fortification
   * is building layer, passable, enemyPassable false, roomBoundary false, conductsPower, roofSupport, defense (config
   * test).
   */
  readonly fortification?: FortificationRole;
  /**
   * PR-S S2 MAP-78: this kind is the upgrade of `upgradeOf` (its `cost` / `workTicks` = what the upgrade ADDS). Same
   * fortification role and layer; at most one kind upgrades a given kind; no cycles (config test). Missing = tier 1.
   */
  readonly upgradeOf?: StructureKind;
  /** Overhaul R3 MAP-110 / FOOD-50: the crop that grows on this tile (sow → grow → harvest, FOOD-51). */
  readonly crop?: GrowingCropId;
  /**
   * Overhaul R3 MAP-110 / 111: a field — placed instantly without a blueprint (cost {} · work 0), soil only, never on a
   * floor / roof, no maxHp, demolished instantly, crop switched by `setFieldCrop` (0 ticks).
   */
  readonly fieldSite?: true;
  /** Overhaul R3 WLD-190 / 191 shelf tile (rack). */
  readonly shelf?: ShelfSpec;
  /** Overhaul R3 PWR-60 per-tile power consumer. Requires `conductsPower` (config test). */
  readonly tilePower?: TilePowerSpec;
  /** Overhaul R3 MAP-100 fixture role of this tile (freezer rack `freezerRack`, storage / mushroom rack `other`). */
  readonly roomFixture?: RoomFixture;
}

/** MAP-50 building registry entry (ARCH-18: logic reads these properties, never the id). */
export interface BuildingSpec {
  /** Footprint at rotation 0, in tiles (integers >= 1). Odd rotations swap w and h (MAP-51). */
  readonly size: { readonly w: number; readonly h: number };
  /** false => only rotation 0 is accepted (MAP-53 invalidRotation). */
  readonly rotatable: boolean;
  /** MAP-30: false => every footprint tile is impassable. */
  readonly passable: boolean;
  /** MAP-40: true => every footprint tile is a room boundary. */
  readonly roomBoundary: boolean;
  readonly requiresIndoorFloor?: boolean;
  /** OQ-120: footprint tiles conduct power to their 4 neighbours (read by W2-1). */
  readonly conductsPower: boolean;
  /** Power per game hour: > 0 generates, < 0 consumes, 0 none (⚡, OQ-108; read by W2-1). */
  readonly powerDelta: number;
  /** MAP-100 fixture role. Unclassified buildings exclude dedicated rooms. */
  readonly roomFixture?: import('./structures').RoomFixture;
  /**
   * PWR-41 variable load, calculated from covered tiles (`hvac`). 개편 R5 PWR-72 `combatLocker`: a consumer whose demand
   * and shed priority come from getCombatLockerLoad (tier · combatPowerMode · crafting).
   */
  readonly dynamicLoad?: 'hvac' | 'combatLocker';
  /**
   * 개편 R7 MAP-128 activation latch (ARCH-18): the building completes switched off (`enabled: false`) unless the world
   * already latched it (WLD-242); only the world's activate command switches it on, and once latched it can never be
   * switched off, demolished, deconstructed or relocated.
   */
  readonly latchActivation?: true;
  readonly cost: ResourceAmounts;
  /** Work required (work speed 1.0 for 1 tick = 1), MAP-25. */
  readonly workTicks: number;
  /** Minimum construction skill level to build (WLD-41). */
  readonly skillHurdle: number;
  /** Research node that unlocks it (null = tier 0). Metadata only until the research domain exists (W2-4). */
  readonly requiredResearch: string | null;
  /** Built + blueprinted instances allowed per base (null = unlimited), MAP-53 maxPerBase. */
  readonly maxPerBase: number | null;
  /** PR-W3-2A MAP-50 / OQ-303: true = defence building, excluded from the storyteller base assets (STY-30). */
  readonly defense?: boolean;
  /**
   * PR-R MAP-50 / MAP-70 maximum HP of the whole building (integer >= 1): one HP pool per building, however many
   * footprint tiles it covers.
   */
  readonly maxHp: number;
  /** PR-R MAP-50 / MAP-74: an enemy walks through without breaking it. Missing = `passable` (beds stay walkable). */
  readonly enemyPassable?: boolean;
  /** PR-R MAP-72 ②: true = every footprint tile is a roof support. Missing = false. */
  readonly roofSupport?: boolean;
  /**
   * 개편 R5 MAP-120 / 121 (ARCH-18): true = cannot be damaged or destroyed (damageStructureAt applies 0, no HP feature —
   * getStructureHealthAt null — enemy traversal 'blocked', never an attack / blast target). Missing = false.
   */
  readonly invulnerable?: boolean;
  /**
   * 개편 R5 MAP-120 / 122 (ARCH-18): true = `demolish` is refused (`relocateOnly`); the only way to move it is a
   * `[이설]` blueprint (MAP-123 / 124). Missing = false.
   */
  readonly relocatableOnly?: boolean;
  /**
   * 개편 R5 MAP-125 / WLD-201: `BuildingInstance.state` written at completion (a shallow copy). Missing = `{}`.
   * combatLocker = { tier: 1, craft0Recipe: null, craft1Recipe: null, craft0Count: 0, craft1Count: 0,
   * craft0WorkDone: 0, craft1WorkDone: 0 }.
   */
  readonly initialState?: Readonly<Record<string, BuildingStateValue>>;
}

/** 개편 R5 MAP-125 one hub upgrade step (`buildConfig.lockerTiers.tiers[tier]`). */
export interface HubTierSpec {
  /** Resources the upgrade blueprint needs (MAP-21 delivery rules). T2 [T stone 20 + steel 30] — never parts [F]. */
  readonly cost: ResourceAmounts;
  /** Work of the upgrade blueprint (work speed 1.0 for 1 tick = 1). */
  readonly workTicks: number;
}

export interface BuildConfig {
  readonly structures: Readonly<Record<StructureKind, StructureSpec>>;
  /** MAP-50. */
  readonly buildings: Readonly<Record<BuildingKindId, BuildingSpec>>;
  readonly demolish: {
    /** demolish work = sum(workTicks of structures on the tile) * workRatio (MAP-25). */
    readonly workRatio: number;
    /** refund per resource = floor(sum(cost) * refundRatio) (MAP-26). */
    readonly refundRatio: number;
  };
  /** PR-R MAP-72 roof support. */
  readonly roofSupport: {
    /**
     * [T 6] a tile is supported iff some support tile lies within this Euclidean distance between tile centres
     * (inclusive). OQ-336 decision 5.
     */
    readonly rangeTiles: number;
  };
  /**
   * PR-S S2 MAP-75 [T 2]: a gate's cost = the same-tier rampart's cost × this multiplier (decision 7 "재료는 더 든다").
   * The config builds the gate costs from it (config test: gate cost === rampart cost × multiplier per resource).
   */
  readonly gateCostMultiplier: number;
  /** 개편 R5 MAP-123 `[이설]` blueprint. */
  readonly relocation: {
    /** [T 0.5] relocation work = the building's workTicks × workRatio (no resources — the same building moves). */
    readonly workRatio: number;
  };
  /** 개편 R5 MAP-125 hub tiers (SSOT Q7-1). */
  readonly lockerTiers: {
    /** [F ['combatLocker']] kinds with tiers (ARCH-18). Completed ones read their tier from `state.tier`. */
    readonly kinds: readonly BuildingKindId[];
    /** [T 2] highest tier buildable in act 1 (T3 = act 2). */
    readonly maxTierAct1: number;
    /** [F [2]] tiers whose upgrade needs a completed power panel (SSOT Q7-1 / Q10-3). */
    readonly requiresPowerPanelTiers: readonly number[];
    /** Upgrade steps by target tier (2, 3). */
    readonly tiers: Readonly<Record<number, HubTierSpec>>;
  };
  /** PR-R WLD-151 automatic structure repair. */
  readonly structureRepair: {
    /**
     * [T 2] HP restored per repair work tick = work speed (WLD-46) × maxHp ÷ the feature's build workTicks × speedRatio
     * (0 → full HP in half the build work). Interpretation d.
     */
    readonly speedRatio: number;
  };
}

/**
 * WLD-30 / WLD-142 (PR-GAIT, OQ-335) gait modes: `stroll` 쉬는 걸음 · `walk` 보통 걸음 · `run` 뛰기.
 * Declared next to `MovementConfig` (map types) because the multiplier table lives there and `map → world` imports are
 * forbidden (ARCH-01). The mode itself is a pure derivation (`getGaitMode`, world) and is never saved (Save v11).
 */
export type GaitMode = 'stroll' | 'walk' | 'run';
export const GAIT_MODES: readonly GaitMode[] = ['stroll', 'walk', 'run'];

export interface MovementConfig {
  /** [T 0.25] tiles per tick = 2.5 tiles per real second at 1x (OQ-109, WLD-30). */
  readonly baseTilesPerTick: number;
  readonly terrainSpeed: Readonly<Record<TerrainId, number>>;
  /** Multipliers for structures (missing = 1). Floor layer replaces terrain; building layer multiplies (MAP-31). */
  readonly structureSpeed: Readonly<Partial<Record<StructureKind, number>>>;
  /**
   * WLD-30 (PR-GAIT, OQ-335 decision 1) speed multiplier per gait, applied to `baseTilesPerTick`:
   * stroll [T 0.8] · walk [F 1.0] (the pre-PR speed) · run [T 1.3] (1.25 vs 1.3 = director's call after W2 / bench M2).
   * `run` is also every enemy movement state (CMB-37, OQ-335 decision 2), the muster estimate (WLD-141) and the bench
   * arena enemy speed (BNC-20). All 1.0 = the pre-PR simulation exactly (neutral regression, BALANCE_BENCH).
   */
  readonly gaitMultiplier: Readonly<Record<GaitMode, number>>;
  /**
   * PR-S S2 WLD-154 rampart edge preparation (fixed ticks — independent of speed, pain, gait and rain):
   * climbTicks [T 10] = 1 s at 1x (inner ground → rampart, MAP-79 'climb'), descendTicks [T 10] = 1 s (rampart → inner
   * ground, MAP-79 'descend') — revamp spec Q8-1 (2026-12-14 correction: 1 s / 1 s; the rampart → outside ground edge
   * is 'blocked', so there is no outward descent any more).
   */
  readonly fortification: {
    readonly climbTicks: number;
    readonly descendTicks: number;
  };
}
