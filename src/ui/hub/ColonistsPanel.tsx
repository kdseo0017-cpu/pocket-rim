import { useState } from 'react';
import { SCHEDULE_PRESET_IDS } from '../../sim/ai/types';
import { BODY_PART_IDS } from '../../sim/health/types';
import type { ColonistId, SimCommand, SimConfig, WorkTypeId, WorldState } from '../../sim/world/types';
import { colonistActivity } from '../../render/look';
import { colonistProfileModel, defaultHubColonist, scheduleModel, workGridModel, workPriorityTapCommands } from '../colonyHub';
import { formatTemplate } from '../hudModel';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import type { ColonistsPageId } from '../types';
import type { GridWorkTypeId } from '../i18n/types';
import type { ScheduleSlot } from '../../sim/ai/types';
import '../panels.css';
import { MoodBlock } from '../sheets/MoodBlock';
import { NeedsBlock } from '../sheets/NeedsBlock';

function colonistName(world: WorldState, id: ColonistId): string {
  const index = world.colonistIds.indexOf(id);
  return formatTemplate(KO.templates.colonistName, { n: index + 1 });
}

function livingColonists(world: WorldState): readonly ColonistId[] {
  return world.colonistIds.filter((id) => world.lifeById[id] !== 'dead');
}

const TALENT_GLYPHS = { none: '', passion: '★', genius: '✨' } as const;

