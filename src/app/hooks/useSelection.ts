import { useEffect, useMemo, useRef, useState } from 'react';
import { SIM_CONFIG } from '../../data/worldConfig';
import { VIEW_CONFIG } from '../../data/viewConfig';
import type { LensId, ZoneToolId } from '../../data/viewConfig';
import type { GameRuntime } from '../../host/types';
import { interpolateColonistPositions } from '../../render';
import type { DragMode, LensOverlay, OverlayState } from '../../render';
import { getBuildingAt } from '../../sim/map';
import type { BuildingKindId, ResourceAmounts, Rotation, TilePos } from '../../sim/map/types';
import type { ColonistId, Vec2, WorldState } from '../../sim/world/types';
import { escapeAction } from '../../ui/escape';
import { pickColonist, previewCost } from '../../ui/hudModel';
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
}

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
}: UseSelectionOptions): SelectionState {
  const [mode, setMode] = useState<ModeId>('select');
  const [tool, setTool] = useState<ToolId | null>(null);
  const [facility, setFacility] = useState<{
    readonly kind: BuildingKindId;
    readonly rotation: Rotation;
    readonly anchor: TilePos | null;
  } | null>(null);
  const [facilitySheetOpen, setFacilitySheetOpen] = useState(false);
  const [selection, setSelection] = useState<TilePos[]>([]);
  const [dragRect, setDragRect] = useState<{ readonly a: TilePos; readonly b: TilePos } | null>(null);
  const [target, setTarget] = useState<TargetRef | null>(null);
  const [detent, setDetent] = useState<SheetDetent>('half');
  const [followId, setFollowId] = useState<ColonistId | null>(null);

  const overlayRef = useRef<OverlayState>({ preview: [], selectedColonistId: null, lens: null, embedSides: null });
  const followRef = useRef<ColonistId | null>(null);
  followRef.current = followId;

  const effectiveTiles = useMemo((): TilePos[] => {
    if (tool === null) return [];
    const extra = dragRect === null ? [] : rectTiles(dragRect.a, dragRect.b, TOOL_SPECS[tool].shape);
    return clipToMap(mergeTiles(selection, extra), world.map.width, world.map.height);
  }, [tool, selection, dragRect, world]);

  const preview = useMemo(
    () => (tool === null ? [] : previewTiles(world, tool, effectiveTiles, SIM_CONFIG)),
    [tool, world, effectiveTiles],
  );
  const validTiles = useMemo(() => preview.filter((p) => p.valid), [preview]);

  const facilityModel = useMemo(
    () =>
      facility !== null && facility.anchor !== null
        ? facilityPreview(world, facility.kind, facility.anchor, facility.rotation, SIM_CONFIG)
        : null,
    [world, facility],
  );
  const facilityValid = facilityModel?.valid ?? false;

  const selectedColonist = target?.kind === 'colonist' ? target.id : null;
  overlayRef.current = {
    preview: tool !== null ? preview : (facilityModel?.tiles ?? []),
    selectedColonistId: selectedColonist,
    lens: lensOverlay,
    embedSides:
      facilityModel !== null && (facilityModel.front !== null || facilityModel.back !== null)
        ? { front: facilityModel.front, back: facilityModel.back }
        : null,
  };

  const dragMode: DragMode = mode !== 'select' && tool !== null ? 'select' : 'pan';

  const handleMode = (m: ModeId): void => {
    if (mode === m) {
      setMode('select');
      setTool(null);
    } else {
      setMode(m);
      setTool(toolsForMode(m)[0] ?? null);
    }
    setSelection([]);
    setDragRect(null);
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
    setFacility(null);
    setFacilitySheetOpen(false);
    if (entering) setActiveLens(VIEW_CONFIG.zoneTools.lens);
    else if (leaving) setActiveLens(null);
  };

  /** Catalog tile: close the sheet, clear the structure tool and start facility placement with auto lens. */
  const handleFacilityPick = (kind: BuildingKindId): void => {
    const wasZone =
      tool !== null && (TOOL_SPECS[tool].action.kind === 'zone' || TOOL_SPECS[tool].action.kind === 'zoneErase');
    setFacilitySheetOpen(false);
    setTool(null);
    setSelection([]);
    setDragRect(null);
    setFacility({ kind, rotation: 0, anchor: null });
    const lens = facilityLens(kind, VIEW_CONFIG);
    if (lens !== null) setActiveLens(lens);
    else if (wasZone) setActiveLens(null);
  };

  const handleFacilityRotate = (): void => {
    setFacility((prev) =>
      prev === null ? prev : { ...prev, rotation: nextRotation(prev.kind, prev.rotation, SIM_CONFIG) },
    );
  };

  const handleFacilityConfirm = (): void => {
    if (facility === null || facility.anchor === null || !facilityValid) return;
    runtime.dispatch({
      type: 'placeBuilding',
      building: facility.kind,
      x: facility.anchor.x,
      y: facility.anchor.y,
      rotation: facility.rotation,
    });
    setFacility({ ...facility, anchor: null });
  };

  const handleFacilityClear = (): void => {
    setFacility((prev) => (prev === null ? prev : { ...prev, anchor: null }));
  };

  const handleConfirm = (): void => {
    if (tool === null) return;
    const action = TOOL_SPECS[tool].action;
    if (action.kind === 'zone' || action.kind === 'zoneErase') {
      for (const command of zoneToolCommands(tool as ZoneToolId, validTiles, world, VIEW_CONFIG)) runtime.dispatch(command);
    } else {
      for (const command of toolCommands(tool, validTiles)) runtime.dispatch(command);
    }
    setSelection([]);
    setDragRect(null);
  };

  const handleClear = (): void => {
    setSelection([]);
    setDragRect(null);
  };

  const handleTap = (point: Vec2, tile: TilePos | null): void => {
    setLensOpen(false);
    if (mode !== 'select') {
      if (facility !== null) {
        if (tile !== null) setFacility({ ...facility, anchor: tile });
        return;
      }
      if (tool !== null && tile !== null) setSelection((prev) => toggleTile(prev, tile));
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
    const added = clipToMap(
      rectTiles(rect.a, tile ?? rect.b, TOOL_SPECS[tool].shape),
      world.map.width,
      world.map.height,
    );
    setSelection((prev) => mergeTiles(prev, added));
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
    if (!hubOpen && !lensOpen && dragRect === null) {
      if (facilitySheetOpen) {
        setFacilitySheetOpen(false);
        return;
      }
      if (facility !== null) {
        if (facility.anchor !== null) {
          setFacility({ ...facility, anchor: null });
        } else {
          setFacility(null);
        }
        return;
      }
    }
    const action = escapeAction({
      hubOpen,
      lensOpen,
      dragging: dragRect !== null,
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
        break;
      case 'clearTiles':
        setSelection([]);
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
    setTarget(null);
    setFollowId(null);
    setFacility(null);
    setFacilitySheetOpen(false);
  };

  const resourceBarCost: ResourceAmounts =
    tool !== null
      ? previewCost(tool, validTiles.length, SIM_CONFIG)
      : facility !== null && facility.anchor !== null && facilityValid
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
    selectionCount: facility !== null ? (facility.anchor !== null ? 1 : 0) : effectiveTiles.length,
    validCount: facility !== null ? (facilityValid ? 1 : 0) : validTiles.length,
    resourceBarCost,
    handleMode,
    handleTool,
    handleFacilityPick,
    handleFacilityRotate,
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
