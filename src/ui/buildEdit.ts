/**
 * CoC build UI (director 2026-12-13) — pure edit logic of the build mode (ARCH-01: reads the world, never mutates it).
 *
 * - Facility placement ghost: kept as a DOUBLED centre (`center2` = 2 x the footprint centre, integer) so 90° rotations
 *   pivot in place without drifting (a 2x1 <-> 1x2 swap cannot keep a half-tile centre with an integer anchor);
 *   the top-left anchor is derived. Moves (drag / nudge / tap) shift the centre by whole tiles and keep the footprint
 *   inside the map.
 * - Wall / wire / rampart line handles: straight, axis-locked extension from the last segment's end tile (thickness
 *   per structure, ViewConfig.lineHandles.thickness — PR-S S2 rampart 2).
 * - [줄 선택] / [제거]: the straight run through a tile along one axis, and the commands that clear it.
 * - Bottom-centre context buttons: which ones show.
 */

import { VIEW_CONFIG } from '../data/viewConfig';
import type { LineHandleStructure, ViewConfig } from '../data/viewConfig';
import type { Dir4 } from '../render/types';
import { blueprintKey, toIndex } from '../sim/map';
import { OUTWARD_CHOICES } from '../sim/map/types';
import type { BuildingKindId, OutwardChoice, Rotation, StructureKind, TilePos } from '../sim/map/types';
import type { SimCommand, SimConfig, WorldState } from '../sim/world/types';
import { TOOL_SPECS } from './tools';
import type { ToolId } from './types';

/** Map size in tiles. */
export interface GridSize {
  readonly width: number;
  readonly height: number;
}

/** Rotated footprint size in tiles. */
export interface FootprintSize {
  readonly w: number;
  readonly h: number;
}

