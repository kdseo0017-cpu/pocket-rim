/**
 * W2-2 colonist needs block (P1a-04): hunger / rest / recreation gauges,
 * malnutrition / exhaustion / well-fed summary + 1-tap meal policy chips.
 * Display only (ARCH-01): the policy change is a SimCommand via onCommands.
 */

import { FOOD_POLICIES } from '../../sim/needs/types';
import type { ColonistId, SimCommand, SimConfig, WorldState } from '../../sim/world/types';
import { KO } from '../i18n/ko';
import { colonistNeedsModel } from '../needsFood';
import '../panels.css';

function Gauge(props: { readonly label: string; readonly value: number }): React.JSX.Element {
  const clamped = Math.min(100, Math.max(0, props.value));
  return (
    <div className="target-sheet-row">
      <span className="target-sheet-row-label">{props.label}</span>
      <span className="sheet-gauge" role="img" aria-label={`${props.label} ${clamped}`}>
        <span className="sheet-gauge-track">
          <span className="sheet-gauge-fill" style={{ width: `${clamped}%` }} />
        </span>
        <span className="target-sheet-row-value">{clamped}</span>
      </span>
    </div>
  );
}

/** P1a-04 colonist sheet needs block. Compact = policy chips only (half detent, one screen). */
export function NeedsBlock(props: {
  readonly world: WorldState;
  readonly colonistId: ColonistId;
  readonly config: SimConfig;
  readonly compact?: boolean;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
}): React.JSX.Element | null {
  const model = colonistNeedsModel(props.world, props.colonistId, props.config);
  if (model === null) return null;

  const chips = (
    <div className="sheet-chips" role="group" aria-label={KO.needsFoodSheet.foodPolicy}>
      {FOOD_POLICIES.map((policy) => (
        <button
          key={policy}
          type="button"
          className={`sheet-chip${model.overridden && model.effectivePolicy === policy ? ' sheet-chip-effective' : ''}`}
          aria-pressed={model.policy === policy}
          data-effective={model.effectivePolicy === policy}
          onClick={() => props.onCommands([{ type: 'setFoodPolicy', colonistId: props.colonistId, policy }])}
        >
          {KO.foodPolicies[policy].label}
        </button>
      ))}
    </div>
  );
  if (props.compact === true) {
    return (
      <div className="sheet-section" data-sheet-section="needs">
        {chips}
        {model.overridden ? <span className="target-sheet-tag">{KO.needsFoodSheet.overridden}</span> : null}
      </div>
    );
  }

  return (
    <div className="sheet-section" data-sheet-section="needs">
      <h2 className="sheet-section-title">{KO.needsFoodSheet.needs}</h2>
      <Gauge label={KO.needsFoodSheet.hunger} value={model.hunger} />
      <Gauge label={KO.needsFoodSheet.rest} value={model.rest} />
      <Gauge label={KO.needsFoodSheet.recreation} value={model.recreation} />
      {model.malnutritionStage === 'none' ? null : (
        <div className="target-sheet-row">
          <span className="target-sheet-row-label">{KO.needsFoodSheet.malnutrition}</span>
          <span className="target-sheet-row-value sheet-warn">
            {model.malnutritionPct}% · {KO.malnutritionStages[model.malnutritionStage]}
          </span>
        </div>
      )}
      {model.exhaustionPct > 0 ? (
        <div className="target-sheet-row">
          <span className="target-sheet-row-label">{KO.needsFoodSheet.exhaustion}</span>
          <span className="target-sheet-row-value">{model.exhaustionPct}%</span>
        </div>
      ) : null}
      {model.wellFed ? (
        <div className="target-sheet-row">
          <span className="target-sheet-row-label">{KO.needsFoodSheet.wellFed}</span>
          <span className="target-sheet-row-value">
            {model.wellFedHoursLeft}h · {KO.needsFoodSheet.hoursLeft}
          </span>
        </div>
      ) : null}
      {chips}
      {model.overridden ? <span className="target-sheet-tag">{KO.needsFoodSheet.overridden}</span> : null}
    </div>
  );
}
