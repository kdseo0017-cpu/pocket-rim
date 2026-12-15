import { useEffect, useMemo, useRef, useState } from 'react';
import { SIM_CONFIG } from '../../data/worldConfig';
import { VIEW_CONFIG } from '../../data/viewConfig';
import type { LensId, ZoneToolId } from '../../data/viewConfig';
import type { GameRuntime } from '../../host/types';
import { interpolateColonistPositions } from '../../render';
import type { Dir4, DragMode, HandleHit, LensOverlay, OverlayState, PlacementMark, RangeCircleMark } from '../../render';
import { getBuildingAt } from '../../sim/map';
import type {
  BuildingKindId,
  BuildingPlacementRejectReason,
  OutwardChoice,
  ResourceAmounts,
  Rotation,
  TilePos,
} from '../../sim/map/types';
import type { ColonistId, Vec2, WorldState } from '../../sim/world/types';
import { escapeAction } from '../../ui/escape';
import { colonistRangeCircle } from '../../ui/rangeCircle';
import { pickColonist, previewCost } from '../../ui/hudModel';
import {
  anchorOfCenter,
  buildingRange,
  centerOfTile,
  clampCenter,
  contextActions,
  dragCenter,
  extendLine,
  footprintCentre,
  isOutwardTool,
  lineAxis,
  lineEnd,
  lineMemberTest,
  lineRemove,
  lineStructure,
  lineThickness,
  lineThrough,
  nextOutward,
  nudgeCenter,
  placementSize,
} from '../../ui/buildEdit';
import type { ContextActionId, LineAxis } from '../../ui/buildEdit';
import { buildingSheetCommands, facilityLens, facilityPreview, nextRotation } from '../../ui/powerTemp';
import { zoneToolCommands } from '../../ui/needsFood';
import { clipToMap, mergeTiles, previewTiles, rectTiles, toggleTile, toolCommands } from '../../ui/selection';
import { objectSheetCommands, objectSheetModel, viewTap } from '../../ui/targets';
import { TOOL_SPECS, toolsForMode } from '../../ui/tools';
import type {
  BuildingSheetAction,
  BuildingSheetModel,
  ModeId,
  ObjectSheetAction,
  ObjectSheetModel,
  SheetDetent,
  TargetRef,
  ToolId,
} from '../../ui/types';
import type { CanvasApi } from '../GameCanvas';

export interface UseSelectionOptions {
  readonly runtime: GameRuntime;
  readonly world: WorldState;
  readonly lensOpen: boolean;
  readonly setLensOpen: React.Dispatch<React.SetStateAction<boolean>>;
  readonly setActiveLens: React.Dispatch<React.SetStateAction<LensId | null>>;
  readonly lensOverlay: LensOverlay | null;
  readonly hubOpen: boolean;
  readonly closeHub: () => void;
  readonly setupOpen: boolean;
  readonly apiRef: React.RefObject<CanvasApi | null>;
  /**
   * CoC build UI (director 2026-12-13): tile at the centre of the map area above the bottom card row (a catalog card
   * puts the placement ghost there); null = unknown (no camera yet).
   */
  readonly spawnTile: () => TilePos | null;
}

/** Phases of a drag that started on a build handle (GameCanvas routes the paint-drag events there). */
export type HandleDragPhase = 'start' | 'move' | 'end' | 'cancel';

