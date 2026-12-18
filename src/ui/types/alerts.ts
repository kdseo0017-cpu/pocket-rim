import type { ChipCauseKey, ChipLevel, LensId, ViewConfig } from '../../data/viewConfig';
import type { ColonistId, SimCommand, SimConfig, SimEvent, SimEventKind, Vec2, WorldConfig, WorldState } from '../../sim/world/types';

// ---------------------------------------------------------------------------
// W2-5 P1a-02 cause chips (UX-04 / UX-05) and the 개편 R1 defeat banner (UX-05 / UX-06).
// docs/spec/world.md WLD-117~118, WLD-176 (replaces the WLD-119 death queue). View models only — implemented in src/ui/alerts.ts (phase 2).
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

/** 개편 R1 WLD-176 the defeat banner, shown while isColonyDefeated(world) (also after loading a defeated save). */
export interface DefeatBannerModel {
  /** KO.alerts.texts.defeatTitle ("전원 행동불능 — 패배"). */
  readonly title: string;
  /** world.colonistIds.length (every one incapacitated). */
  readonly colonistCount: number;
}

/**
 * 개편 R5 WLD-208 / WLD-213 the first-raid locker warning chip: a state chip (it does not come from the event log), drawn
 * first in the cause chip row while getFirstRaidLockerWarning(world, config) is true. Icon + colour only (ARCH-15); the
 * text is the long-press tip. Not dismissible (it goes away when a locker is completed or the first raid launches).
 */
export interface LockerWarningChipModel {
  /** Always 'yellow' (a warning, not an emergency). */
  readonly level: ChipLevel;
  /** KO.combat.texts.firstRaidLockerWarning. */
  readonly tip: string;
}

/** 개편 R5 WLD-213 (implemented in src/ui/alerts.ts). */
export interface GateWarningUiApi {
  /** 개편 R6 ORD-82: sealed citadel without a gate ? { level: 'yellow', tip } : null. */
  citadelGateWarningChip(world: WorldState, config: SimConfig): LockerWarningChipModel | null;
}

/** 개편 R8 WRP-02 / 03 a crisis state chip (red, cannot be dismissed; tap = camera to the hatch + lens). */
export interface CrisisChipModel {
  readonly kind: 'food' | 'power';
  readonly at: { readonly x: number; readonly y: number };
  readonly lens: LensId | null;
}

/** 개편 R8 WRP-02~04 (implemented in src/ui/alerts.ts — a pure view of the world). */
export interface CrisisChipsUiApi {
  crisisChips(world: WorldState, config: SimConfig, view: ViewConfig): CrisisChipModel[];
}

export interface LockerWarningUiApi {
  /** getFirstRaidLockerWarning(world, config) ? { level: 'yellow', tip } : null. */
  firstRaidWarningChip(world: WorldState, config: SimConfig): LockerWarningChipModel | null;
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
  /**
   * WLD-119 / UX-06 time controls of an emergency: setSpeed speedOptions[0] when the speed differs, then togglePause
   * when running. Already paused at 1× -> [].
   */
  emergencyTimeCommands(time: Pick<WorldState, 'paused' | 'speed'>, config: WorldConfig): SimCommand[];
  /** WLD-176 commands for one host frame: emergencyTimeCommands(world) when `events` has a colonyDefeated, else []. */
  defeatFrameCommands(events: readonly SimEvent[], world: WorldState, config: WorldConfig): SimCommand[];
  /** WLD-176 the banner model while isColonyDefeated(world), else null. */
  defeatBannerModel(world: WorldState): DefeatBannerModel | null;
}
