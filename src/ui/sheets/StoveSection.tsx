/**
 * W2-2 electric stove section (P1a-04). Overhaul R3: bills / hygiene / [+지시] are deleted (FOOD-56 — what to cook is
 * the colony-wide 4-row target in ≡ › 생산); the section shows power and the dedicated-kitchen state (FOOD-55).
 * Display only (ARCH-01).
 */

import { KO } from '../i18n/ko';
import type { StoveSheetModel } from '../types';
import '../panels.css';

/** P1a-04 stove sheet section, rendered inside the building sheet and on the 생산 tab cards. */
export function StoveSection(props: { readonly model: StoveSheetModel }): React.JSX.Element {
  const model = props.model;
  const powerWord = model.powered ? KO.buildingSheet.powered : KO.buildingSheet.unpowered;
  return (
    <div className="sheet-section" data-sheet-section="stove">
      <div className="target-sheet-row">
        <span className="target-sheet-row-label">{KO.buildingSheet.power}</span>
        <span className="target-sheet-row-value">{powerWord}</span>
      </div>
      <div className="target-sheet-row" data-stove-kitchen={model.kitchen ? 'true' : 'false'}>
        <span className="target-sheet-row-label">{KO.needsFoodSheet.kitchen}</span>
        <span className="target-sheet-row-value">
          {model.kitchen ? KO.needsFoodSheet.kitchenOn : KO.needsFoodSheet.kitchenOff}
        </span>
      </div>
      <div className="target-sheet-row sheet-dim">{KO.needsFoodSheet.targetsHint}</div>
    </div>
  );
}
