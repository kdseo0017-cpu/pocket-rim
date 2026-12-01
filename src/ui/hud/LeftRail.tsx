import { KO } from '../i18n/ko';
import type { ModeId, SheetId } from '../types';
import { HudButton } from './HudButton';

export function LeftRail(props: {
  readonly mode: ModeId;
  readonly onMode: (m: ModeId) => void;
  readonly onOpenSheet: (s: SheetId) => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  return (
    <div data-hud="field" className="left-rail">
      <HudButton
        icon="modeSelect"
        tip={KO.hudButtons.modeSelect.tip}
        onPress={() => props.onMode('select')}
        active={props.mode === 'select'}
        tooltipSide="right"
        longPressMs={props.longPressMs}
      />
      <HudButton
        icon="modeBuild"
        tip={KO.hudButtons.modeBuild.tip}
        onPress={() => props.onMode('build')}
        active={props.mode === 'build'}
        tooltipSide="right"
        longPressMs={props.longPressMs}
      />
      <HudButton
        icon="modeDesignate"
        tip={KO.hudButtons.modeDesignate.tip}
        onPress={() => props.onMode('designate')}
        active={props.mode === 'designate'}
        tooltipSide="right"
        longPressMs={props.longPressMs}
      />
      <HudButton
        icon="debug"
        tip={KO.hudButtons.debug.tip}
        onPress={() => props.onOpenSheet('debug')}
        tooltipSide="right"
        longPressMs={props.longPressMs}
      />
      <HudButton
        icon="save"
        tip={KO.hudButtons.save.tip}
        onPress={() => props.onOpenSheet('save')}
        tooltipSide="right"
        longPressMs={props.longPressMs}
      />
    </div>
  );
}
