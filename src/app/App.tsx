import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { HOST_CONFIG } from '../data/hostConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import type { LensId, ZoomPresetId } from '../data/viewConfig';
import { createGameRuntime } from '../host/runtime';
import type { GameRuntime } from '../host/types';
import { createWebPorts, requestPersistentStorage } from '../platform';
import { centerOn, createCamera, interpolateColonistPositions, setZoomPreset as applyZoomPreset } from '../render';
import type { CameraState, DragMode, OverlayState, Viewport } from '../render';
import { getBuildingAt } from '../sim/map';
import { createWorld } from '../sim/world';
import type { BuildingKindId, Rotation, TilePos } from '../sim/map/types';
import type { ColonistId, SimCommand, Vec2, WorldState } from '../sim/world/types';
import { SaveError, createSaveSlots, exportFileName, exportSaveJson, importSaveJson } from '../save';
import type { SaveSlots, SlotRef, SlotSummary } from '../save';
import { nextSpeed, pickColonist, previewCost } from '../ui/hudModel';
import { escapeAction } from '../ui/escape';
import { hubCloseCommands, hubOpenCommands } from '../ui/hub';
import { buildingSheetCommands, facilityLens, facilityPreview, nextRotation, powerLensOverlay, tempLensOverlay } from '../ui/powerTemp';
import { objectSheetCommands, objectSheetModel, viewTap } from '../ui/targets';
import { KO } from '../ui/i18n/ko';
import { Icon } from '../ui/Icon';
import { ModeButtons } from '../ui/hud/ModeButtons';
import { ResourceBar } from '../ui/hud/ResourceBar';
import { Roster } from '../ui/hud/Roster';
import { TimeControl } from '../ui/hud/TimeControl';
import { ToolTray } from '../ui/hud/ToolTray';
import { TopLeftStatus } from '../ui/hud/TopLeftStatus';
import { TopRightControls } from '../ui/hud/TopRightControls';
import { DeveloperPanel } from '../ui/hub/DeveloperPanel';
import { Hub } from '../ui/hub/Hub';
import { SavePanel } from '../ui/hub/SavePanel';
import { TargetSheet } from '../ui/sheets/TargetSheet';
import { FacilitySheet } from '../ui/sheets/FacilitySheet';
import { clipToMap, mergeTiles, previewTiles, rectTiles, toggleTile, toolCommands } from '../ui/selection';
import { TOOL_SPECS, toolsForMode } from '../ui/tools';
import type {
  BuildingSheetAction,
  BuildingSheetModel,
  ModeId,
  ObjectSheetAction,
  ObjectSheetModel,
  SheetDetent,
  SystemPageId,
  TargetRef,
  ToolId,
} from '../ui/types';
import { GameCanvas } from './GameCanvas';
import type { CanvasApi } from './GameCanvas';
import { initialSeed, randomSeed } from './seed';

interface Session {
  readonly runtime: GameRuntime;
  readonly slots: SaveSlots;
}

function hatchCentre(world: WorldState): Vec2 {
  const width = world.map.width;
  return { x: (world.map.hatchIndex % width) + 0.5, y: Math.floor(world.map.hatchIndex / width) + 0.5 };
}

/** Rotate hint: only a coarse-pointer portrait phone (a fine-pointer narrow desktop window must not show it). */
function computePortrait(): boolean {
  return window.innerHeight > window.innerWidth && window.matchMedia('(pointer: coarse)').matches;
}

