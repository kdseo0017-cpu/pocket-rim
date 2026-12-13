/**
 * 4-direction pathfinding contract (headless). SSOT: `docs/spec/map.md` §11 (PTH-01~12), ARCH-09.
 *
 * The grid is a minimal derived snapshot: it knows nothing about terrain, structures, colonists or factions
 * (PR-R PTH-12: every faction builds its own PathGrid and calls the same functions). All functions are pure and
 * deterministic and never mutate the grid.
 */

/** Row-major tile index: `y * width + x`. */
export type TileIndex = number;

export interface PathGrid {
  readonly width: number;
  readonly height: number;
  /**
   * Truthy (true / 1) = passable; falsy (false / 0) => tile i is never entered (the start tile may be impassable).
   * A plain boolean array or a Uint8Array (the world's nav cache, WLD-73).
   */
  readonly passable: ArrayLike<boolean | number>;
  /** Cost to ENTER tile i (> 0). Ignored for impassable tiles. A number array or a Float32Array (WLD-73). */
  readonly moveCost: ArrayLike<number>;
  /**
   * W2-4.5 (PTH-03 cache): the cheapest moveCost over passable tiles, precomputed by the grid's owner (the world nav
   * cache sets it in `buildNav`, WLD-73). When present, the search uses it as the heuristic scale instead of rescanning
   * the whole grid; it must equal `min(moveCost[i] for passable i)` exactly (same number, Float32 values included), so
   * paths never change. Absent (plain grids, tests) => computed per call as before.
   */
  readonly minMoveCost?: number;
  /**
   * PR-R PTH-09 one-way moves: 4 bits per tile, bit k set => leaving tile i toward neighbour k is forbidden, in the
   * PTH-01 neighbour order — bit 0 up (y-1), bit 1 left (x-1), bit 2 right (x+1), bit 3 down (y+1) (EXIT_BLOCK).
   * A move i -> j (j the k-th neighbour of i) is allowed iff j is inside the grid, passable[j] and
   * `(exitBlocked[i] >> k) & 1 === 0`; the entry cost stays moveCost[j] (PTH-02). Applies to the start tile too.
   * Absent => every bit 0 (the pre-PR-R grids). A number array or a Uint8Array give the same results (PTH-07).
   * Every function follows it: findPath / findPathToAny / computeFlowField / computeRegions / computeRegionGraph.
   */
  readonly exitBlocked?: ArrayLike<number>;
}

/**
 * PR-R PTH-09 exit-block bits, one per neighbour in the PTH-01 order (structural constants, not balance values):
 * `exitBlocked[i] & EXIT_BLOCK.right` = tile i cannot be left toward x + 1.
 */
export const EXIT_BLOCK = { up: 1, left: 2, right: 4, down: 8 } as const;

/**
 * PR-R PTH-11 condensation of the strongly connected regions (PTH-10): a directed acyclic graph in CSR form.
 * Successors of region A = `successors[successorStart[A] .. successorStart[A + 1])` — every other region B entered by
 * an allowed move (PTH-09) from some tile of A, ascending, no duplicates, A itself excluded.
 * `successorStart.length === regionCount + 1`. Derived, never saved, new arrays on every call.
 */
export interface RegionGraph {
  readonly regionCount: number;
  readonly successorStart: Int32Array;
  readonly successors: Int32Array;
}

/**
 * PTH-08 (PR-W3-0) multi-goal flow field: one Dijkstra field toward the nearest goal. Derived, never saved (ARCH-13).
 * Both arrays have length width * height and are new on every call.
 */
export interface FlowField {
  readonly width: number;
  readonly height: number;
  /**
   * Least total entry cost (sum of moveCost of the tiles entered, the tile itself not charged — PTH-02) from tile i to
   * the nearest valid goal; 0 on a goal; Infinity on impassable and unreachable tiles. Computed in double precision,
   * stored as Float32.
   */
  readonly distance: Float32Array;
  /**
   * Next tile to step to from tile i: the 4-neighbour u (inside the grid, passable, reachable) minimising
   * distance(u) + moveCost[u] in double precision, ties broken by the PTH-01 order up -> left -> right -> down
   * (ARCH-09). -1 on goals, impassable and unreachable tiles.
   */
  readonly nextTile: Int32Array;
}

export interface PathfindingApi {
  /**
   * Least-cost 4-direction path (PTH-01~04).
   * Neighbour order: up (y-1), left (x-1), right (x+1), down (y+1).
   * Cost = sum of moveCost of every entered tile (start not charged).
   * Heuristic h = manhattan(tile, goal) * (min moveCost over passable tiles).
   * Open list order: f asc, then h asc, then tile index asc. A discovered tile's parent changes only
   * when its g strictly decreases.
   * Returns the tile indices AFTER start up to and including goal.
   * Returns [] when start === goal, when goal is out of range or impassable, or when unreachable.
   */
  findPath(grid: PathGrid, start: TileIndex, goal: TileIndex): readonly TileIndex[];

  /**
   * Like findPath, to the cheapest of several goals (PTH-05); h uses the nearest goal (manhattan).
   * Out-of-range and impassable goals are ignored. Returns [] when start is one of the goals,
   * when no valid goal exists, or when none is reachable.
   */
  findPathToAny(grid: PathGrid, start: TileIndex, goals: readonly TileIndex[]): readonly TileIndex[];

  /**
   * PR-R PTH-10 (PTH-06 revised) strongly connected regions of the passable tiles under the PTH-09 move rule: i and j
   * share a label iff a path i -> j and a path j -> i both exist. Labels 0, 1, 2, ... in ascending order of each
   * region's smallest tile index (row-major first tile); impassable tiles get -1. Length = width * height, a new
   * Int32Array (WLD-73). Iterative (no recursion), O(W * H). Without exitBlocked = the 4-connected components (the
   * pre-PR-R labels exactly).
   */
  computeRegions(grid: PathGrid): Int32Array;

  /**
   * PR-R PTH-11 region graph of `regions` (= computeRegions(grid)): successors of A = the other regions entered by an
   * allowed move (PTH-09) from a tile of A, ascending, no duplicates (CSR, see RegionGraph). Acyclic. No exitBlocked
   * => no edges. Pure; never mutates its inputs.
   */
  computeRegionGraph(grid: PathGrid, regions: ArrayLike<number>): RegionGraph;

  /**
   * PR-R PTH-11 one-way reachability between regions: from === to (both >= 0) => true; from < 0 or to < 0 => false;
   * otherwise a breadth-first search over the successors (ascending). true iff some tile of region `from` can reach
   * some tile of region `to`.
   */
  canReachRegion(graph: RegionGraph, from: number, to: number): boolean;

  /**
   * PTH-08 (PR-W3-0). Multi-source Dijkstra from every valid goal (inside the grid, passable; duplicates count once;
   * impassable / out-of-range goals ignored — no valid goal => every tile unreachable). Weight = moveCost of the tile
   * entered; neighbours in the PTH-01 order. PR-R PTH-09: distance[v] is the cost of going FROM v to a goal (the
   * reverse expansion only relaxes v from u when the move v -> u is allowed) and nextTile[v] is chosen among the
   * neighbours u with v -> u allowed. `grid.minMoveCost` is not used (no heuristic). Pure: never mutates the
   * grid; same input => same output; boolean / number arrays and Uint8Array / Float32Array grids give the same field.
   * The world cache, goal set and recompute timing (dirtyFlags.nav only) belong to week-3 CMB.
   */
  computeFlowField(grid: PathGrid, goals: readonly TileIndex[]): FlowField;
}
