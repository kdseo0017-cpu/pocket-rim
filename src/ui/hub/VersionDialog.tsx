import { KO } from '../i18n/ko';

/**
 * PR-S S2 WLD-98 "새 버전 — 새 게임" dialog: a load (slot / import text / file) failed with saveVersionMismatch — old
 * saves are not converted (director 2026-12-14). [새 게임 시작] takes the save panel's [새 게임] path (a new random
 * map, the start screen); [취소] keeps the current game (interpretation — no game is lost by a mistaken tap).
 */
export function VersionDialog(props: {
  readonly open: boolean;
  readonly onNewGame: () => void;
  readonly onCancel: () => void;
}): React.JSX.Element | null {
  if (!props.open) return null;
  const texts = KO.save;
  return (
    <div className="version-dialog-scrim">
      <div className="version-dialog" role="alertdialog" aria-label={texts.versionDialogTitle} data-version-dialog="true">
        <strong className="version-dialog-title">{texts.versionDialogTitle}</strong>
        <p className="version-dialog-body">{texts.versionDialogBody}</p>
        <div className="version-dialog-actions">
          <button type="button" className="sheet-button" data-version-action="cancel" onClick={props.onCancel}>
            {texts.versionDialogCancel}
          </button>
          <button type="button" className="sheet-button version-dialog-new" data-version-action="newGame" onClick={props.onNewGame}>
            {texts.versionDialogNewGame}
          </button>
        </div>
      </div>
    </div>
  );
}
