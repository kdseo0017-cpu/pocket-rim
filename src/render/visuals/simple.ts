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
  FacilityLook,
  FootprintDrawer,
  PowerLensState,
  PowerNetStatus,
  TempBand,
  TileDrawer,
  TileObjectId,
  VisualRegistry,
} from '../types';
import { BODY_TYPES, GROUND_RESOURCE_GROUP_BY_ITEM, HAT_HEADGEAR_IDS } from '../types';
import {
  CROP_SIMPLE_COLOURS,
  FACILITY_SIMPLE_COLOURS,
  OBJECT_SIMPLE_COLOURS,
  PALETTE,
  RESOURCE_GROUP_SIMPLE_COLOURS,
} from './palette';
import { zoneFill } from './lens';
import { formationSlot, juice, smoke, supportAim } from './combat';
import { handleArrow, lineHighlight, makePlacementGhost, placementTile, rangeCircle } from './overlays';
import { enemySimple } from './enemies';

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
  rockHill: block(OBJECT_SIMPLE_COLOURS.rockHill),
  steelVein: block(OBJECT_SIMPLE_COLOURS.steelVein),
  ruin: block(OBJECT_SIMPLE_COLOURS.ruin),
  tree: block(OBJECT_SIMPLE_COLOURS.tree),
  berryBush: block(OBJECT_SIMPLE_COLOURS.berryBush),
  shelterHatch: simpleShelterHatch,
  bedrock: block(OBJECT_SIMPLE_COLOURS.bedrock),
  debris: block(OBJECT_SIMPLE_COLOURS.debris),
};

function simpleShelterHatch(env: DrawEnv, x: number, y: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const c = env.projection.tileToScreen(x + 0.5, y + 0.5);
  env.ctx.fillStyle = PALETTE.hatchTop;
  env.ctx.beginPath();
  env.ctx.arc(c.sx, c.sy, s * 0.4, 0, TAU);
  env.ctx.fill();
  const led = VIEW_CONFIG.art.simpleHatchLedPx;
  const d = s * 0.22;
  const lx = Math.min(Math.max(c.sx + d * Math.cos(Math.PI / 6) - led / 2, p.sx), p.sx + s - led);
  const ly = Math.min(Math.max(c.sy + d * Math.sin(Math.PI / 6) - led / 2, p.sy), p.sy + s - led);
  env.ctx.fillStyle = PALETTE.amberGlow;
  env.ctx.fillRect(lx, ly, led, led);
}

const orbitalBeamNode: FootprintDrawer = (env, x, y, w, h) => {
  const p = env.projection.tileToScreen(x, y);
  const width = env.projection.lengthToScreen(w);
  const height = env.projection.lengthToScreen(h);
  env.ctx.fillStyle = PALETTE.beamSimplePad;
  env.ctx.fillRect(p.sx, p.sy, width, height);
  const c = env.projection.tileToScreen(x + w / 2, y + h / 2);
  env.ctx.fillStyle = PALETTE.beamSimpleCore;
  env.ctx.beginPath();
  env.ctx.arc(c.sx, c.sy, Math.min(width, height) * 0.25, 0, TAU);
  env.ctx.fill();
};

// PR-W3-3A: the defence structures (MAP-56) have their own flat colours. PR-S S2: ramparts by tier, gates one colour.
const buildings: Readonly<
  Record<'wall' | 'door' | 'sandbag' | 'barricade' | 'rampartWood' | 'rampartStone' | 'rampartSteel' | 'gateWood' | 'gateStone' | 'gateSteel', TileDrawer>
> = {
  wall: block(PALETTE.wallTop),
  door: block(PALETTE.doorTop),
  sandbag: block(PALETTE.sandbagSimple),
  barricade: block(PALETTE.barricadeSimple),
  rampartWood: block(PALETTE.rampartWoodSimple),
  rampartStone: block(PALETTE.rampartStoneSimple),
  rampartSteel: block(PALETTE.rampartSteelSimple),
  gateWood: block(PALETTE.gateSimple),
  gateStone: block(PALETTE.gateSimple),
  gateSteel: block(PALETTE.gateSimple),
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
  const colour = ripe ? CROP_SIMPLE_COLOURS[crop] : PALETTE.potatoLeaf;
  const size = s / 2;
  env.ctx.fillStyle = colour;
  env.ctx.fillRect(p.sx + s / 2 - size / 2, p.sy + s / 2 - size / 2, size, size);
  const f = Math.min(Math.max(frost, 0), 1);
  if (f > 0) {
    env.ctx.save();
    env.ctx.globalAlpha = f * 0.6;
    env.ctx.fillStyle = PALETTE.frostTint;
    env.ctx.fillRect(p.sx + s / 2 - size / 2, p.sy + s / 2 - size / 2, size, size);
    env.ctx.restore();
  }
}

const berryBushRegrowing: TileDrawer = marker(PALETTE.treeCanopy);

const roof: TileDrawer = noopTile;

const wire: TileDrawer = (env, x, y) => {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  const thickness = s * 0.08;
  env.ctx.fillStyle = PALETTE.wire;
  env.ctx.fillRect(p.sx + s * 0.2, p.sy + s / 2 - thickness / 2, s * 0.6, thickness);
  env.ctx.fillRect(p.sx + s / 2 - thickness / 2, p.sy + s * 0.2, thickness, s * 0.6);
};