export interface SelectionState {
  readonly mode: ModeId;
  readonly tool: ToolId | null;
  readonly facilitySelected: boolean;
  readonly facilitySheetOpen: boolean;
  readonly setFacilitySheetOpen: React.Dispatch<React.SetStateAction<boolean>>;
  readonly target: TargetRef | null;
  readonly detent: SheetDetent;
  readonly setDetent: React.Dispatch<React.SetStateAction<SheetDetent>>;
  readonly followId: ColonistId | null;
  readonly setFollowId: React.Dispatch<React.SetStateAction<ColonistId | null>>;
  readonly followRef: React.RefObject<ColonistId | null>;
  readonly overlayRef: React.RefObject<OverlayState>;
  readonly selectedColonist: ColonistId | null;
  readonly dragMode: DragMode;
  readonly selectionCount: number;
  readonly validCount: number;
  readonly resourceBarCost: ResourceAmounts;
  readonly handleMode: (m: ModeId) => void;
  readonly handleTool: (t: ToolId) => void;
  readonly handleFacilityPick: (kind: BuildingKindId) => void;
  readonly handleFacilityRotate: () => void;
  /** CoC build UI: kind being placed (card row highlight), null = none. */
  readonly facilityKind: BuildingKindId | null;
  /** CoC build UI: why the ghost cannot be placed here (shown as a hint), null = valid / no ghost. */
  readonly placementReason: BuildingPlacementRejectReason | null;
  /** CoC build UI bottom-centre context buttons (placement [비우기] [회전] / line [줄 선택] [제거] / S2 [바깥 방향]). */
  readonly contextActions: readonly ContextActionId[];
  /** PR-S S2: rampart / gate outward choice (MAP-77) — the preview, the command and the [바깥 방향] face use it. */
  readonly outward: OutwardChoice;
  readonly handleContext: (id: ContextActionId) => void;
  /** CoC build UI: a tap that landed on a build handle (placement ghost / arrows, line handle arrows). */
  readonly handleHandleTap: (hit: HandleHit) => void;
  /** CoC build UI: a one-finger drag that started on a build handle (move the ghost / extend the line). */
  readonly handleHandleDrag: (phase: HandleDragPhase, hit: HandleHit, tile: TilePos | null) => void;
  readonly handleTrayConfirm: () => void;
  readonly handleTrayClear: () => void;
  readonly handleTap: (point: Vec2, tile: TilePos | null) => void;
  readonly handleRosterTap: (id: ColonistId) => void;
  readonly handleRosterDoubleTap: (id: ColonistId) => void;
  readonly selectColonist: (id: ColonistId) => void;
  readonly handleSelectStart: (tile: TilePos) => void;
  readonly handleSelectMove: (tile: TilePos) => void;
  readonly handleSelectEnd: (tile: TilePos | null) => void;
  readonly handleSelectCancel: () => void;
  readonly handleObjectAction: (model: ObjectSheetModel, action: ObjectSheetAction) => void;
  readonly handleBuildingAction: (model: BuildingSheetModel, action: BuildingSheetAction) => void;
  readonly handleCloseTarget: () => void;
  readonly runEscape: () => void;
  readonly resetInteraction: () => void;
}

