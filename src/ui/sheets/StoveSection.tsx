/**
 * W2-2 electric stove section (P1a-04): power / hygiene + bill list + [+지시].
 * Display only (ARCH-01): every state change is a SimCommand via onCommands.
 * Bill target numbers come from VIEW_CONFIG / config.food.cooking (ARCH-03).
 */

import { useState } from 'react';
import { VIEW_CONFIG } from '../../data/viewConfig';
import { BILL_MODES } from '../../sim/food/types';
import type { BillMode, RecipeId } from '../../sim/food/types';
import type { SimCommand, SimConfig } from '../../sim/world/types';
import { KO } from '../i18n/ko';
import type { StoveSheetModel } from '../types';
import '../panels.css';

function clampTarget(value: number, config: SimConfig): number {
  const max = config.food.cooking.maxTarget;
  if (value < 1) return 1;
  if (value > max) return max;
  return value;
}

/** P1a-04 stove sheet section, rendered inside the building sheet. */
export function StoveSection(props: {
  readonly model: StoveSheetModel;
  readonly config: SimConfig;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
}): React.JSX.Element {
  const model = props.model;
  const [recipe, setRecipe] = useState<RecipeId>(model.recipes[0] ?? 'simpleMeal');
  const [mode, setMode] = useState<BillMode>('doX');
  const step = VIEW_CONFIG.stoveBills.step;

  const powerWord = model.powered ? KO.buildingSheet.powered : KO.buildingSheet.unpowered;
  const hygieneWord = KO.stoveHygiene[model.hygiene];

  const handleAdd = (): void => {
    if (!model.canAddBill) return;
    const target = mode === 'forever' ? 0 : VIEW_CONFIG.stoveBills.defaultTarget;
    props.onCommands([{ type: 'addBill', buildingId: model.id, recipe, mode, target }]);
  };

  return (
    <div className="sheet-section" data-sheet-section="stove">
      <h2 className="sheet-section-title">{KO.needsFoodSheet.bills}</h2>
      <div className="target-sheet-row">
        <span className="target-sheet-row-label">{KO.buildingSheet.power}</span>
        <span className="target-sheet-row-value">{powerWord}</span>
      </div>
      <div className="target-sheet-row">
        <span className="target-sheet-row-label">{KO.needsFoodSheet.hygiene}</span>
        <span className={`target-sheet-row-value${model.hygiene === 'dirty' ? ' sheet-warn' : ''}`}>
          {hygieneWord}
        </span>
      </div>
      {model.bills.map((bill) => {
        const progress =
          bill.mode === 'doX'
            ? `${KO.needsFoodSheet.done} ${bill.done} / ${bill.target}`
            : bill.mode === 'doUntilX'
              ? `${KO.needsFoodSheet.stock} ${bill.stock} / ${bill.target}`
              : KO.billModes[bill.mode];
        return (
          <div key={bill.id} className={`sheet-row${bill.active ? '' : ' sheet-dim'}`}>
            <span className="sheet-field">
              {KO.recipes[bill.recipe]} · {KO.billModes[bill.mode]}
            </span>
            <span className="target-sheet-row-value">{progress}</span>
            {bill.mode === 'doX' || bill.mode === 'doUntilX' ? (
              <span className="target-stepper">
                <button
                  type="button"
                  className="sheet-button target-step"
                  aria-label={`${KO.needsFoodSheet.billTarget} -`}
                  onClick={() =>
                    props.onCommands([
                      {
                        type: 'setBillTarget',
                        buildingId: model.id,
                        billId: bill.id,
                        target: clampTarget(bill.target - step, props.config),
                      },
                    ])
                  }
                >
                  -
                </button>
                <button
                  type="button"
                  className="sheet-button target-step"
                  aria-label={`${KO.needsFoodSheet.billTarget} +`}
                  onClick={() =>
                    props.onCommands([
                      {
                        type: 'setBillTarget',
                        buildingId: model.id,
                        billId: bill.id,
                        target: clampTarget(bill.target + step, props.config),
                      },
                    ])
                  }
                >
                  +
                </button>
              </span>
            ) : null}
            <button
              type="button"
              data-sheet-verb="removeBill"
              className="sheet-button"
              onClick={() => props.onCommands([{ type: 'removeBill', buildingId: model.id, billId: bill.id }])}
            >
              {KO.needsFoodSheet.removeBill}
            </button>
          </div>
        );
      })}
      <div className="sheet-row" role="group" aria-label={KO.needsFoodSheet.addBill}>
        {model.recipes.map((id) => (
          <button
            key={id}
            type="button"
            className="sheet-chip"
            aria-pressed={recipe === id}
            onClick={() => setRecipe(id)}
          >
            {KO.recipes[id]}
          </button>
        ))}
      </div>
      <div className="sheet-row" role="group" aria-label={KO.billModes.doX}>
        {BILL_MODES.map((id) => (
          <button
            key={id}
            type="button"
            className="sheet-chip"
            aria-pressed={mode === id}
            onClick={() => setMode(id)}
          >
            {KO.billModes[id]}
          </button>
        ))}
      </div>
      <div className="target-sheet-verbs">
        <button
          type="button"
          data-sheet-verb="addBill"
          className="sheet-button"
          disabled={!model.canAddBill}
          onClick={handleAdd}
        >
          {KO.needsFoodSheet.addBill}
        </button>
      </div>
    </div>
  );
}
