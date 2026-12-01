import type { ZoomPresetId } from '../../data/viewConfig';
import { KO } from '../i18n/ko';
import { HudButton } from './HudButton';

export function RightRail(props: {
  readonly speed: number;
  readonly paused: boolean;
  readonly zoomPreset: ZoomPresetId | null;
  readonly canUndo: boolean;
  readonly onSpeed: () => void;
  readonly onPause: () => void;
  readonly onZoom: () => void;
  readonly onUndo: () => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  const zoomIcon =
    props.zoomPreset === 'tactical'
      ? 'zoomTactical'
      : props.zoomPreset === 'strategic'
        ? 'zoomStrategic'
        : 'zoomDefault';
  return (
    <div data-hud="field" className="right-rail">
      <HudButton
        icon="speed"
        tip={KO.hudButtons.speed.tip}
        onPress={props.onSpeed}
        badge={props.speed}
        tooltipSide="left"
        longPressMs={props.longPressMs}
      />
      <HudButton
        icon={props.paused ? 'play' : 'pause'}
        tip={KO.hudButtons.pause.tip}
        onPress={props.onPause}
        active={props.paused}
        tooltipSide="left"
        longPressMs={props.longPressMs}
      />
      <HudButton
        icon={zoomIcon}
        tip={KO.hudButtons.zoom.tip}
        onPress={props.onZoom}
        tooltipSide="left"
        longPressMs={props.longPressMs}
      />
      <HudButton
        icon="undo"
        tip={KO.hudButtons.undo.tip}
        onPress={props.onUndo}
        disabled={!props.canUndo}
        tooltipSide="left"
        longPressMs={props.longPressMs}
      />
    </div>
  );
}
