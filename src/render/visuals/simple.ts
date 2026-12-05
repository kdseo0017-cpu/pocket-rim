/**
 * Simplified visual registry for the strategic zoom (ARCH-16 LOD). Flat colour blocks and dots,
 * cheap to draw, never any text. All positions go through `env.projection`; only sizes use
 * `lengthToScreen` (the colonist dot keeps a minimum on-screen radius from ViewConfig.lod).
 */

import { VIEW_CONFIG } from '../../data/viewConfig';
import type { ItemKindId } from '../../sim/items/types';
import type { BlueprintKind, BuildingKindId, DesignationKind, TerrainId } from '../../sim/map/types';
import type { GrowingCropId, StockpilePriority, ZoneKind } from '../../sim/map/types';
import type { Vec2 } from '../../sim/world/types';
import type {
  ColonistLook,
  DrawEnv,
  FootprintDrawer,
  PowerLensState,
  PowerNetStatus,
  TempBand,
  TileDrawer,
  TileObjectId,
  VisualRegistry,
} from '../types';
import { PALETTE, RESOURCE_COLOURS } from './palette';
import { zoneFill } from './lens';

const TAU = Math.PI * 2;

/** A flat, tile-sized block of one colour. */
function block(colour: string): TileDrawer {
  return (env: DrawEnv, x: number, y: number): void => {
    const p = env.projection.tileToScreen(x, y);
    const s = env.projection.lengthToScreen(1);
    env.ctx.fillStyle = colour;
    env.ctx.fillRect(p.sx, p.sy, s, s);
  };
}

/** A small centred square marker of one colour. */
function marker(colour: string): TileDrawer {
  return (env: DrawEnv, x: number, y: number): void => {
    const p = env.projection.tileToScreen(x, y);
    const s = env.projection.lengthToScreen(1);
    const size = s / 2;
    env.ctx.fillStyle = colour;
    env.ctx.fillRect(p.sx + s / 2 - size / 2, p.sy + s / 2 - size / 2, size, size);
  };
}

const noopTile: TileDrawer = (_env: DrawEnv, _x: number, _y: number): void => {};
const noopColonist = (_env: DrawEnv, _pos: Vec2): void => {};

const terrain: Readonly<Record<TerrainId, TileDrawer>> = {
  soil: block(PALETTE.soil),
  rockFloor: block(PALETTE.rockFloor),
};

const objects: Readonly<Record<TileObjectId, TileDrawer>> = {
  rockHill: block(PALETTE.rockHill),
  steelVein: block(PALETTE.steelVein),
  ruin: block(PALETTE.ruin),
  tree: block(PALETTE.treeCanopy),
  berryBush: block(PALETTE.berryBush),
  shelterHatch: block(PALETTE.hazardYellow),
};

const orbitalBeamNode: FootprintDrawer = (env, x, y, w, h) => {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const width = w * s;
  const height = h * s;
  env.ctx.fillStyle = PALETTE.beamPad;
  env.ctx.fillRect(p.sx, p.sy, width, height);
  const core = Math.min(width, height) * 0.5;
  env.ctx.fillStyle = PALETTE.beamCore;
  env.ctx.fillRect(p.sx + width / 2 - core / 2, p.sy + height / 2 - core / 2, core, core);
};

const buildings: Readonly<Record<'wall' | 'door', TileDrawer>> = {
  wall: block(PALETTE.wall),
  door: block(PALETTE.door),
};

const floor: TileDrawer = (env, x, y) => {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  env.ctx.fillStyle = PALETTE.floorTile;
  env.ctx.fillRect(p.sx, p.sy, s, s);
};

const indoorRoom: TileDrawer = (env, x, y) => {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  env.ctx.fillStyle = PALETTE.indoorTint;
  env.ctx.fillRect(p.sx, p.sy, s, s);
};

function simpleCrop(env: DrawEnv, x: number, y: number, crop: GrowingCropId, growth: number, frost: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ripe = growth >= 1;
  const colour =
    crop === 'rice'
      ? ripe
        ? PALETTE.cropRiceRipe
        : PALETTE.cropRice
      : ripe
        ? PALETTE.cropSweetPotatoRipe
        : PALETTE.cropSweetPotato;
  const size = s / 2;
  env.ctx.fillStyle = colour;
  env.ctx.fillRect(p.sx + s / 2 - size / 2, p.sy + s / 2 - size / 2, size, size);
  const f = Math.min(Math.max(frost, 0), 1);
  if (f > 0) {
    env.ctx.save();
    env.ctx.globalAlpha = f * 0.6;
    env.ctx.fillStyle = PALETTE.cropFrost;
    env.ctx.fillRect(p.sx + s / 2 - size / 2, p.sy + s / 2 - size / 2, size, size);
    env.ctx.restore();
  }
}