export function App(): React.JSX.Element {
  const sessionRef = useRef<Session | null>(null);
  if (sessionRef.current === null) {
    const ports = createWebPorts();
    void requestPersistentStorage();
    const slots = createSaveSlots({
      storage: ports.storage,
      autoSlotCount: HOST_CONFIG.saves.autoSlotCount,
      manualSlotCount: HOST_CONFIG.saves.manualSlotCount,
      now: () => Date.now(),
    });
    const runtime = createGameRuntime({
      world: createWorld(initialSeed(window.location.search, Math.random), SIM_CONFIG),
      simConfig: SIM_CONFIG,
      hostConfig: HOST_CONFIG,
      scheduler: {
        request: (cb) => requestAnimationFrame(cb),
        cancel: (h) => cancelAnimationFrame(h),
      },
    });
    sessionRef.current = { runtime, slots };
  }
  const session = sessionRef.current;
  const { runtime, slots } = session;

  useEffect(() => {
    const unsubscribe = runtime.onAutosave((w) => {
      void slots.saveAuto(w).catch(() => undefined);
    });
    runtime.start();
    return () => {
      unsubscribe();
      runtime.stop();
    };
  }, [runtime, slots]);

  const hud = useSyncExternalStore(runtime.subscribeHud, runtime.getHud);
  const world = hud.world;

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
  const [zoomPreset, setZoomPreset] = useState<ZoomPresetId | null>('base');
  const [lensOpen, setLensOpen] = useState(false);
  const [activeLens, setActiveLens] = useState<LensId | null>(null);
  const [previewLens, setPreviewLens] = useState<LensId | null>(null);
  const [hubOpen, setHubOpen] = useState(false);
  const [hubPage, setHubPage] = useState<SystemPageId>('save');
  const [hatchVisible, setHatchVisible] = useState(true);
  const [slotList, setSlotList] = useState<readonly SlotSummary[]>([]);
  const [saveMessage, setSaveMessage] = useState<{ readonly ok: boolean; readonly text: string } | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [portrait, setPortrait] = useState(computePortrait);

  const cameraRef = useRef<CameraState | null>(null);
  const viewportRef = useRef<Viewport>({ width: 0, height: 0 });
  const overlayRef = useRef<OverlayState>({ preview: [], selectedColonistId: null, lens: null, embedSides: null });
  const followRef = useRef<ColonistId | null>(null);
  const apiRef = useRef<CanvasApi | null>(null);
  const hubBeforeRef = useRef<{ readonly paused: boolean; readonly speed: number } | null>(null);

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
  const shownLens = previewLens ?? activeLens;
  const gameHour = Math.floor(world.tick / SIM_CONFIG.world.ticksPerGameHour);
  const worldMap = world.map;
  const worldClimate = world.climate;
  const worldPowerGrid = world.powerGrid;
  const lensOverlay = useMemo(() => {
    if (shownLens === 'power') return powerLensOverlay(world, SIM_CONFIG);
    if (shownLens === 'temp') return tempLensOverlay(world, SIM_CONFIG);
    return null;
  }, [shownLens, worldMap, worldClimate, worldPowerGrid, gameHour]);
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
  const canUndo = world.map.lastPlacement.length > 0;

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
  };

  const handleTool = (t: ToolId): void => {
    setTool(t);
    setSelection([]);
    setDragRect(null);
    setFacility(null);
    setFacilitySheetOpen(false);
  };

  /** Catalog tile: close the sheet, clear the structure tool and start facility placement with auto lens. */
  const handleFacilityPick = (kind: BuildingKindId): void => {
    setFacilitySheetOpen(false);
    setTool(null);
    setSelection([]);
    setDragRect(null);
    setFacility({ kind, rotation: 0, anchor: null });
    const lens = facilityLens(kind, VIEW_CONFIG);
    if (lens !== null) setActiveLens(lens);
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
    for (const command of toolCommands(tool, validTiles)) runtime.dispatch(command);
    setSelection([]);
    setDragRect(null);
  };

  const handleClear = (): void => {
    setSelection([]);
    setDragRect(null);
  };

  const handleUndo = (): void => {
    runtime.dispatch({ type: 'undoLastPlacement' });
  };

  const handleSpeed = (): void => {
    runtime.dispatch({ type: 'setSpeed', speed: nextSpeed(world.speed, SIM_CONFIG.world.speedOptions) });
  };

  const handlePause = (): void => {
    runtime.dispatch({ type: 'togglePause' });
  };

  const handlePreset = (id: ZoomPresetId): void => {
    apiRef.current?.stopInertia();
    const camera = cameraRef.current;
    if (camera !== null) {
      cameraRef.current = applyZoomPreset(
        camera,
        id,
        { width: world.map.width, height: world.map.height },
        viewportRef.current,
        VIEW_CONFIG,
      );
    }
    setZoomPreset(id);
    setLensOpen(false);
  };

  const handleCameraPreset = (preset: ZoomPresetId | null): void => {
    setZoomPreset(preset);
  };

  const handleLensToggle = (id: LensId): void => {
    setActiveLens((prev) => (prev === id ? null : id));
    setLensOpen(false);
  };

  const handleBaseReturn = (): void => {
    apiRef.current?.stopInertia();
    const camera = cameraRef.current;
    if (camera === null) return;
    cameraRef.current = centerOn(
      camera,
      hatchCentre(world),
      { width: world.map.width, height: world.map.height },
      viewportRef.current,
      VIEW_CONFIG,
    );
    setFollowId(null);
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
    const result = viewTap({ picked, tile, objectTile, buildingId, roomId, target });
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

  const closeHub = (): void => {
    if (hubBeforeRef.current !== null) {
      const current = runtime.getFrame().currWorld;
      hubCloseCommands(current, hubBeforeRef.current).forEach((command) => runtime.dispatch(command));
      hubBeforeRef.current = null;
    }
    setHubOpen(false);
  };

  const runEscape = (): void => {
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

  const handleOpenHub = (): void => {
    const w = runtime.getFrame().currWorld;
    hubBeforeRef.current = { paused: w.paused, speed: w.speed };
    hubOpenCommands(w).forEach((command) => runtime.dispatch(command));
    setHubOpen(true);
    setLensOpen(false);
  };

  /** Clears every pending interaction after the world is replaced (new map / load / import). */
  const resetInteraction = (): void => {
    setSelection([]);
    setDragRect(null);
    setTarget(null);
    setFollowId(null);
    setFacility(null);
    setFacilitySheetOpen(false);
  };

  /** A world replacement while the hub is open must keep the hub paused (UX-13). */
  const keepHubPaused = (next: WorldState): void => {
    if (!hubOpen) return;
    hubOpenCommands(next).forEach((command) => runtime.dispatch(command));
  };

  const handleNewMap = (seed: number): void => {
    const next = createWorld(seed, SIM_CONFIG);
    runtime.replaceWorld(next);
    resetInteraction();
    cameraRef.current = createCamera(
      { width: next.map.width, height: next.map.height },
      viewportRef.current,
      hatchCentre(next),
      VIEW_CONFIG,
    );
    setZoomPreset('base');
    keepHubPaused(next);
  };

  const handleCommand = (command: SimCommand): void => {
    runtime.dispatch(command);
  };

  const refreshSlots = async (): Promise<void> => {
    setSlotList(await slots.list());
  };

  const runSaveAction = async (
    action: () => Promise<{ readonly ok: boolean; readonly text: string } | null>,
  ): Promise<void> => {
    setSaveBusy(true);
    try {
      setSaveMessage(await action());
    } catch (error) {
      setSaveMessage({
        ok: false,
        text: error instanceof SaveError ? KO.saveErrors[error.key] : KO.saveErrors.storageUnavailable,
      });
    } finally {
      setSaveBusy(false);
    }
    await refreshSlots().catch(() => undefined);
  };

  const handleSave = (index: number): void => {
    void runSaveAction(async () => {
      await slots.saveManual(index, runtime.getFrame().currWorld);
      return { ok: true, text: KO.save.saved };
    });
  };

  const handleLoad = (ref: SlotRef): void => {
    void runSaveAction(async () => {
      const next = await slots.load(ref);
      runtime.replaceWorld(next);
      resetInteraction();
      keepHubPaused(next);
      return { ok: true, text: KO.save.loaded };
    });
  };

  const handleRemove = (ref: SlotRef): void => {
    void runSaveAction(async () => {
      await slots.remove(ref);
      return null;
    });
  };

  const handleExport = (): void => {
    const currWorld = runtime.getFrame().currWorld;
    const blob = new Blob([exportSaveJson(currWorld)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = exportFileName(currWorld);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportText = (text: string): void => {
    void runSaveAction(async () => {
      const next = importSaveJson(text);
      runtime.replaceWorld(next);
      resetInteraction();
      keepHubPaused(next);
      return { ok: true, text: KO.save.loaded };
    });
  };

  const handleImportFile = (file: File): void => {
    void runSaveAction(async () => {
      const next = importSaveJson(await file.text());
      runtime.replaceWorld(next);
      resetInteraction();
      keepHubPaused(next);
      return { ok: true, text: KO.save.loaded };
    });
  };

  useEffect(() => {
    const media = window.matchMedia('(pointer: coarse)');
    const update = (): void => setPortrait(computePortrait());
    window.addEventListener('resize', update);
    media.addEventListener('change', update);
    return () => {
      window.removeEventListener('resize', update);
      media.removeEventListener('change', update);
    };
  }, []);

  useEffect(() => {
    if (!hubOpen || hubPage !== 'save') return;
    void slots
      .list()
      .then((summaries) => setSlotList(summaries))
      .catch(() => undefined);
  }, [hubOpen, hubPage, slots]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') escapeRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="app">
      <GameCanvas
        runtime={runtime}
        cameraRef={cameraRef}
        viewportRef={viewportRef}
        overlayRef={overlayRef}
        followRef={followRef}
        apiRef={apiRef}
        dragMode={dragMode}
        onTap={handleTap}
        onSecondaryTap={runEscape}
        onSelectStart={handleSelectStart}
        onSelectMove={handleSelectMove}
        onSelectEnd={handleSelectEnd}
        onSelectCancel={handleSelectCancel}
        onCameraPreset={handleCameraPreset}
        onUserPan={() => setFollowId(null)}
        onHatchVisibility={setHatchVisible}
      />
      <TopLeftStatus
        world={world}
        host={HOST_CONFIG}
        view={VIEW_CONFIG}
        config={SIM_CONFIG}
        onTempToggle={() => setActiveLens((prev) => (prev === 'temp' ? null : 'temp'))}
        onPowerToggle={() => setActiveLens((prev) => (prev === 'power' ? null : 'power'))}
        onPreview={setPreviewLens}
      />
      {mode === 'select' ? (
        <Roster
          world={world}
          config={SIM_CONFIG}
          selectedId={selectedColonist}
          followId={followId}
          onTap={handleRosterTap}
          onDoubleTap={handleRosterDoubleTap}
          view={VIEW_CONFIG}
        />
      ) : (
        <ResourceBar
          world={world}
          cost={
            tool !== null
              ? previewCost(tool, validTiles.length, SIM_CONFIG)
              : facility !== null && facility.anchor !== null && facilityValid
                ? SIM_CONFIG.build.buildings[facility.kind].cost
                : {}
          }
          view={VIEW_CONFIG}
        />
      )}
      <TopRightControls
        lensOpen={lensOpen}
        zoomPreset={zoomPreset}
        activeLens={activeLens}
        onLens={() => setLensOpen((open) => !open)}
        onPreset={handlePreset}
        onLensToggle={handleLensToggle}
        onHub={handleOpenHub}
        longPressMs={VIEW_CONFIG.longPressMs}
      />
      <TimeControl
        paused={world.paused}
        speed={world.speed}
        speedOptions={SIM_CONFIG.world.speedOptions}
        onPause={handlePause}
        onSpeed={handleSpeed}
        longPressMs={VIEW_CONFIG.longPressMs}
      />
      <ModeButtons
        mode={mode}
        onMode={handleMode}
        showBaseReturn={!hatchVisible}
        onBaseReturn={handleBaseReturn}
        longPressMs={VIEW_CONFIG.longPressMs}
      />
      <ToolTray
        mode={mode}
        tool={tool}
        onTool={handleTool}
        selectionCount={facility !== null ? (facility.anchor !== null ? 1 : 0) : effectiveTiles.length}
        validCount={facility !== null ? (facilityValid ? 1 : 0) : validTiles.length}
        onConfirm={facility !== null ? handleFacilityConfirm : handleConfirm}
        onClear={facility !== null ? handleFacilityClear : handleClear}
        canUndo={canUndo}
        onUndo={handleUndo}
        facilitySelected={facility !== null}
        onFacility={() => setFacilitySheetOpen(true)}
        onRotate={handleFacilityRotate}
        longPressMs={VIEW_CONFIG.longPressMs}
      />
      {mode === 'build' && facilitySheetOpen ? (
        <FacilitySheet
          view={VIEW_CONFIG}
          onPick={handleFacilityPick}
          onClose={() => setFacilitySheetOpen(false)}
          longPressMs={VIEW_CONFIG.longPressMs}
        />
      ) : null}
      {mode === 'select' && target !== null ? (
        <TargetSheet
          world={world}
          target={target}
          detent={detent}
          config={SIM_CONFIG}
          followId={followId}
          onDetent={setDetent}
          onObjectAction={handleObjectAction}
          onBuildingAction={handleBuildingAction}
          onClose={() => {
            setTarget(null);
            setFollowId(null);
          }}
        />
      ) : null}
      {hubOpen ? (
        <Hub
          page={hubPage}
          onPage={setHubPage}
          onClose={closeHub}
          devTools={HOST_CONFIG.debug.devTools}
          savePanel={
            <SavePanel
              slots={slotList}
              host={HOST_CONFIG}
              message={saveMessage}
              busy={saveBusy}
              onSave={handleSave}
              onLoad={handleLoad}
              onRemove={handleRemove}
              onExport={handleExport}
              onImportText={handleImportText}
              onImportFile={handleImportFile}
            />
          }
          developerPanel={
            <DeveloperPanel
              world={world}
              fps={hud.fps}
              host={HOST_CONFIG}
              onNewMap={handleNewMap}
              onRandomMap={() => handleNewMap(randomSeed(Math.random))}
              onCommand={handleCommand}
            />
          }
        />
      ) : null}
      {portrait ? (
        <div className="rotate-hint">
          <Icon id="rotate" size={48} />
          <span>{KO.app.rotateDevice}</span>
        </div>
      ) : null}
    </div>
  );
}
