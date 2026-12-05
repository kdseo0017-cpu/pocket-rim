import type { ViewConfig } from '../../data/viewConfig';
import type { SimConfig, WorldState } from '../../sim/world/types';
import { inventoryModel } from '../colonyHub';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import '../panels.css';

export function InventoryPanel(props: {
  readonly world: WorldState;
  readonly config: SimConfig;
  readonly view: ViewConfig;
}): React.JSX.Element {
  const model = inventoryModel(props.world, props.config, props.view);
  return (
    <div className="sheet-section" data-hub-section="inventory">
      <div className="target-sheet-row">
        <span className="target-sheet-row-label">
          <span className="hub-food-header">
            <Icon id="food" size={14} />
            <span className={`status-value level-${model.food.level}`}>{model.food.days ?? '—'}{KO.debug.dayUnit}</span>
          </span>
        </span>
      </div>
      {model.categories.map((category) => (
        <section key={category.category} className="sheet-section">
          <h2 className="sheet-section-title">{KO.itemCategories[category.category]}</h2>
          {category.rows.map((row) => (
            <div key={row.itemKind} className="target-sheet-row">
              <span className="target-sheet-row-label">{KO.items[row.itemKind]}</span>
              <span className="target-sheet-row-value">
                {KO.colonyHub.total} {row.total} · {KO.colonyHub.storage} {row.storage} / {KO.colonyHub.ground}{' '}
                {row.ground}
                {row.freshnessPct !== null ? ` · ${KO.colonyHub.freshness} ${row.freshnessPct}%` : null}
              </span>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
