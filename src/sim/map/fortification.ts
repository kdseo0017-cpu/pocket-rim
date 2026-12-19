/**
 * PR-S S2 ramparts · gates · climbing (docs/spec/map.md §4-10 MAP-75 ~ MAP-81).
 *
 * Pure: inputs are never mutated. Logic reads only the spec properties `fortification` and `upgradeOf` (ARCH-18).
 */
import { EXIT_BLOCK } from '../pathfinding/types';
import { blueprintKey } from './tiles';
import { CARDINAL_BIT, CARDINAL_DIRS, RESOURCE_IDS, STRUCTURE_KINDS } from './types';
import type {
  BlueprintKey,
  BuildConfig,
  CardinalDir,
  FortEdge,
  FortificationRole,
  FortTileInfo,
  MapState,
  OutwardChoice,
  PlaceBlueprintsResult,
  ResourceAmounts,
  ResourceId,
  StructureKind,
  TileIndex,
  TilePos,
  TileRejection,
  PlacementRejectReason,
  Blueprint,
} from './types';

/** Upgrade chain of `kind`: [kind, upgradeOf, upgradeOf of that, ...] (cycle-guarded). */
function chainOf(kind: StructureKind, buildConfig: BuildConfig): StructureKind[] {
  const chain: StructureKind[] = [kind];
  let cur = buildConfig.structures[kind].upgradeOf;
  while (cur !== undefined && chain.length <= STRUCTURE_KINDS.length) {
    chain.push(cur);
    cur = buildConfig.structures[cur].upgradeOf;
  }
  return chain;
}

/** MAP-75 material tier. */
export function getFortificationTier(kind: StructureKind, buildConfig: BuildConfig): number {
  return chainOf(kind, buildConfig).length;
}

/** MAP-78 next tier. */
export function getUpgradeTarget(kind: StructureKind, buildConfig: BuildConfig): StructureKind | null {
  return STRUCTURE_KINDS.find((k) => buildConfig.structures[k].upgradeOf === kind) ?? null;
}

/** MAP-78 cumulative cost. */
export function getStructureTotalCost(kind: StructureKind, buildConfig: BuildConfig): ResourceAmounts {
  const sums: Partial<Record<ResourceId, number>> = {};
  for (const k of chainOf(kind, buildConfig)) {
    const cost = buildConfig.structures[k].cost;
    for (const resource of RESOURCE_IDS) {
      const amount = cost[resource] ?? 0;
      if (amount > 0) sums[resource] = (sums[resource] ?? 0) + amount;
    }
  }
  return sums;
}

/** MAP-78 cumulative work. */
export function getStructureTotalWork(kind: StructureKind, buildConfig: BuildConfig): number {
  return chainOf(kind, buildConfig).reduce((sum, k) => sum + buildConfig.structures[k].workTicks, 0);
}

const isStructureKind = (kind: string): kind is StructureKind => (STRUCTURE_KINDS as readonly string[]).includes(kind);

/** Role of the COMPLETED building-layer structure on `tile` (null = none / not a fortification). */
function completedRole(map: MapState, tile: TileIndex, buildConfig: BuildConfig): FortificationRole | null {
  const kind = map.structures.building[tile] ?? null;
  return kind === null ? null : (buildConfig.structures[kind].fortification ?? null);
}

/** Is there a fortification (completed structure or blueprint) on `tile`? */
function isFortTile(map: MapState, tile: TileIndex, buildConfig: BuildConfig): boolean {
  if (completedRole(map, tile, buildConfig) !== null) return true;
  const bp = map.blueprints[blueprintKey('building', tile)];
  return bp !== undefined && isStructureKind(bp.kind) && buildConfig.structures[bp.kind].fortification !== undefined;
}

/** [dx, dy, bit] of the four sides in N, E, S, W order. */
const SIDES: readonly (readonly [number, number, number])[] = [
  [0, -1, CARDINAL_BIT.north],
  [1, 0, CARDINAL_BIT.east],
  [0, 1, CARDINAL_BIT.south],
  [-1, 0, CARDINAL_BIT.west],
];

