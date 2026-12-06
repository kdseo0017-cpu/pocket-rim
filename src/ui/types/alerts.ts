import type { ChipCauseKey, ChipLevel, LensId, ViewConfig } from '../../data/viewConfig';
import type { DeathCause } from '../../sim/health/types';
import type { ColonistId, SimCommand, SimEvent, SimEventKind, Vec2, WorldConfig, WorldState } from '../../sim/world/types';

// ---------------------------------------------------------------------------
// W2-5 P1a-02 cause chips (UX-04 / UX-05) and the colonistDied emergency banner (UX-05 / UX-06).
// docs/spec/world.md WLD-117~119. View models only — implemented in src/ui/alerts.ts (phase 2).
// Text comes from the i18n catalog (ARCH-17); chips carry no text (ARCH-15: icon + count + 3 colours).
// ---------------------------------------------------------------------------

/**
 * WLD-118 swipe-hide watermarks: per cause, the `latestId` of the chip when it was swiped away. Only chip events with
 * a larger id count again. Session UI state: never saved (Save v9 unchanged), cleared when the world is replaced.
 */
export type ChipDismissals = Readonly<Partial<Record<ChipCauseKey, number>>>;

/** WLD-118 where a chip tap / banner [현장 점프] moves the camera. */
export interface AlertFocus {
  /** Camera centre in continuous tile coordinates (a tile event = its tile centre x + 0.5, y + 0.5). */
  readonly at: Vec2;
  /** The colonist the event is about, only when the focus was resolved from its colonistId (step 3), else null. */
  readonly colonistId: ColonistId | null;
}

/** WLD-117 one chip: every counted event of one cause. */
export interface CauseChipModel {
  readonly causeKey: ChipCauseKey;
  /** Counted events of this cause (>= 1; a cause with none has no chip). The number badge. */
  readonly count: number;
  /** Highest levelByKind among the counted events (red > yellow > green). */
  readonly level: ChipLevel;
  /** Highest event id among the counted events (recency order; the swipe-hide watermark). */
  readonly latestId: number;
  /** The event a tap jumps to: highest level, then highest id. */
  readonly targetEventId: number;
  readonly targetKind: SimEventKind;
  /** eventFocus of the target event (WLD-118). */
  readonly focus: AlertFocus;
}

/** WLD-118 what a chip tap does (camera jump + lens; never a prescription button, UX-05). */
export interface CauseChipTap {
  readonly at: Vec2;
  /** view.causeChips.lensByCause[causeKey]: lens to light (replaces the current lens), null = keep the lens as is. */
  readonly lens: LensId | null;
  /** focus.colonistId: colonist to select (opens the slim sheet), null = keep the selection. */
  readonly selectColonistId: ColonistId | null;
}

/** WLD-119 one colonistDied event waiting for [확인]. */
export interface DeathAlert {
  readonly eventId: number;
  readonly tick: number;
  readonly colonistId: ColonistId;
  /** The event's causes, unchanged (DeathCause reporting order). */
  readonly causes: readonly DeathCause[];
  /** eventFocus(event, world after the frame).at — the [현장 점프] target. */
  readonly at: Vec2;
}

/** WLD-119 banner queue. Session UI state: never saved, cleared when the world is replaced. */
export interface DeathBannerState {
  /** Unacknowledged deaths in event id order; the head is shown, the rest wait (none is dropped). */
  readonly queue: readonly DeathAlert[];
}

/** WLD-119 the shown banner (head of the queue). */
export interface DeathBannerModel {
  readonly alert: DeathAlert;
  /** KO.templates.colonistName with n = world.colonistIds index + 1 (the roster number); the raw id if absent. */
  readonly name: string;
  /** KO.deathCauses of alert.causes, in order, joined with ' · '. */
  readonly causeText: string;
  /** Deaths waiting behind the shown one (queue.length - 1): the `+N` badge, 0 = hidden. */
  readonly more: number;
}

/** WLD-119 the app's reaction to the events of one host frame. */
export interface EmergencyReaction {
  readonly banner: DeathBannerState;
  /** To dispatch now: emergencyTimeCommands(world) when the frame had >= 1 colonistDied, else []. */
  readonly commands: readonly SimCommand[];
}

export interface AlertsUiApi {
  /** WLD-118 focus of an event: payload tile -> building anchor -> colonist position -> hatch centre (first match). */
  eventFocus(event: SimEvent, world: WorldState): AlertFocus;
  /** WLD-117 chips of world.eventLog: level desc -> latestId desc, at most view.causeChips.maxVisible. */
  causeChips(world: WorldState, dismissals: ChipDismissals, view: ViewConfig): CauseChipModel[];
  /** WLD-118 tap: camera jump + lens + colonist selection. */
  causeChipTap(chip: CauseChipModel, view: ViewConfig): CauseChipTap;
  /** WLD-118 long press tooltip: KO.alerts.texts.chipTip with {cause} {n} {event}. */
  causeChipTip(chip: CauseChipModel): string;
  /** WLD-118 swipe: dismissals[causeKey] = max(previous, chip.latestId); new object, inputs untouched. */
  dismissCauseChip(dismissals: ChipDismissals, chip: CauseChipModel): ChipDismissals;
  /** WLD-119 the empty banner state `{ queue: [] }` (a new object each call). */
  emptyDeathBanner(): DeathBannerState;
  /**
   * WLD-119 / UX-06 time controls of an emergency: setSpeed speedOptions[0] when the speed differs, then togglePause
   * when running. Already paused at 1× -> [].
   */
  emergencyTimeCommands(time: Pick<WorldState, 'paused' | 'speed'>, config: WorldConfig): SimCommand[];
  /**
   * WLD-119 every colonistDied of `events` (in order) joins the queue (an eventId already queued is skipped); when at
   * least one did, `commands` = emergencyTimeCommands(world). `world` = the host's current world after the frame.
   */
  reactToFrameEvents(
    banner: DeathBannerState,
    events: readonly SimEvent[],
    world: WorldState,
    config: WorldConfig,
  ): EmergencyReaction;
  /** WLD-119 [확인]: drops the head (no command — the pause stays until the player presses ▶). */
  dismissDeathAlert(banner: DeathBannerState): DeathBannerState;
  /** WLD-119 the shown banner, null when the queue is empty. */
  deathBannerModel(banner: DeathBannerState, world: WorldState): DeathBannerModel | null;
}
