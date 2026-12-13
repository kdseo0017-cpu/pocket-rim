import { useEffect, useRef } from 'react';
import type * as React from 'react';
import { BUILD_CONFIG } from '../data/buildConfig';
import { GL_RENDERER_CONFIG } from '../data/glRendererConfig';
import { JUICE_CONFIG } from '../data/juiceConfig';
import { MAP_CONFIG } from '../data/mapConfig';
import { POWER_CONFIG } from '../data/powerConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import type { ZoomPresetId } from '../data/viewConfig';
import type { GameRuntime } from '../host/types';
import {
  VISUALS_BY_LOD,
  cameraShake,
  cancelGesture,
  centerOn,
  clampCamera,
  createCamera,
  createGestureState,
  createTerrainCache,
  createTopDownProjection,
  handleHitTest,
  interpolateColonistPositions,
  isPointOnScreen,
  lodForZoom,
  panByScreen,
  placeAimLabel,
  pointerCancel,
  pointerDown,
  pointerMove,
  pointerUp,
  pruneJuice,
  renderFrame,
  screenToTilePos,
  setZoomPreset,
  snapCameraToPixels,
  stepInertia,
  zoomAt,
} from '../render';
import type {
  CacheSurface,
  CameraInertia,
  CameraState,
  DragMode,
  GestureEvent,
  GestureState,
  HandleHit,
  JuiceState,
  MapSize,
  OverlayState,
  PointerButton,
  RenderFrame,
  ScreenPoint,
  TerrainCache,
  Viewport,
  VisualRegistry,
} from '../render/types';
import type * as GlModule from '../render/gl';
import { glDevFromQuery, rendererFromQuery } from './rendererMode';
import type { GlDevQuery } from './rendererMode';
import type { TilePos } from '../sim/map/types';
import type { ColonistId, Vec2 } from '../sim/world/types';

export interface CanvasApi {
  /** ESC: cancel the current gesture (emits selectCancel through onSelectCancel when a paint drag was active). */
  cancelGesture(): void;
  /** Stop a running fling (camera jumps: preset, base return). */
  stopInertia(): void;
}

export interface GameCanvasProps {
  readonly runtime: GameRuntime;
  readonly cameraRef: React.MutableRefObject<CameraState | null>;
  readonly viewportRef: React.MutableRefObject<Viewport>;
  readonly overlayRef: React.MutableRefObject<OverlayState>;
  /** Camera follow target (roster double tap); read every frame. */
  readonly followRef: React.MutableRefObject<ColonistId | null>;
  readonly apiRef: React.MutableRefObject<CanvasApi | null>;
  readonly dragMode: DragMode;
  readonly onTap: (point: Vec2, tile: TilePos | null) => void;
  readonly onSecondaryTap: () => void;
  readonly onSelectStart: (tile: TilePos) => void;
  readonly onSelectMove: (tile: TilePos) => void;
  /** Drag released. null = released outside the map (App keeps the last in-map end point). */
  readonly onSelectEnd: (tile: TilePos | null) => void;
  readonly onSelectCancel: () => void;
  readonly onCameraPreset: (preset: ZoomPresetId | null) => void;
  /** The user moved the camera by hand (pan / pinch / fling start): App stops following. */
  readonly onUserPan: () => void;
  /** Called only when "the hatch centre is on screen" changes (and once initially). */
  readonly onHatchVisibility: (visible: boolean) => void;
  /** PR-W3-3A combat juice (pruned here every frame; its trauma shakes the drawn camera only). */
  readonly juiceRef?: React.MutableRefObject<JuiceState>;
  /** PR-W3-3A formation slots / support aim (+ CoC build UI weapon range circles), merged over overlayRef every frame. */
  readonly combatOverlayRef?: React.MutableRefObject<Pick<OverlayState, 'formationSlots' | 'supportAim' | 'rangeCircles'>>;
  /**
   * CoC build UI (director 2026-12-13): the DOM label above the support-aim ring. Positioned here every frame (ring top
   * through the drawn projection, pushed back inside the viewport by `placeAimLabel`); hidden when there is no aim.
   */
  readonly aimLabelRef?: React.MutableRefObject<HTMLElement | null>;
  /** CoC build UI: a tap that started on a build handle (placement ghost / arrows, line handle arrows). */
  readonly onHandleTap?: (hit: HandleHit) => void;
  /** CoC build UI: a one-finger drag that started on a build handle; tile null = released outside the map. */
  readonly onHandleDrag?: (phase: 'start' | 'move' | 'end' | 'cancel', hit: HandleHit, tile: TilePos | null) => void;
  /** PR-W3-3A mouse hover over a map tile with no button held (the `[기지 지원]` aim preview follows it). */
  readonly onHoverTile?: (tile: TilePos) => void;
}

