import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { HOST_CONFIG } from '../data/hostConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import type { ZoomPresetId } from '../data/viewConfig';
import { createGameRuntime } from '../host/runtime';
import type { GameRuntime } from '../host/types';
import { createWebPorts } from '../platform';
import {
  createCamera,
  interpolateColonistPositions,
  nextZoomPreset,
  setZoomPreset as applyZoomPreset,
} from '../render';
import type { CameraState, DragMode, OverlayState, Viewport } from '../render';
import { createWorld } from '../sim/world';
import type { TilePos } from '../sim/map/types';
import type { ColonistId, SimCommand, Vec2, WorldState } from '../sim/world/types';
import { SaveError, createSaveSlots, exportFileName, exportSaveJson, importSaveJson } from '../save';
import type { SaveSlots, SlotRef, SlotSummary } from '../save';
import { nextSpeed, pickColonist } from '../ui/hudModel';
import { KO } from '../ui/i18n/ko';
import { Icon } from '../ui/Icon';
import { LeftRail } from '../ui/hud/LeftRail';
import { RightRail } from '../ui/hud/RightRail';
import { StatusBar } from '../ui/hud/StatusBar';
import { ToolTray } from '../ui/hud/ToolTray';
import { clipToMap, mergeTiles, previewTiles, rectTiles, toggleTile, toolCommands } from '../ui/selection';
import { DebugSheet } from '../ui/sheets/DebugSheet';
import { SaveSheet } from '../ui/sheets/SaveSheet';
import { TOOL_SPECS, toolsForMode } from '../ui/tools';
import type { ModeId, SheetId, ToolId } from '../ui/types';
import { GameCanvas } from './GameCanvas';

interface Session {
  readonly runtime: GameRuntime;
  readonly slots: SaveSlots;
}

function hatchCentre(world: WorldState): Vec2 {
  const width = world.map.width;
  return { x: (world.map.hatchIndex % width) + 0.5, y: Math.floor(world.map.hatchIndex / width) + 0.5 };
}