export function useSelection({
  runtime,
  world,
  lensOpen,
  setLensOpen,
  setActiveLens,
  lensOverlay,
  hubOpen,
  closeHub,
  setupOpen,
  apiRef,
  spawnTile,
}: UseSelectionOptions): SelectionState {
  const [mode, setMode] = useState<ModeId>('select');
  const [tool, setTool] = useState<ToolId | null>(null);
  // CoC build UI: the ghost position is a doubled footprint centre (rotations pivot in place, see ui/buildEdit.ts).
  const [facility, setFacility] = useState<{
    readonly kind: BuildingKindId;
    readonly rotation: Rotation;
    readonly center2: TilePos | null;
  } | null>(null);
  /** CoC build UI: ghost move drag in progress (start centre + grabbed tile). */
  const moveDragRef = useRef<{ readonly start2: TilePos; readonly grab: TilePos } | null>(null);
  /** CoC build UI: line handle drag in progress (handle tile, direction, finger tile). */
  const [lineDrag, setLineDrag] = useState<{ readonly from: TilePos; readonly dir: Dir4; readonly pointer: TilePos } | null>(
    null,
  );
  /** CoC build UI: tile carrying the line handles (end of the last added segment). */
  const [lineHandle, setLineHandle] = useState<TilePos | null>(null);
  /** CoC build UI: last tapped / drawn-to tile of the line tool ([줄 선택] origin). */
  const [lastTapped, setLastTapped] = useState<TilePos | null>(null);
  /** CoC build UI: the [줄 선택] picked line. */
  const [lineSel, setLineSel] = useState<{ readonly origin: TilePos; readonly axis: LineAxis; readonly tiles: TilePos[] } | null>(
    null,
  );
  const [facilitySheetOpen, setFacilitySheetOpen] = useState(false);
  const [selection, setSelection] = useState<TilePos[]>([]);
  const [dragRect, setDragRect] = useState<{ readonly a: TilePos; readonly b: TilePos } | null>(null);
  const [target, setTarget] = useState<TargetRef | null>(null);
  const [detent, setDetent] = useState<SheetDetent>('half');
  const [followId, setFollowId] = useState<ColonistId | null>(null);
  /** PR-S S2 해석 e: rampart / gate outward side — 'auto' suggests it (closed ring → outside), an arrow forces one. */
  const [outward, setOutward] = useState<OutwardChoice>('auto');

  const overlayRef = useRef<OverlayState>({
    preview: [],
    selectedColonistId: null,
    lens: null,
    placement: null,
    lineHandle: null,
    lineHighlight: [],
  });
  const followRef = useRef<ColonistId | null>(null);
  followRef.current = followId;

  const structure = lineStructure(tool, VIEW_CONFIG);
  // PR-S S2: rampart lines are 2 tiles thick (ViewConfig.lineHandles.thickness); 1 for every other tool.
  const thickness = lineThickness(tool, VIEW_CONFIG);
  const outwardTool = isOutwardTool(tool, SIM_CONFIG);
  const effectiveTiles = useMemo((): TilePos[] => {
    if (tool === null) return [];
    const shape = TOOL_SPECS[tool].shape;
    const extra = dragRect === null ? [] : rectTiles(dragRect.a, dragRect.b, shape, thickness);
    const line = lineDrag === null ? [] : extendLine(lineDrag.from, lineDrag.dir, lineDrag.pointer, thickness);
    // PR-S S2 gate stamp: a drag moves the one 2×2 block (it replaces the pending one instead of adding).
    const base = shape === 'block2' && dragRect !== null ? [] : selection;
    return clipToMap(mergeTiles(mergeTiles(base, extra), line), world.map.width, world.map.height);
  }, [tool, selection, dragRect, lineDrag, world, thickness]);

  const preview = useMemo(
    () => (tool === null ? [] : previewTiles(world, tool, effectiveTiles, SIM_CONFIG, outward)),
    [tool, world, effectiveTiles, outward],
  );
  const validTiles = useMemo(() => preview.filter((p) => p.valid), [preview]);

  const facilitySize = facility === null ? null : placementSize(facility.kind, facility.rotation, SIM_CONFIG);
  const facilityAnchor =
    facility === null || facility.center2 === null || facilitySize === null
      ? null
      : anchorOfCenter(facility.center2, facilitySize);
  const facilityModel = useMemo(
    () =>
      facility !== null && facilityAnchor !== null
        ? facilityPreview(world, facility.kind, facilityAnchor, facility.rotation, SIM_CONFIG)
        : null,
    // facilityAnchor is derived from facility; its x / y are the real inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [world, facility, facilityAnchor?.x, facilityAnchor?.y],
  );
  const facilityValid = facilityModel?.valid ?? false;

  const placementMark: PlacementMark | null =
    facility !== null && facilityAnchor !== null && facilitySize !== null
      ? {
          kind: facility.kind,
          x: facilityAnchor.x,
          y: facilityAnchor.y,
          w: facilitySize.w,
          h: facilitySize.h,
          rotation: facility.rotation,
          valid: facilityValid,
        }
      : null;
  const placementRange = facility === null ? null : buildingRange(facility.kind, SIM_CONFIG, VIEW_CONFIG);
  const rangeCircles: RangeCircleMark[] =
    placementMark !== null && facilitySize !== null && placementRange !== null
      ? [{ at: 'point', center: footprintCentre({ x: placementMark.x, y: placementMark.y }, facilitySize), radius: placementRange }]
      : [];
  if (target?.kind === 'building' && rangeCircles.length === 0) {
    const building = world.map.buildingsById[target.id];
    const radius = building === undefined ? null : buildingRange(building.kind, SIM_CONFIG, VIEW_CONFIG);
    if (building !== undefined && radius !== null) {
      const size = placementSize(building.kind, building.rotation, SIM_CONFIG);
      const anchor = { x: building.anchorTile % world.map.width, y: Math.floor(building.anchorTile / world.map.width) };
      rangeCircles.push({ at: 'point', center: footprintCentre(anchor, size), radius });
    }
  }
  // Selected colonist's weapon range while a raid is on (the map / roster selection feeds it today).
  const colonistRange = colonistRangeCircle(world, target?.kind === 'colonist' ? target.id : null, SIM_CONFIG);
  if (colonistRange !== null) rangeCircles.push(colonistRange);

  // Line tool handle: follows the finger while a handle drag runs, hidden during a rectangle drag.
  const shownHandle =
    structure === null || dragRect !== null
      ? null
      : lineDrag !== null
        ? lineEnd(lineDrag.from, lineDrag.dir, lineDrag.pointer)
        : lineHandle;

  const isMember = useMemo(
    () => (structure === null ? null : lineMemberTest(world, structure, selection, SIM_CONFIG)),
    [world, structure, selection],
  );
  const canPickLine = isMember !== null && lastTapped !== null && isMember(lastTapped);
  const removeTargets: TilePos[] =
    lineSel !== null ? lineSel.tiles : canPickLine && lastTapped !== null ? [lastTapped] : [];

  const selectedColonist = target?.kind === 'colonist' ? target.id : null;
  overlayRef.current = {
    preview: tool !== null ? preview : [],
    selectedColonistId: selectedColonist,
    lens: lensOverlay,
    placement: placementMark,
    lineHandle: shownHandle,
    lineHighlight: lineSel?.tiles ?? [],
    rangeCircles,
  };

  const context = contextActions(
    {
      placement: facility === null ? null : { kind: facility.kind, placed: facility.center2 !== null },
      // The card row replaces the structure tools' context (UX-07: its own [비우기][회전] once a card is picked).
      lineTool: structure !== null && !facilitySheetOpen,
      canPickLine,
      removeCount: removeTargets.length,
      outwardTool: outwardTool && !facilitySheetOpen,
    },
    SIM_CONFIG,
  );

  const dragMode: DragMode = mode !== 'select' && tool !== null ? 'select' : 'pan';

  /** CoC build UI: forget the line handle / picked line state (tool, mode or world changed). */
  const clearLine = (): void => {
    setLineDrag(null);
    setLineHandle(null);
    setLastTapped(null);
    setLineSel(null);
  };

  const handleMode = (m: ModeId): void => {
    if (mode === m) {
      setMode('select');
      setTool(null);
    } else {
      setMode(m);
      setTool(toolsForMode(m)[0] ?? null);
    }
    setOutward('auto');
    setSelection([]);
    setDragRect(null);
    clearLine();
    setTarget(null);
    setFollowId(null);
    setLensOpen(false);
    setFacility(null);
    setFacilitySheetOpen(false);
    if (tool !== null) {
      const prev = TOOL_SPECS[tool].action;
      if (prev.kind === 'zone' || prev.kind === 'zoneErase') setActiveLens(null);
    }
  };

  const handleTool = (t: ToolId): void => {
    const entering = TOOL_SPECS[t].action.kind === 'zone' || TOOL_SPECS[t].action.kind === 'zoneErase';
    // Tapping the active zone tool again turns it off and restores the previous lens.
    if (tool === t && entering) {
      setTool(null);
      setSelection([]);
      setDragRect(null);
      clearLine();
      setFacility(null);
      setFacilitySheetOpen(false);
      setActiveLens(null);
      return;
    }
    const leaving =
      tool !== null &&
      (TOOL_SPECS[tool].action.kind === 'zone' || TOOL_SPECS[tool].action.kind === 'zoneErase') &&
      !entering;
    setTool(t);
    setSelection([]);
    setDragRect(null);
    clearLine();
    setFacility(null);
    setFacilitySheetOpen(false);
    if (entering) setActiveLens(VIEW_CONFIG.zoneTools.lens);
    else if (leaving) setActiveLens(null);
  };

  /**
   * Catalog card (CoC build UI 2026-12-13): clear the structure tool and start facility placement with auto lens; the
   * card row stays open (switch buildings like the CoC layout editor). The ghost appears at once at the centre of the
   * map area above the card row; switching kind while a ghost is on the map keeps its spot.
   */
  const handleFacilityPick = (kind: BuildingKindId): void => {
    const wasZone =
      tool !== null && (TOOL_SPECS[tool].action.kind === 'zone' || TOOL_SPECS[tool].action.kind === 'zoneErase');
    setTool(null);
    setSelection([]);
    setDragRect(null);
    clearLine();
    const size = placementSize(kind, 0, SIM_CONFIG);
    const grid = { width: world.map.width, height: world.map.height };
    const keep = facility?.center2 ?? null;
    const spawn = keep === null ? spawnTile() : null;
    const center2 = keep !== null ? keep : spawn !== null ? centerOfTile(spawn) : null;
    setFacility({ kind, rotation: 0, center2: center2 === null ? null : clampCenter(center2, size, grid) });
    const lens = facilityLens(kind, VIEW_CONFIG);
    if (lens !== null) setActiveLens(lens);
    else if (wasZone) setActiveLens(null);
  };

  /** [회전] (CoC Rotate): 90° clockwise in place (the doubled centre stays), kept inside the map. */
  const handleFacilityRotate = (): void => {
    setFacility((prev) => {
      if (prev === null) return prev;
      const rotation = nextRotation(prev.kind, prev.rotation, SIM_CONFIG);
      const size = placementSize(prev.kind, rotation, SIM_CONFIG);
      const grid = { width: world.map.width, height: world.map.height };
      return { ...prev, rotation, center2: prev.center2 === null ? null : clampCenter(prev.center2, size, grid) };
    });
  };

  const handleFacilityConfirm = (): void => {
    if (facility === null || facilityAnchor === null || !facilityValid) return;
    runtime.dispatch({
      type: 'placeBuilding',
      building: facility.kind,
      x: facilityAnchor.x,
      y: facilityAnchor.y,
      rotation: facility.rotation,
    });
    setFacility({ ...facility, center2: null });
  };

  const handleFacilityClear = (): void => {
    setFacility((prev) => (prev === null ? prev : { ...prev, center2: null }));
  };

  /** Adds `added` (line handle tiles) to the selection and moves the handle to `end`. */
  const commitLine = (added: readonly TilePos[], end: TilePos): void => {
    setSelection((prev) => mergeTiles(prev, clipToMap(added, world.map.width, world.map.height)));
    const inside = end.x >= 0 && end.y >= 0 && end.x < world.map.width && end.y < world.map.height;
    setLineHandle(inside ? end : null);
    setLastTapped(inside ? end : null);
    setLineSel(null);
  };

  /** CoC build UI: a tap on a build handle. */
  const handleHandleTap = (hit: HandleHit): void => {
    setLensOpen(false);
    if (hit.kind === 'placementBody') return;
    if (hit.kind === 'placementArrow') {
      setFacility((prev) => {
        if (prev === null || prev.center2 === null) return prev;
        const size = placementSize(prev.kind, prev.rotation, SIM_CONFIG);
        return { ...prev, center2: nudgeCenter(prev.center2, hit.dir, size, { width: world.map.width, height: world.map.height }) };
      });
      return;
    }
    if (lineHandle === null) return;
    const step = { up: { x: 0, y: -1 }, right: { x: 1, y: 0 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 } }[hit.dir];
    const pointer = { x: lineHandle.x + step.x, y: lineHandle.y + step.y };
    commitLine(extendLine(lineHandle, hit.dir, pointer, thickness), lineEnd(lineHandle, hit.dir, pointer));
  };

  /** CoC build UI: a drag that started on a build handle — move the ghost tile by tile / extend the line on one axis. */
  const handleHandleDrag = (phase: HandleDragPhase, hit: HandleHit, tile: TilePos | null): void => {
    const grid = { width: world.map.width, height: world.map.height };
    if (hit.kind === 'placementBody' || hit.kind === 'placementArrow') {
      if (facility === null || facility.center2 === null) return;
      const size = placementSize(facility.kind, facility.rotation, SIM_CONFIG);
      if (phase === 'start') {
        if (tile !== null) moveDragRef.current = { start2: facility.center2, grab: tile };
        return;
      }
      const drag = moveDragRef.current;
      if (drag === null) return;
      if (phase === 'cancel') {
        moveDragRef.current = null;
        setFacility({ ...facility, center2: drag.start2 });
        return;
      }
      if (tile !== null) setFacility({ ...facility, center2: dragCenter(drag.start2, drag.grab, tile, size, grid) });
      if (phase === 'end') moveDragRef.current = null;
      return;
    }
    // Line handle.
    if (phase === 'start') {
      if (lineHandle !== null && tile !== null) setLineDrag({ from: lineHandle, dir: hit.dir, pointer: tile });
      return;
    }
    if (phase === 'cancel') {
      setLineDrag(null);
      return;
    }
    if (lineDrag === null) return;
    const pointer = tile ?? lineDrag.pointer;
    if (phase === 'move') {
      setLineDrag({ ...lineDrag, pointer });
      return;
    }
    setLineDrag(null);
    commitLine(extendLine(lineDrag.from, lineDrag.dir, pointer, thickness), lineEnd(lineDrag.from, lineDrag.dir, pointer));
  };

  /** [줄 선택]: the straight run through the last tapped tile (longer axis first; pressed again on it = other axis). */
  const handleLineSelect = (): void => {
    if (isMember === null || lastTapped === null || !isMember(lastTapped)) return;
    const same = lineSel !== null && lineSel.origin.x === lastTapped.x && lineSel.origin.y === lastTapped.y;
    const axis: LineAxis = same ? (lineSel.axis === 'h' ? 'v' : 'h') : lineAxis(lastTapped, isMember);
    setLineSel({ origin: lastTapped, axis, tiles: lineThrough(lastTapped, axis, isMember) });
  };

  /** [제거]: drop picked selected tiles, cancel their blueprints, demolish (철거) the built ones. */
  const handleLineRemove = (): void => {
    if (structure === null || removeTargets.length === 0) return;
    const result = lineRemove(world, structure, removeTargets, selection, SIM_CONFIG);
    for (const command of result.commands) runtime.dispatch(command);
    setSelection(result.selection);
    const gone = new Set(removeTargets.map((t) => `${t.x},${t.y}`));
    if (lineHandle !== null && gone.has(`${lineHandle.x},${lineHandle.y}`)) setLineHandle(null);
    setLineSel(null);
  };

  const handleContext = (id: ContextActionId): void => {
    switch (id) {
      case 'placeClear':
        handleFacilityClear();
        break;
      case 'rotate':
        handleFacilityRotate();
        break;
      case 'lineSelect':
        handleLineSelect();
        break;
      case 'lineRemove':
        handleLineRemove();
        break;
      case 'outward':
        setOutward(nextOutward);
        break;
    }
  };

  const handleConfirm = (): void => {
    if (tool === null) return;
    const action = TOOL_SPECS[tool].action;
    if (action.kind === 'zone' || action.kind === 'zoneErase') {
      for (const command of zoneToolCommands(tool as ZoneToolId, validTiles, world, VIEW_CONFIG)) runtime.dispatch(command);
    } else {
      for (const command of toolCommands(tool, validTiles, outwardTool ? outward : undefined)) runtime.dispatch(command);
    }
    setSelection([]);
    setDragRect(null);
    // The line handles go with the confirmed selection (a new tap starts the next line).
    clearLine();
  };

  const handleClear = (): void => {
    setSelection([]);
    setDragRect(null);
    clearLine();
  };

  const handleTap = (point: Vec2, tile: TilePos | null): void => {
    setLensOpen(false);
    if (mode !== 'select') {
      if (facility !== null) {
        if (tile !== null) {
          const size = placementSize(facility.kind, facility.rotation, SIM_CONFIG);
          const grid = { width: world.map.width, height: world.map.height };
          setFacility({ ...facility, center2: clampCenter(centerOfTile(tile), size, grid) });
        }
        return;
      }
      if (tool !== null && tile !== null && TOOL_SPECS[tool].shape === 'block2') {
        // PR-S S2 gate stamp: a tap puts the one 2×2 block there (top-left = the tapped tile), replacing the last.
        setSelection(clipToMap(rectTiles(tile, tile, 'block2'), world.map.width, world.map.height));
        return;
      }
      if (tool !== null && tile !== null) {
        const had = selection.some((t) => t.x === tile.x && t.y === tile.y);
        setSelection((prev) => toggleTile(prev, tile));
        if (structure !== null) {
          // Line tool: a newly added tile carries the handles; removing the handle tile drops them.
          if (!had) setLineHandle(tile);
          else if (lineHandle !== null && lineHandle.x === tile.x && lineHandle.y === tile.y) setLineHandle(null);
          setLastTapped(tile);
          setLineSel(null);
        }
      }
      return;
    }

    const frame = runtime.getFrame();
    const positions = interpolateColonistPositions(
      frame.prevWorld,
      frame.currWorld,
      frame.alpha,
      VIEW_CONFIG.snapDistanceTiles,
    );
    const picked = pickColonist(frame.currWorld.colonistIds, positions, point, VIEW_CONFIG);
    const width = frame.currWorld.map.width;
    const index = tile !== null ? tile.y * width + tile.x : null;
    const objectTile =
      index !== null && objectSheetModel(frame.currWorld, index, SIM_CONFIG) !== null ? index : null;
    const buildingId = index !== null ? (getBuildingAt(frame.currWorld.map, index)?.id ?? null) : null;
    let roomId: number | null = null;
    if (index !== null) {
      const candidate = frame.currWorld.map.roomIdByTile[index] ?? -1;
      if (
        candidate >= 0 &&
        frame.currWorld.map.rooms.find((room) => room.id === candidate)?.indoor === true
      ) {
        roomId = candidate;
      }
    }
    let zoneId: number | null = null;
    if (index !== null) {
      for (const zone of Object.values(frame.currWorld.map.zonesById)) {
        if (zone.tiles.includes(index)) {
          zoneId = zone.id;
          break;
        }
      }
    }
    const result = viewTap({ picked, tile, objectTile, buildingId, roomId, zoneId, target });
    switch (result.kind) {
      case 'selectColonist':
        setTarget({ kind: 'colonist', id: result.id });
        setDetent('half');
        if (followId !== result.id) setFollowId(null);
        break;
      case 'openObject':
        setTarget({ kind: 'object', tile: result.tile });
        setDetent('half');
        setFollowId(null);
        break;
      case 'openBuilding':
        setTarget({ kind: 'building', id: result.id });
        setDetent('half');
        setFollowId(null);
        break;
      case 'openRoom':
        setTarget({ kind: 'room', roomId: result.roomId });
        setDetent('half');
        setFollowId(null);
        break;
      case 'openZone':
        setTarget({ kind: 'zone', id: result.id });
        setDetent('half');
        setFollowId(null);
        break;
      case 'deselect':
        setTarget(null);
        setFollowId(null);
        break;
      case 'none':
        break;
    }
  };

  const handleRosterTap = (id: ColonistId): void => {
    if (target?.kind === 'colonist' && target.id === id) {
      setTarget(null);
      setFollowId(null);
      return;
    }
    setTarget({ kind: 'colonist', id });
    setDetent('half');
    if (followId !== id) setFollowId(null);
  };

  const handleRosterDoubleTap = (id: ColonistId): void => {
    setTarget({ kind: 'colonist', id });
    setDetent('half');
    setFollowId(id);
  };

  const selectColonist = (id: ColonistId): void => {
    if (mode !== 'select') {
      setMode('select');
      setTool(null);
      setSelection([]);
      setDragRect(null);
      clearLine();
      setTarget(null);
      setFollowId(null);
      setLensOpen(false);
      setFacility(null);
      setFacilitySheetOpen(false);
      if (tool !== null) {
        const prev = TOOL_SPECS[tool].action;
        if (prev.kind === 'zone' || prev.kind === 'zoneErase') setActiveLens(null);
      }
    }
    setTarget({ kind: 'colonist', id });
    setDetent('half');
    if (followId !== id) setFollowId(null);
  };

  const handleSelectStart = (tile: TilePos): void => {
    if (tool === null) return;
    setDragRect({ a: tile, b: tile });
  };

  const handleSelectMove = (tile: TilePos): void => {
    if (tool === null) return;
    setDragRect((prev) => (prev === null ? { a: tile, b: tile } : { a: prev.a, b: tile }));
  };

  /** Commits the drag rectangle. Released outside the map (tile null) -> the last in-map end point is kept. */
  const handleSelectEnd = (tile: TilePos | null): void => {
    const rect = dragRect;
    setDragRect(null);
    if (tool === null || rect === null) return;
    const end = tile ?? rect.b;
    const shape = TOOL_SPECS[tool].shape;
    const added = clipToMap(rectTiles(rect.a, end, shape, thickness), world.map.width, world.map.height);
    // PR-S S2 gate stamp: the drag end replaces the pending 2×2 block.
    setSelection((prev) => (shape === 'block2' ? added : mergeTiles(prev, added)));
    if (structure !== null) {
      // Line tool: the drawn segment's end tile carries the handles (CoC build UI).
      const inside = end.x >= 0 && end.y >= 0 && end.x < world.map.width && end.y < world.map.height;
      setLineHandle(inside ? end : null);
      setLastTapped(inside ? end : null);
      setLineSel(null);
    }
  };

  const handleSelectCancel = (): void => {
    setDragRect(null);
  };

  const handleObjectAction = (model: ObjectSheetModel, action: ObjectSheetAction): void => {
    objectSheetCommands(model, action, world.map.width).forEach((command) => runtime.dispatch(command));
    setTarget(null);
  };

  const handleBuildingAction = (model: BuildingSheetModel, action: BuildingSheetAction): void => {
    buildingSheetCommands(model, action, SIM_CONFIG).forEach((command) => runtime.dispatch(command));
  };

  const handleCloseTarget = (): void => {
    setTarget(null);
    setFollowId(null);
  };

  const runEscape = (): void => {
    if (setupOpen) return; // AI-36: the start screen owns ESC / right click (StartSetup).
    // UX-07 facility cascade (extends escape.ts without changing its existing cases):
    // the catalog sheet closes first, then the anchor, then the placement, then the mode.
    if (!hubOpen && !lensOpen && dragRect === null && lineDrag === null) {
      if (facilitySheetOpen) {
        setFacilitySheetOpen(false);
        return;
      }
      if (facility !== null) {
        if (facility.center2 !== null) {
          setFacility({ ...facility, center2: null });
        } else {
          setFacility(null);
        }
        return;
      }
      // CoC build UI: the [줄 선택] picked line clears before the pending tiles.
      if (lineSel !== null) {
        setLineSel(null);
        return;
      }
    }
    const action = escapeAction({
      hubOpen,
      lensOpen,
      dragging: dragRect !== null || lineDrag !== null,
      pendingTiles: selection.length,
      hasTarget: target !== null,
      mode,
    });
    switch (action) {
      case 'closeHub':
        closeHub();
        break;
      case 'closeLens':
        setLensOpen(false);
        break;
      case 'cancelDrag':
        apiRef.current?.cancelGesture();
        setDragRect(null);
        setLineDrag(null);
        break;
      case 'clearTiles':
        setSelection([]);
        clearLine();
        break;
      case 'deselect':
        setTarget(null);
        setFollowId(null);
        break;
      case 'exitMode':
        if (tool !== null) {
          const exiting = TOOL_SPECS[tool].action;
          if (exiting.kind === 'zone' || exiting.kind === 'zoneErase') setActiveLens(null);
        }
        setMode('select');
        setTool(null);
        setSelection([]);
        setDragRect(null);
        clearLine();
        break;
      case 'none':
        break;
    }
  };

  const escapeRef = useRef(runEscape);
  escapeRef.current = runEscape;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') escapeRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  /** Clears every pending interaction after the world is replaced (new map / load / import). */
  const resetInteraction = (): void => {
    if (tool !== null) {
      const resetting = TOOL_SPECS[tool].action;
      if (resetting.kind === 'zone' || resetting.kind === 'zoneErase') setActiveLens(null);
    }
    setSelection([]);
    setDragRect(null);
    clearLine();
    setTarget(null);
    setFollowId(null);
    setFacility(null);
    setFacilitySheetOpen(false);
  };

  const resourceBarCost: ResourceAmounts =
    tool !== null
      ? previewCost(tool, validTiles.length, SIM_CONFIG)
      : facility !== null && facilityAnchor !== null && facilityValid
        ? SIM_CONFIG.build.buildings[facility.kind].cost
        : {};

  return {
    mode,
    tool,
    facilitySelected: facility !== null,
    facilitySheetOpen,
    setFacilitySheetOpen,
    target,
    detent,
    setDetent,
    followId,
    setFollowId,
    followRef,
    overlayRef,
    selectedColonist,
    dragMode,
    selectionCount: facility !== null ? (facility.center2 !== null ? 1 : 0) : effectiveTiles.length,
    validCount: facility !== null ? (facilityValid ? 1 : 0) : validTiles.length,
    resourceBarCost,
    handleMode,
    handleTool,
    handleFacilityPick,
    handleFacilityRotate,
    facilityKind: facility?.kind ?? null,
    placementReason: facilityModel !== null && !facilityModel.valid ? facilityModel.reason : null,
    contextActions: context,
    outward,
    handleContext,
    handleHandleTap,
    handleHandleDrag,
    handleTrayConfirm: facility !== null ? handleFacilityConfirm : handleConfirm,
    handleTrayClear: facility !== null ? handleFacilityClear : handleClear,
    handleTap,
    handleRosterTap,
    handleRosterDoubleTap,
    selectColonist,
    handleSelectStart,
    handleSelectMove,
    handleSelectEnd,
    handleSelectCancel,
    handleObjectAction,
    handleBuildingAction,
    handleCloseTarget,
    runEscape,
    resetInteraction,
  };
}