function localPoint(target: HTMLCanvasElement, clientX: number, clientY: number): ScreenPoint {
  const rect = target.getBoundingClientRect();
  return { sx: clientX - rect.left, sy: clientY - rect.top };
}

function hatchCentre(map: MapSize, hatchIndex: number): Vec2 {
  return { x: (hatchIndex % map.width) + 0.5, y: Math.floor(hatchIndex / map.width) + 0.5 };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
    return true;
  }
  return target.closest('[data-sheet]') !== null;
}

/** Offscreen canvas surface for the static terrain cache (the DOM stays in the app layer, ARCH-16). */
function createCanvasSurface(widthPx: number, heightPx: number): CacheSurface {
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('terrainCacheContextUnavailable');
  return { ctx, image: canvas, widthPx, heightPx };
}

/** Day-2 `?renderer=gl`: one atlas page image (public base URL + manifest path), decoded before upload. */
async function loadAtlasImage(file: string): Promise<GlModule.LoadedImage> {
  const image = new Image();
  image.decoding = 'async';
  image.src = `${import.meta.env.BASE_URL}${file}`;
  await image.decode();
  return { source: image, width: image.naturalWidth, height: image.naturalHeight };
}

/** Live GL world layer (lazy-loaded module + its world, the overlay registry and the frame pacing state). */
interface GlLayer {
  readonly mod: typeof GlModule;
  readonly world: GlModule.GlWorld;
  readonly overlay: VisualRegistry;
  pacing: GlModule.PacingState;
}

