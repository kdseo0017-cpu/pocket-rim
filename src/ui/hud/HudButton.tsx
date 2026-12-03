import { useState } from 'react';
import { Icon } from '../Icon';
import type { IconId } from '../types';
import { Tooltip, type TooltipAnchor } from './Tooltip';
import { useLongPress } from './useLongPress';

export type HudButtonTone = 'default' | 'confirm' | 'danger';

export function HudButton(props: {
  readonly icon: IconId;
  readonly tip: string;
  readonly onPress: () => void;
  readonly active?: boolean;
  readonly disabled?: boolean;
  readonly badge?: number | null;
  readonly tone?: HudButtonTone;
  readonly tooltipSide: TooltipAnchor;
  readonly longPressMs: number;
  readonly className?: string;
}): React.JSX.Element {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress, ...pressHandlers } = useLongPress(
    props.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  const tone = props.tone ?? 'default';
  const extra = props.className === undefined ? '' : ` ${props.className}`;
  const className = `hud-button tone-${tone}${props.active === true ? ' active' : ''}${extra}`;
  return (
    <button
      type="button"
      data-hud-button="true"
      aria-label={props.tip}
      aria-pressed={props.active}
      disabled={props.disabled ?? false}
      onClick={() => {
        if (consumeLongPress()) return;
        props.onPress();
      }}
      className={className}
      {...pressHandlers}
    >
      <Icon id={props.icon} size={26} />
      {props.badge !== undefined && props.badge !== null ? (
        <span className="hud-badge">{props.badge}</span>
      ) : null}
      {showTip ? <Tooltip text={props.tip} anchor={props.tooltipSide} /> : null}
    </button>
  );
}
