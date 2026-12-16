import { KO } from '../i18n/ko';
import type { DefeatBannerModel } from '../types/alerts';

/**
 * 개편 R1 WLD-176 (UX-05 / UX-06): "전원 행동불능 — 패배" modal. A full-screen scrim blocks every field input; there is
 * no close button — the only ways out are [새 게임] and [불러오기].
 */
export function DefeatBanner(props: {
  readonly model: DefeatBannerModel | null;
  readonly onNewGame: () => void;
  readonly onLoad: () => void;
}): React.JSX.Element | null {
  if (props.model === null) return null;
  const buttons = KO.alerts.bannerButtons;
  return (
    <div className="defeat-scrim" data-defeat-banner="true">
      <div role="alertdialog" aria-modal="true" aria-labelledby="defeat-title" className="defeat-banner" data-hud="alert">
        <span id="defeat-title" data-defeat-title>
          {props.model.title}
        </span>
        <div className="defeat-actions">
          <button type="button" data-defeat-action="newGame" title={buttons.newGame.tip} onClick={props.onNewGame}>
            {buttons.newGame.label}
          </button>
          <button type="button" data-defeat-action="load" title={buttons.load.tip} onClick={props.onLoad}>
            {buttons.load.label}
          </button>
        </div>
      </div>
    </div>
  );
}
