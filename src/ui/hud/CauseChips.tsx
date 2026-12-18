import { useRef, useState } from 'react';
import { CAUSE_CHIP_ICONS } from '../icons';
import { KO } from '../i18n/ko';
import { causeChipTip } from '../alerts';
import type { CauseChipModel, LockerWarningChipModel } from '../types/alerts';
import type { Act1ChipModel } from '../act1';
import type { CrisisChipModel } from '../types/alerts';
import { Icon } from '../Icon';
import { Tooltip } from './Tooltip';
import { useLongPress } from './useLongPress';

export function CauseChips(props: {
  readonly chips: readonly CauseChipModel[];
  readonly lockerWarning?: LockerWarningChipModel | null;
  readonly gateWarning?: LockerWarningChipModel | null;
  /** 개편 R8 WRP-02 / 03 food / power crisis state chips (red). */
  readonly crisisChips?: readonly CrisisChipModel[];
  readonly onCrisisTap?: (chip: CrisisChipModel) => void;
  /** 개편 R7 relay / caravan state chips (icon + digits). */
  readonly act1Chips?: readonly Act1ChipModel[];
  readonly onAct1Tap?: (chip: Act1ChipModel) => void;
  readonly lensBarOpen: boolean;
  /** PR-W3-3A: the raid banner sits on top of the stack (UX-04), the chips go one row lower. */
  readonly belowRaidBanner?: boolean;
  readonly onTap: (chip: CauseChipModel) => void;
  readonly onDismiss: (chip: CauseChipModel) => void;
  readonly longPressMs: number;
  readonly swipePx: number;
}): React.JSX.Element | null {
  const warning = props.lockerWarning ?? null;
  const gateWarning = props.gateWarning ?? null;
  const act1 = props.act1Chips ?? [];
  const crisis = props.crisisChips ?? [];
  if (props.chips.length === 0 && warning === null && gateWarning === null && act1.length === 0 && crisis.length === 0) {
    return null;
  }
  return (
    <div
      data-hud="field"
      data-hud-chips="true"
      className={`hud-panel hud-chips${props.lensBarOpen ? ' below-lens-bar' : ''}${props.belowRaidBanner === true ? ' below-raid-banner' : ''}`}
    >
      {warning !== null ? <LockerWarningChip warning={warning} longPressMs={props.longPressMs} /> : null}
      {gateWarning !== null ? <GateWarningChip warning={gateWarning} longPressMs={props.longPressMs} /> : null}
      {crisis.map((chip) => (
        <CrisisChip key={chip.kind} chip={chip} onTap={props.onCrisisTap} longPressMs={props.longPressMs} />
      ))}
      {act1.map((chip) => (
        <Act1Chip key={chip.kind} chip={chip} onTap={props.onAct1Tap} longPressMs={props.longPressMs} />
      ))}
      {props.chips.map((chip) => (
        <CauseChipButton
          key={chip.causeKey}
          chip={chip}
          onTap={props.onTap}
          onDismiss={props.onDismiss}
          longPressMs={props.longPressMs}
          swipePx={props.swipePx}
        />
      ))}
    </div>
  );
}

function CauseChipButton(props: {
  readonly chip: CauseChipModel;
  readonly onTap: (chip: CauseChipModel) => void;
  readonly onDismiss: (chip: CauseChipModel) => void;
  readonly longPressMs: number;
  readonly swipePx: number;
}): React.JSX.Element {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress, ...pressHandlers } = useLongPress(
    props.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  const startXRef = useRef<number | null>(null);
  const swipedRef = useRef(false);
  const swipeCancelRef = useRef(false);

  return (
    <button
      type="button"
      data-hud-button="true"
      data-chip-cause={props.chip.causeKey}
      data-chip-level={props.chip.level}
      aria-label={KO.alerts.chips[props.chip.causeKey].tip}
      onClick={() => {
        if (consumeLongPress()) return;
        if (swipedRef.current) {
          swipedRef.current = false;
          return;
        }
        props.onTap(props.chip);
      }}
      className={`hud-button cause-chip chip-${props.chip.level}`}
      onPointerDown={(event) => {
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // setPointerCapture can throw for an inactive pointer; swipe still works via pointerup.
        }
        startXRef.current = event.clientX;
        swipedRef.current = false;
        swipeCancelRef.current = false;
        pressHandlers.onPointerDown(event);
      }}
      onPointerUp={(event) => {
        const startX = startXRef.current;
        pressHandlers.onPointerUp(event);
        if (startX !== null && Math.abs(event.clientX - startX) >= props.swipePx) {
          swipedRef.current = true;
          setShowTip(false);
          props.onDismiss(props.chip);
        }
        startXRef.current = null;
      }}
      onPointerMove={(event) => {
        if (
          !swipeCancelRef.current &&
          startXRef.current !== null &&
          Math.abs(event.clientX - startXRef.current) >= props.swipePx
        ) {
          swipeCancelRef.current = true;
          pressHandlers.onPointerCancel(event);
          setShowTip(false);
        }
      }}
      onPointerLeave={(event) => {
        pressHandlers.onPointerLeave(event);
      }}
      onPointerCancel={(event) => {
        startXRef.current = null;
        pressHandlers.onPointerCancel(event);
      }}
      onContextMenu={pressHandlers.onContextMenu}
    >
      <Icon id={CAUSE_CHIP_ICONS[props.chip.causeKey]} size={22} />
      <span className="cause-chip-count">{props.chip.count}</span>
      {showTip ? <Tooltip text={causeChipTip(props.chip)} anchor="bottom-end" /> : null}
    </button>
  );
}

