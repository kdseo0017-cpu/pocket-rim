import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { JUICE_CONFIG } from '../../data/juiceConfig';
import { VIEW_CONFIG } from '../../data/viewConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import type { GameRuntime } from '../../host/types';
import type { AudioPort, HapticPort } from '../../platform';
import { applyJuiceEvents, createJuiceState, pruneJuice } from '../../render';
import type { JuiceState, OverlayState } from '../../render';
import type { AmmoKindId, BaseSupportKind } from '../../sim/combat/types';
import type { TilePos } from '../../sim/map/types';
import type { ColonistId, Vec2, WorldState } from '../../sim/world/types';
import { audioCuesForEvents } from '../audioCues';
import {
  ammoButtonModels,
  colonistCardModels,
  combatTopModel,
  firstShotTickStep,
  initialCombatScreen,
  mopUpCommands,
  mopUpShown,
  nextCombatScreen,
  spellCardModels,
  workOrderTarget,
} from '../../ui/combatScreen';
import { formatTemplate } from '../../ui/hudModel';
import { KO } from '../../ui/i18n/ko';
import {
  combatControlsModel,
  combatFocus,
  combatPhase,
  combatTipsModel,
  defenseFocus,
  formationSlotMarks,
  heroCommand,
  musterCommand,
  musterSheetModel,
  aimPreviewModel,
  isLegacyPulseKind,
  musterTipDetail,
  raidBannerModel,
  raidSpeedCommands,
  reduceRaidTally,
  spellCommand,
  supportCommand,
  supportPopupModel,
} from '../../ui/combatHud';
import { combatTipLines } from '../../ui/hud/combatTips';
import { hubCloseCommands, hubOpenCommands } from '../../ui/hub';
import type {
  AmmoButtonModel,
  ColonistCardModel,
  CombatControlsModel,
  CombatPhase,
  CombatScreen,
  CombatTopModel,
  SpellCardId,
  SpellCardModel,
  CombatTipsModel,
  MusterChoice,
  MusterSheetModel,
  RaidBannerModel,
  RaidResultModel,
  RaidTally,
  SupportAimState,
  SupportPopupModel,
} from '../../ui/types/combat';

/** The combat layer of the overlay (merged into the selection overlay by GameCanvas every frame). */
export type CombatOverlay = Pick<OverlayState, 'formationSlots' | 'supportAim'>;

interface TimeControls {
  readonly paused: boolean;
  readonly speed: number;
}

export interface CombatHud {
  readonly phase: CombatPhase;
  readonly banner: RaidBannerModel | null;
  readonly controls: CombatControlsModel;
  readonly supportOpen: boolean;
  readonly support: SupportPopupModel | null;
  readonly aim: SupportAimState | null;
  readonly result: RaidResultModel | null;
  readonly juiceRef: React.RefObject<JuiceState>;
  readonly overlayRef: React.RefObject<CombatOverlay>;
  /** UX-08 hero: 전투준비 opens the [전투 준비 시트] (pauses), 소집해제 asks for confirmation (PR-W3-3B). */
  readonly handleHero: (action: 'muster' | 'dismiss') => void;
  /** PR-W3-3B [전투 준비 시트] (null when closed). */
  readonly muster: MusterSheetModel | null;
  /** Sheet choice: muster, close the sheet, restore the time; returns the defence line to jump the camera to. */
  readonly handleMuster: (choice: MusterChoice) => Vec2;
  readonly handleMusterClose: () => void;
  /** PR-W3-3B [소집해제] confirm bubble shown. */
  readonly dismissConfirm: boolean;
  readonly handleDismissConfirm: () => void;
  readonly handleDismissCancel: () => void;
  /** PR-W3-3B layer-2 tooltip numbers of the pulses / ammo kinds (while the popup or the sheet is open). */
  readonly tips: CombatTipsModel | null;
  /** PR-W3-3B layer-2 lines of the 전투준비 tooltip (computed on demand — the estimate runs pathfinding). */
  readonly heroTipLines: () => readonly string[];
  readonly handleOpenSupport: () => void;
  readonly handleCloseSupport: () => void;
  readonly handlePickPulse: (kind: BaseSupportKind) => void;
  readonly handleAmmo: (ammo: AmmoKindId) => void;
  /** A map tap while aiming fires the pulse there (true = the tap was used). */
  readonly handleAimTap: (tile: TilePos | null) => boolean;
  /** Mouse hover while aiming: the preview circle follows the hovered tile (no re-render — overlay ref only). */
  readonly handleAimHover: (tile: TilePos) => void;
  readonly handleAimCancel: () => void;
  readonly handleResultClose: () => void;
  /** World replaced (new game / load / preset): drop the tally, banners, aim and effects. */
  readonly reset: () => void;

