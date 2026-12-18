import type { BuildingPlacementRejectReason, OutwardChoice, RelocationRejectReason } from '../../sim/map/types';
import type { ContextActionId } from '../buildEdit';
import { KO } from '../i18n/ko';
import type { IconId } from '../types';
import { HudButton, type HudButtonTone } from './HudButton';

const CONTEXT_LOOK: Readonly<Record<ContextActionId, { readonly icon: IconId; readonly tone: HudButtonTone }>> = {
  placeClear: { icon: 'clear', tone: 'danger' },
  rotate: { icon: 'rotateCw', tone: 'default' },
  lineSelect: { icon: 'lineSelect', tone: 'default' },
  lineRemove: { icon: 'lineRemove', tone: 'danger' },
  outward: { icon: 'outwardAuto', tone: 'default' },
};

/** PR-S S2 [바깥 방향] face per choice (the button shows the current one; a press moves to the next). */
const OUTWARD_ICON: Readonly<Record<OutwardChoice, IconId>> = {
  auto: 'outwardAuto',
  north: 'outwardNorth',
  east: 'outwardEast',
  south: 'outwardSouth',
  west: 'outwardWest',
};

/**
 * UX-07 (director 2026-12-13, CoC build UI): big context buttons at the bottom centre, above the card row — the CoC
 * Remove / Rotate spot. Facility placement: [비우기] [회전] (rotate hidden for a fixed-direction kind); wall / wire
 * editing: [줄 선택] [제거]; PR-S S2 rampart / gate: [바깥 방향] showing the current choice. Icon-only field HUD
 * buttons (the long-press tooltip names them).
 */
export function ContextBar(props: {
  readonly actions: readonly ContextActionId[];
  readonly onAction: (id: ContextActionId) => void;
  readonly longPressMs: number;
  /** PR-S S2: current rampart / gate outward choice (the [바깥 방향] face). */
  readonly outward?: OutwardChoice;
}): React.JSX.Element | null {
  if (props.actions.length === 0) return null;
  return (
    <div
      data-hud="field"
      className="hud-panel context-bar"
      data-context={props.actions.join(' ')}
      data-outward={props.actions.includes('outward') ? (props.outward ?? 'auto') : undefined}
    >
      {props.actions.map((id) => (
        <HudButton
          key={id}
          icon={id === 'outward' ? OUTWARD_ICON[props.outward ?? 'auto'] : CONTEXT_LOOK[id].icon}
          tip={KO.hudButtons[id].tip}
          tone={CONTEXT_LOOK[id].tone}
          onPress={() => props.onAction(id)}
          tooltipSide="top"
          longPressMs={props.longPressMs}
          className={`context-${id}`}
          {...(id === 'outward' ? { active: (props.outward ?? 'auto') !== 'auto' } : {})}
        />
      ))}
    </div>
  );
}

/**
 * CoC build UI: why the placement ghost cannot go here (red floor), shown as a small alert line near the top. 개편 R5:
 * an [이설] ghost (MAP-123) shows its RelocationRejectReason with the commandRejected text.
 */
export function PlacementHint(props: {
  readonly reason: BuildingPlacementRejectReason | RelocationRejectReason | null;
}): React.JSX.Element | null {
  if (props.reason === null) return null;
  const reason = props.reason;
  const text = reason in KO.buildingRejected
    ? KO.buildingRejected[reason as BuildingPlacementRejectReason]
    : KO.commandRejected[reason as RelocationRejectReason];
  return (
    <div data-hud="alert" data-placement-reason={reason} role="status" className="placement-hint">
      <span>{text}</span>
    </div>
  );
}
