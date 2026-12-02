import { KO } from '../i18n/ko';
import type { ModeId } from '../types';
import { HudButton } from './HudButton';

export function ModeButtons(props: {
  readonly mode: ModeId;
  readonly onMode: (m: 'build' | 'designate') => void;
  readonly showBaseReturn: boolean;
  readonly onBaseReturn: () => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  return (
    <>
      <div data-hud="field" className="hud-panel hud-bottom-left">
        <HudButton
          icon="modeBuild"
          tip={KO.hudButtons.modeBuild.tip}
          onPress={() => props.onMode('build')}
          active={props.mode === 'build'}
          tooltipSide="top-start"
          longPressMs={props.longPressMs}
        />
        <HudButton
          icon="modeDesignate"
          tip={KO.hudButtons.modeDesignate.tip}
          onPress={() => props.onMode('designate')}
          active={props.mode === 'designate'}
          tooltipSide="top-start"
          longPressMs={props.longPressMs}
        />
      </div>
      {props.showBaseReturn ? (
        <div data-hud="field" className="hud-panel hud-base-return">
          <HudButton
            icon="baseReturn"
            tip={KO.hudButtons.baseReturn.tip}
            onPress={props.onBaseReturn}
            tooltipSide="top-start"
            longPressMs={props.longPressMs}
          />
        </div>
      ) : null}
    </>
  );
}
