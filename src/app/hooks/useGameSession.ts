import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { HOST_CONFIG } from '../../data/hostConfig';
import { RAID_PRESET_CONFIG } from '../../data/raidPresetConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import { VIEW_CONFIG } from '../../data/viewConfig';
import type { LensId, ZoomPresetId } from '../../data/viewConfig';
import { createGameRuntime } from '../../host/runtime';
import type { GameRuntime, HudSnapshot } from '../../host/types';
import { createWebPorts, requestPersistentStorage } from '../../platform';
import type { AudioPort, HapticPort, StoragePort } from '../../platform';
import { centerOn, createCamera, setZoomPreset as applyZoomPreset } from '../../render';
import type { CameraState, LensOverlay, Viewport } from '../../render';
import { createSaveSlots } from '../../save';
import type { SaveSlots } from '../../save';
import { createRaidPresetWorld, createStartDraft, createWorld, rerollStartDraft, toggleStartLock } from '../../sim/world';
import type { SimCommand, SimConfig, StartDraft, Vec2, WorldState } from '../../sim/world/types';
import { defenseFocus } from '../../ui/combatHud';
import { hubCloseCommands, hubOpenCommands } from '../../ui/hub';
import {
  causeChips,
  deathBannerModel,
  dismissCauseChip,
  dismissDeathAlert,
  emptyDeathBanner,
  reactToFrameEvents,
} from '../../ui/alerts';
import { initialHubNav, selectHubPage, selectHubTab } from '../../ui/colonyHub';
import { nextSpeed } from '../../ui/hudModel';
import { powerLensOverlay, tempLensOverlay } from '../../ui/powerTemp';
import { startSetupModel } from '../../ui/startSetup';
import { zoneLensOverlay } from '../../ui/needsFood';
import type { HubNav, HubPageId, HubTabId, StartSetupModel } from '../../ui/types';
import type {
  CauseChipModel,
  ChipDismissals,
  DeathBannerModel,
  DeathBannerState,
} from '../../ui/types/alerts';
import type { CanvasApi } from '../GameCanvas';
import type { AppEntry } from '../types';
import { appEntry, randomSeed, sessionSimConfig } from '../seed';

interface Session {
  readonly runtime: GameRuntime;
  readonly slots: SaveSlots;
  readonly entry: AppEntry;
  readonly simConfig: SimConfig;
  readonly haptic: HapticPort;
  readonly audio: AudioPort;
  readonly storage: StoragePort;
}

/** PR-W3-3B device preference (outside the save — ARCH-18 storage port): '1' = sound muted. */
const AUDIO_MUTED_KEY = 'pref:audioMuted';

function hatchCentre(world: WorldState): Vec2 {
  const width = world.map.width;
  return { x: (world.map.hatchIndex % width) + 0.5, y: Math.floor(world.map.hatchIndex / width) + 0.5 };
}

/** Rotate hint: only a coarse-pointer portrait phone (a fine-pointer narrow desktop window must not show it). */
function computePortrait(): boolean {
  return window.innerHeight > window.innerWidth && window.matchMedia('(pointer: coarse)').matches;
}

export interface GameSession {
  readonly runtime: GameRuntime;
  readonly slots: SaveSlots;
  readonly haptic: HapticPort;
  /** PR-W3-3B procedural SFX port (unlocked on every pointerdown / keydown — the autoplay policy needs a gesture). */
  readonly audio: AudioPort;
  /** PR-W3-3B ≡ › 시스템 › 설정 sound toggle (remembered on this device). */
  readonly muted: boolean;
  readonly toggleMuted: () => void;
  readonly hud: HudSnapshot;
  readonly world: WorldState;
  readonly cameraRef: React.RefObject<CameraState | null>;
  readonly viewportRef: React.RefObject<Viewport>;
  readonly apiRef: React.RefObject<CanvasApi | null>;
  readonly zoomPreset: ZoomPresetId | null;
  readonly lensOpen: boolean;
  readonly setLensOpen: React.Dispatch<React.SetStateAction<boolean>>;
  readonly activeLens: LensId | null;
  readonly setActiveLens: React.Dispatch<React.SetStateAction<LensId | null>>;
  readonly setPreviewLens: React.Dispatch<React.SetStateAction<LensId | null>>;
  readonly lensOverlay: LensOverlay | null;
  readonly hubOpen: boolean;
  readonly hubNav: HubNav;
  readonly handleHubTab: (tab: HubTabId) => void;
  readonly handleHubPage: (page: HubPageId) => void;
  readonly hatchVisible: boolean;
  readonly setHatchVisible: React.Dispatch<React.SetStateAction<boolean>>;
  readonly portrait: boolean;
  readonly canUndo: boolean;
  readonly handleUndo: () => void;
  readonly handleSpeed: () => void;
  readonly handlePause: () => void;
  readonly handlePreset: (id: ZoomPresetId) => void;
  readonly handleCameraPreset: (preset: ZoomPresetId | null) => void;
  readonly handleLensToggle: (id: LensId) => void;
  readonly handleTempToggle: () => void;
  readonly handlePowerToggle: () => void;
  readonly centerCameraOnHatch: () => boolean;
  readonly resetCameraForWorld: (next: WorldState) => void;
  readonly causeChips: readonly CauseChipModel[];
  readonly deathBannerModel: DeathBannerModel | null;
  readonly jumpCameraTo: (at: Vec2) => boolean;
  readonly handleChipDismiss: (chip: CauseChipModel) => void;
  readonly handleBannerJump: () => void;
  readonly handleBannerConfirm: () => void;
  readonly resetAlerts: () => void;
  readonly handleOpenHub: () => void;
  readonly handleOpenInventory: () => void;
  readonly closeHub: () => void;
  readonly keepHubPaused: (next: WorldState) => void;
  readonly handleCommand: (command: SimCommand) => void;
  readonly setupModel: StartSetupModel | null;
  readonly setupDraft: StartDraft | null;
  readonly handleSetupReroll: () => void;
  readonly handleSetupLock: (index: number) => void;
  readonly handleNewGame: () => void;
  readonly handleSetupCancel: () => void;
  readonly finishSetup: () => void;
  /** PR-W3-3A [전투 테스트 바로 시작]: replace the world with the WLD-140 raid preset (camera on the defence line). */
  readonly startRaidPreset: () => WorldState;
}

