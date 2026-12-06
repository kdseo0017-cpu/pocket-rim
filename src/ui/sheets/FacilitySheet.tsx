import { useState } from 'react';
import { FACILITY_CATEGORY_IDS } from '../../data/viewConfig';
import type { FacilityCategoryId, ViewConfig } from '../../data/viewConfig';
import type { BuildingKindId } from '../../sim/map/types';
import type { ResearchNodeId } from '../../sim/research/types';
import type { SimConfig, WorldState } from '../../sim/world/types';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import { Tooltip } from '../hud/Tooltip';
import { useLongPress } from '../hud/useLongPress';
import { formatTemplate } from '../hudModel';
import { facilityCatalogEntries } from '../researchMood';
import '../panels.css';

function FacilityTile(props: {
  readonly kind: BuildingKindId;
  readonly locked: boolean;
  readonly requiredNode: ResearchNodeId | null;
  readonly onPick: (kind: BuildingKindId) => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress, ...pressHandlers } = useLongPress(
    props.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  const needsText =
    props.requiredNode !== null
      ? formatTemplate(KO.researchTab.needsResearch, { node: KO.researchNodes[props.requiredNode] })
      : '';
  const tipText = props.locked ? `${KO.buildings[props.kind].label} · ${needsText}` : KO.buildings[props.kind].tip;
  if (props.locked) {
    return (
      <button
        type="button"
        className="facility-tile locked"
        data-building={props.kind}
        data-locked="true"
        aria-disabled="true"
        aria-label={`${KO.buildings[props.kind].label} · ${needsText}`}
        onClick={() => {
          if (consumeLongPress()) return;
          setShowTip((prev) => !prev);
        }}
        {...pressHandlers}
      >
        <Icon id={props.kind} size={26} />
        <span className="facility-lock" aria-hidden="true">
          <Icon id="lock" size={14} />
        </span>
        {showTip ? <Tooltip text={tipText} anchor="top" /> : null}
      </button>
    );
  }
  return (
    <button
      type="button"
      className="facility-tile"
      data-building={props.kind}
      aria-label={KO.buildings[props.kind].label}
      onClick={() => {
        if (consumeLongPress()) return;
        props.onPick(props.kind);
      }}
      {...pressHandlers}
    >
      <Icon id={props.kind} size={26} />
      {showTip ? <Tooltip text={tipText} anchor="top" /> : null}
    </button>
  );
}

/** UX-07 facility catalog half-sheet (build mode [설비]): one section per catalog category. */
export function FacilitySheet(props: {
  readonly view: ViewConfig;
  readonly world: WorldState;
  readonly config: SimConfig;
  readonly onPick: (kind: BuildingKindId) => void;
  readonly onClose: () => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  return (
    <div data-sheet="facility" className="facility-sheet" role="dialog" aria-label={KO.hudButtons.facility.tip}>
      <div className="facility-sheet-header">
        <span className="facility-sheet-title">{KO.hudButtons.facility.label}</span>
        <button type="button" className="facility-sheet-close" aria-label={KO.app.close} onClick={props.onClose}>
          <Icon id="close" size={24} />
        </button>
      </div>
      <div className="facility-sheet-body">
        {FACILITY_CATEGORY_IDS.map((category: FacilityCategoryId) => (
          <section key={category} className="facility-section">
            <h2 className="facility-section-title">{KO.facilityCategories[category].label}</h2>
            <div className="facility-tiles">
              {facilityCatalogEntries(props.world, category, props.config, props.view).map((entry) => (
                <FacilityTile
                  key={entry.kind}
                  kind={entry.kind}
                  locked={entry.locked}
                  requiredNode={entry.requiredNode}
                  onPick={props.onPick}
                  longPressMs={props.longPressMs}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
