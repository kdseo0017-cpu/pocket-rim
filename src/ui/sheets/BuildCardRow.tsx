import { useState } from 'react';
import { FACILITY_CATEGORY_IDS } from '../../data/viewConfig';
import type { FacilityCategoryId, FoodStructureToolId, ViewConfig } from '../../data/viewConfig';
import { RESOURCE_IDS } from '../../sim/map/types';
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

/** Card image per kind (data URL); a missing kind shows its icon. */
export type CardArt = Readonly<Partial<Record<BuildingKindId, string>>>;

function BuildCard(props: {
  readonly kind: BuildingKindId;
  readonly locked: boolean;
  readonly requiredNode: ResearchNodeId | null;
  readonly active: boolean;
  readonly art: string | undefined;
  readonly world: WorldState;
  readonly config: SimConfig;
  readonly onPick: (kind: BuildingKindId) => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress, ...pressHandlers } = useLongPress(
    props.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  const label = KO.buildings[props.kind].label;
  const needsText =
    props.requiredNode !== null
      ? formatTemplate(KO.researchTab.needsResearch, { node: KO.researchNodes[props.requiredNode] })
      : '';
  const tipText = props.locked ? `${label} · ${needsText}` : `${label} · ${KO.buildings[props.kind].tip}`;
  const cost = props.config.build.buildings[props.kind].cost;
  const costs = RESOURCE_IDS.filter((id) => (cost[id] ?? 0) > 0);
  const className = `facility-tile build-card${props.locked ? ' locked' : ''}${props.active ? ' active' : ''}${costs.length >= 3 ? ' build-card-wide' : ''}`;
  return (
    <button
      type="button"
      className={className}
      data-building={props.kind}
      data-locked={props.locked ? 'true' : undefined}
      aria-disabled={props.locked ? 'true' : undefined}
      aria-pressed={props.locked ? undefined : props.active}
      aria-label={props.locked ? `${label} · ${needsText}` : label}
      onClick={() => {
        if (consumeLongPress()) return;
        if (props.locked) setShowTip((prev) => !prev);
        else props.onPick(props.kind);
      }}
      {...pressHandlers}
    >
      <span className="build-card-art" aria-hidden="true">
        {props.art !== undefined ? (
          <img src={props.art} alt="" draggable={false} />
        ) : (
          <Icon id={props.kind} size={30} />
        )}
      </span>
      <span className="build-card-cost" aria-hidden="true">
        {costs.map((id) => (
          <span
            key={id}
            className={`build-card-cost-item${(props.world.storage[id] ?? 0) < (cost[id] ?? 0) ? ' short' : ''}`}
          >
            <Icon id={id} size={11} />
            {cost[id]}
          </span>
        ))}
      </span>
      {props.locked ? (
        <span className="facility-lock" aria-hidden="true">
          <Icon id="lock" size={16} />
        </span>
      ) : null}
      {showTip ? <Tooltip text={tipText} anchor="top" /> : null}
    </button>
  );
}

/**
 * Overhaul R3 (MAP-110) 1×1 field / rack card: icon + cost (fields cost nothing), tap = pick the drag tool (the row
 * closes; drag on the map, then [확정]). No new art (message AF decision 4).
 */
function StructureCard(props: {
  readonly tool: FoodStructureToolId;
  readonly world: WorldState;
  readonly config: SimConfig;
  readonly onPick: (tool: FoodStructureToolId) => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress, ...pressHandlers } = useLongPress(
    props.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  const text = KO.tools[props.tool];
  const cost = props.config.build.structures[props.tool].cost;
  const costs = RESOURCE_IDS.filter((id) => (cost[id] ?? 0) > 0);
  return (
    <button
      type="button"
      className={`facility-tile build-card${costs.length >= 3 ? ' build-card-wide' : ''}`}
      data-structure-card={props.tool}
      aria-label={text.label}
      onClick={() => {
        if (consumeLongPress()) return;
        props.onPick(props.tool);
      }}
      {...pressHandlers}
    >
      <span className="build-card-art" aria-hidden="true">
        <Icon id={props.tool} size={30} />
      </span>
      <span className="build-card-cost" aria-hidden="true">
        {costs.length === 0 ? <span className="build-card-cost-item">{text.label}</span> : null}
        {costs.map((id) => (
          <span
            key={id}
            className={`build-card-cost-item${(props.world.storage[id] ?? 0) < (cost[id] ?? 0) ? ' short' : ''}`}
          >
            <Icon id={id} size={11} />
            {cost[id]}
          </span>
        ))}
      </span>
      {showTip ? <Tooltip text={`${text.label} · ${text.tip}`} anchor="top" /> : null}
    </button>
  );
}

/**
 * UX-07 (director 2026-12-13, CoC build UI): the facility catalog as a bottom card row — category tabs (전력 · 생활/온도
 * · 생산/저장 · 방어 · 특수; a tab with no kinds is hidden) above a horizontal-scroll row of cards (building image +
 * cost; research-locked = grey + lock, a tap shows what it needs). A card starts the placement (the ghost appears at
 * the map centre); the row stays open so another card switches the building.
 */
export function BuildCardRow(props: {
  readonly view: ViewConfig;
  readonly world: WorldState;
  readonly config: SimConfig;
  readonly art: CardArt;
  readonly activeKind: BuildingKindId | null;
  readonly onPick: (kind: BuildingKindId) => void;
  /** Overhaul R3: a field / rack card picks its drag tool. */
  readonly onPickTool: (tool: FoodStructureToolId) => void;
  readonly onClose: () => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  const tabs = FACILITY_CATEGORY_IDS.filter(
    (id) => props.view.facilityCatalog[id].kinds.length > 0 || props.view.facilityCatalog[id].structureTools.length > 0,
  );
  const owning = props.activeKind === null ? null : tabs.find((id) => props.view.facilityCatalog[id].kinds.includes(props.activeKind as BuildingKindId));
  const [picked, setPicked] = useState<FacilityCategoryId | null>(null);
  const category: FacilityCategoryId | undefined = picked ?? owning ?? tabs[0];
  return (
    <div data-sheet="facility" className="build-cards" role="dialog" aria-label={KO.hudButtons.facility.tip}>
      <div className="build-cards-tabs" role="tablist">
        {tabs.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            className={`build-cards-tab${id === category ? ' active' : ''}`}
            data-category={id}
            aria-selected={id === category}
            onClick={() => setPicked(id)}
          >
            {KO.facilityCategories[id].label}
          </button>
        ))}
        <button type="button" className="build-cards-close" aria-label={KO.app.close} onClick={props.onClose}>
          <Icon id="close" size={20} />
        </button>
      </div>
      <div className="build-cards-row" data-category={category}>
        {category === undefined
          ? null
          : facilityCatalogEntries(props.world, category, props.config, props.view).map((entry) => (
              <BuildCard
                key={entry.kind}
                kind={entry.kind}
                locked={entry.locked}
                requiredNode={entry.requiredNode}
                active={entry.kind === props.activeKind}
                art={props.art[entry.kind]}
                world={props.world}
                config={props.config}
                onPick={props.onPick}
                longPressMs={props.longPressMs}
              />
            ))}
        {category === undefined
          ? null
          : props.view.facilityCatalog[category].structureTools.map((tool) => (
              <StructureCard
                key={tool}
                tool={tool}
                world={props.world}
                config={props.config}
                onPick={props.onPickTool}
                longPressMs={props.longPressMs}
              />
            ))}
      </div>
    </div>
  );
}