  // ---- Combat screen HUD v4 (UX-12 v4, director 2026-12-13) ----
  /** Which HUD the field shows: the domestic HUD or the combat screen (muster → combat; dismiss / raid end → domestic). */
  readonly screen: CombatScreen;
  /** Read-only top band (combat screen only; null on the domestic HUD). */
  readonly top: CombatTopModel | null;
  /** Dock models (empty on the domestic HUD). */
  readonly cards: readonly ColonistCardModel[];
  readonly ammoButtons: readonly AmmoButtonModel[];
  readonly spells: readonly SpellCardModel[];
  /** CMB-34 victory confirmed while raiders remain: [3× 자동 소탕]. */
  readonly mopUp: boolean;
  /**
   * The colonist picked on its card (camera jumped there once). Connection point of the weapon range circle: the
   * "colonist id → range circle" helper of the build-UI PR (message Q) draws it from this id once it is merged.
   */
  readonly selectedId: ColonistId | null;
  /** The colonist whose wrench is picking a map target (rescue / treat / move), null when none. */
  readonly workActorId: ColonistId | null;
  /** A short notice line (e.g. cover not open yet), null when none. */
  readonly notice: string | null;
  /** Card single tap: select the colonist and jump the camera there once. */
  readonly handleCardSelect: (id: ColonistId) => void;
  /** Card double tap / crisis overlay tap: [엄폐] toggle on a rampart (CMB-90, R6). */
  readonly handleCoverToggle: (id: ColonistId) => void;
  /** Bleeding card action: start self-tend (CMB-93, R6). */
  readonly handleTend: (id: ColonistId) => void;
  /** Left slot: the colonist's consumable (personal smoke — CMB-53 auto reflex, no manual command yet). */
  readonly handleSmoke: (id: ColonistId) => void;
  /** Right slot (wrench): start / cancel picking a work target for this colonist. */
  readonly handleWork: (id: ColonistId) => void;
  /** A map tap while a wrench picks: carries the order out with an existing command (true = the tap was used). */
  readonly handleWorkTap: (tile: TilePos | null) => boolean;
  /** Spell card tap: aim (pause, as the base-support aim always did), re-tap = cancel; locked / blocked = notice. */
  readonly handleSpell: (id: SpellCardId) => void;
  /** [3× 자동 소탕]. */
  readonly handleMopUp: () => void;
}

/**
 * PR-W3-3A combat HUD session state (app layer). Reads the world snapshot, dispatches commands, and reacts to the
 * runtime's SimEvents: combat juice (render/juice.ts) with its hitstop (runtime.hitStop), haptics and PR-W3-3B
 * procedural SFX (platform ports),
 * the raid tally / result banner, and the UX-06 drop to 1× on a raid warning / start.
 */
