import type { SimCommand, SimConfig, WorldState } from '../../sim/world/types';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import { formatTemplate } from '../hudModel';
import { productionTabModel } from '../researchMood';
import { StoveSection } from '../sheets/StoveSection';
import '../panels.css';

export function ProductionPanel(props: {
  readonly world: WorldState;
  readonly config: SimConfig;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
}): React.JSX.Element {
  const model = productionTabModel(props.world, props.config);
  return (
    <div className="production-panel" data-hub-section="production">
      {model.cards.map((card) => (
        <section key={card.stove.id} className="sheet-section production-card" data-production-card={card.stove.id}>
          <h2 className="sheet-section-title production-card-title">
            <Icon id={card.stove.kind} size={20} />
            {KO.buildings[card.stove.kind].label}
          </h2>
          <StoveSection
            model={card.stove}
            world={props.world}
            config={props.config}
            order={card.order}
            onCommands={props.onCommands}
          />
        </section>
      ))}
      {model.emptyHint !== null ? (
        <div className="production-empty" data-production-empty="true">
          <span>{KO.productionTab.noFacility}</span>
          {model.emptyHint.needsResearch !== null ? (
            <span>
              {formatTemplate(KO.researchTab.needsResearch, {
                node: KO.researchNodes[model.emptyHint.needsResearch],
              })}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
