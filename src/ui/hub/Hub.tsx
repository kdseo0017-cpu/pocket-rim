import type { ReactNode } from 'react';
import { HUB_TAB_IDS, SYSTEM_PAGE_IDS } from '../types';
import type { SystemPageId } from '../types';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import '../panels.css';

export function Hub(props: {
  readonly page: SystemPageId;
  readonly onPage: (p: SystemPageId) => void;
  readonly onClose: () => void;
  readonly devTools: boolean;
  readonly savePanel: ReactNode;
  readonly developerPanel: ReactNode;
}): React.JSX.Element {
  const pages = SYSTEM_PAGE_IDS.filter((p) => props.devTools || p !== 'developer');
  const effectivePage: SystemPageId = props.page === 'developer' && !props.devTools ? 'save' : props.page;
  const content = effectivePage === 'save' ? props.savePanel : props.developerPanel;
  return (
    <div data-sheet="hub" className="hub">
      <div className="hub-tabs">
        {HUB_TAB_IDS.map((id) => (
          <button key={id} type="button" className="hub-tab active">
            <Icon id="system" size={28} />
            <span className="hub-tab-label">{KO.hub.tabs[id].label}</span>
          </button>
        ))}
      </div>
      <div className="hub-main">
        <div className="hub-pages">
          {pages.map((p) => (
            <button
              key={p}
              type="button"
              data-hub-page={p}
              aria-pressed={p === effectivePage}
              className={p === effectivePage ? 'hub-page active' : 'hub-page'}
              onClick={() => props.onPage(p)}
            >
              <Icon id={p === 'save' ? 'save' : 'debug'} size={20} />
              <span className="hub-page-label">{KO.hub.systemPages[p].label}</span>
            </button>
          ))}
          <button
            type="button"
            className="hub-close"
            data-hub-close="true"
            aria-label={KO.app.close}
            onClick={props.onClose}
          >
            <Icon id="close" size={24} />
          </button>
        </div>
        <div className="hub-content">{content}</div>
      </div>
    </div>
  );
}