export function useCombatHud(args: {
  readonly runtime: GameRuntime;
  readonly world: WorldState;
  readonly haptic: HapticPort;
  readonly audio: AudioPort;
  /** Combat screen card tap: move the camera once to a map point (continuous tiles). */
  readonly onJump: (at: Vec2) => void;
  /** Current camera zoom (px per tile) for the AST-10 snap radius conversion; absent = 20. */
  readonly getZoom?: () => number;
}): CombatHud {
  const { runtime, world, haptic, audio, onJump, getZoom } = args;
  const [supportOpen, setSupportOpen] = useState(false);
  const [musterOpen, setMusterOpen] = useState(false);
  const [dismissAsked, setDismissAsked] = useState(false);
  const [aim, setAim] = useState<SupportAimState | null>(null);
  const [result, setResult] = useState<RaidResultModel | null>(null);
  const juiceRef = useRef<JuiceState>(createJuiceState());
  const tallyRef = useRef<RaidTally | null>(null);
  const beforeRef = useRef<TimeControls | null>(null);
  const overlayRef = useRef<CombatOverlay>({ formationSlots: [], supportAim: null });
  /** Hovered aim centre (tile centre), null until the mouse moves over the map while aiming. */
  const hoverRef = useRef<Vec2 | null>(null);
  // Combat screen HUD v4 session state.
  const [screen, setScreen] = useState<CombatScreen>(() => initialCombatScreen(world));
  /**
   * World tick when a muster was issued from the sheet (null = none pending): the queued command reaches the world on
   * the next step, so the combat screen waits for it instead of flipping back at once.
   */
  const musterPendingRef = useRef<number | null>(null);
  const firstShotRef = useRef<number | null>(null);
  const [selectedId, setSelectedId] = useState<ColonistId | null>(null);
  const [workActorId, setWorkActorId] = useState<ColonistId | null>(null);
  const [notice, setNotice] = useState<{ readonly text: string; readonly seq: number } | null>(null);
  const noticeSeqRef = useRef(0);

  const phase = combatPhase(world);
  const banner = raidBannerModel(world, SIM_CONFIG);
  const controls = combatControlsModel(world, SIM_CONFIG);
  const support = useMemo(
    () => (supportOpen || aim !== null ? supportPopupModel(world, SIM_CONFIG) : null),
    [world, supportOpen, aim],
  );

  // A sheet / bubble whose hero state is gone (mustered elsewhere, auto-dismissed at the raid end) is not shown.
  const musterShown = musterOpen && controls.hero === 'muster';
  const dismissConfirm = dismissAsked && controls.hero === 'dismiss';
  const muster = useMemo(() => (musterShown ? musterSheetModel(world, SIM_CONFIG) : null), [world, musterShown]);
  const tipsNeeded = supportOpen || musterShown;
  const tips = useMemo(() => (tipsNeeded ? combatTipsModel(world, SIM_CONFIG) : null), [world, tipsNeeded]);
  const heroTipLines = useCallback(
    () => combatTipLines(musterTipDetail(runtime.getFrame().currWorld, SIM_CONFIG)),
    [runtime],
  );

  const combatScreen = screen === 'combat';
  const top = useMemo(
    () => (combatScreen ? combatTopModel(world, SIM_CONFIG, firstShotRef.current) : null),
    [world, combatScreen],
  );
  const cards = useMemo(() => (combatScreen ? colonistCardModels(world, SIM_CONFIG, VIEW_CONFIG) : []), [world, combatScreen]);
  const ammoButtons = useMemo(() => (combatScreen ? ammoButtonModels(world, SIM_CONFIG) : []), [world, combatScreen]);
  const spells = useMemo(() => (combatScreen ? spellCardModels(world, SIM_CONFIG) : []), [world, combatScreen]);
  const mopUp = combatScreen && mopUpShown(world);

  // The formation is no longer mustered (dismissed elsewhere, a loaded world, …): back to the domestic HUD.
  // A muster the sim did not take (a step ran and the formation is still down) also returns.
  useEffect(() => {
    const pending = musterPendingRef.current;
    if (world.battleFormation.active) {
      musterPendingRef.current = null;
      return;
    }
    if (pending !== null && world.tick <= pending) return;
    musterPendingRef.current = null;
    if (screen === 'combat') setScreen('domestic');
  }, [world, screen]);

  // Leaving the combat screen drops its card selection and a wrench still picking.
  useEffect(() => {
    if (screen === 'combat') return;
    setSelectedId(null);
    setWorkActorId(null);
  }, [screen]);

  // A notice fades after viewConfig.combatHud.noticeMs.
  useEffect(() => {
    if (notice === null) return undefined;
    const timer = window.setTimeout(() => setNotice(null), VIEW_CONFIG.combatHud.noticeMs);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const showNotice = (text: string): void => {
    noticeSeqRef.current += 1;
    setNotice({ text, seq: noticeSeqRef.current });
  };

  const aimOption = aim === null ? null : aimPreviewModel(world, aim.kind, SIM_CONFIG);
  overlayRef.current = {
    formationSlots: formationSlotMarks(world),
    supportAim:
      aim === null || aimOption === null
        ? null
        : { center: hoverRef.current ?? aim.preview, radius: aimOption.radius, kind: aim.kind, valid: aimOption.available },
  };

  useEffect(
    () =>
      runtime.onEvents((events) => {
        const frame = runtime.getFrame();
        const now = performance.now();
        const reaction = applyJuiceEvents(pruneJuice(juiceRef.current, now, JUICE_CONFIG), events, {
          prev: frame.prevWorld,
          curr: frame.currWorld,
          timeMs: now,
          combat: SIM_CONFIG.combat,
          config: JUICE_CONFIG,
        });
        juiceRef.current = reaction.state;
        if (reaction.hitStopMs > 0) runtime.hitStop(reaction.hitStopMs);
        for (const cue of reaction.haptics) haptic.pulse(cue);
        for (const cue of audioCuesForEvents(events, frame.currWorld)) audio.play(cue);

        const step = reduceRaidTally(tallyRef.current, events, frame.currWorld, SIM_CONFIG);
        tallyRef.current = step.tally;
        if (step.result !== null) setResult(step.result);

        firstShotRef.current = firstShotTickStep(firstShotRef.current, events, frame.currWorld);
        const raidStarted = events.some((e) => e.kind === 'raidStarted');
        const raidClosed = step.result !== null;
        if (raidStarted || raidClosed) {
          const mustered = frame.currWorld.battleFormation.active || musterPendingRef.current !== null;
          setScreen((prev) => nextCombatScreen(prev, { mustered, musterIssued: false, raidStarted, raidClosed }));
        }

        for (const command of raidSpeedCommands(events, frame.currWorld, SIM_CONFIG.world.speedOptions)) {
          runtime.dispatch(command);
        }
      }),
    [runtime, haptic, audio],
  );

  const pauseForSupport = (): void => {
    if (beforeRef.current !== null) return;
    const current = runtime.getFrame().currWorld;
    beforeRef.current = { paused: current.paused, speed: current.speed };
    hubOpenCommands(current).forEach((command) => runtime.dispatch(command));
  };

  const restoreTime = (): void => {
    const before = beforeRef.current;
    if (before === null) return;
    beforeRef.current = null;
    hubCloseCommands(runtime.getFrame().currWorld, before).forEach((command) => runtime.dispatch(command));
  };

  const handleOpenSupport = (): void => {
    if (aim !== null) {
      setAim(null);
      setSupportOpen(true);
      return;
    }
    pauseForSupport();
    setSupportOpen(true);
  };

  const handleCloseSupport = (): void => {
    setSupportOpen(false);
    restoreTime();
  };

  const handlePickPulse = (kind: BaseSupportKind): void => {
    setSupportOpen(false);
    hoverRef.current = null;
    setAim({ kind, preview: combatFocus(runtime.getFrame().currWorld) });
  };

  const handleAmmo = (ammo: AmmoKindId): void => {
    runtime.dispatch({ type: 'setAmmoKind', ammo });
  };

  const handleAimTap = (tile: TilePos | null): boolean => {
    if (aim === null) return false;
    if (tile === null) return true;
    if (isLegacyPulseKind(aim.kind)) {
      runtime.dispatch(supportCommand(aim.kind, tile));
    } else {
      const zoom = Math.max(0.1, getZoom?.() ?? 20);
      const snapRadiusTiles = SIM_CONFIG.assist.magnet.snapRadiusPx / zoom;
      runtime.dispatch(spellCommand(runtime.getFrame().currWorld, SIM_CONFIG, aim.kind, tile, snapRadiusTiles));
    }
    setAim(null);
    restoreTime();
    return true;
  };

  const handleAimHover = (tile: TilePos): void => {
    if (aim === null) return;
    const centre = { x: tile.x + 0.5, y: tile.y + 0.5 };
    hoverRef.current = centre;
    const current = overlayRef.current.supportAim;
    if (current !== null && current !== undefined) {
      overlayRef.current = { ...overlayRef.current, supportAim: { ...current, center: centre } };
    }
  };

  const handleAimCancel = (): void => {
    setAim(null);
    restoreTime();
  };

  const handleHero = (action: 'muster' | 'dismiss'): void => {
    if (action === 'dismiss') {
      setDismissAsked(true);
      return;
    }
    if (aim !== null) setAim(null);
    pauseForSupport();
    setMusterOpen(true);
  };

  const handleMuster = (choice: MusterChoice): Vec2 => {
    runtime.dispatch(musterCommand(choice));
    setMusterOpen(false);
    restoreTime();
    musterPendingRef.current = runtime.getFrame().currWorld.tick;
    setScreen((prev) => nextCombatScreen(prev, { mustered: true, musterIssued: true, raidStarted: false, raidClosed: false }));
    return defenseFocus(runtime.getFrame().currWorld);
  };

  const handleMusterClose = (): void => {
    setMusterOpen(false);
    restoreTime();
  };

  const handleDismissConfirm = (): void => {
    runtime.dispatch(heroCommand('dismiss'));
    setDismissAsked(false);
    musterPendingRef.current = null;
    setScreen('domestic');
  };

  const handleDismissCancel = (): void => {
    setDismissAsked(false);
  };

  const handleResultClose = (): void => {
    setResult(null);
  };

  const reset = (): void => {
    tallyRef.current = null;
    juiceRef.current = createJuiceState();
    beforeRef.current = null;
    hoverRef.current = null;
    setResult(null);
    setAim(null);
    setSupportOpen(false);
    setMusterOpen(false);
    setDismissAsked(false);
    musterPendingRef.current = null;
    firstShotRef.current = null;
    setScreen(initialCombatScreen(runtime.getFrame().currWorld));
    setSelectedId(null);
    setWorkActorId(null);
    setNotice(null);
  };

  const handleCardSelect = (id: ColonistId): void => {
    setSelectedId(id);
    const pos = runtime.getFrame().currWorld.positionById[id];
    if (pos !== undefined) onJump(pos);
  };

  const handleCoverToggle = (id: ColonistId): void => {
    const w = runtime.getFrame().currWorld;
    const pos = w.positionById[id];
    const tile = pos === undefined ? -1 : Math.floor(pos.y) * w.map.width + Math.floor(pos.x);
    const kind = tile >= 0 && tile < w.map.width * w.map.height ? (w.map.structures.building[tile] ?? null) : null;
    const role = kind === null ? undefined : SIM_CONFIG.build.structures[kind].fortification;
    if (role !== 'rampart') {
      showNotice(KO.combatScreen.texts.noticeCover);
      return;
    }
    runtime.dispatch({ type: 'setColonistCover', colonistId: id, covered: w.combat.coveredById[id] !== true });
  };

  const handleTend = (id: ColonistId): void => {
    runtime.dispatch({ type: 'startSelfTend', colonistId: id });
  };

  const handleSmoke = (id: ColonistId): void => {
    const charges = runtime.getFrame().currWorld.combat.colonistById[id]?.smokeCharges ?? 0;
    showNotice(charges > 0 ? KO.combatScreen.texts.noticeSmoke : KO.combatScreen.texts.noticeSmokeEmpty);
  };

  const handleWork = (id: ColonistId): void => {
    if (workActorId === id) {
      setWorkActorId(null);
      return;
    }
    if (aim !== null) handleAimCancel();
    setWorkActorId(id);
  };

  const handleWorkTap = (tile: TilePos | null): boolean => {
    if (workActorId === null) return false;
    const target = workOrderTarget(runtime.getFrame().currWorld, SIM_CONFIG, workActorId, tile);
    const texts = KO.combatScreen.texts;
    if (target.kind === null) {
      showNotice(texts.noticeWorkNone);
      return true;
    }
    if (target.command !== null) runtime.dispatch(target.command);
    else showNotice(target.kind === 'rescue' ? texts.noticeRescue : texts.noticeTreat);
    setWorkActorId(null);
    return true;
  };

  const handleSpell = (id: SpellCardId): void => {
    const card = spellCardModels(runtime.getFrame().currWorld, SIM_CONFIG).find((c) => c.id === id);
    if (card === undefined) return;
    const texts = KO.combatScreen.texts;
    if (card.pulse !== null && aim?.kind === card.pulse) {
      handleAimCancel();
      return;
    }
    if (card.state === 'locked' || card.pulse === null) {
      showNotice(texts.noticeSpellLocked);
      return;
    }
    if (card.state === 'coolingDown') {
      showNotice(formatTemplate(texts.spellCooling, { s: card.cooldownSeconds }));
      return;
    }
    if (card.state === 'insufficientEnergy') {
      showNotice(texts.spellEnergy);
      return;
    }
    if (card.state === 'noFortPower') {
      showNotice(texts.spellNoFortPower);
      return;
    }
    setWorkActorId(null);
    if (aim === null) pauseForSupport();
    hoverRef.current = null;
    setAim({ kind: card.pulse, preview: combatFocus(runtime.getFrame().currWorld) });
  };

  const handleMopUp = (): void => {
    for (const command of mopUpCommands(runtime.getFrame().currWorld, VIEW_CONFIG.combatHud.mopUpSpeed)) {
      runtime.dispatch(command);
    }
  };

  // ESC / right click while the popup or the aim is up closes them first (capture: before the selection cascade).
  const escapeRef = useRef<(() => boolean) | null>(null);
  escapeRef.current = () => {
    if (aim !== null) {
      handleAimCancel();
      return true;
    }
    if (workActorId !== null) {
      setWorkActorId(null);
      return true;
    }
    if (supportOpen) {
      handleCloseSupport();
      return true;
    }
    if (musterShown) {
      handleMusterClose();
      return true;
    }
    if (dismissConfirm) {
      handleDismissCancel();
      return true;
    }
    return false;
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      if (escapeRef.current?.() === true) event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, []);

  return {
    phase,
    banner,
    controls,
    supportOpen,
    support,
    aim,
    result,
    juiceRef,
    overlayRef,
    handleHero,
    muster,
    handleMuster,
    handleMusterClose,
    dismissConfirm,
    handleDismissConfirm,
    handleDismissCancel,
    tips,
    heroTipLines,
    handleOpenSupport,
    handleCloseSupport,
    handlePickPulse,
    handleAmmo,
    handleAimTap,
    handleAimHover,
    handleAimCancel,
    handleResultClose,
    reset,
    screen,
    top,
    cards,
    ammoButtons,
    spells,
    mopUp,
    selectedId,
    workActorId,
    notice: notice?.text ?? null,
    handleCardSelect,
    handleCoverToggle,
    handleTend,
    handleSmoke,
    handleWork,
    handleWorkTap,
    handleSpell,
    handleMopUp,
  };
}

/** Right click while aiming / with the popup, the muster sheet or the dismiss bubble open: the same as ESC. */
export function combatSecondaryTap(hud: CombatHud): boolean {
  if (hud.aim !== null) {
    hud.handleAimCancel();
    return true;
  }
  if (hud.workActorId !== null) {
    hud.handleWork(hud.workActorId);
    return true;
  }
  if (hud.supportOpen) {
    hud.handleCloseSupport();
    return true;
  }
  if (hud.muster !== null) {
    hud.handleMusterClose();
    return true;
  }
  if (hud.dismissConfirm) {
    hud.handleDismissCancel();
    return true;
  }
  return false;
}