const berryBushRegrowing: TileDrawer = marker(PALETTE.berryBush);

const roof: TileDrawer = noopTile;

const wire: TileDrawer = (env, x, y) => {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const thickness = s * 0.08;
  env.ctx.fillStyle = PALETTE.wire;
  env.ctx.fillRect(p.sx + s * 0.2, p.sy + s / 2 - thickness / 2, s * 0.6, thickness);
  env.ctx.fillRect(p.sx + s / 2 - thickness / 2, p.sy + s * 0.2, thickness, s * 0.6);
};

const facility = (env: DrawEnv, x: number, y: number, w: number, h: number, _kind: BuildingKindId): void => {
  const p = env.projection.tileToScreen(x, y);
  const width = env.projection.lengthToScreen(w);
  const height = env.projection.lengthToScreen(h);
  env.ctx.fillStyle = PALETTE.facility;
  env.ctx.fillRect(p.sx, p.sy, width, height);
};

function groundItem(env: DrawEnv, x: number, y: number, itemKind: ItemKindId, _amount: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const size = s / 2;
  env.ctx.fillStyle = RESOURCE_COLOURS[itemKind];
  env.ctx.fillRect(p.sx + s / 2 - size / 2, p.sy + s / 2 - size / 2, size, size);
}

function unitRadius(env: DrawEnv): number {
  return Math.max(env.projection.lengthToScreen(0.5), VIEW_CONFIG.lod.unitMinRadiusPx);
}

function bodyColour(look: ColonistLook): string {
  if (look.life === 'dead') return PALETTE.dead;
  if (look.life === 'incapacitated') return PALETTE.incapacitated;
  const colours = PALETTE.colonist;
  return colours[look.index % colours.length] ?? PALETTE.incapacitated;
}

function colonist(env: DrawEnv, pos: Vec2, look: ColonistLook): void {
  const p = env.projection.tileToScreen(pos.x, pos.y);
  const radius = unitRadius(env);
  const ctx = env.ctx;

  ctx.fillStyle = bodyColour(look);
  ctx.beginPath();
  ctx.arc(p.sx, p.sy, radius, 0, TAU);
  ctx.fill();

  if (look.selected) {
    ctx.strokeStyle = PALETTE.selection;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, radius * 2, 0, TAU);
    ctx.stroke();
  }
}

function blueprint(env: DrawEnv, x: number, y: number, _kind: BlueprintKind, _progress: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  env.ctx.strokeStyle = PALETTE.blueprintStroke;
  env.ctx.lineWidth = 1;
  env.ctx.strokeRect(p.sx, p.sy, s, s);
}

const designation: Readonly<Record<DesignationKind, TileDrawer>> = {
  mine: marker(PALETTE.designationMine),
  chop: marker(PALETTE.designationChop),
  deconstruct: marker(PALETTE.designationDeconstruct),
  demolish: marker(PALETTE.designationDemolish),
  // W2-2 phase-1 compile stub: forage reuses the chop marker until phase 2 adds its own colour.
  forage: marker(PALETTE.designationChop),
};

function preview(env: DrawEnv, x: number, y: number, valid: boolean): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  env.ctx.fillStyle = valid ? PALETTE.previewValidFill : PALETTE.previewInvalidFill;
  env.ctx.fillRect(p.sx, p.sy, s, s);
}

function selection(env: DrawEnv, pos: Vec2): void {
  const p = env.projection.tileToScreen(pos.x, pos.y);
  const radius = unitRadius(env);
  env.ctx.strokeStyle = PALETTE.selection;
  env.ctx.lineWidth = 1;
  env.ctx.beginPath();
  env.ctx.arc(p.sx, p.sy, radius * 2, 0, TAU);
  env.ctx.stroke();
}

