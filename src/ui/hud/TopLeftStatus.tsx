import { useState } from 'react';
import type { HostConfig } from '../../data/hostConfig';
import type { ViewConfig } from '../../data/viewConfig';
import { getGameTime } from '../../host/calendar';
import type { WorldState } from '../../sim/world/types';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import { formatClock } from '../hudModel';
import { Tooltip } from './Tooltip';
import { useLongPress } from './useLongPress';

export function TopLeftStatus(props: {
  readonly world: WorldState;
  readonly host: HostConfig;
  readonly view: ViewConfig;
}): React.JSX.Element {
  const time = getGameTime(props.world.tick, props.host);
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress: _consume, ...handlers } = useLongPress(
    props.view.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  return (
    <div data-hud="field" data-hud-band="top" className="hud-panel hud-top-left">
      <div className="status-item" {...handlers}>
        <Icon id="day" size={16} />
        <span className="status-value">{time.day}</span>
        <span className="status-sep" aria-hidden="true" />
        <span className="status-value">{formatClock(time)}</span>
        {showTip ? <Tooltip text={KO.status.dayTime.tip} anchor="bottom-start" /> : null}
      </div>
    </div>
  );
}
