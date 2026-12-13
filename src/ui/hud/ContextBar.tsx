import type { BuildingPlacementRejectReason } from '../../sim/map/types';
import type { ContextActionId } from '../buildEdit';
import { KO } from '../i18n/ko';
import type { IconId } from '../types';
import { HudButton, type HudButtonTone } from './HudButton';

const CONTEXT_LOOK: Readonly<Record<ContextActionId, { readonly icon: IconId; readonly tone: HudButtonTone }>> = {
  placeClear: { icon: 'clear', tone: 'danger' },
  rotate: { icon: 'rotateCw', tone: 'default' },
  lineSelect: { icon: 'lineSelect', tone: 'default' },
  lineRemove: { icon: 'lineRemove', tone: 'danger' },
};

/**
 * UX-07 (director 2026-12-13, CoC build UI): big context buttons at the bottom centre, above the card row — the CoC
 * Remove / Rotate spot. Facility placement: [비우기] [회전] (rotate hidden for a fixed-direction kind); wall / wire
 * editing: [줄 선택] [제거]. Icon-only field HUD buttons (the long-press tooltip names them).
 */
export function ContextBar(props: {
  readonly actions: readonly ContextActionId[];
  readonly onAction: (id: ContextActionId) => void;
  readonly longPressMs: number;
}): React.JSX.Element | null {
  if (props.actions.length === 0) return null;
  return (
    <div data-hud="field" className="hud-panel context-bar" data-context={props.actions.join(' ')}>
      {props.actions.map((id) => (
        <HudButton
          key={id}
          icon={CONTEXT_LOOK[id].icon}
          tip={KO.hudButtons[id].tip}
          tone={CONTEXT_LOOK[id].tone}
          onPress={() => props.onAction(id)}
          tooltipSide="top"
          longPressMs={props.longPressMs}
          className={`context-${id}`}
        />
      ))}
    </div>
  );
}

/** CoC build UI: why the placement ghost cannot go here (red floor), shown as a small alert line near the top. */
export function PlacementHint(props: { readonly reason: BuildingPlacementRejectReason | null }): React.JSX.Element | null {
  if (props.reason === null) return null;
  return (
    <div data-hud="alert" data-placement-reason={props.reason} role="status" className="placement-hint">
      <span>{KO.buildingRejected[props.reason]}</span>
    </div>
  );
}