/** MAP-77 outward masks. */
export function computeOutwardMasks(
  map: MapState,
  kind: StructureKind,
  tiles: readonly TileIndex[],
  outward: OutwardChoice,
  buildConfig: BuildConfig,
): Readonly<Record<TileIndex, number>> {
  const role = buildConfig.structures[kind].fortification;
  if (role === undefined) return {};
  const { width, height } = map;
  const size = width * height;
  const input: TileIndex[] = [];
  const seen = new Set<TileIndex>();
  for (const t of tiles) {
    if (!Number.isInteger(t) || t < 0 || t >= size || seen.has(t)) continue;
    seen.add(t);
    input.push(t);
  }
  const result: Record<TileIndex, number> = {};
  if (input.length === 0) return result;

  // Barrier set B: input + chained existing fortifications.
  const barrier = new Uint8Array(size);
  const queue: TileIndex[] = [];
  for (const t of input) {
    barrier[t] = 1;
    queue.push(t);
  }
  for (let head = 0; head < queue.length; head++) {
    const t = queue[head] as TileIndex;
    const x = t % width;
    const y = (t - x) / width;
    for (const [dx, dy] of SIDES) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const n = ny * width + nx;
      if (barrier[n] === 1 || !isFortTile(map, n, buildConfig)) continue;
      barrier[n] = 1;
      queue.push(n);
    }
  }

  /** Does side (dx, dy) of tile (x, y) leave the grid or reach a non-barrier tile? Returns the neighbour (or -1 off-grid, -2 barrier). */
  const neighbour = (x: number, y: number, dx: number, dy: number): number => {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) return -1;
    const n = ny * width + nx;
    return barrier[n] === 1 ? -2 : n;
  };

  const arrowBit = outward === 'auto' ? 0 : CARDINAL_BIT[outward];
  const masks: Record<TileIndex, number> = {};

  if (outward !== 'auto') {
    for (const t of input) {
      const x = t % width;
      const y = (t - x) / width;
      let mask = 0;
      for (const [dx, dy, bit] of SIDES) {
        if (bit === arrowBit && neighbour(x, y, dx, dy) !== -2) mask |= bit;
      }
      masks[t] = mask;
    }
  } else {
    // (1) outside = flood fill from non-barrier edge tiles through non-barrier tiles.
    const outside = new Uint8Array(size);
    const fill: TileIndex[] = [];
    for (let t = 0; t < size; t++) {
      const x = t % width;
      const y = (t - x) / width;
      if ((x === 0 || y === 0 || x === width - 1 || y === height - 1) && barrier[t] !== 1) {
        outside[t] = 1;
        fill.push(t);
      }
    }
    for (let head = 0; head < fill.length; head++) {
      const t = fill[head] as TileIndex;
      const x = t % width;
      const y = (t - x) / width;
      for (const [dx, dy] of SIDES) {
        const n = neighbour(x, y, dx, dy);
        if (n < 0 || outside[n] === 1) continue;
        outside[n] = 1;
        fill.push(n);
      }
    }
    // (2) enclosure mode?
    let enclosure = false;
    for (const t of input) {
      const x = t % width;
      const y = (t - x) / width;
      for (const [dx, dy] of SIDES) {
        const n = neighbour(x, y, dx, dy);
        if (n >= 0 && outside[n] !== 1) enclosure = true;
      }
    }
    const hx = map.hatchIndex % width;
    const hy = (map.hatchIndex - hx) / width;
    for (const t of input) {
      const x = t % width;
      const y = (t - x) / width;
      let mask = 0;
      for (const [dx, dy, bit] of SIDES) {
        const n = neighbour(x, y, dx, dy);
        if (n === -2) continue;
        if (enclosure) {
          if (n === -1 || outside[n] === 1) mask |= bit;
        } else if (dx * (x - hx) + dy * (y - hy) > 0) {
          mask |= bit;
        }
      }
      masks[t] = mask;
    }
  }

  if (role !== 'gate') return masks;

  // Gate: every tile gets the same single bit.
  let bit: number;
  if (outward !== 'auto') {
    bit = arrowBit;
  } else {
    let best = 0;
    let bestCount = 0;
    for (const [, , b] of SIDES) {
      let count = 0;
      for (const t of input) if (((masks[t] ?? 0) & b) !== 0) count++;
      if (count > bestCount) {
        bestCount = count;
        best = b;
      }
    }
    if (bestCount > 0) {
      bit = best;
    } else {
      let sx = 0;
      let sy = 0;
      for (const t of input) {
        const x = t % width;
        sx += x;
        sy += (t - x) / width;
      }
      const hx = map.hatchIndex % width;
      const hy = (map.hatchIndex - hx) / width;
      const vx = sx / input.length - hx;
      const vy = sy / input.length - hy;
      if (Math.abs(vx) >= Math.abs(vy) && vx !== 0) bit = vx > 0 ? CARDINAL_BIT.east : CARDINAL_BIT.west;
      else if (Math.abs(vx) >= Math.abs(vy)) bit = CARDINAL_BIT.north; // zero vector
      else bit = vy < 0 ? CARDINAL_BIT.north : CARDINAL_BIT.south;
    }
  }
  for (const t of input) result[t] = bit;
  return result;
}

/** MAP-78 upgrade blueprints. */
export function placeUpgradeBlueprints(map: MapState, tiles: readonly TilePos[], buildConfig: BuildConfig): PlaceBlueprintsResult {
  const blueprints: Record<BlueprintKey, Blueprint> = { ...map.blueprints };
  const placed: BlueprintKey[] = [];
  const rejected: TileRejection<PlacementRejectReason>[] = [];

  for (const tile of tiles) {
    if (tile.x < 0 || tile.y < 0 || tile.x >= map.width || tile.y >= map.height) {
      rejected.push({ tile, reason: 'outOfBounds' });
      continue;
    }
    const index = tile.y * map.width + tile.x;
    const current = map.structures.building[index] ?? null;
    const next = current === null ? null : getUpgradeTarget(current, buildConfig);
    if (next === null) {
      rejected.push({ tile, reason: 'notUpgradable' });
      continue;
    }
    const key = blueprintKey('building', index);
    if (blueprints[key] !== undefined) {
      rejected.push({ tile, reason: 'blueprintExists' });
      continue;
    }
    if (map.designations[String(index)] !== undefined) {
      rejected.push({ tile, reason: 'alreadyDesignated' });
      continue;
    }
    blueprints[key] = { kind: next, tile: index, rotation: 0, delivered: {}, workDone: 0 };
    placed.push(key);
  }

  if (placed.length === 0) return { map, placed, rejected };
  return { map: { ...map, blueprints, lastPlacement: placed }, placed, rejected };
}

