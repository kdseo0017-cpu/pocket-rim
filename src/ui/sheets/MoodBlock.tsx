/**
 * W2-4 colonist mood block (MOOD-41): mood value, target, trend and factor chips.
 * Display only (ARCH-01): no SimCommands; a tap only toggles a chip tooltip.
 * View model: `colonistMoodModel` in ../researchMood.
 */

import { useState } from 'react';
import { VIEW_CONFIG } from '../../data/viewConfig';
import type { MoodFactorId } from '../../sim/mood/types';
import type { ColonistId, SimConfig, WorldState } from '../../sim/world/types';
import { formatTemplate } from '../hudModel';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import { Tooltip } from '../hud/Tooltip';
import { useLongPress } from '../hud/useLongPress';
import { colonistMoodModel } from '../researchMood';
import '../panels.css';

function MoodChip(props: {
  readonly id: MoodFactorId;
  readonly value: number;
  readonly hoursLeft: number | null;
}): React.JSX.Element {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress, ...pressHandlers } = useLongPress(
    VIEW_CONFIG.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  const tip =
    props.hoursLeft === null
      ? KO.moodFactors[props.id].tip
      : `${KO.moodFactors[props.id].tip} · ${formatTemplate(KO.moodBlock.hoursLeft, { h: props.hoursLeft })}`;
  const sign = props.value > 0 ? '+' : '−';
  return (
    <button
      type="button"
      className={`sheet-chip mood-chip ${props.value > 0 ? 'mood-chip-pos' : 'mood-chip-neg'}`}
      data-mood-factor={props.id}
      aria-label={tip}
      onClick={() => {
        if (consumeLongPress()) return;
        setShowTip((visible) => !visible);
      }}
      {...pressHandlers}
    >
      {KO.moodFactors[props.id].label} {sign}
      {Math.abs(props.value)}
      {showTip ? <Tooltip text={tip} anchor="top" /> : null}
    </button>
  );
}

/** MOOD-41 mood block; compact = one line only (half detent). Null for an unknown or dead colonist. */
export function MoodBlock(props: {
  readonly world: WorldState;
  readonly colonistId: ColonistId;
  readonly config: SimConfig;
  readonly compact?: boolean;
}): React.JSX.Element | null {
  const model = colonistMoodModel(props.world, props.colonistId, props.config);
  if (model === null) return null;
  const trendIcon =
    model.trend === 'up' ? 'trendRising' : model.trend === 'down' ? 'trendFalling' : 'trendSteady';
  return (
    <div className="sheet-section mood-block" data-mood-block="true">
      <div className="target-sheet-row mood-line">
        <span className="target-sheet-row-label">{KO.moodBlock.mood}</span>
        <span className={`mood-value mood-${model.band}`} title={KO.moodBands[model.band]}>
          {model.mood}
        </span>
        <span className="target-sheet-row-value">
          → {KO.moodBlock.target} {model.target}
        </span>
        <span
          className="mood-trend"
          data-mood-trend={model.trend}
          role="img"
          aria-label={`${KO.moodBlock.target} ${model.target}`}
        >
          <Icon id={trendIcon} size={16} />
        </span>
        {model.critical ? (
          <span className="target-sheet-tag sheet-warn" data-mood-critical="true">
            {KO.moodBlock.critical}
          </span>
        ) : null}
      </div>
      {props.compact === true ? null : (
        <div className="sheet-chips mood-chips">
          {model.factors.length === 0 ? (
            <span className="mood-empty">{KO.moodBlock.nothingSpecial}</span>
          ) : (
            model.factors.map((factor) => (
              <MoodChip key={factor.id} id={factor.id} value={factor.value} hoursLeft={factor.hoursLeft} />
            ))
          )}
        </div>
      )}
    </div>
  );
}
