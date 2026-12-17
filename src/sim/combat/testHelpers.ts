/**
 * Shared fixtures for the combat tests (PR-W3-1 1B). Test-only: never imported by production code.
 *
 * Grids are written as rows of legend characters (row-major, y down). Cover values come from COMBAT_CONFIG so a
 * tuning change never breaks a test that only needs "a barricade".
 */

import { BUILD_CONFIG } from '../../data/buildConfig';
import { COMBAT_CONFIG } from '../../data/combatConfig';
import { HEALTH_CONFIG } from '../../data/healthConfig';
import { POWER_CONFIG } from '../../data/powerConfig';
import { computeBuildingIdByTile } from '../map';
import type { BuildingId, BuildingInstance, BuildingStateValue, MapState } from '../map/types';
import { createRng } from '../rng';
import type { RngState } from '../rng/types';
import type {
  ArmorProfile,
  CombatArenaDeps,
  CombatGrid,
  CombatPowerDeps,
  ShooterSnapshot,
  ShotTarget,
  TileIndex,
} from './types';

export const cfg = COMBAT_CONFIG;
export const hcfg = HEALTH_CONFIG;
export const powerDeps: CombatPowerDeps = { config: COMBAT_CONFIG, powerConfig: POWER_CONFIG, buildConfig: BUILD_CONFIG };
export const arenaDeps: CombatArenaDeps = { ...powerDeps, healthConfig: HEALTH_CONFIG };
export const battery = POWER_CONFIG.batteries.battery!;

export const tileAt = (width: number, x: number, y: number): TileIndex => y * width + x;
export const xyOf = (width: number, tile: TileIndex): readonly [number, number] => [tile % width, Math.floor(tile / width)];

interface Cell {
  readonly passable: boolean;
  readonly blocksSight: boolean;
  readonly cover: number;
  readonly standCover: number;
  readonly standAccuracyBonus: number;
  /** PR-R CMB-05 / CMB-46: max HP an enemy must break to pass (0 = not breakable). */
  readonly enemyBreakMaxHp: number;
}

const OPEN: Cell = { passable: true, blocksSight: false, cover: 0, standCover: 0, standAccuracyBonus: 0, enemyBreakMaxHp: 0 };

/** PR-R MAP-20 maxHp of a building-layer structure (required by the config spec test — throws if missing). */
export function structureMaxHp(kind: 'wall' | 'door' | 'barricade' | 'rampartWood' | 'gateWood'): number {
  const maxHp = BUILD_CONFIG.structures[kind].maxHp;
  if (maxHp === undefined) throw new Error(`buildConfig.structures.${kind}.maxHp missing`);
  return maxHp;
}

/**
 * Legend:
 * - `.` open ground
 * - `#` natural rock / bedrock: impassable, blocks sight, never breakable (CMB-03 — enemyBreakMaxHp 0)
 * - `W` player wall: impassable, blocks sight, enemyBreakMaxHp = wall maxHp
 * - `B` reinforced barricade: impassable, see-through, cover = cover.barricade, enemyBreakMaxHp = barricade maxHp
 * - `G` door (PR-R — the S2 gate stand-in): walkable for colonists, blocks sight, enemyBreakMaxHp = door maxHp
 *   (MAP-74 enemy 'breakable')
 * - `P` firing platform: walkable, standCover = cover.platform, standAccuracyBonus = cover.platformAccuracyBonus
 * - `D` combat debris: walkable, see-through, cover = cover.debris (passability is OQ-317 — fixture choice)
 */
export const LEGEND: Readonly<Record<string, Cell>> = {
  '.': OPEN,
  '#': { ...OPEN, passable: false, blocksSight: true },
  W: { ...OPEN, passable: false, blocksSight: true, enemyBreakMaxHp: structureMaxHp('wall') },
  B: { ...OPEN, passable: false, cover: COMBAT_CONFIG.cover.barricade, enemyBreakMaxHp: structureMaxHp('barricade') },
  G: { ...OPEN, blocksSight: true, enemyBreakMaxHp: structureMaxHp('door') },
  P: { ...OPEN, standCover: COMBAT_CONFIG.cover.platform, standAccuracyBonus: COMBAT_CONFIG.cover.platformAccuracyBonus },
  D: { ...OPEN, cover: COMBAT_CONFIG.cover.debris },
};

export function makeGrid(rows: readonly string[]): CombatGrid {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const n = width * height;
  const passable = new Uint8Array(n);
  const blocksSight = new Uint8Array(n);
  const cover = new Float64Array(n);
  const standCover = new Float64Array(n);
  const standAccuracyBonus = new Float64Array(n);
  const enemyBreakMaxHp = new Float64Array(n);
  rows.forEach((row, y) => {
    if (row.length !== width) throw new Error(`row ${y} has length ${row.length}, expected ${width}`);
    [...row].forEach((ch, x) => {
      const cell = LEGEND[ch];
      if (cell === undefined) throw new Error(`unknown legend '${ch}'`);
      const i = y * width + x;
      passable[i] = cell.passable ? 1 : 0;
      blocksSight[i] = cell.blocksSight ? 1 : 0;
      cover[i] = cell.cover;
      standCover[i] = cell.standCover;
      standAccuracyBonus[i] = cell.standAccuracyBonus;
      enemyBreakMaxHp[i] = cell.enemyBreakMaxHp;
    });
  });
  return { width, height, passable, blocksSight, cover, standCover, standAccuracyBonus, enemyBreakMaxHp };
}