function path(env: DrawEnv, points: readonly Vec2[]): void {
  const first = points[0];
  if (first === undefined || points.length < 2) return;
  const ctx = env.ctx;
  const start = env.projection.tileToScreen(first.x, first.y);
  ctx.strokeStyle = PALETTE.path;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(start.sx, start.sy);
  for (let i = 1; i < points.length; i++) {
    const point = points[i];
    if (point === undefined) continue;
    const screen = env.projection.tileToScreen(point.x, point.y);
    ctx.lineTo(screen.sx, screen.sy);
  }
  ctx.stroke();
}

const LENS_NET_FILL: Readonly<Record<PowerNetStatus, string>> = {
  ok: PALETTE.lensNetOk,
  deficit: PALETTE.lensNetDeficit,
};

const LENS_BUILDING_COLOUR: Readonly<Record<PowerLensState, string>> = {
  producing: PALETTE.lensProducing,
  consuming: PALETTE.lensConsuming,
  shed: PALETTE.lensShed,
  broken: PALETTE.lensBroken,
  off: PALETTE.lensOff,
  idle: PALETTE.lensIdle,
  battery: PALETTE.lensBattery,
};

const LENS_ROOM_FILL: Readonly<Record<TempBand, string>> = {
  cold: PALETTE.lensCold,
  comfort: PALETTE.lensComfort,
  hot: PALETTE.lensHot,
};

function lensNetTile(env: DrawEnv, x: number, y: number, status: PowerNetStatus): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  env.ctx.fillStyle = LENS_NET_FILL[status];
  env.ctx.fillRect(p.sx, p.sy, s, s);
}

function lensBuilding(env: DrawEnv, x: number, y: number, w: number, h: number, state: PowerLensState): void {
  const p = env.projection.tileToScreen(x, y);
  const width = env.projection.lengthToScreen(w);
  const height = env.projection.lengthToScreen(h);
  const s = env.projection.lengthToScreen(1);
  const colour = LENS_BUILDING_COLOUR[state];
  env.ctx.strokeStyle = colour;
  env.ctx.lineWidth = 1;
  env.ctx.strokeRect(p.sx, p.sy, width, height);
  const dot = s / 2;
  env.ctx.fillStyle = colour;
  env.ctx.fillRect(p.sx, p.sy, dot, dot);
}

function lensRoomTile(env: DrawEnv, x: number, y: number, band: TempBand): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  env.ctx.fillStyle = LENS_ROOM_FILL[band];
  env.ctx.fillRect(p.sx, p.sy, s, s);
}

function lensRoomLabel(_env: DrawEnv, _x: number, _y: number, _tempC: number, _band: TempBand): void {
  // Strategic zoom shows the room colour only (UX-11): no text.
}

function lensEmbedSide(env: DrawEnv, x: number, y: number, side: 'front' | 'back'): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const ctx = env.ctx;
  const cx = p.sx + s / 2;
  ctx.fillStyle = side === 'front' ? PALETTE.lensFront : PALETTE.lensBack;
  ctx.beginPath();
  if (side === 'front') {
    ctx.moveTo(cx, p.sy + s * 0.2);
    ctx.lineTo(cx + s * 0.28, p.sy + s * 0.72);
    ctx.lineTo(cx - s * 0.28, p.sy + s * 0.72);
  } else {
    ctx.moveTo(cx, p.sy + s * 0.8);
    ctx.lineTo(cx + s * 0.28, p.sy + s * 0.28);
    ctx.lineTo(cx - s * 0.28, p.sy + s * 0.28);
  }
  ctx.closePath();
  ctx.fill();
}

function lensZoneTile(
  env: DrawEnv,
  x: number,
  y: number,
  zone: ZoneKind,
  priority: StockpilePriority | null,
  crop: GrowingCropId | null,
): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  env.ctx.fillStyle = zoneFill(zone, priority, crop);
  env.ctx.fillRect(p.sx, p.sy, s, s);
}

export const VISUALS_SIMPLE: VisualRegistry = {
  terrain,
  floor,
  wire,
  indoorRoom,
  crop: simpleCrop,
  orbitalBeamNode,
  shadow: {
    object: noopTile,
    building: noopTile,
    colonist: noopColonist,
  },
  objects,
  berryBushRegrowing,
  buildings,
  facility,
  groundItem,
  colonist,
  roof,
  blueprint,
  designation,
  preview,
  selection,
  path,
  lens: {
    netTile: lensNetTile,
    building: lensBuilding,
    roomTile: lensRoomTile,
    roomLabel: lensRoomLabel,
    embedSide: lensEmbedSide,
    zoneTile: lensZoneTile,
  },
};