const facility = (env: DrawEnv, x: number, y: number, w: number, h: number, kind: BuildingKindId, _look: FacilityLook): void => {
  const p = env.projection.tileToScreen(x, y);
  const width = env.projection.lengthToScreen(w);
  const height = env.projection.lengthToScreen(h);
  env.ctx.fillStyle = FACILITY_SIMPLE_COLOURS[kind];
  env.ctx.fillRect(p.sx, p.sy, width, height);
};

function groundItem(env: DrawEnv, x: number, y: number, itemKind: ItemKindId, _amount: number): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  env.ctx.fillStyle = RESOURCE_GROUP_SIMPLE_COLOURS[GROUND_RESOURCE_GROUP_BY_ITEM[itemKind]];
  env.ctx.fillRect(p.sx + s / 4, p.sy + s / 4, s / 2, s / 2);
}

function unitRadius(env: DrawEnv): number {
  return Math.max(env.projection.lengthToScreen(0.5), VIEW_CONFIG.lod.unitMinRadiusPx);
}

function bodyColour(look: ColonistLook): string {
  if (look.life === 'dead') return PALETTE.dead;
  if (look.life === 'incapacitated') return PALETTE.incapacitated;
  return look.appearance.shirtColour;
}

/** Head centre drops 0.25 body radii; the head radius is 0.45 body radii (pure figure ratios). */
const HEAD_DY_R = 0.25;
const HEAD_R_R = 0.45;
/** Selection ring radius is twice the body radius. */
const SELECTION_R_MULT = 2;

function colonist(env: DrawEnv, pos: Vec2, look: ColonistLook): void {
  const p = env.projection.tileToScreen(pos.x, pos.y);
  const s = env.projection.lengthToScreen(1);
  const a = look.appearance;
  const body = BODY_TYPES[a.bodyType];
  const R = Math.max(body.simpleR * s, VIEW_CONFIG.lod.unitMinRadiusPx);
  const ctx = env.ctx;

  ctx.fillStyle = bodyColour(look);
  ctx.beginPath();
  ctx.arc(p.sx, p.sy, R, 0, TAU);
  ctx.fill();

  if (look.life === 'active') {
    const headR = HEAD_R_R * R;
    const hx = p.sx;
    const hy = p.sy - HEAD_DY_R * R;
    ctx.fillStyle = a.skinColour;
    ctx.beginPath();
    ctx.arc(hx, hy, headR, 0, TAU);
    ctx.fill();
    ctx.fillStyle = HAT_HEADGEAR_IDS.includes(a.headgear) ? a.hatColour : a.hairColour;
    ctx.beginPath();
    ctx.arc(hx, hy, headR, Math.PI, 2 * Math.PI);
    ctx.closePath();
    ctx.fill();
  }

  if (look.selected) {
    ctx.strokeStyle = PALETTE.selection;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, SELECTION_R_MULT * R, 0, TAU);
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

function preview(env: DrawEnv, x: number, y: number, valid: boolean, outward = 0): void {
  const p = env.projection.tileToScreen(x, y);
  const s = env.projection.lengthToScreen(1);
  env.ctx.fillStyle = valid ? PALETTE.previewValidFill : PALETTE.previewInvalidFill;
  env.ctx.fillRect(p.sx, p.sy, s, s);
  if (outward === 0) return;
  // PR-S S2: a plain outward band on each outward edge (N=1 E=2 S=4 W=8).
  const band = s * 0.2;
  env.ctx.fillStyle = PALETTE.previewOutward;
  if ((outward & 1) !== 0) env.ctx.fillRect(p.sx, p.sy, s, band);
  if ((outward & 2) !== 0) env.ctx.fillRect(p.sx + s - band, p.sy, band, s);
  if ((outward & 4) !== 0) env.ctx.fillRect(p.sx, p.sy + s - band, s, band);
  if ((outward & 8) !== 0) env.ctx.fillRect(p.sx, p.sy, band, s);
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

/** PR-W3-3A: no raider shadow / blood dots in the strategic overview. */
const noopEnemy = (_env: DrawEnv, _pos: Vec2): void => {};
const noopBleed = (_env: DrawEnv, _pos: Vec2): void => {};
const noopTerrainOverlay = (): void => {};

export const VISUALS_SIMPLE: VisualRegistry = {
  terrain,
  terrainOverlay: noopTerrainOverlay,
  floor,
  wire,
  indoorRoom,
  crop: simpleCrop,
  orbitalBeamNode,
  shadow: {
    object: noopTile,
    building: noopTile,
    colonist: noopColonist,
    enemy: noopEnemy,
  },
  bleed: noopBleed,
  objects,
  berryBushRegrowing,
  buildings,
  facility,
  groundItem,
  colonist,
  enemy: enemySimple,
  roof,
  blueprint,
  designation,
  preview,
  selection,
  path,
  smoke,
  formationSlot,
  supportAim,
  rangeCircle,
  placementTile,
  placementGhost: makePlacementGhost(facility),
  handleArrow,
  lineHighlight,
  juice,
  lens: {
    netTile: lensNetTile,
    building: lensBuilding,
    roomTile: lensRoomTile,
    roomLabel: lensRoomLabel,
    zoneTile: lensZoneTile,
  },
};
