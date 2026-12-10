import { Icon } from '../Icon';
import { KO } from '../i18n/ko';

/** PR-W3-3B ≡ › 시스템 › 설정: device settings (first: the sound toggle — AudioPort mute, remembered on this device). */
export function SettingsPanel(props: { readonly muted: boolean; readonly onToggleMuted: () => void }): React.JSX.Element {
  return (
    <>
      <button
        type="button"
        className="sheet-button settings-toggle"
        data-setting="sound"
        aria-pressed={!props.muted}
        onClick={props.onToggleMuted}
      >
        <Icon id={props.muted ? 'soundOff' : 'soundOn'} size={20} />
        <span>{KO.settings.sound}</span>
        <span className="settings-state">{props.muted ? KO.settings.soundOff : KO.settings.soundOn}</span>
      </button>
      <p className="panel-hint">{KO.settings.soundHint}</p>
    </>
  );
}
