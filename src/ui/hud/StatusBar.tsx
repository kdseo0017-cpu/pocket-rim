import { useState } from 'react';
import type { HostConfig } from '../../data/hostConfig';
import type { ViewConfig } from '../../data/viewConfig';
import { getGameTime } from '../../host/calendar';
import { RESOURCE_IDS } from '../../sim/map/types';
import type { ResourceId } from '../../sim/map/types';
import type { WorldState } from '../../sim/world/types';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import type { IconId, SignalLevel } from '../types';
import { clockSignal, formatClock, indoorRoomCount, resourceSignal, roomsSignal } from '../hudModel';
import { Tooltip } from './Tooltip';
import { useLongPress } from './useLongPress';

function StatusItem(props: {
  readonly icon: IconId;
  readonly value: string;
  readonly signal: SignalLevel | null;
  readonly tip: string;
  readonly longPressMs: number;
}): React.JSX.Element {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress: _consume, ...handlers } = useLongPress(
    props.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  return (
    <div className="status-item" {...handlers}>
      <Icon id={props.icon} size={16} />
      <span className="status-value">{props.value}</span>
      {props.signal !== null ? (
        <span className={`signal-dot signal-${props.signal}`} aria-hidden="true" />
      ) : null}
      {showTip ? <Tooltip text={props.tip} anchor="bottom" /> : null}
    </div>
  );
}

export function StatusBar(props: {
  readonly world: WorldState;
  readonly host: HostConfig;
  readonly view: ViewConfig;
}): React.JSX.Element {
  const time = getGameTime(props.world.tick, props.host);
  const indoor = indoorRoomCount(props.world);
  return (
    <div data-hud="field" className="status-bar">
      {RESOURCE_IDS.map((id: ResourceId) => {
        const amount = props.world.storage[id] ?? 0;
        return (
          <StatusItem
            key={id}
            icon={id}
            value={String(amount)}
            signal={resourceSignal(amount, props.view)}
            tip={KO.resources[id].tip}
            longPressMs={props.view.longPressMs}
          />
        );
      })}
      <StatusItem
        icon="day"
        value={String(time.day)}
        signal={null}
        tip={KO.status.day.tip}
        longPressMs={props.view.longPressMs}
      />
      <StatusItem
        icon="clock"
        value={formatClock(time)}
        signal={clockSignal(props.world.paused)}
        tip={KO.status.clock.tip}
        longPressMs={props.view.longPressMs}
      />
      <StatusItem
        icon="room"
        value={String(indoor)}
        signal={roomsSignal(indoor, props.view)}
        tip={KO.status.rooms.tip}
        longPressMs={props.view.longPressMs}
      />
    </div>
  );
}
