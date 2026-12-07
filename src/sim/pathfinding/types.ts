/**
 * 4-direction pathfinding contract (headless). SSOT: `docs/spec/map.md` §11 (PTH-01~08), ARCH-09.
 *
 * The grid is a minimal derived snapshot: it knows nothing about terrain, structures or colonists.
 * All functions are pure and deterministic and never mutate the grid.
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
   * 4-connected components of passable tiles (PTH-06): labels 0, 1, 2, ... assigned in row-major order
   * of each component's first tile; impassable tiles get -1. Length = width * height. A new Int32Array (WLD-73).
   */
  computeRegions(grid: PathGrid): Int32Array;

  /**
   * PTH-08 (PR-W3-0). Multi-source Dijkstra from every valid goal (inside the grid, passable; duplicates count once;
   * impassable / out-of-range goals ignored — no valid goal => every tile unreachable). Weight = moveCost of the tile
   * entered; neighbours in the PTH-01 order. `grid.minMoveCost` is not used (no heuristic). Pure: never mutates the
   * grid; same input => same output; boolean / number arrays and Uint8Array / Float32Array grids give the same field.
   * The world cache, goal set and recompute timing (dirtyFlags.nav only) belong to week-3 CMB.
   */
  computeFlowField(grid: PathGrid, goals: readonly TileIndex[]): FlowField;
}
