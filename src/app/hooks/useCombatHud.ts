import { useEffect, useMemo, useRef, useState } from 'react';
import { JUICE_CONFIG } from '../../data/juiceConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import type { GameRuntime } from '../../host/types';
import type { AudioPort, HapticPort } from '../../platform';
import { applyJuiceEvents, createJuiceState, pruneJuice } from '../../render';
import type { JuiceState, OverlayState } from '../../render';
import type { AmmoKindId, BaseSupportKind } from '../../sim/combat/types';
import type { TilePos } from '../../sim/map/types';
import type { Vec2, WorldState } from '../../sim/world/types';
import { audioCuesForEvents } from '../audioCues';
import {
  combatControlsModel,
  combatFocus,
  combatPhase,
  defenseFocus,
  formationSlotMarks,
  heroCommand,
  raidBannerModel,
  raidSpeedCommands,
  reduceRaidTally,
  supportCommand,
  supportPopupModel,
} from '../../ui/combatHud';
import { hubCloseCommands, hubOpenCommands } from '../../ui/hub';
import type {
  CombatControlsModel,
  CombatPhase,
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
  readonly handleHero: (action: 'muster' | 'dismiss') => Vec2 | null;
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
}): CombatHud {
  const { runtime, world, haptic, audio } = args;
  const [supportOpen, setSupportOpen] = useState(false);
  const [aim, setAim] = useState<SupportAimState | null>(null);
  const [result, setResult] = useState<RaidResultModel | null>(null);
  const juiceRef = useRef<JuiceState>(createJuiceState());
  const tallyRef = useRef<RaidTally | null>(null);
  const beforeRef = useRef<TimeControls | null>(null);
  const overlayRef = useRef<CombatOverlay>({ formationSlots: [], supportAim: null });
  /** Hovered aim centre (tile centre), null until the mouse moves over the map while aiming. */
  const hoverRef = useRef<Vec2 | null>(null);

  const phase = combatPhase(world);
  const banner = raidBannerModel(world, SIM_CONFIG);
  const controls = combatControlsModel(world, SIM_CONFIG);
  const support = useMemo(
    () => (supportOpen || aim !== null ? supportPopupModel(world, SIM_CONFIG) : null),
    [world, supportOpen, aim],
  );

  const aimOption = aim === null ? null : (support?.pulses.find((p) => p.kind === aim.kind) ?? null);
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

        const step = reduceRaidTally(tallyRef.current, events, frame.currWorld);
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

  const handleHero = (action: 'muster' | 'dismiss'): Vec2 | null => {
    runtime.dispatch(heroCommand(action));
    if (action !== 'muster') return null;
    return defenseFocus(runtime.getFrame().currWorld);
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

/** Right click while aiming / with the popup open: the same as ESC (true = handled). */
export function combatSecondaryTap(hud: CombatHud): boolean {
  if (hud.aim !== null) {
    hud.handleAimCancel();
    return true;
  }
  if (hud.supportOpen) {
    hud.handleCloseSupport();
    return true;
  }
  return false;
}
