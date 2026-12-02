import { KO } from '../i18n/ko';
import { formatTemplate, nextSpeed, speedIcon } from '../hudModel';
import { HudButton } from './HudButton';

export function TimeControl(props: {
  readonly paused: boolean;
  readonly speed: number;
  readonly speedOptions: readonly number[];
  readonly onPause: () => void;
  readonly onSpeed: () => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  return (
    <div data-hud="field" className="hud-panel hud-time">
      <HudButton
        icon={props.paused ? 'play' : 'pause'}
        tip={KO.hudButtons.pause.tip}
        onPress={props.onPause}
        active={props.paused}
        tooltipSide="left"
        longPressMs={props.longPressMs}
      />
      <HudButton
        icon={speedIcon(props.speed, props.speedOptions) ?? 'speed1'}
        tip={formatTemplate(KO.templates.speedTip, {
          current: props.speed,
          next: nextSpeed(props.speed, props.speedOptions),
        })}
        onPress={props.onSpeed}
        tooltipSide="left"
        longPressMs={props.longPressMs}
      />
    </div>
  );
}
