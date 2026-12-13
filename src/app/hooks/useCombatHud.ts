import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { JUICE_CONFIG } from '../../data/juiceConfig';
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
  colonistRangeCircle,
  combatControlsModel,
  combatFocus,
  combatPhase,
  combatTipsModel,
  defenseFocus,
  formationSlotMarks,
  heroCommand,
  musterCommand,
  musterSheetModel,
  musterTipDetail,
  raidBannerModel,
  raidSpeedCommands,
  reduceRaidTally,
  supportCommand,
  supportPopupModel,
} from '../../ui/combatHud';
import { combatTipLines } from '../../ui/hud/combatTips';
import { hubCloseCommands, hubOpenCommands } from '../../ui/hub';
import { formatTemplate } from '../../ui/hudModel';
import { KO } from '../../ui/i18n/ko';
import type {
  CombatControlsModel,
  CombatPhase,
  CombatTipsModel,
  MusterMode,
  MusterSheetModel,
  RaidBannerModel,
  RaidResultModel,
  RaidTally,
  SupportAimState,
  SupportPopupModel,
} from '../../ui/types/combat';

/** The combat layer of the overlay (merged into the selection overlay by GameCanvas every frame). */
export type CombatOverlay = Pick<OverlayState, 'formationSlots' | 'supportAim' | 'rangeCircles'>;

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
  /** CoC build UI (2026-12-13): `이름 · 🔋비용` label over the aim ring (null when not aiming) and its valid state. */
  readonly aimLabel: { readonly text: string; readonly valid: boolean } | null;
  readonly result: RaidResultModel | null;
  readonly juiceRef: React.RefObject<JuiceState>;
  readonly overlayRef: React.RefObject<CombatOverlay>;
  /** UX-08 hero: 전투준비 opens the [전투 준비 시트] (pauses), 소집해제 asks for confirmation (PR-W3-3B). */
  readonly handleHero: (action: 'muster' | 'dismiss') => void;
  /** PR-W3-3B [전투 준비 시트] (null when closed). */
  readonly muster: MusterSheetModel | null;
  /** Sheet choice: muster, close the sheet, restore the time; returns the defence line to jump the camera to. */
  readonly handleMuster: (mode: MusterMode) => Vec2;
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
  /** Colonist selected on the map / roster (CoC build UI: its weapon range circle while the combat HUD is up). */
  readonly selectedColonist: ColonistId | null;
}): CombatHud {
  const { runtime, world, haptic, audio, selectedColonist } = args;
  const [supportOpen, setSupportOpen] = useState(false);
  const [musterOpen, setMusterOpen] = useState(false);
  const [dismissAsked, setDismissAsked] = useState(false);
  const [aim, setAim] = useState<SupportAimState | null>(null);
  const [result, setResult] = useState<RaidResultModel | null>(null);
  const juiceRef = useRef<JuiceState>(createJuiceState());
  const tallyRef = useRef<RaidTally | null>(null);
  const beforeRef = useRef<TimeControls | null>(null);
  const overlayRef = useRef<CombatOverlay>({ formationSlots: [], supportAim: null, rangeCircles: [] });
  /** Hovered aim centre (tile centre), null until the mouse moves over the map while aiming. */
  const hoverRef = useRef<Vec2 | null>(null);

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

  const aimOption = aim === null ? null : (support?.pulses.find((p) => p.kind === aim.kind) ?? null);
  const range = colonistRangeCircle(world, selectedColonist, SIM_CONFIG);
  const aimLabel =
    aim === null || aimOption === null
      ? null
      : {
          text: formatTemplate(KO.combat.texts.aimLabel, { pulse: KO.combat.pulses[aim.kind].label, cost: aimOption.cost }),
          valid: aimOption.available,
        };
  overlayRef.current = {
    rangeCircles: range === null ? [] : [range],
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
    runtime.dispatch(supportCommand(aim.kind, tile));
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

  const handleMuster = (mode: MusterMode): Vec2 => {
    runtime.dispatch(musterCommand(mode));
    setMusterOpen(false);
    restoreTime();
    return defenseFocus(runtime.getFrame().currWorld);
  };

  const handleMusterClose = (): void => {
    setMusterOpen(false);
    restoreTime();
  };

  const handleDismissConfirm = (): void => {
    runtime.dispatch(heroCommand('dismiss'));
    setDismissAsked(false);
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
  };

  // ESC / right click while the popup or the aim is up closes them first (capture: before the selection cascade).
  const escapeRef = useRef<(() => boolean) | null>(null);
  escapeRef.current = () => {
    if (aim !== null) {
      handleAimCancel();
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
    aimLabel,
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
  };
}

/** Right click while aiming / with the popup, the muster sheet or the dismiss bubble open: the same as ESC. */
export function combatSecondaryTap(hud: CombatHud): boolean {
  if (hud.aim !== null) {
    hud.handleAimCancel();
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