function PersonalTab(props: {
  readonly world: WorldState;
  readonly config: SimConfig;
  readonly selectedColonist: ColonistId | null;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
}): React.JSX.Element | null {
  const living = livingColonists(props.world);
  const [chosen, setChosen] = useState<ColonistId | null>(() => defaultHubColonist(props.world, props.selectedColonist));
  const shown = chosen !== null && living.includes(chosen) ? chosen : (living[0] ?? null);
  if (shown === null) return null;
  const profile = colonistProfileModel(props.world, shown, props.config);
  const occupation = profile?.occupationKey !== null && profile?.occupationKey !== undefined ? KO.occupations[profile.occupationKey] : KO.colonyHub.unknown;
  const age = profile?.age !== null && profile?.age !== undefined ? String(profile.age) : KO.colonyHub.unknown;
  const stateText = `${KO.lifeStates[props.world.lifeById[shown] ?? 'active']} · ${KO.activities[colonistActivity(props.world.jobById[shown] ?? null)]}`;
  const health = props.world.healthById[shown];
  return (
    <div className="sheet-section" data-hub-section="personal">
      <div className="sheet-chips" role="group" aria-label={KO.hub.colonistsPages.personal.label}>
        {living.map((id) => (
          <button
            key={id}
            type="button"
            className={id === shown ? 'sheet-chip sheet-chip-selected' : 'sheet-chip'}
            aria-pressed={id === shown}
            onClick={() => setChosen(id)}
          >
            {colonistName(props.world, id)}
          </button>
        ))}
      </div>
      <div className="target-sheet-row">
        <span className="target-sheet-row-label">{colonistName(props.world, shown)}</span>
        <span className="target-sheet-state">{stateText}</span>
        <span className="target-sheet-row-value">
          {KO.colonyHub.occupation} {occupation} · {KO.colonyHub.age} {age}
        </span>
      </div>
      {profile?.hasFlaw === true ? (
        <span className="target-sheet-tag" title={KO.colonyHub.flawTip}>
          {KO.colonyHub.flawPending}
        </span>
      ) : null}
      <MoodBlock world={props.world} colonistId={shown} config={props.config} />
      {health !== undefined ? (
        <>
          <h2 className="sheet-section-title">{KO.colonistSheet.health}</h2>
          {BODY_PART_IDS.map((part) => (
            <div key={part} className="target-sheet-row">
              <span className="target-sheet-row-label">{KO.bodyParts[part]}</span>
              <span className="target-sheet-row-value">{`${Math.ceil(health.partHp[part])}/${props.config.health.parts[part].maxHp}`}</span>
            </div>
          ))}
        </>
      ) : null}
      <NeedsBlock world={props.world} colonistId={shown} config={props.config} onCommands={props.onCommands} />
      <h2 className="sheet-section-title">{KO.colonyHub.skills}</h2>
      {profile?.skills.map((row) => (
        <div key={row.skill} className="target-sheet-row">
          <span className="target-sheet-row-label">
            {KO.skills[row.skill]}
            {TALENT_GLYPHS[row.talent] !== '' ? (
              <span title={KO.talents[row.talent]}> {TALENT_GLYPHS[row.talent]}</span>
            ) : null}
          </span>
          <span className="sheet-gauge" role="img" aria-label={`${KO.skills[row.skill]} ${row.level}`}>
            <span className="sheet-gauge-track">
              <span className="sheet-gauge-fill" style={{ width: `${row.progress * 100}%` }} />
            </span>
            <span className="target-sheet-row-value">{row.atCap ? KO.colonyHub.max : row.level}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function WorkTab(props: {
  readonly world: WorldState;
  readonly config: SimConfig;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
}): React.JSX.Element {
  const grid = workGridModel(props.world, props.config);
  const labelOf = (workType: WorkTypeId): string => KO.workTypes[workType as GridWorkTypeId].label;
  const tipOf = (workType: WorkTypeId): string => KO.workTypes[workType as GridWorkTypeId].tip;
  return (
    <div className="sheet-section" data-hub-section="work">
      <div className="hub-scroll-x">
        <table className="hub-grid">
          <thead>
            <tr>
              <th scope="col" className="hub-grid-corner" />
              {grid.columns.map((col) => (
                <th
                  key={col.workType}
                  scope="col"
                  className={col.active ? 'hub-grid-head' : 'hub-grid-head hub-grid-locked'}
                  title={col.active ? tipOf(col.workType) : KO.colonyHub.locked}
                >
                  {labelOf(col.workType)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.rows.map((row) => (
              <tr key={row.colonistId}>
                <th scope="row" className="hub-grid-name">
                  {colonistName(props.world, row.colonistId)}
                </th>
                {grid.columns.map((col, index) => {
                  const workType: WorkTypeId = col.workType;
                  const priority = row.priorities[index] ?? 0;
                  if (!col.active) {
                    return (
                      <td key={workType} className="hub-grid-cell hub-grid-locked">
                        <button
                          type="button"
                          className="hub-grid-btn"
                          aria-disabled="true"
                          aria-label={labelOf(workType)}
                          title={KO.colonyHub.locked}
                          tabIndex={-1}
                        >
                          <Icon id="lock" size={16} />
                        </button>
                      </td>
                    );
                  }
                  return (
                    <td key={workType} className="hub-grid-cell">
                      <button
                        type="button"
                        className="hub-grid-btn"
                        aria-label={`${colonistName(props.world, row.colonistId)} ${labelOf(workType)}`}
                        title={tipOf(workType)}
                        onClick={() => props.onCommands(workPriorityTapCommands(props.world, row.colonistId, workType, props.config))}
                      >
                        {priority === 0 ? KO.colonyHub.priorityOff : priority}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const SLOT_CLASS: Readonly<Record<ScheduleSlot, string>> = {
  sleep: 'hub-sched-sleep',
  anything: 'hub-sched-anything',
  work: 'hub-sched-work',
  recreation: 'hub-sched-recreation',
};

function ScheduleTab(props: {
  readonly world: WorldState;
  readonly config: SimConfig;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
}): React.JSX.Element {
  const model = scheduleModel(props.world, props.config);
  return (
    <div className="sheet-section" data-hub-section="schedule">
      {model.rows.map((row) => (
        <div key={row.colonistId} className="hub-sched-row">
          <div className="target-sheet-row">
            <span className="target-sheet-row-label">{colonistName(props.world, row.colonistId)}</span>
          </div>
          <div className="sheet-chips" role="group" aria-label={colonistName(props.world, row.colonistId)}>
            {SCHEDULE_PRESET_IDS.map((p) => (
              <button
                key={p}
                type="button"
                className={row.preset === p ? 'sheet-chip sheet-chip-selected' : 'sheet-chip'}
                aria-pressed={row.preset === p}
                title={KO.schedulePresets[p].tip}
                onClick={() => props.onCommands([{ type: 'setSchedulePreset', colonistId: row.colonistId, preset: p }])}
              >
                {KO.schedulePresets[p].label}
              </button>
            ))}
          </div>
          <div className="hub-scroll-x">
            <div className="hub-timeline" role="img" aria-label={colonistName(props.world, row.colonistId)}>
              {row.slots.map((slot, hour) => (
                <span
                  key={hour}
                  title={hour === model.currentHour ? `${KO.scheduleSlots[slot]} · ${KO.colonyHub.now}` : KO.scheduleSlots[slot]}
                  className={`hub-timeline-cell ${SLOT_CLASS[slot]}${hour === model.currentHour ? ' hub-timeline-now' : ''}`}
                />
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function ColonistsPanel(props: {
  readonly page: ColonistsPageId;
  readonly world: WorldState;
  readonly config: SimConfig;
  readonly selectedColonist: ColonistId | null;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
}): React.JSX.Element {
  if (props.page === 'work') {
    return <WorkTab world={props.world} config={props.config} onCommands={props.onCommands} />;
  }
  if (props.page === 'schedule') {
    return <ScheduleTab world={props.world} config={props.config} onCommands={props.onCommands} />;
  }
  return (
    <PersonalTab
      world={props.world}
      config={props.config}
      selectedColonist={props.selectedColonist}
      onCommands={props.onCommands}
    />
  );
}