const STEP: Readonly<Record<Dir4, TilePos>> = {
  up: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

// ---------------------------------------------------------------------------------------------------------------
// Facility placement ghost
// ---------------------------------------------------------------------------------------------------------------

/** Footprint of `kind` at `rotation` (odd rotations swap w / h, MAP-51). */
export function placementSize(kind: BuildingKindId, rotation: Rotation, config: SimConfig): FootprintSize {
  const size = config.build.buildings[kind].size;
  return rotation % 2 === 1 ? { w: size.h, h: size.w } : { w: size.w, h: size.h };
}

/** Top-left anchor of a footprint whose doubled centre is `center2`. */
export function anchorOfCenter(center2: TilePos, size: FootprintSize): TilePos {
  return { x: Math.floor((center2.x - size.w) / 2), y: Math.floor((center2.y - size.h) / 2) };
}

/** Doubled centre of one tile (the footprint centred on that tile; the tile is always inside it). */
export function centerOfTile(tile: TilePos): TilePos {
  return { x: tile.x * 2 + 1, y: tile.y * 2 + 1 };
}

/** Moves the doubled centre (by whole tiles) so the footprint lies inside the map. */
export function clampCenter(center2: TilePos, size: FootprintSize, grid: GridSize): TilePos {
  const a = anchorOfCenter(center2, size);
  const x = Math.min(Math.max(a.x, 0), Math.max(0, grid.width - size.w));
  const y = Math.min(Math.max(a.y, 0), Math.max(0, grid.height - size.h));
  return { x: center2.x + (x - a.x) * 2, y: center2.y + (y - a.y) * 2 };
}

/** Ghost centre after a one-tile nudge toward `dir` (a placement arrow tap), kept inside the map. */
export function nudgeCenter(center2: TilePos, dir: Dir4, size: FootprintSize, grid: GridSize): TilePos {
  const step = STEP[dir];
  return clampCenter({ x: center2.x + step.x * 2, y: center2.y + step.y * 2 }, size, grid);
}

/**
 * Ghost centre while dragging: the grabbed tile follows the finger tile by tile (the footprint keeps its offset to
 * the finger, so it never jumps under it), kept inside the map.
 */
export function dragCenter(start2: TilePos, grab: TilePos, now: TilePos, size: FootprintSize, grid: GridSize): TilePos {
  return clampCenter({ x: start2.x + (now.x - grab.x) * 2, y: start2.y + (now.y - grab.y) * 2 }, size, grid);
}

/** Tiles of the rotated footprint anchored at `anchor` (row-major). */
export function footprintTiles(anchor: TilePos, size: FootprintSize): TilePos[] {
  const tiles: TilePos[] = [];
  for (let dy = 0; dy < size.h; dy++) {
    for (let dx = 0; dx < size.w; dx++) tiles.push({ x: anchor.x + dx, y: anchor.y + dy });
  }
  return tiles;
}

/** Centre (continuous tile point) of the footprint — where a building range circle is drawn. */
export function footprintCentre(anchor: TilePos, size: FootprintSize): { readonly x: number; readonly y: number } {
  return { x: anchor.x + size.w / 2, y: anchor.y + size.h / 2 };
}

/** Range circle radius of a building kind (ViewConfig.rangeCircles.buildings), null = it has none. */
export function buildingRange(kind: BuildingKindId, config: SimConfig, view: ViewConfig = VIEW_CONFIG): number | null {
  const source = view.rangeCircles.buildings[kind];
  return source === undefined ? null : source(config);
}

// ---------------------------------------------------------------------------------------------------------------
// Wall / wire line handles
// ---------------------------------------------------------------------------------------------------------------

/** The structure a tool edits with the line handles (wall / wire / rampart, ViewConfig.lineHandles), null = none. */
export function lineStructure(tool: ToolId | null, view: ViewConfig = VIEW_CONFIG): LineHandleStructure | null {
  if (tool === null) return null;
  const action = TOOL_SPECS[tool].action;
  if (action.kind !== 'blueprint') return null;
  const structure = action.structure;
  return view.lineHandles.structures.find((s) => s === structure) ?? null;
}

/**
 * PR-S S2: tiles across a line drawn by `tool` — the drag outline depth and the handle extension width
 * (ViewConfig.lineHandles.thickness of its line structure; 1 for every other tool).
 */
export function lineThickness(tool: ToolId | null, view: ViewConfig = VIEW_CONFIG): number {
  const structure = lineStructure(tool, view);
  return structure === null ? 1 : view.lineHandles.thickness[structure];
}

/**
 * Number of tiles the handle extends: the finger's distance from `from` along `dir` only (the other axis is ignored —
 * axis lock); dragging back past the start gives 0.
 */
export function lineLength(from: TilePos, dir: Dir4, pointer: TilePos): number {
  const step = STEP[dir];
  return Math.max(0, (pointer.x - from.x) * step.x + (pointer.y - from.y) * step.y);
}

/**
 * Tiles added by dragging the `dir` handle of `from` to `pointer`: `lineLength` tiles straight from `from` (exclusive)
 * toward `dir`, each `thickness` tiles wide across the axis (extra rows on the +x / +y side). Row-major per step.
 * PR-S S2: a thick line (thickness > 1) that adds anything also fills the extra rows beside `from` itself (the corner
 * block where a turned line meets the previous segment — a 2-thick ㄱ turn has no notch on its +x / +y side).
 */
export function extendLine(from: TilePos, dir: Dir4, pointer: TilePos, thickness: number): TilePos[] {
  const step = STEP[dir];
  const across: TilePos = step.x === 0 ? { x: 1, y: 0 } : { x: 0, y: 1 };
  const n = lineLength(from, dir, pointer);
  const rows = Math.max(1, Math.floor(thickness));
  const tiles: TilePos[] = [];
  if (n > 0) {
    for (let t = 1; t < rows; t++) tiles.push({ x: from.x + across.x * t, y: from.y + across.y * t });
  }
  for (let k = 1; k <= n; k++) {
    for (let t = 0; t < rows; t++) {
      tiles.push({ x: from.x + step.x * k + across.x * t, y: from.y + step.y * k + across.y * t });
    }
  }
  return tiles;
}

/** New handle tile after an extension: the last tile on the axis (`from` itself when nothing was added). */
export function lineEnd(from: TilePos, dir: Dir4, pointer: TilePos): TilePos {
  const step = STEP[dir];
  const n = lineLength(from, dir, pointer);
  return { x: from.x + step.x * n, y: from.y + step.y * n };
}

// ---------------------------------------------------------------------------------------------------------------
// [줄 선택] / [제거]
// ---------------------------------------------------------------------------------------------------------------

export type LineAxis = 'h' | 'v';

const tileKey = (t: TilePos): string => `${t.x},${t.y}`;

/**
 * Line member test of a structure: a pending selected tile, a blueprint of `structure`, or a built `structure` (the
 * three things [줄 선택] picks up).
 */
export function lineMemberTest(
  world: WorldState,
  structure: StructureKind,
  selection: readonly TilePos[],
  config: SimConfig,
): (tile: TilePos) => boolean {
  const { map } = world;
  const layer = config.build.structures[structure].layer;
  const picked = new Set(selection.map(tileKey));
  return (tile: TilePos): boolean => {
    if (tile.x < 0 || tile.y < 0 || tile.x >= map.width || tile.y >= map.height) return false;
    if (picked.has(tileKey(tile))) return true;
    const index = toIndex(map.width, tile.x, tile.y);
    if (map.blueprints[blueprintKey(layer, index)]?.kind === structure) return true;
    return map.structures[layer][index] === structure;
  };
}

/** The contiguous run of members through `origin` along `axis` (empty when origin is not a member), in axis order. */
export function lineThrough(origin: TilePos, axis: LineAxis, isMember: (tile: TilePos) => boolean): TilePos[] {
  if (!isMember(origin)) return [];
  const dx = axis === 'h' ? 1 : 0;
  const dy = axis === 'v' ? 1 : 0;
  let start = origin;
  while (isMember({ x: start.x - dx, y: start.y - dy })) start = { x: start.x - dx, y: start.y - dy };
  const run: TilePos[] = [];
  for (let t = start; isMember(t); t = { x: t.x + dx, y: t.y + dy }) run.push(t);
  return run;
}

/** Axis [줄 선택] picks first: the longer run through origin (tie -> horizontal). */
export function lineAxis(origin: TilePos, isMember: (tile: TilePos) => boolean): LineAxis {
  return lineThrough(origin, 'v', isMember).length > lineThrough(origin, 'h', isMember).length ? 'v' : 'h';
}

/**
 * [제거] on picked tiles: pending selected tiles are dropped from the selection, blueprints of `structure` are
 * cancelled (cancelBlueprints — the existing cancel, which clears every layer's blueprint on those tiles), built
 * `structure` tiles get the existing demolish designation (철거, the designation that targets built structures).
 */
export function lineRemove(
  world: WorldState,
  structure: StructureKind,
  tiles: readonly TilePos[],
  selection: readonly TilePos[],
  config: SimConfig,
): { readonly selection: TilePos[]; readonly commands: SimCommand[] } {
  const { map } = world;
  const layer = config.build.structures[structure].layer;
  const removed = new Set(tiles.map(tileKey));
  const keep = selection.filter((t) => !removed.has(tileKey(t)));
  const cancel: TilePos[] = [];
  const demolish: TilePos[] = [];
  for (const tile of tiles) {
    if (tile.x < 0 || tile.y < 0 || tile.x >= map.width || tile.y >= map.height) continue;
    const index = toIndex(map.width, tile.x, tile.y);
    if (map.blueprints[blueprintKey(layer, index)]?.kind === structure) cancel.push(tile);
    else if (map.structures[layer][index] === structure && map.designations[String(index)] === undefined) demolish.push(tile);
  }
  const commands: SimCommand[] = [];
  if (cancel.length > 0) commands.push({ type: 'cancelBlueprints', tiles: cancel });
  if (demolish.length > 0) commands.push({ type: 'designateHarvest', designation: 'demolish', tiles: demolish });
  return { selection: keep, commands };
}

// ---------------------------------------------------------------------------------------------------------------
// Bottom-centre context buttons
// ---------------------------------------------------------------------------------------------------------------

/**
 * Context buttons (CoC Remove / Rotate spot): placement [비우기] [회전]; wall / wire edit [줄 선택] [제거]; PR-S S2
 * rampart / gate tools [바깥 방향] (auto → N → E → S → W, MAP-77 OutwardChoice).
 */
export type ContextActionId = 'placeClear' | 'rotate' | 'lineSelect' | 'lineRemove' | 'outward';

export interface ContextState {
  /** Facility placement in progress: its kind and whether the ghost is on the map. */
  readonly placement: { readonly kind: BuildingKindId; readonly placed: boolean } | null;
  /** Line tool (wall / wire) active. */
  readonly lineTool: boolean;
  /** [줄 선택] would pick something (the last tapped tile is a line member). */
  readonly canPickLine: boolean;
  /** Tiles [제거] would act on (picked line, else the last tapped member tile). */
  readonly removeCount: number;
  /** PR-S S2: a rampart / gate tool (a fortification blueprint) is active — the [바깥 방향] button shows. */
  readonly outwardTool?: boolean;
}

/**
 * Which context buttons show, in order. Placement: [비우기] while the ghost is on the map, [회전] only for a rotatable
 * kind (config.build.buildings[kind].rotatable). PR-S S2 rampart / gate tool: [바깥 방향] first. Line tool: [줄 선택]
 * when there is a member to pick, [제거] when there is something to remove.
 */
export function contextActions(state: ContextState, config: SimConfig): ContextActionId[] {
  const out: ContextActionId[] = [];
  if (state.placement !== null) {
    if (state.placement.placed) out.push('placeClear');
    if (config.build.buildings[state.placement.kind].rotatable) out.push('rotate');
    return out;
  }
  if (state.outwardTool === true) out.push('outward');
  if (state.lineTool) {
    if (state.canPickLine) out.push('lineSelect');
    if (state.removeCount > 0) out.push('lineRemove');
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// PR-S S2 rampart / gate outward side
// ---------------------------------------------------------------------------------------------------------------

/** A tool that places a fortification blueprint (rampart / gate — config.build.structures[kind].fortification). */
export function isOutwardTool(tool: ToolId | null, config: SimConfig): boolean {
  if (tool === null) return false;
  const action = TOOL_SPECS[tool].action;
  return action.kind === 'blueprint' && config.build.structures[action.structure].fortification !== undefined;
}

/** [바깥 방향] press: the next OUTWARD_CHOICES entry (auto → north → east → south → west → auto). */
export function nextOutward(current: OutwardChoice): OutwardChoice {
  const index = OUTWARD_CHOICES.indexOf(current);
  return OUTWARD_CHOICES[(index + 1) % OUTWARD_CHOICES.length] ?? 'auto';
}
