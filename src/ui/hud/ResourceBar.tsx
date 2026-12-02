import { useState } from 'react';
import type { ViewConfig } from '../../data/viewConfig';
import { RESOURCE_IDS } from '../../sim/map/types';
import type { ResourceAmounts, ResourceId } from '../../sim/map/types';
import type { WorldState } from '../../sim/world/types';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import { resourceSignal } from '../hudModel';
import { Tooltip } from './Tooltip';
import { useLongPress } from './useLongPress';

function ResourceItem(props: {
  readonly id: ResourceId;
  readonly amount: number;
  readonly cost: number;
  readonly view: ViewConfig;
}): React.JSX.Element {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress: _consume, ...handlers } = useLongPress(
    props.view.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  return (
    <div className="status-item" {...handlers}>
      <Icon id={props.id} size={16} />
      <span className="status-value">{props.amount}</span>
      {props.cost > 0 ? (
        <span className={props.amount < props.cost ? 'cost-delta cost-short' : 'cost-delta cost-ok'}>
          -{props.cost}
        </span>
      ) : null}
      <span className={`signal-dot signal-${resourceSignal(props.amount - props.cost, props.view)}`} aria-hidden="true" />
      {showTip ? <Tooltip text={KO.resources[props.id].tip} anchor="bottom" /> : null}
    </div>
  );
}

export function ResourceBar(props: {
  readonly world: WorldState;
  readonly cost: ResourceAmounts;
  readonly view: ViewConfig;
}): React.JSX.Element {
  return (
    <div data-hud="field" data-hud-band="top" className="hud-panel hud-resource-bar">
      {RESOURCE_IDS.map((id) => (
        <ResourceItem
          key={id}
          id={id}
          amount={props.world.storage[id] ?? 0}
          cost={props.cost[id] ?? 0}
          view={props.view}
        />
      ))}
    </div>
  );
}
