import { useMemo, useRef, useState } from 'react';
import type { ViewConfig } from '../../data/viewConfig';
import { colonistAppearances } from '../../render/look';
import type { SimConfig, WorldState } from '../../sim/world/types';
import type { ColonistId } from '../../sim/world/types';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import { formatTemplate } from '../hudModel';
import { rosterBadge } from '../needsFood';
import { rosterMoodBand } from '../researchMood';
import type { MoodBand } from '../../sim/mood/types';
import type { RosterBadge } from '../types';
import { Tooltip } from './Tooltip';
import { useLongPress } from './useLongPress';

function RosterPortrait(props: {
  readonly id: ColonistId;
  readonly index: number;
  readonly colour: string | undefined;
  readonly selected: boolean;
  readonly following: boolean;
  readonly life: string;
  readonly badge: RosterBadge;
  readonly moodBand: MoodBand | null;
  readonly view: ViewConfig;
  readonly onTap: (id: ColonistId) => void;
  readonly onDoubleTap: (id: ColonistId) => void;
  readonly lastClick: React.RefObject<{ readonly id: ColonistId; readonly time: number } | null>;
}): React.JSX.Element {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress, ...handlers } = useLongPress(
    props.view.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  const label = `${formatTemplate(KO.templates.colonistName, { n: props.index + 1 })} · ${KO.roster.tip}`;
  const badgeText =
    props.badge === null
      ? null
      : props.badge.kind === 'temp'
        ? KO.illnesses[props.badge.illness]
        : KO.rosterBadges[props.badge.kind];
  const tipText =
    badgeText === null ? label : `${label} · ${badgeText}`;
  const moodText = props.moodBand === null ? null : `${KO.moodBlock.mood} ${KO.moodBands[props.moodBand]}`;
  const fullTipText = moodText === null ? tipText : `${tipText} · ${moodText}`;
  const badgeIcon = props.badge === null ? null : props.badge.kind === 'temp' ? props.badge.illness : props.badge.kind;
  const badgeClass = props.badge === null ? '' : props.badge.kind === 'temp' ? props.badge.illness : props.badge.kind;
  const lifeClass = props.life === 'dead' ? ' life-dead' : props.life === 'incapacitated' ? ' life-incapacitated' : '';
  return (
    <button
      type="button"
      data-hud-button="true"
      aria-label={label}
      onClick={(event) => {
        if (consumeLongPress()) return;
        const prev = props.lastClick.current;
        if (prev !== null && prev.id === props.id && event.timeStamp - prev.time <= props.view.doubleTapMs) {
          props.lastClick.current = null;
          props.onDoubleTap(props.id);
        } else {
          props.lastClick.current = { id: props.id, time: event.timeStamp };
          props.onTap(props.id);
        }
      }}
      className={`roster-portrait${props.selected ? ' active' : ''}${props.following ? ' following' : ''}${lifeClass}`}
      style={{ color: props.colour }}
      {...handlers}
    >
      {props.moodBand !== null ? (
        <span className={`roster-mood-ring mood-${props.moodBand}`} data-mood-band={props.moodBand} aria-hidden="true" />
      ) : null}
      <Icon id="colonist" size={28} />
      {badgeIcon !== null ? (
        <span className={`roster-badge ${badgeClass}`} aria-hidden="true">
          <Icon id={badgeIcon} size={12} />
        </span>
      ) : null}
      {showTip ? <Tooltip text={fullTipText} anchor="bottom" /> : null}
    </button>
  );
}

export function Roster(props: {
  readonly world: WorldState;
  readonly config: SimConfig;
  readonly selectedId: ColonistId | null;
  readonly followId: ColonistId | null;
  readonly onTap: (id: ColonistId) => void;
  readonly onDoubleTap: (id: ColonistId) => void;
  readonly view: ViewConfig;
}): React.JSX.Element {
  const lastClick = useRef<{ readonly id: ColonistId; readonly time: number } | null>(null);
  const appearances = useMemo(
    () => colonistAppearances(props.world),
    [props.world.seed, props.world.colonistIds, props.world.profileById],
  );
  return (
    <div data-hud="field" data-hud-band="top" className="hud-panel hud-roster">
      {props.world.colonistIds.map((id, index) => (
        <RosterPortrait
          key={id}
          id={id}
          index={index}
          colour={appearances[id]?.shirtColour}
          selected={props.selectedId === id}
          following={props.followId === id}
          life={props.world.lifeById[id] ?? 'active'}
          badge={rosterBadge(props.world, id, props.config, props.view)}
          moodBand={rosterMoodBand(props.world, id, props.config)}
          view={props.view}
          onTap={props.onTap}
          onDoubleTap={props.onDoubleTap}
          lastClick={lastClick}
        />
      ))}
    </div>
  );
}