export function useGameSession(): GameSession {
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
    const entry = appEntry(window.location.search, Math.random);
    // PR-W3-2A: `?raids=0` (dev / viewport-audit) steps this session with raids off; otherwise SIM_CONFIG itself.
    const simConfig = sessionSimConfig(window.location.search, SIM_CONFIG);
    // PR-W3-3A `?preset=raid`: the raid-imminent complete base (a Save v11 world from the pure preset builder).
    const startWorld =
      entry.kind === 'raid' ? createRaidPresetWorld(simConfig, RAID_PRESET_CONFIG) : createWorld(entry.seed, simConfig);
    const runtime = createGameRuntime({
      // AI-36: behind the start screen the runtime holds the 0-reroll world (= createWorld(seed)) paused.
      world: entry.kind === 'setup' ? { ...startWorld, paused: true } : startWorld,
      simConfig,
      hostConfig: HOST_CONFIG,
      scheduler: {
        request: (cb) => requestAnimationFrame(cb),
        cancel: (h) => cancelAnimationFrame(h),
      },
    });
    sessionRef.current = {
      runtime,
      slots,
      entry,
      simConfig,
      haptic: ports.haptic,
      audio: ports.audio,
      storage: ports.storage,
    };
  }
  const { runtime, slots, entry, simConfig, haptic, audio, storage } = sessionRef.current;
  const [muted, setMuted] = useState(() => audio.isMuted());

  useEffect(() => {
    let alive = true;
    storage
      .getItem(AUDIO_MUTED_KEY)
      .then((value) => {
        if (!alive || value === null) return;
        audio.setMuted(value === '1');
        setMuted(value === '1');
      })
      .catch(() => undefined);
    // Autoplay policy (iOS Safari / Chrome): audio may only start inside a gesture; unlock is cheap once running and
    // also recovers a context the OS suspended (call, other app).
    const unlock = (): void => audio.unlock();
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true });
    return () => {
      alive = false;
      window.removeEventListener('pointerdown', unlock, { capture: true });
      window.removeEventListener('keydown', unlock, { capture: true });
    };
  }, [audio, storage]);

  const toggleMuted = (): void => {
    const next = !audio.isMuted();
    audio.setMuted(next);
    setMuted(next);
    void storage.setItem(AUDIO_MUTED_KEY, next ? '1' : '0').catch(() => undefined);
  };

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

  const [zoomPreset, setZoomPreset] = useState<ZoomPresetId | null>('base');
  const [lensOpen, setLensOpen] = useState(false);
  const [activeLens, setActiveLens] = useState<LensId | null>(null);
  const [previewLens, setPreviewLens] = useState<LensId | null>(null);
  const [hubOpen, setHubOpen] = useState(false);
  const [hubNav, setHubNav] = useState<HubNav>(initialHubNav);
  const [hatchVisible, setHatchVisible] = useState(true);
  const [portrait, setPortrait] = useState(computePortrait);
  const [dismissals, setDismissals] = useState<ChipDismissals>({});
  const [deathBanner, setDeathBanner] = useState<DeathBannerState>(emptyDeathBanner);
  const bannerRef = useRef<DeathBannerState>(deathBanner);

  const cameraRef = useRef<CameraState | null>(null);
  const viewportRef = useRef<Viewport>({ width: 0, height: 0 });
  const apiRef = useRef<CanvasApi | null>(null);
  const hubBeforeRef = useRef<{ readonly paused: boolean; readonly speed: number } | null>(null);
  /** AI-36 start screen session state (never saved). */
  const [setup, setSetup] = useState<{ readonly draft: StartDraft; readonly canCancel: boolean } | null>(() =>
    entry.kind === 'setup' ? { draft: createStartDraft(entry.seed, SIM_CONFIG), canCancel: false } : null,
  );
  /** AI-36 [새 게임]: the pre-hub { paused, speed } handed over from hubBeforeRef; restored on cancel, dropped on confirm. */
  const setupReturnRef = useRef<{ readonly paused: boolean; readonly speed: number } | null>(null);
  const setupModel = useMemo(
    () => (setup === null ? null : startSetupModel(setup.draft, setup.canCancel)),
    [setup],
  );

  const shownLens = previewLens ?? activeLens;
  const gameHour = Math.floor(world.tick / SIM_CONFIG.world.ticksPerGameHour);
  const worldMap = world.map;
  const worldClimate = world.climate;
  const worldPowerGrid = world.powerGrid;
  const lensOverlay = useMemo(() => {
    if (shownLens === 'power') return powerLensOverlay(world, SIM_CONFIG);
    if (shownLens === 'temp') return tempLensOverlay(world, SIM_CONFIG);
    if (shownLens === 'zone') return { kind: 'zone' as const, tiles: zoneLensOverlay(world).tiles };
    return null;
  }, [shownLens, worldMap, worldClimate, worldPowerGrid, gameHour]);

  const canUndo = world.map.lastPlacement.length > 0;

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

  const handleTempToggle = (): void => {
    setActiveLens((prev) => (prev === 'temp' ? null : 'temp'));
  };

  const handlePowerToggle = (): void => {
    setActiveLens((prev) => (prev === 'power' ? null : 'power'));
  };

  const centerCameraOnHatch = (): boolean => {
    apiRef.current?.stopInertia();
    const camera = cameraRef.current;
    if (camera === null) return false;
    cameraRef.current = centerOn(
      camera,
      hatchCentre(world),
      { width: world.map.width, height: world.map.height },
      viewportRef.current,
      VIEW_CONFIG,
    );
    return true;
  };

  const resetCameraForWorld = (next: WorldState): void => {
    cameraRef.current = createCamera(
      { width: next.map.width, height: next.map.height },
      viewportRef.current,
      hatchCentre(next),
      VIEW_CONFIG,
    );
    setZoomPreset('base');
  };

  const closeHub = (): void => {
    if (hubBeforeRef.current !== null) {
      const current = runtime.getFrame().currWorld;
      hubCloseCommands(current, hubBeforeRef.current).forEach((command) => runtime.dispatch(command));
      hubBeforeRef.current = null;
    }
    setHubOpen(false);
  };

  const handleOpenHub = (): void => {
    const w = runtime.getFrame().currWorld;
    hubBeforeRef.current = { paused: w.paused, speed: w.speed };
    hubOpenCommands(w).forEach((command) => runtime.dispatch(command));
    setHubOpen(true);
    setLensOpen(false);
  };

  const handleOpenInventory = (): void => {
    setHubNav((nav) => selectHubPage(nav, 'inventory'));
    handleOpenHub();
  };

  const handleHubTab = (tab: HubTabId): void => {
    setHubNav((nav) => selectHubTab(nav, tab));
  };

  const handleHubPage = (page: HubPageId): void => {
    setHubNav((nav) => selectHubPage(nav, page));
  };

  /** A world replacement while the hub is open must keep the hub paused (UX-13). */
  const keepHubPaused = (next: WorldState): void => {
    if (!hubOpen) return;
    hubOpenCommands(next).forEach((command) => runtime.dispatch(command));
  };

  const handleSetupReroll = (): void => {
    setSetup((s) => (s === null ? s : { ...s, draft: rerollStartDraft(s.draft, SIM_CONFIG.ai) }));
  };

  const handleSetupLock = (index: number): void => {
    setSetup((s) => (s === null ? s : { ...s, draft: toggleStartLock(s.draft, index) }));
  };

  /** AI-36 시스템 › 저장 › [새 게임]: hand the hub's pause over to the start screen (no unpause in between). */
  const handleNewGame = (): void => {
    let before = hubBeforeRef.current;
    if (before === null) {
      const w = runtime.getFrame().currWorld;
      before = { paused: w.paused, speed: w.speed };
      hubOpenCommands(w).forEach((command) => runtime.dispatch(command));
    }
    setupReturnRef.current = before;
    hubBeforeRef.current = null;
    setHubOpen(false);
    setLensOpen(false);
    setSetup({ draft: createStartDraft(randomSeed(Math.random), SIM_CONFIG), canCancel: true });
  };

  /** AI-36 [닫기] / ESC / right click (only when canCancel): back to the pre-hub { paused, speed }; world untouched. */
  const handleSetupCancel = (): void => {
    if (setup === null || !setup.canCancel) return;
    const before = setupReturnRef.current;
    if (before !== null) {
      const current = runtime.getFrame().currWorld;
      hubCloseCommands(current, before).forEach((command) => runtime.dispatch(command));
    }
    setupReturnRef.current = null;
    setSetup(null);
  };

  /** AI-36 after [해치 개방]: the confirmed world wins — drop the remembered state and close the start screen. */
  const finishSetup = (): void => {
    setupReturnRef.current = null;
    setSetup(null);
  };

  useEffect(() => {
    const off = runtime.onEvents((events) => {
      const current = runtime.getFrame().currWorld;
      const reaction = reactToFrameEvents(bannerRef.current, events, current, SIM_CONFIG.world);
      if (reaction.banner !== bannerRef.current) {
        bannerRef.current = reaction.banner;
        setDeathBanner(reaction.banner);
      }
      if (reaction.commands.length > 0) {
        reaction.commands.forEach((c) => runtime.dispatch(c));
        if (hubBeforeRef.current !== null) {
          hubBeforeRef.current = { paused: true, speed: SIM_CONFIG.world.speedOptions[0] ?? current.speed };
        }
      }
    });
    return off;
  }, [runtime]);

  const causeChipModels = useMemo(() => causeChips(world, dismissals, VIEW_CONFIG), [world, dismissals]);
  const deathBannerModelValue = deathBannerModel(deathBanner, world);

  const jumpCameraTo = (at: Vec2): boolean => {
    apiRef.current?.stopInertia();
    const camera = cameraRef.current;
    if (camera === null) return false;
    cameraRef.current = centerOn(
      camera,
      at,
      { width: world.map.width, height: world.map.height },
      viewportRef.current,
      VIEW_CONFIG,
    );
    return true;
  };

  const handleChipDismiss = (chip: CauseChipModel): void => {
    setDismissals((d) => dismissCauseChip(d, chip));
  };

  const handleBannerJump = (): void => {
    const head = bannerRef.current.queue[0];
    if (head !== undefined) jumpCameraTo(head.at);
  };

  const handleBannerConfirm = (): void => {
    bannerRef.current = dismissDeathAlert(bannerRef.current);
    setDeathBanner(bannerRef.current);
  };

  const resetAlerts = (): void => {
    setDismissals({});
    bannerRef.current = emptyDeathBanner();
    setDeathBanner(bannerRef.current);
  };

  const handleCommand = (command: SimCommand): void => {
    runtime.dispatch(command);
  };

  /** Camera on the preset's defence line (formation slots), base zoom. */
  const focusDefense = (next: WorldState): void => {
    resetCameraForWorld(next);
    jumpCameraTo(defenseFocus(next));
  };

  const startRaidPreset = (): WorldState => {
    const next = createRaidPresetWorld(simConfig, RAID_PRESET_CONFIG);
    runtime.replaceWorld(next);
    hubBeforeRef.current = null;
    setHubOpen(false);
    setLensOpen(false);
    resetAlerts();
    focusDefense(next);
    setupReturnRef.current = null;
    setSetup(null);
    return next;
  };

  // `?preset=raid`: start on the defence line (GameCanvas created the camera in its own mount effect).
  useEffect(() => {
    if (entry.kind === 'raid') focusDefense(runtime.getFrame().currWorld);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  return {
    runtime,
    slots,
    haptic,
    audio,
    muted,
    toggleMuted,
    hud,
    world,
    cameraRef,
    viewportRef,
    apiRef,
    zoomPreset,
    lensOpen,
    setLensOpen,
    activeLens,
    setActiveLens,
    setPreviewLens,
    lensOverlay,
    hubOpen,
    hubNav,
    handleHubTab,
    handleHubPage,
    hatchVisible,
    setHatchVisible,
    portrait,
    canUndo,
    handleUndo,
    handleSpeed,
    handlePause,
    handlePreset,
    handleCameraPreset,
    handleLensToggle,
    handleTempToggle,
    handlePowerToggle,
    centerCameraOnHatch,
    resetCameraForWorld,
    causeChips: causeChipModels,
    deathBannerModel: deathBannerModelValue,
    jumpCameraTo,
    handleChipDismiss,
    handleBannerJump,
    handleBannerConfirm,
    resetAlerts,
    handleOpenHub,
    handleOpenInventory,
    closeHub,
    keepHubPaused,
    handleCommand,
    setupModel,
    setupDraft: setup?.draft ?? null,
    handleSetupReroll,
    handleSetupLock,
    handleNewGame,
    handleSetupCancel,
    finishSetup,
    startRaidPreset,
  };
}
