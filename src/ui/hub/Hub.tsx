import type { ReactNode } from 'react';
import type { ViewConfig } from '../../data/viewConfig';
import type { ColonistId, SimCommand, SimConfig, WorldState } from '../../sim/world/types';
import { currentHubPage } from '../colonyHub';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import type { HubNav, HubPageId, HubTabId, IconId, SystemPageId } from '../types';
import { HUB_PAGES_BY_TAB, HUB_TAB_IDS } from '../types';
import '../panels.css';
import { ColonistsPanel } from './ColonistsPanel';
import { InventoryPanel } from './InventoryPanel';
import { ProductionPanel } from './ProductionPanel';
import { ResearchPanel } from './ResearchPanel';

const TAB_ICONS: Readonly<Record<HubTabId, IconId>> = {
  colonists: 'colonist',
  research: 'researchBench',
  production: 'electricStove',
  stock: 'stockpile',
  system: 'system',
};

const SYSTEM_PAGE_ICONS: Readonly<Record<SystemPageId, IconId>> = { save: 'save', settings: 'settings', developer: 'debug' };

function pageLabel(tab: HubTabId, page: HubPageId): string {
  if (tab === 'colonists') return KO.hub.colonistsPages[page as keyof typeof KO.hub.colonistsPages].label;
  if (tab === 'research') return KO.hub.researchPages[page as keyof typeof KO.hub.researchPages].label;
  if (tab === 'production') return KO.hub.productionPages[page as keyof typeof KO.hub.productionPages].label;
  if (tab === 'stock') return KO.hub.stockPages[page as keyof typeof KO.hub.stockPages].label;
  return KO.hub.systemPages[page as keyof typeof KO.hub.systemPages].label;
}

function pageTip(tab: HubTabId, page: HubPageId): string {
  if (tab === 'colonists') return KO.hub.colonistsPages[page as keyof typeof KO.hub.colonistsPages].tip;
  if (tab === 'research') return KO.hub.researchPages[page as keyof typeof KO.hub.researchPages].tip;
  if (tab === 'production') return KO.hub.productionPages[page as keyof typeof KO.hub.productionPages].tip;
  if (tab === 'stock') return KO.hub.stockPages[page as keyof typeof KO.hub.stockPages].tip;
  return KO.hub.systemPages[page as keyof typeof KO.hub.systemPages].tip;
}

export function Hub(props: {
  readonly nav: HubNav;
  readonly onTab: (tab: HubTabId) => void;
  readonly onPage: (page: HubPageId) => void;
  readonly onClose: () => void;
  readonly devTools: boolean;
  readonly world: WorldState;
  readonly config: SimConfig;
  readonly view: ViewConfig;
  readonly selectedColonist: ColonistId | null;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
  readonly savePanel: ReactNode;
  /** PR-W3-3B 시스템 › 설정. */
  readonly settingsPanel: ReactNode;
  readonly developerPanel: ReactNode;
}): React.JSX.Element {
  const allPages = HUB_PAGES_BY_TAB[props.nav.tab];
  const pages = allPages.filter((p) => p !== 'developer' || props.devTools);
  const open = currentHubPage(props.nav);
  const effectivePage: HubPageId = open === 'developer' && !props.devTools ? 'save' : open;
  const content =
    effectivePage === 'personal' || effectivePage === 'work' || effectivePage === 'schedule' ? (
      <ColonistsPanel
        page={effectivePage}
        world={props.world}
        config={props.config}
        selectedColonist={props.selectedColonist}
        onCommands={props.onCommands}
      />
    ) : effectivePage === 'inventory' ? (
      <InventoryPanel world={props.world} config={props.config} view={props.view} />
    ) : effectivePage === 'researchTree' ? (
      <ResearchPanel
        world={props.world}
        config={props.config}
        longPressMs={props.view.longPressMs}
        onCommands={props.onCommands}
      />
    ) : effectivePage === 'productionBills' ? (
      <ProductionPanel world={props.world} config={props.config} onCommands={props.onCommands} />
    ) : effectivePage === 'developer' ? (
      props.developerPanel
    ) : effectivePage === 'settings' ? (
      props.settingsPanel
    ) : (
      props.savePanel
    );
  const singlePageTab = props.nav.tab === 'research' || props.nav.tab === 'production';
  return (
    <div data-sheet="hub" className="hub">
      <div className="hub-tabs">
        {HUB_TAB_IDS.map((id) => (
          <button
            key={id}
            type="button"
            data-hub-tab={id}
            aria-pressed={props.nav.tab === id}
            title={KO.hub.tabs[id].tip}
            className={props.nav.tab === id ? 'hub-tab active' : 'hub-tab'}
            onClick={() => props.onTab(id)}
          >
            <Icon id={TAB_ICONS[id]} size={28} />
            <span className="hub-tab-label">{KO.hub.tabs[id].label}</span>
          </button>
        ))}
      </div>
      <div className="hub-main">
        <div className="hub-pages">
          {singlePageTab
            ? null
            : pages.map((p) => (
                <button
                  key={p}
                  type="button"
                  data-hub-page={p}
                  aria-pressed={p === effectivePage}
                  title={pageTip(props.nav.tab, p)}
                  className={p === effectivePage ? 'hub-page active' : 'hub-page'}
                  onClick={() => props.onPage(p)}
                >
                  {props.nav.tab === 'system' ? (
                    <Icon id={SYSTEM_PAGE_ICONS[p as SystemPageId]} size={20} />
                  ) : null}
                  <span className="hub-page-label">{pageLabel(props.nav.tab, p)}</span>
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
