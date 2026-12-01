import { useEffect, useRef } from 'react';
import type * as React from 'react';
import { VIEW_CONFIG } from '../data/viewConfig';
import type { ZoomPresetId } from '../data/viewConfig';
import type { GameRuntime } from '../host/types';
import {
  VISUALS,
  clampCamera,
  createCamera,
  createGestureState,
  createTopDownProjection,
  panByScreen,
  pointerCancel,
  pointerDown,
  pointerMove,
  pointerUp,
  renderFrame,
  screenToTilePos,
  zoomAt,
} from '../render';
import type {
  CameraState,
  DragMode,
  GestureEvent,
  GestureState,
  MapSize,
  OverlayState,
  ScreenPoint,
  Viewport,
} from '../render/types';
import type { TilePos } from '../sim/map/types';
import type { Vec2 } from '../sim/world/types';

export interface GameCanvasProps {
  readonly runtime: GameRuntime;
  readonly cameraRef: React.MutableRefObject<CameraState | null>;
  readonly viewportRef: React.MutableRefObject<Viewport>;
  readonly overlayRef: React.MutableRefObject<OverlayState>;
  readonly dragMode: DragMode;
  readonly onTap: (point: Vec2, tile: TilePos | null) => void;
  readonly onSelectStart: (tile: TilePos) => void;
  readonly onSelectMove: (tile: TilePos) => void;
  /** Drag released. null = released outside the map (App keeps the last in-map end point). */
  readonly onSelectEnd: (tile: TilePos | null) => void;
  readonly onSelectCancel: () => void;
  readonly onCameraPreset: (preset: ZoomPresetId | null) => void;
}

function localPoint(target: HTMLCanvasElement, clientX: number, clientY: number): ScreenPoint {
  const rect = target.getBoundingClientRect();
  return { sx: clientX - rect.left, sy: clientY - rect.top };
}

function hatchCentre(map: MapSize, hatchIndex: number): Vec2 {
  return { x: (hatchIndex % map.width) + 0.5, y: Math.floor(hatchIndex / map.width) + 0.5 };
}

export function GameCanvas(props: GameCanvasProps): React.JSX.Element {
  const { runtime, cameraRef, viewportRef, overlayRef } = props;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gestureRef = useRef<GestureState>(createGestureState());
  const presetRef = useRef(props.onCameraPreset);

  useEffect(() => {
    presetRef.current = props.onCameraPreset;
  });

  // Resize: measure the container (CSS px), size the backing store, create/clamp the camera.
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (container === null || canvas === null) return;
    const update = (): void => {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width === 0 || height === 0) return;
      const viewport: Viewport = { width, height };
      viewportRef.current = viewport;
      const dpr = window.devicePixelRatio;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const map = runtime.getFrame().currWorld.map;
      const mapSize: MapSize = { width: map.width, height: map.height };
      const camera = cameraRef.current;
      if (camera === null) {
        cameraRef.current = createCamera(mapSize, viewport, hatchCentre(mapSize, map.hatchIndex), VIEW_CONFIG);
      } else {
        cameraRef.current = clampCamera(camera, mapSize, viewport, VIEW_CONFIG);
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    return () => observer.disconnect();
  }, [runtime, cameraRef, viewportRef]);

  // Draw: render every host frame through the Projection (never positions by hand).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const ctx = canvas.getContext('2d');
    if (ctx === null) return;
    return runtime.onFrame((frame, timeMs) => {
      const camera = cameraRef.current;
      if (camera === null) return;
      const viewport = viewportRef.current;
      renderFrame(
        ctx,
        {
          prevWorld: frame.prevWorld,
          currWorld: frame.currWorld,
          alpha: frame.alpha,
          projection: createTopDownProjection(camera, viewport),
          viewport,
          dpr: window.devicePixelRatio,
          overlay: overlayRef.current,
          timeMs,
        },
        VISUALS,
        VIEW_CONFIG,
      );
    });
  }, [runtime, cameraRef, viewportRef, overlayRef]);

  // Mouse wheel (desktop): free zoom around the cursor.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const camera = cameraRef.current;
      if (camera === null) return;
      const rect = canvas.getBoundingClientRect();
      const map = runtime.getFrame().currWorld.map;
      const mapSize: MapSize = { width: map.width, height: map.height };
      cameraRef.current = zoomAt(
        camera,
        VIEW_CONFIG.wheelZoomBase ** (-e.deltaY / 100),
        { sx: e.clientX - rect.left, sy: e.clientY - rect.top },
        mapSize,
        viewportRef.current,
        VIEW_CONFIG,
      );
      presetRef.current(null);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [runtime, cameraRef, viewportRef]);

  const applyGestureEvents = (events: readonly GestureEvent[]): void => {
    for (const event of events) {
      const camera = cameraRef.current;
      if (camera === null) continue;
      const viewport = viewportRef.current;
      const map = runtime.getFrame().currWorld.map;
      const mapSize: MapSize = { width: map.width, height: map.height };
      switch (event.kind) {
        case 'pan': {
          cameraRef.current = panByScreen(camera, event.dx, event.dy, mapSize, viewport, VIEW_CONFIG);
          break;
        }
        case 'pinch': {
          cameraRef.current = zoomAt(camera, event.factor, event.anchor, mapSize, viewport, VIEW_CONFIG);
          props.onCameraPreset(null);
          break;
        }
        case 'tap': {
          const projection = createTopDownProjection(camera, viewport);
          props.onTap(
            projection.screenToTile(event.sx, event.sy),
            screenToTilePos(projection, event.sx, event.sy, mapSize),
          );
          break;
        }
        case 'selectStart':
        case 'selectMove': {
          const projection = createTopDownProjection(camera, viewport);
          const tile = screenToTilePos(projection, event.sx, event.sy, mapSize);
          if (tile === null) break;
          if (event.kind === 'selectStart') props.onSelectStart(tile);
          else props.onSelectMove(tile);
          break;
        }
        case 'selectEnd': {
          const projection = createTopDownProjection(camera, viewport);
          props.onSelectEnd(screenToTilePos(projection, event.sx, event.sy, mapSize));
          break;
        }
        case 'selectCancel': {
          props.onSelectCancel();
          break;
        }
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = localPoint(e.currentTarget, e.clientX, e.clientY);
    const result = pointerDown(
      gestureRef.current,
      { id: e.pointerId, sx: p.sx, sy: p.sy },
      props.dragMode,
      VIEW_CONFIG,
    );
    gestureRef.current = result.state;
    applyGestureEvents(result.events);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const p = localPoint(e.currentTarget, e.clientX, e.clientY);
    const result = pointerMove(
      gestureRef.current,
      { id: e.pointerId, sx: p.sx, sy: p.sy },
      props.dragMode,
      VIEW_CONFIG,
    );
    gestureRef.current = result.state;
    applyGestureEvents(result.events);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const p = localPoint(e.currentTarget, e.clientX, e.clientY);
    const result = pointerUp(
      gestureRef.current,
      { id: e.pointerId, sx: p.sx, sy: p.sy },
      props.dragMode,
      VIEW_CONFIG,
    );
    gestureRef.current = result.state;
    applyGestureEvents(result.events);
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const result = pointerCancel(gestureRef.current, e.pointerId);
    gestureRef.current = result.state;
    applyGestureEvents(result.events);
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    e.preventDefault();
  };

  return (
    <div ref={containerRef} className="canvas-container">
      <canvas
        ref={canvasRef}
        className="game-canvas"
        style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onContextMenu={handleContextMenu}
      />
    </div>
  );
}
