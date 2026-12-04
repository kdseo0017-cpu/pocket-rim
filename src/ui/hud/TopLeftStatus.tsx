import { useState } from 'react';
import type { HostConfig } from '../../data/hostConfig';
import type { LensId, ViewConfig } from '../../data/viewConfig';
import { getGameTime } from '../../host/calendar';
import type { TemperatureTrend, WeatherKind } from '../../sim/temp/types';
import type { SimConfig, WorldState } from '../../sim/world/types';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import { formatClock, formatTemplate } from '../hudModel';
import { foodIndicator } from '../needsFood';
import { powerIndicator, tempIndicator } from '../powerTemp';
import type { IconId } from '../types';
import { Tooltip } from './Tooltip';
import { useLongPress } from './useLongPress';

const TREND_ICONS: Readonly<Record<TemperatureTrend, IconId>> = {
  rising: 'trendRising',
  steady: 'trendSteady',
  falling: 'trendFalling',
};

const WEATHER_ICONS: Readonly<Partial<Record<WeatherKind, IconId>>> = {
  rain: 'weatherRain',
  heatwave: 'weatherHeatwave',
  coldSnap: 'weatherColdSnap',
};

export function TopLeftStatus(props: {
  readonly world: WorldState;
  readonly host: HostConfig;
  readonly view: ViewConfig;
  readonly config: SimConfig;
  readonly onTempToggle: () => void;
  readonly onPowerToggle: () => void;
  readonly onFoodToggle: () => void;
  readonly onPreview: (lens: LensId | null) => void;
}): React.JSX.Element {
  const time = getGameTime(props.world.tick, props.host);
  const temp = tempIndicator(props.world, props.config);
  const power = powerIndicator(props.world, props.config);
  const food = foodIndicator(props.world, props.config, props.view);
  const weatherIcon = WEATHER_ICONS[temp.weather] ?? null;
  const bandClass = temp.band === 'cold' ? ' temp-cold' : temp.band === 'hot' ? ' temp-hot' : '';

  const [showDayTip, setShowDayTip] = useState(false);
  const { consumeLongPress: _consumeDay, ...dayHandlers } = useLongPress(
    props.view.longPressMs,
    () => setShowDayTip(true),
    () => setShowDayTip(false),
  );

  const [showTempTip, setShowTempTip] = useState(false);
  const { consumeLongPress: consumeTempLongPress, ...tempPress } = useLongPress(
    props.view.longPressMs,
    () => {
      setShowTempTip(true);
      props.onPreview('temp');
    },
    () => {
      setShowTempTip(false);
      props.onPreview(null);
    },
  );

  const [showPowerTip, setShowPowerTip] = useState(false);
  const { consumeLongPress: consumePowerLongPress, ...powerPress } = useLongPress(
    props.view.longPressMs,
    () => {
      setShowPowerTip(true);
      props.onPreview('power');
    },
    () => {
      setShowPowerTip(false);
      props.onPreview(null);
    },
  );

  const [showFoodTip, setShowFoodTip] = useState(false);
  const { consumeLongPress: consumeFoodLongPress, ...foodPress } = useLongPress(
    props.view.longPressMs,
    () => {
      setShowFoodTip(true);
      props.onPreview('zone');
    },
    () => {
      setShowFoodTip(false);
      props.onPreview(null);
    },
  );

  return (
    <>
      <div data-hud="field" data-hud-band="top" className="hud-panel hud-top-left">
        <div className="status-item" {...dayHandlers}>
          <Icon id="day" size={16} />
          <span className="status-value">{time.day}</span>
          <span className="status-sep" aria-hidden="true" />
          <span className="status-value">{formatClock(time)}</span>
          {showDayTip ? <Tooltip text={KO.status.dayTime.tip} anchor="bottom-start" /> : null}
        </div>
        <div className="status-temp" {...tempPress}>
          <Icon id="thermometer" size={14} />
          <span className={`status-value${bandClass}`}>{temp.outdoorC}</span>
          <Icon id={TREND_ICONS[temp.trend]} size={14} />
          {weatherIcon !== null ? <Icon id={weatherIcon} size={14} /> : null}
          {temp.indoorLevel !== null ? (
            <>
              <span className={`signal-dot signal-${temp.indoorLevel}`} aria-hidden="true" />
              <span className="status-value">{temp.indoorCount}</span>
            </>
          ) : null}
          <button
            type="button"
            data-hud-button="true"
            aria-label={KO.hudButtons.statusTemp.tip}
            onClick={() => {
              if (consumeTempLongPress()) return;
              props.onTempToggle();
            }}
            className="status-hit"
          />
          {showTempTip ? (
            <Tooltip
              text={formatTemplate(KO.templates.tempTip, { outdoor: temp.outdoorC, count: temp.indoorCount })}
              anchor="bottom-start"
            />
          ) : null}
        </div>
      </div>
      <div data-hud="field" className="hud-panel hud-top-left-row2">
        <div className="status-temp" {...powerPress}>
          <Icon id="bolt" size={14} />
          <span className={`status-value level-${power.level}`}>
            {power.used}/{power.total}
          </span>
          <button
            type="button"
            data-hud-button="true"
            aria-label={KO.hudButtons.statusPower.tip}
            onClick={() => {
              if (consumePowerLongPress()) return;
              props.onPowerToggle();
            }}
            className="status-hit"
          />
          {showPowerTip ? (
            <Tooltip
              text={formatTemplate(KO.templates.powerTip, {
                used: power.used,
                total: power.total,
                stored: power.stored,
                capacity: power.capacity,
                hours: Math.max(0, Math.floor(power.shelterHoursLeft)),
              })}
              anchor="bottom-start"
            />
          ) : null}
        </div>
        <span className="status-sep" aria-hidden="true" />
        <div className="status-temp" {...foodPress}>
          <Icon id="food" size={14} />
          <span className={`status-value level-${food.level}`}>{food.days ?? '—'}</span>
          <button
            type="button"
            data-hud-button="true"
            aria-label={KO.hudButtons.statusFood.tip}
            onClick={() => {
              if (consumeFoodLongPress()) return;
              props.onFoodToggle();
            }}
            className="status-hit"
          />
          {showFoodTip ? <Tooltip text={KO.hudButtons.statusFood.tip} anchor="bottom-start" /> : null}
        </div>
      </div>
    </>
  );
}