export function GameCanvas(props: GameCanvasProps): React.JSX.Element {
  const { runtime, cameraRef, viewportRef, overlayRef, followRef, apiRef } = props;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // WebGL2 world canvas behind the 2D canvas (which keeps input + overlays). W2 (director 2026-12-13): on by default,
  // `?renderer=2d` turns it off (rendererMode.ts); no WebGL2 / context loss / far zoom draw the full 2D frame.
  const glModeRef = useRef<boolean | null>(null);
  if (glModeRef.current === null) glModeRef.current = rendererFromQuery(window.location.search) === 'gl';
  const glMode = glModeRef.current;
  // W0 GL-only dev / review queries (`glHour`, `glCam`): read once, ignored in `?renderer=2d` mode.
  const glDevRef = useRef<GlDevQuery | null>(null);
  if (glDevRef.current === null) {
    glDevRef.current = glMode ? glDevFromQuery(window.location.search) : { hour: null, camera: null };
  }
  const glDev = glDevRef.current;
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glLayerRef = useRef<GlLayer | null>(null);
  const gestureRef = useRef<GestureState>(createGestureState());
  /** CoC build UI: the build handle the current press started on (its drag / tap is routed to the handle callbacks). */
  const pressHitRef = useRef<HandleHit | null>(null);
  const inertiaRef = useRef<CameraInertia | null>(null);
  const spaceHeldRef = useRef(false);
  const lastHatchVisibleRef = useRef<boolean | null>(null);
  const terrainCacheRef = useRef<TerrainCache | null>(null);
  if (terrainCacheRef.current === null) {
    terrainCacheRef.current = createTerrainCache(createCanvasSurface, VIEW_CONFIG.terrainCache.pxPerTile);
  }
  const propsRef = useRef(props);
  propsRef.current = props;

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
      const dpr = glMode ? Math.min(window.devicePixelRatio, GL_RENDERER_CONFIG.dprCap) : window.devicePixelRatio;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const glCanvas = glCanvasRef.current;
      if (glCanvas !== null) {
        glCanvas.width = Math.round(width * dpr);
        glCanvas.height = Math.round(height * dpr);
      }
      const map = runtime.getFrame().currWorld.map;
      const mapSize: MapSize = { width: map.width, height: map.height };
      const camera = cameraRef.current;
      if (camera === null) {
        cameraRef.current = createCamera(mapSize, viewport, hatchCentre(mapSize, map.hatchIndex), VIEW_CONFIG);
      } else if (camera.preset !== null) {
        cameraRef.current = setZoomPreset(camera, camera.preset, mapSize, viewport, VIEW_CONFIG);
      } else {
        cameraRef.current = clampCamera(camera, mapSize, viewport, VIEW_CONFIG);
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    return () => observer.disconnect();
  }, [runtime, cameraRef, viewportRef, glMode]);

  // Day-2 `?renderer=gl`: lazy-load the GL module, create the WebGL2 world and wire context loss / restore. Without
  // WebGL2 (or before the atlas pages are uploaded) every frame keeps drawing the full 2D renderer.
  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    if (!glMode || glCanvas === null) return;
    let cancelled = false;
    let detach = (): void => {};
    void import('../render/gl').then((mod) => {
      if (cancelled) return;
      const gl = glCanvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance',
      });
      if (gl === null) return;
      const world = mod.createGlWorld({
        gl,
        atlas: mod.ATLAS_60,
        config: GL_RENDERER_CONFIG,
        registry: VISUALS_BY_LOD.detailed,
        surfaces: createCanvasSurface,
        loadImage: loadAtlasImage,
      });
      const onLost = (e: Event): void => {
        e.preventDefault();
        world.contextLost();
      };
      const onRestored = (): void => world.contextRestored();
      glCanvas.addEventListener('webglcontextlost', onLost);
      glCanvas.addEventListener('webglcontextrestored', onRestored);
      glLayerRef.current = {
        mod,
        world,
        overlay: mod.overlayRegistryFor(VISUALS_BY_LOD.detailed),
        pacing: mod.INITIAL_PACING,
      };
      detach = () => {
        glCanvas.removeEventListener('webglcontextlost', onLost);
        glCanvas.removeEventListener('webglcontextrestored', onRestored);
        world.dispose();
        glLayerRef.current = null;
      };
    });
    return () => {
      cancelled = true;
      detach();
    };
  }, [glMode]);

  const applyGestureEvents = (events: readonly GestureEvent[]): void => {
    for (const event of events) {
      const camera = cameraRef.current;
      if (camera === null) continue;
      const viewport = viewportRef.current;
      const map = runtime.getFrame().currWorld.map;
      const mapSize: MapSize = { width: map.width, height: map.height };
      const callbacks = propsRef.current;
      switch (event.kind) {
        case 'pan': {
          cameraRef.current = panByScreen(camera, event.dx, event.dy, mapSize, viewport, VIEW_CONFIG);
          callbacks.onUserPan();
          break;
        }
        case 'pinch': {
          cameraRef.current = zoomAt(camera, event.factor, event.anchor, mapSize, viewport, VIEW_CONFIG);
          callbacks.onCameraPreset(null);
          callbacks.onUserPan();
          break;
        }
        case 'fling': {
          inertiaRef.current = { vx: event.vx, vy: event.vy };
          callbacks.onUserPan();
          break;
        }
        case 'tap': {
          const hit = pressHitRef.current;
          pressHitRef.current = null;
          if (hit !== null && callbacks.onHandleTap !== undefined) {
            callbacks.onHandleTap(hit);
            break;
          }
          const projection = createTopDownProjection(camera, viewport);
          callbacks.onTap(
            projection.screenToTile(event.sx, event.sy),
            screenToTilePos(projection, event.sx, event.sy, mapSize),
          );
          break;
        }
        case 'secondaryTap': {
          callbacks.onSecondaryTap();
          break;
        }
        case 'selectStart':
        case 'selectMove': {
          const projection = createTopDownProjection(camera, viewport);
          const tile = screenToTilePos(projection, event.sx, event.sy, mapSize);
          if (tile === null) break;
          const hit = pressHitRef.current;
          if (hit !== null && callbacks.onHandleDrag !== undefined) {
            callbacks.onHandleDrag(event.kind === 'selectStart' ? 'start' : 'move', hit, tile);
            break;
          }
          if (event.kind === 'selectStart') callbacks.onSelectStart(tile);
          else callbacks.onSelectMove(tile);
          break;
        }
        case 'selectEnd': {
          const projection = createTopDownProjection(camera, viewport);
          const tile = screenToTilePos(projection, event.sx, event.sy, mapSize);
          const hit = pressHitRef.current;
          pressHitRef.current = null;
          if (hit !== null && callbacks.onHandleDrag !== undefined) {
            callbacks.onHandleDrag('end', hit, tile);
            break;
          }
          callbacks.onSelectEnd(tile);
          break;
        }
        case 'selectCancel': {
          const hit = pressHitRef.current;
          pressHitRef.current = null;
          if (hit !== null && callbacks.onHandleDrag !== undefined) {
            callbacks.onHandleDrag('cancel', hit, null);
            break;
          }
          callbacks.onSelectCancel();
          break;
        }
      }
    }
  };
  const applyEventsRef = useRef(applyGestureEvents);
  applyEventsRef.current = applyGestureEvents;

  // API used by App (ESC / camera jumps).
  useEffect(() => {
    const api: CanvasApi = {
      cancelGesture: () => {
        const result = cancelGesture(gestureRef.current);
        gestureRef.current = result.state;
        applyEventsRef.current(result.events);
      },
      stopInertia: () => {
        inertiaRef.current = null;
      },
    };
    apiRef.current = api;
    return () => {
      if (apiRef.current === api) apiRef.current = null;
    };
  }, [apiRef]);

  // Draw: camera inertia / follow, hatch visibility, then render every host frame.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const ctx = canvas.getContext('2d');
    if (ctx === null) return;
    let lastFrameMs: number | null = null;
    // W0 `glCam`: placed on the first frame, after every mount-time camera move (the raid preset's defence focus).
    let devCamera = glDev.camera;
    return runtime.onFrame((frame, timeMs) => {
      let camera = cameraRef.current;
      if (camera === null) return;
      const viewport = viewportRef.current;
      const map = frame.currWorld.map;
      const mapSize: MapSize = { width: map.width, height: map.height };
      if (devCamera !== null) {
        const { x, y, zoom } = devCamera;
        camera = clampCamera({ centerX: x, centerY: y, zoom, preset: null }, mapSize, viewport, VIEW_CONFIG);
        devCamera = null;
        propsRef.current.onCameraPreset(null);
      }
      const dt = lastFrameMs === null ? 0 : timeMs - lastFrameMs;
      lastFrameMs = timeMs;

      let next = camera;
      const inertia = inertiaRef.current;
      if (inertia !== null) {
        const step = stepInertia(next, inertia, dt, mapSize, viewport, VIEW_CONFIG);
        next = step.camera;
        inertiaRef.current = step.inertia;
      }

      const followId = followRef.current;
      if (followId !== null) {
        const position = interpolateColonistPositions(
          frame.prevWorld,
          frame.currWorld,
          frame.alpha,
          VIEW_CONFIG.snapDistanceTiles,
        )[followId];
        if (position !== undefined) next = centerOn(next, position, mapSize, viewport, VIEW_CONFIG);
      }
      cameraRef.current = next;

      const visible = isPointOnScreen(next, viewport, hatchCentre(mapSize, map.hatchIndex));
      if (lastHatchVisibleRef.current !== visible) {
        lastHatchVisibleRef.current = visible;
        propsRef.current.onHatchVisibility(visible);
      }

      // PR-W3-3A combat juice: drop finished effects, then shake a copy of the camera for this draw only (the stored
      // camera, taps and gestures never see the offset).
      const juiceRef = propsRef.current.juiceRef;
      let juice: JuiceState | null = null;
      if (juiceRef !== undefined) {
        juice = pruneJuice(juiceRef.current, timeMs, JUICE_CONFIG);
        juiceRef.current = juice;
      }
      const shake = juice === null ? { dx: 0, dy: 0 } : cameraShake(juice, timeMs, JUICE_CONFIG);
      const shaken =
        shake.dx === 0 && shake.dy === 0 ? next : panByScreen(next, shake.dx, shake.dy, mapSize, viewport, VIEW_CONFIG);
      // Drawn on the device-pixel grid (the shake and fractional camera jumps otherwise leave terrain seams).
      const dpr = glMode ? Math.min(window.devicePixelRatio, GL_RENDERER_CONFIG.dprCap) : window.devicePixelRatio;
      const drawCamera = snapCameraToPixels(shaken, viewport, dpr);
      const combatOverlay = propsRef.current.combatOverlayRef?.current;
      const drawProjection = createTopDownProjection(drawCamera, viewport);

      // CoC build UI: keep the support-aim label above its ring (zoom-independent size, inside the viewport).
      const label = propsRef.current.aimLabelRef?.current ?? null;
      if (label !== null) {
        const aim = combatOverlay?.supportAim ?? null;
        if (aim === null) {
          label.style.visibility = 'hidden';
        } else {
          const top = drawProjection.tileToScreen(aim.center.x, aim.center.y - aim.radius);
          const at = placeAimLabel(
            top,
            { w: label.offsetWidth, h: label.offsetHeight },
            viewport,
            VIEW_CONFIG.aimLabel.gapPx,
            VIEW_CONFIG.aimLabel.marginPx,
          );
          label.style.transform = `translate(${Math.round(at.sx)}px, ${Math.round(at.sy)}px)`;
          label.style.visibility = 'visible';
        }
      }

      const lod = lodForZoom(next.zoom, VIEW_CONFIG);
      const renderData: RenderFrame = {
        prevWorld: frame.prevWorld,
        currWorld: frame.currWorld,
        alpha: frame.alpha,
        projection: drawProjection,
        viewport,
        dpr,
        overlay:
          combatOverlay === undefined
            ? overlayRef.current
            : {
                ...overlayRef.current,
                ...combatOverlay,
                rangeCircles: [...(overlayRef.current.rangeCircles ?? []), ...(combatOverlay.rangeCircles ?? [])],
              },
        timeMs,
        juice,
      };

      // Day-2 `?renderer=gl` (detailed LOD only): the GL world + the 2D overlay registry, paced idle 30 / combat 60 fps.
      const glLayer = glMode ? glLayerRef.current : null;
      const glCanvas = glCanvasRef.current;
      if (glLayer !== null && glCanvas !== null && lod === 'detailed' && glLayer.world.ready()) {
        const { mod, world } = glLayer;
        const pace = mod.framePacing(
          glLayer.pacing,
          {
            timeMs,
            viewKey: `${drawCamera.centerX}|${drawCamera.centerY}|${drawCamera.zoom}|${viewport.width}|${viewport.height}|${dpr}`,
            animating: mod.isWorldAnimating(frame.currWorld, juice),
            dirty: world.takeDirty(),
          },
          GL_RENDERER_CONFIG,
        );
        glLayer.pacing = pace.state;
        if (!pace.draw) return;
        const list = mod.buildWorldDrawList(renderData, mod.ATLAS_60, {
          gl: GL_RENDERER_CONFIG,
          view: VIEW_CONFIG,
          build: BUILD_CONFIG,
          mapConfig: MAP_CONFIG,
          power: POWER_CONFIG,
          sim: SIM_CONFIG,
          juice: JUICE_CONFIG,
          devHour: glDev.hour,
        });
        if (world.render(list, { projection: renderData.projection, viewport, map, dpr })) {
          glCanvas.style.visibility = 'visible';
          renderFrame(ctx, renderData, glLayer.overlay, VIEW_CONFIG);
          return;
        }
      }
      if (glCanvas !== null) glCanvas.style.visibility = 'hidden';
      renderFrame(
        ctx,
        renderData,
        VISUALS_BY_LOD[lod],
        VIEW_CONFIG,
        undefined,
        lod === 'simple' ? terrainCacheRef.current : null,
      );
    });
  }, [runtime, cameraRef, viewportRef, overlayRef, followRef, glMode, glDev]);

  // Space + left drag / middle drag desktop panning.
  useEffect(() => {
    const canvas = canvasRef.current;
    const setHeld = (held: boolean): void => {
      spaceHeldRef.current = held;
      if (canvas !== null) canvas.style.cursor = held ? 'grab' : '';
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.code !== 'Space' || isEditableTarget(e.target)) return;
      e.preventDefault();
      setHeld(true);
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.code !== 'Space' || isEditableTarget(e.target)) return;
      if (!spaceHeldRef.current) return;
      e.preventDefault();
      setHeld(false);
    };
    const onBlur = (): void => {
      setHeld(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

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
      propsRef.current.onCameraPreset(null);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [runtime, cameraRef, viewportRef]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const mouse = e.pointerType === 'mouse';
    let button: PointerButton;
    if (!mouse) {
      button = 'primary';
    } else if (e.button === 0) {
      button = 'primary';
    } else if (e.button === 2) {
      button = 'secondary';
    } else if (e.button === 1) {
      button = 'middle';
      e.preventDefault();
    } else {
      return;
    }
    inertiaRef.current = null;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = localPoint(e.currentTarget, e.clientX, e.clientY);
    const spacePan = mouse && e.button === 0 && spaceHeldRef.current;
    let mode: DragMode = spacePan ? 'pan' : propsRef.current.dragMode;
    // CoC build UI: a first primary press on a build handle drags / taps the handle instead of panning / painting.
    if (gestureRef.current.phase === 'idle') {
      pressHitRef.current = null;
      const camera = cameraRef.current;
      if (button === 'primary' && !spacePan && camera !== null && propsRef.current.onHandleDrag !== undefined) {
        const projection = createTopDownProjection(camera, viewportRef.current);
        const hit = handleHitTest(overlayRef.current, projection, p.sx, p.sy, VIEW_CONFIG.buildHandles);
        if (hit !== null) {
          pressHitRef.current = hit;
          mode = 'select';
        }
      }
    }
    const result = pointerDown(
      gestureRef.current,
      { id: e.pointerId, sx: p.sx, sy: p.sy, t: e.timeStamp },
      button,
      mode,
      VIEW_CONFIG,
    );
    gestureRef.current = result.state;
    applyEventsRef.current(result.events);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const p = localPoint(e.currentTarget, e.clientX, e.clientY);
    const result = pointerMove(
      gestureRef.current,
      { id: e.pointerId, sx: p.sx, sy: p.sy, t: e.timeStamp },
      VIEW_CONFIG,
    );
    gestureRef.current = result.state;
    applyEventsRef.current(result.events);
    const onHoverTile = propsRef.current.onHoverTile;
    const camera = cameraRef.current;
    if (onHoverTile !== undefined && camera !== null && e.pointerType === 'mouse' && e.buttons === 0) {
      const map = runtime.getFrame().currWorld.map;
      const projection = createTopDownProjection(camera, viewportRef.current);
      const tile = screenToTilePos(projection, p.sx, p.sy, { width: map.width, height: map.height });
      if (tile !== null) onHoverTile(tile);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const p = localPoint(e.currentTarget, e.clientX, e.clientY);
    const result = pointerUp(gestureRef.current, { id: e.pointerId, sx: p.sx, sy: p.sy, t: e.timeStamp }, VIEW_CONFIG);
    gestureRef.current = result.state;
    applyEventsRef.current(result.events);
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const result = pointerCancel(gestureRef.current, e.pointerId);
    gestureRef.current = result.state;
    applyEventsRef.current(result.events);
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    e.preventDefault();
  };

  return (
    <div ref={containerRef} className="canvas-container">
      {glMode ? (
        <canvas
          ref={glCanvasRef}
          className="game-canvas-gl"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            display: 'block',
            pointerEvents: 'none',
            visibility: 'hidden',
          }}
        />
      ) : null}
      <canvas
        ref={canvasRef}
        className="game-canvas"
        style={
          glMode
            ? { position: 'relative', width: '100%', height: '100%', display: 'block', touchAction: 'none' }
            : { width: '100%', height: '100%', display: 'block', touchAction: 'none' }
        }
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onContextMenu={handleContextMenu}
      />
    </div>
  );
}
