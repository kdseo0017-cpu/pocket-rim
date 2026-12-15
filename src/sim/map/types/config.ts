import type { BuildingKindId } from './buildings';
import type {
  FortificationRole,
  MapObjectId,
  MapZoneId,
  ObjectDesignationKind,
  ResourceAmounts,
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

/**
 * PR-W3-0 MAP-18 A value-noise FBM field (map.md §5): one value-noise lattice per octave o = 0 .. octaves - 1 with
 * spacing cellSize / lacunarity^o, lattice values drawn from mapGen (nextFloat, row-major), smoothstep bilinear
 * interpolation, octaves weighted gain^o and normalised by their sum (result in [0, 1)).
 */
export interface NoiseFieldSpec {
  /** Lattice spacing of octave 0 (tiles, > 0). */
  readonly cellSize: number;
  /** Number of octaves (integer >= 1). */
  readonly octaves: number;
}

/** MAP-18 A main thickness noise (domain-warped FBM). */
export interface FbmSpec extends NoiseFieldSpec {
  /** Spacing divisor per octave (> 1). Shared by the warp fields. */
  readonly lacunarity: number;
  /** Weight multiplier per octave (0 < gain < 1). Shared by the warp fields. */
  readonly gain: number;
}

/** MAP-18 A domain warp: two FBM fields (warpX, warpY) that push the sample point by up to +-strength tiles. */
export interface DomainWarpSpec extends NoiseFieldSpec {
  /** Maximum displacement per axis (tiles): wx = clamp(x + strength * (2 qx - 1), 0, W - 1). */
  readonly strength: number;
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
    /**
     * PR-W3-0 MAP-05 [F 0.41]: hatch reference x = round(centerXRatio * W) (160 wide -> 66); reference y = floor(H / 2)
     * (a formula, no key). Replaces the map centre reference.
     */
    readonly centerXRatio: number;
    /** Chebyshev radius around the hatch reference tile (round(centerXRatio * W), floor(H / 2)) (MAP-05). */
    readonly centerRadius: number;
    /** Chebyshev radius around the hatch with no other object and only soil (MAP-05, MAP-11). */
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
  };
  /** MAP-10 orbital beam nodes (2x2 late-game fixed power sites; MAP-17 orbitalReceiver is weeks 3~4). */
  readonly orbitalBeamNodes: {
    /** [F 3] MAP-10. Equals bands.length. */
    readonly count: number;
    /** Footprint from the top-left anchor (director: 2x2). Every footprint tile holds 'orbitalBeamNode'. */
    readonly size: { readonly w: number; readonly h: number };
    /** Minimum Manhattan distance between two node anchors. */
    readonly minSpacing: number;
    /**
     * MAP-10: every footprint tile keeps at least this many tiles to every map edge
     * (edgeMargin <= x and x + w - 1 <= W - 1 - edgeMargin, same for y / h), in every placement stage including both
     * fallbacks.
     */
    readonly edgeMargin: number;
    /**
     * MAP-10 distance bands (Euclidean tiles from the hatch to the anchor tile, inclusive), in order near -> mid -> far.
     * Node k is anchored in bands[k].
     */
    readonly bands: readonly IntRange[];
  };
  /** MAP-11 rock floor = hill / vein footprints + natural spread around them. */
  readonly rockFloor: {
    readonly targetRatio: number;
    readonly tolerance: number;
  };
  /** MAP-12 per zone. */
  readonly vegetation: Readonly<Record<MapZoneId, VegetationZoneSpec>>;
  /**
   * PR-W3-0 MAP-18 A outer `bedrock` band: rounded-rectangle edge distance e(x, y) < T(x, y) =
   * thickness.min + (thickness.max - thickness.min) * n(x, y), n = domain-warped FBM in [0, 1); then island removal and
   * hole fill (map.md §5). Precondition (config test): cornerRadius > thickness.max.
   */
  readonly bedrock: {
    /** [F 7~20] band thickness range (tiles). */
    readonly thickness: IntRange;
    /** [T 28] corner rounding radius of the edge distance (tiles). */
    readonly cornerRadius: number;
    /** [T 24 / 3 / 2 / 0.5] main thickness noise. */
    readonly noise: FbmSpec;
    /** [T 32 / 2 / 10] domain warp (lacunarity / gain shared with `noise`). */
    readonly warp: DomainWarpSpec;
  };
  /** PR-W3-0 MAP-18 B mineable slope inside the band. */
  readonly slope: {
    /** [F 3] object-free tiles outside the canyon area C within this Chebyshev distance of any bedrock tile. */
    readonly width: number;
    /** Intermittent steel veins on the slope: `count` patches, each = slope tiles within Chebyshev `radius` of a drawn slope tile. */
    readonly veins: {
      /** [T 8 (6~10)] number of patches (fixed; the centre draw per patch is the only random draw). */
      readonly count: number;
      /** [T 1] Chebyshev patch radius. */
      readonly radius: number;
    };
  };
  /** PR-W3-0 MAP-19 east canyon. */
  readonly canyon: {
    /** Director [T 11 (9~13)] corridor width w (tiles). */
    readonly width: number;
    /** Director [T 38 (36~40)] corridor length L (tiles): x0 = W - L .. x1 = W - 1. */
    readonly length: number;
    /** [F 6] yc = floor(H / 2) + nextInt(-centerYJitter, centerYJitter). */
    readonly centerYJitter: number;
    /** [T 8 (6~10)] bedrock wall rows above and below the corridor (x0 <= x <= x1). */
    readonly wallThickness: number;
    /**
     * MAP-19 C rock protrusions on opposite walls: protrusion k sits in the west (k = 0) / east (k = 1) half of the
     * columns [x0 + margin, x1 - margin], `length` columns x `depth` rows against its wall, holding objects[k] on
     * rock floor. Preconditions (config test): width - depth > minPassageWidth, each half >= length,
     * objects.length = count, every object impassable.
     */
    readonly protrusions: {
      /** [F 2]. */
      readonly count: number;
      /** [T 5 (4~6)] columns. */
      readonly length: number;
      /** [T 3 (2~4)] rows. */
      readonly depth: number;
      /** [T 6] columns kept at full width at the mouth and at the entrance. */
      readonly margin: number;
      /**
       * Director [F] 1B correction (2026-12-07), asymmetric 1+1: object of protrusion k — ['rockHill', 'bedrock']
       * (west / base side mineable, east / outer side indestructible).
       */
      readonly objects: readonly MapObjectId[];
    };
    /**
     * [T 6] approach (apron) length west of the mouth: canyon area C = { x >= x0 - apron, y0 <= y <= y1 }. The outpost
     * ruin cluster is centred at (x0 - floor(apron / 2), yc) (MAP-19 D, 1B correction).
     */
    readonly apron: number;
  };
  readonly objects: Readonly<Record<MapObjectId, MapObjectSpec>>;
  readonly rooms: {
    /** [F 0.75] MAP-40. */
    readonly indoorRoofRatio: number;
  };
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
   * PR-R MAP-20 / MAP-70 maximum HP (integer >= 1). REQUIRED for every `building`-layer structure (config test);
   * never set on floor / roof / wire (they have no HP — interpretation a).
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
  /**
   * OQ-122 wall-embedded 1x1 device (cooler, vent): works on its front (facing) and back tiles and doubles as a
   * room boundary. MAP-53: both side tiles must be inside the grid and passable.
   */
  readonly wallEmbedded: boolean;
  /** OQ-120: footprint tiles conduct power to their 4 neighbours (read by W2-1). */
  readonly conductsPower: boolean;
  /** Power per game hour: > 0 generates, < 0 consumes, 0 none (⚡, OQ-108; read by W2-1). */
  readonly powerDelta: number;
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
  /** PR-R MAP-72 ②: true = every footprint tile is a roof support (wall-embedded cooler · vent). Missing = false. */
  readonly roofSupport?: boolean;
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