export function App(): React.JSX.Element {
  const sessionRef = useRef<Session | null>(null);
  if (sessionRef.current === null) {
    const ports = createWebPorts();
    const slots = createSaveSlots({
      storage: ports.storage,
      autoSlotCount: HOST_CONFIG.saves.autoSlotCount,
      manualSlotCount: HOST_CONFIG.saves.manualSlotCount,
      now: () => Date.now(),
    });
    const runtime = createGameRuntime({
      world: createWorld(HOST_CONFIG.debug.defaultSeed, SIM_CONFIG),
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
  const [selection, setSelection] = useState<TilePos[]>([]);
  const [dragRect, setDragRect] = useState<{ readonly a: TilePos; readonly b: TilePos } | null>(null);
  const [selectedColonist, setSelectedColonist] = useState<ColonistId | null>(null);
  const [zoomPreset, setZoomPreset] = useState<ZoomPresetId | null>('default');
  const [sheet, setSheet] = useState<SheetId | null>(null);
  const [slotList, setSlotList] = useState<readonly SlotSummary[]>([]);
  const [saveMessage, setSaveMessage] = useState<{ readonly ok: boolean; readonly text: string } | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [portrait, setPortrait] = useState(() => window.innerHeight > window.innerWidth);

  const cameraRef = useRef<CameraState | null>(null);
  const viewportRef = useRef<Viewport>({ width: 0, height: 0 });
  const overlayRef = useRef<OverlayState>({ preview: [], selectedColonistId: null });

  useEffect(() => {
    const onResize = (): void => {
      setPortrait(window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (sheet !== 'save') return;
    void slots
      .list()
      .then((summaries) => setSlotList(summaries))
      .catch(() => undefined);
  }, [sheet, slots]);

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

  overlayRef.current = { preview, selectedColonistId: selectedColonist };

  const dragMode: DragMode = mode !== 'select' && tool !== null ? 'select' : 'pan';
  const canUndo = world.map.lastPlacement.length > 0;

  const handleMode = (m: ModeId): void => {
    if (m === 'select' || mode === m) {
      setMode('select');
      setTool(null);
    } else {
      setMode(m);
      setTool(toolsForMode(m)[0] ?? null);
    }
    setSelection([]);
    setDragRect(null);
  };

  const handleTool = (t: ToolId): void => {
    setTool(t);
    setSelection([]);
    setDragRect(null);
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

  const handleZoom = (): void => {
    const camera = cameraRef.current;
    if (camera === null) return;
    const next = nextZoomPreset(camera.preset);
    cameraRef.current = applyZoomPreset(
      camera,
      next,
      { width: world.map.width, height: world.map.height },
      viewportRef.current,
      VIEW_CONFIG,
    );
    setZoomPreset(next);
  };

  const handleTap = (point: Vec2, tile: TilePos | null): void => {
    if (mode === 'select') {
      const frame = runtime.getFrame();
      const positions = interpolateColonistPositions(
        frame.prevWorld,
        frame.currWorld,
        frame.alpha,
        VIEW_CONFIG.snapDistanceTiles,
      );
      const picked = pickColonist(frame.currWorld.colonistIds, positions, point, VIEW_CONFIG);
      if (picked !== null) {
        setSelectedColonist(picked);
      } else if (selectedColonist !== null && tile !== null) {
        runtime.dispatch({ type: 'moveColonist', colonistId: selectedColonist, x: tile.x, y: tile.y });
      } else {
        setSelectedColonist(null);
      }
      return;
    }
    if (tool !== null && tile !== null) {
      setSelection((prev) => toggleTile(prev, tile));
    }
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

  const handleCloseSheet = (): void => {
    setSheet(null);
  };

  /** Clears every pending interaction after the world is replaced (new map / load / import). */
  const resetInteraction = (): void => {
    setSelection([]);
    setDragRect(null);
    setSelectedColonist(null);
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
    setZoomPreset('default');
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
      runtime.replaceWorld(await slots.load(ref));
      resetInteraction();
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
      runtime.replaceWorld(importSaveJson(text));
      resetInteraction();
      return { ok: true, text: KO.save.loaded };
    });
  };

  const handleImportFile = (file: File): void => {
    void runSaveAction(async () => {
      runtime.replaceWorld(importSaveJson(await file.text()));
      resetInteraction();
      return { ok: true, text: KO.save.loaded };
    });
  };

  return (
    <div className="app">
      <GameCanvas
        runtime={runtime}
        cameraRef={cameraRef}
        viewportRef={viewportRef}
        overlayRef={overlayRef}
        dragMode={dragMode}
        onTap={handleTap}
        onSelectStart={handleSelectStart}
        onSelectMove={handleSelectMove}
        onSelectEnd={handleSelectEnd}
        onSelectCancel={handleSelectCancel}
        onCameraPreset={setZoomPreset}
      />
      <StatusBar world={world} host={HOST_CONFIG} view={VIEW_CONFIG} />
      <LeftRail mode={mode} onMode={handleMode} onOpenSheet={setSheet} longPressMs={VIEW_CONFIG.longPressMs} />
      <RightRail
        speed={world.speed}
        paused={world.paused}
        zoomPreset={zoomPreset}
        canUndo={canUndo}
        onSpeed={handleSpeed}
        onPause={handlePause}
        onZoom={handleZoom}
        onUndo={handleUndo}
        longPressMs={VIEW_CONFIG.longPressMs}
      />
      <ToolTray
        mode={mode}
        tool={tool}
        onTool={handleTool}
        selectionCount={effectiveTiles.length}
        validCount={validTiles.length}
        onConfirm={handleConfirm}
        onClear={handleClear}
        longPressMs={VIEW_CONFIG.longPressMs}
      />
      {sheet === 'debug' ? (
        <DebugSheet
          world={world}
          fps={hud.fps}
          host={HOST_CONFIG}
          onNewMap={handleNewMap}
          onCommand={handleCommand}
          onClose={handleCloseSheet}
        />
      ) : null}
      {sheet === 'save' ? (
        <SaveSheet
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
          onClose={handleCloseSheet}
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