/** Bit of the side of `tile` that looks toward the neighbour displaced by (dx, dy). */
function sideBit(dx: number, dy: number): number {
  for (const [sx, sy, bit] of SIDES) if (sx === dx && sy === dy) return bit;
  return 0;
}

/** MAP-79 edge class. */
export function classifyFortEdge(map: MapState, from: TileIndex, to: TileIndex, buildConfig: BuildConfig): FortEdge {
  const size = map.width * map.height;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= size || to >= size) return 'level';
  const fx = from % map.width;
  const fy = (from - fx) / map.width;
  const tx = to % map.width;
  const ty = (to - tx) / map.width;
  if (Math.abs(fx - tx) + Math.abs(fy - ty) !== 1) return 'level';
  const fromRaised = completedRole(map, from, buildConfig) === 'rampart';
  const toRaised = completedRole(map, to, buildConfig) === 'rampart';
  if (fromRaised === toRaised) return 'level';
  if (toRaised) {
    // face of the rampart toward `from`
    const mask = map.facingByTile[String(to)] ?? 0;
    return (mask & sideBit(fx - tx, fy - ty)) !== 0 ? 'blocked' : 'climb';
  }
  const mask = map.facingByTile[String(from)] ?? 0;
  return (mask & sideBit(tx - fx, ty - fy)) !== 0 ? 'blocked' : 'descend';
}

/** PTH-09 bit of each side (N, E, S, W order of SIDES). */
const EXIT_BITS: readonly number[] = [EXIT_BLOCK.up, EXIT_BLOCK.right, EXIT_BLOCK.down, EXIT_BLOCK.left];

/** MAP-80 colonist exit-blocked bits. */
export function computeColonistExitBlocked(map: MapState, buildConfig: BuildConfig): Uint8Array {
  const { width, height } = map;
  const size = width * height;
  const bits = new Uint8Array(size);
  // 개편 R8 WRP-42: one rampart bitmap + the classifyFortEdge 'blocked' test inlined (only where heights differ) —
  // same bits as calling classifyFortEdge for every side of every tile.
  const raised = new Uint8Array(size);
  const layer = map.structures.building;
  let anyRampart = false;
  for (let i = 0; i < size; i++) {
    const kind = layer[i] ?? null;
    if (kind !== null && buildConfig.structures[kind].fortification === 'rampart') {
      raised[i] = 1;
      anyRampart = true;
    }
  }
  if (!anyRampart) return bits;
  for (let i = 0; i < size; i++) {
    const x = i % width;
    const y = (i - x) / width;
    let mask = 0;
    for (let k = 0; k < SIDES.length; k++) {
      const side = SIDES[k] as readonly [number, number, number];
      const nx = x + side[0];
      const ny = y + side[1];
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const j = ny * width + nx;
      if (raised[i] === raised[j]) continue;
      const blocked =
        raised[j] === 1
          ? ((map.facingByTile[String(j)] ?? 0) & sideBit(x - nx, y - ny)) !== 0
          : ((map.facingByTile[String(i)] ?? 0) & sideBit(nx - x, ny - y)) !== 0;
      if (blocked) mask |= EXIT_BITS[k] ?? 0;
    }
    bits[i] = mask;
  }
  return bits;
}

/** MAP-81 render info. */
export function getFortTileInfo(map: MapState, tile: TileIndex, buildConfig: BuildConfig): FortTileInfo | null {
  if (!Number.isInteger(tile) || tile < 0 || tile >= map.width * map.height) return null;
  const kind = map.structures.building[tile] ?? null;
  if (kind === null) return null;
  const family = buildConfig.structures[kind].fortification;
  if (family === undefined) return null;
  const x = tile % map.width;
  const y = (tile - x) / map.width;
  let connect = 0;
  for (const [dx, dy, bit] of SIDES) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
    if (completedRole(map, ny * map.width + nx, buildConfig) === family) connect |= bit;
  }
  const outwardMask = map.facingByTile[String(tile)] ?? 0;
  let gateDir: CardinalDir | null = null;
  if (family === 'gate') gateDir = CARDINAL_DIRS.find((d) => (outwardMask & CARDINAL_BIT[d]) !== 0) ?? null;
  return { family, kind, tier: getFortificationTier(kind, buildConfig), connect, outward: outwardMask, gateDir };
}
