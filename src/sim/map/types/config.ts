import type { BuildingKindId } from './buildings';
import type {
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
    /** Chebyshev radius around the map centre tile (floor(W/2), floor(H/2)) (MAP-05). */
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
}

export interface MovementConfig {
  /** [T 0.25] tiles per tick = 2.5 tiles per real second at 1x (OQ-109, WLD-30). */
  readonly baseTilesPerTick: number;
  readonly terrainSpeed: Readonly<Record<TerrainId, number>>;
  /** Multipliers for structures (missing = 1). Floor layer replaces terrain; building layer multiplies (MAP-31). */
  readonly structureSpeed: Readonly<Partial<Record<StructureKind, number>>>;
}
