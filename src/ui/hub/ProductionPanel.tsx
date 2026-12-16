import { VIEW_CONFIG } from '../../data/viewConfig';
import type { SimCommand, SimConfig, WorldState } from '../../sim/world/types';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import { formatTemplate } from '../hudModel';
import { mealTargetCommands, productionTabModel } from '../researchMood';
import { StoveSection } from '../sheets/StoveSection';
import '../panels.css';

/**
 * RES-40 생산 tab. Overhaul R3 (FOOD-56): the colony-wide 4-row meal target on top (row = meal · 재고 / 목표 · 조리 중 ·
 * -/+ — existing sheet row + stepper parts, message AF decision 4), then one card per stove (power · kitchen).
 */
export function ProductionPanel(props: {
  readonly world: WorldState;
  readonly config: SimConfig;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
}): React.JSX.Element {
  const model = productionTabModel(props.world, props.config);
  return (
    <div className="production-panel" data-hub-section="production">
      <section className="sheet-section production-targets" data-meal-targets="true">
        <h2 className="sheet-section-title">{KO.productionTab.targets}</h2>
        {model.targets.map((row) => {
          const minus = mealTargetCommands(props.world, row.meal, -1, props.config, VIEW_CONFIG);
          const plus = mealTargetCommands(props.world, row.meal, 1, props.config, VIEW_CONFIG);
          return (
            <div key={row.meal} className="sheet-row meal-target-row" data-meal-target={row.meal}>
              <span className="sheet-field">
                {KO.recipes[row.meal]}
                {row.kitchenOnly ? <span className="sheet-dim"> · {KO.productionTab.kitchenOnly}</span> : null}
              </span>
              <span className="target-sheet-row-value" data-meal-stock-target="true">
                {formatTemplate(KO.productionTab.stockTarget, { stock: row.stock, target: row.target })}
                {row.cooking > 0 ? ` · ${KO.productionTab.cooking} ${row.cooking}` : ''}
              </span>
              <span className="target-stepper">
                <button
                  type="button"
                  className="sheet-button target-step"
                  data-meal-step="minus"
                  aria-label={`${KO.recipes[row.meal]} -`}
                  disabled={minus.length === 0}
                  onClick={() => props.onCommands(minus)}
                >
                  -
                </button>
                <button
                  type="button"
                  className="sheet-button target-step"
                  data-meal-step="plus"
                  aria-label={`${KO.recipes[row.meal]} +`}
                  disabled={plus.length === 0}
                  onClick={() => props.onCommands(plus)}
                >
                  +
                </button>
              </span>
            </div>
          );
        })}
        <div className="sheet-row sheet-dim">{KO.productionTab.targetsHint}</div>
      </section>
      {model.cards.map((card) => (
        <section key={card.stove.id} className="sheet-section production-card" data-production-card={card.stove.id}>
          <h2 className="sheet-section-title production-card-title">
            <Icon id={card.stove.kind} size={20} />
            {KO.buildings[card.stove.kind].label}
          </h2>
          <StoveSection model={card.stove} />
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