/** An all-open grid of the given size. */
export function openGrid(width: number, height: number): CombatGrid {
  return makeGrid(Array.from({ length: height }, () => '.'.repeat(width)));
}

/** Plain-JSON fingerprint of a grid (typed arrays included) for "never mutated" checks. */
export function gridFingerprint(grid: CombatGrid): string {
  return JSON.stringify({
    width: grid.width,
    height: grid.height,
    passable: Array.from(grid.passable as ArrayLike<number>),
    blocksSight: Array.from(grid.blocksSight as ArrayLike<number>),
    cover: Array.from(grid.cover),
    standCover: Array.from(grid.standCover),
    standAccuracyBonus: Array.from(grid.standAccuracyBonus),
    enemyBreakMaxHp: Array.from(grid.enemyBreakMaxHp),
  });
}

/** Overhaul R1 CMB-21: an unarmoured profile. */
export const NO_ARMOR: ArmorProfile = {
  defense: { physical: 0, heat: 0 },
  slotPhysical: { body: 0, helmet: 0 },
};

/** Overhaul R1 CMB-21: a profile with the given track sums (slot split is irrelevant to CMB-20). */
export function armorProfile(physical: number, heat: number, slotPhysical = { body: physical, helmet: 0 }): ArmorProfile {
  return { defense: { physical, heat }, slotPhysical };
}

export function shooter(patch: Partial<ShooterSnapshot> = {}): ShooterSnapshot {
  return {
    id: 'c1',
    faction: 'colonist',
    tile: 0,
    weapon: 'pistol',
    ammo: 'standard',
    shootingLevel: COMBAT_CONFIG.accuracy.skillBaselineLevel,
    injuryAccuracyPenalty: 0,
    fireRatePenalty: 0,
    disrupted: false,
    prdStreak: 0,
    ...patch,
  };
}

export function target(patch: Partial<ShotTarget> = {}): ShotTarget {
  return { id: 'e1', tile: 0, tags: ['bio'], armor: NO_ARMOR, giant: false, ...patch };
}

/** Seeds 1..n as RngStates (createRng). */
export function seeds(n: number): RngState[] {
  return Array.from({ length: n }, (_, k) => createRng(k + 1));
}

// ---------------------------------------------------------------------------
// Map fixtures with batteries (PWR-35)
// ---------------------------------------------------------------------------

export function blankMap(width: number, height: number): MapState {
  const n = width * height;
  const nulls = (): null[] => new Array<null>(n).fill(null);
  return {
    width,
    height,
    terrain: new Array(n).fill('soil'),
    objects: nulls(),
    structures: { building: nulls(), floor: nulls(), roof: nulls(), wire: nulls() },
    buildingsById: {},
    nextBuildingSeq: 1,
    buildingIdByTile: new Int32Array(n).fill(-1),
    blueprints: {},
    designations: {},
    ruinParts: {},
    ruinTextile: {},
    ruinClusterByTile: {},
    hatchIndex: 0,
    orbitalBeamNodeAnchors: [],
    lastPlacement: [],
    dirtyFlags: { nav: false, room: false, power: false, hvac: false, safeZone: false },
    structureHp: {},
    facingByTile: {},
    disabledTileModules: {},
    enclosedDoors: [],
    roomIdByTile: new Int32Array(n).fill(-1),
    rooms: [],
  };
}

export interface BatterySpec {
  readonly x: number;
  readonly y: number;
  readonly stored?: number;
  readonly enabled?: boolean;
  readonly broken?: boolean;
}

/** Adds 1x2 batteries (ids nextBuildingSeq, +1, ... in spec order). */
export function withBatteries(map: MapState, specs: readonly BatterySpec[]): MapState {
  let buildingsById: Record<BuildingId, BuildingInstance> = { ...map.buildingsById };
  let seq = map.nextBuildingSeq;
  for (const s of specs) {
    const state: Record<string, BuildingStateValue> = {};
    if (s.stored !== undefined) state['stored'] = s.stored;
    if (s.broken !== undefined) state['broken'] = s.broken;
    buildingsById = {
      ...buildingsById,
      [seq]: {
        id: seq,
        kind: 'battery',
        anchorTile: s.y * map.width + s.x,
        rotation: 0,
        enabled: s.enabled ?? true,
        state,
      },
    };
    seq++;
  }
  const next: MapState = { ...map, buildingsById, nextBuildingSeq: seq };
  return { ...next, buildingIdByTile: computeBuildingIdByTile(next, BUILD_CONFIG) };
}

/** Plain-JSON fingerprint of a map (typed arrays included) for "never mutated" checks. */
export function mapFingerprint(map: MapState): string {
  return JSON.stringify(map, (_key, value: unknown) =>
    value instanceof Int32Array || value instanceof Uint8Array || value instanceof Float64Array ? Array.from(value) : value,
  );
}