/** 개편 R8 WRP-02 / 03 food / power crisis chip (red, not dismissable): tap = hatch (+ power lens). */
function CrisisChip(props: {
  readonly chip: CrisisChipModel;
  readonly onTap: ((chip: CrisisChipModel) => void) | undefined;
  readonly longPressMs: number;
}): React.JSX.Element {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress, ...pressHandlers } = useLongPress(
    props.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  const tip = props.chip.kind === 'food' ? KO.alerts.texts.foodCrisis : KO.alerts.texts.powerCrisis;
  return (
    <button
      type="button"
      data-hud-button="true"
      data-chip-crisis={props.chip.kind}
      data-chip-level="red"
      aria-label={tip}
      onClick={() => {
        if (consumeLongPress()) return;
        props.onTap?.(props.chip);
      }}
      className="hud-button cause-chip chip-red"
      {...pressHandlers}
    >
      <Icon id={props.chip.kind === 'food' ? 'food' : 'bolt'} size={22} />
      {showTip ? <Tooltip text={tip} anchor="bottom-end" /> : null}
    </button>
  );
}

/** 개편 R7 relay progress % / caravan hours-left chip: tap = relay jump / trade sheet, long press = tooltip. */
function Act1Chip(props: {
  readonly chip: Act1ChipModel;
  readonly onTap: ((chip: Act1ChipModel) => void) | undefined;
  readonly longPressMs: number;
}): React.JSX.Element {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress, ...pressHandlers } = useLongPress(
    props.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  const tip = props.chip.kind === 'relay' ? KO.alerts.texts.relayChip : KO.alerts.texts.caravanChip;
  return (
    <button
      type="button"
      data-hud-button="true"
      data-chip-act1={props.chip.kind}
      data-chip-level="yellow"
      aria-label={tip}
      onClick={() => {
        if (consumeLongPress()) return;
        props.onTap?.(props.chip);
      }}
      className="hud-button cause-chip chip-yellow"
      {...pressHandlers}
    >
      <Icon id={props.chip.kind === 'relay' ? 'oldWorldRelay' : 'stockpile'} size={20} />
      <span className="cause-chip-count">{props.chip.value}</span>
      {showTip ? <Tooltip text={tip} anchor="bottom-end" /> : null}
    </button>
  );
}

function GateWarningChip(props: {
  readonly warning: LockerWarningChipModel;
  readonly longPressMs: number;
}): React.JSX.Element {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress, ...pressHandlers } = useLongPress(
    props.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  return (
    <button
      type="button"
      data-hud-button="true"
      data-chip-gate-warning="true"
      data-chip-level={props.warning.level}
      aria-label={props.warning.tip}
      onClick={() => {
        consumeLongPress();
      }}
      className={`hud-button cause-chip chip-${props.warning.level}`}
      {...pressHandlers}
    >
      <Icon id="gate" size={22} />
      {showTip ? <Tooltip text={props.warning.tip} anchor="bottom-end" /> : null}
    </button>
  );
}

function LockerWarningChip(props: {
  readonly warning: LockerWarningChipModel;
  readonly longPressMs: number;
}): React.JSX.Element {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress, ...pressHandlers } = useLongPress(
    props.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  return (
    <button
      type="button"
      data-hud-button="true"
      data-chip-locker-warning="true"
      data-chip-level={props.warning.level}
      aria-label={props.warning.tip}
      onClick={() => {
        consumeLongPress();
      }}
      className={`hud-button cause-chip chip-${props.warning.level}`}
      {...pressHandlers}
    >
      <Icon id="combatLocker" size={22} />
      {showTip ? <Tooltip text={props.warning.tip} anchor="bottom-end" /> : null}
    </button>
  );
}
