import { useState } from 'react';
import type { SimCommand, SimConfig, WorldState } from '../../sim/world/types';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import { Tooltip } from '../hud/Tooltip';
import { useLongPress } from '../hud/useLongPress';
import { formatTemplate } from '../hudModel';
import { researchNodeTapCommands, researchStopCommands, researchTabModel } from '../researchMood';
import type { ResearchNodeRowModel } from '../types';
import '../panels.css';

function ResearchRow(props: {
  readonly row: ResearchNodeRowModel;
  readonly activeId: ResearchNodeRowModel['nodeId'] | null;
  readonly world: WorldState;
  readonly config: SimConfig;
  readonly longPressMs: number;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
}): React.JSX.Element {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress, ...pressHandlers } = useLongPress(
    props.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  const status = KO.researchStatuses[props.row.status];
  const tipText =
    props.row.status === 'available' && props.activeId !== null
      ? `${status.tip} · ${KO.researchTab.switchKeepsProgress}`
      : status.tip;
  const showLock = props.row.status === 'prerequisitesMissing' || props.row.status === 'lockedByMilestone';
  const upcomingNames = props.row.upcomingUnlockKeys.map((key) => KO.researchUnlocks[key]).join(', ');
  const weekText =
    props.row.upcomingUnlockWeek !== null
      ? formatTemplate(KO.researchTab.weekPlanned, { week: props.row.upcomingUnlockWeek })
      : null;
  const showUnlocks = props.row.unlocks.length > 0 || upcomingNames !== '' || weekText !== null;
  return (
    <button
      type="button"
      className={`research-row status-${props.row.status}`}
      data-research-node={props.row.nodeId}
      data-status={props.row.status}
      aria-disabled={!props.row.selectable}
      onClick={() => {
        if (consumeLongPress()) return;
        const cmds = researchNodeTapCommands(props.world, props.row.nodeId, props.config);
        if (cmds.length > 0) {
          props.onCommands(cmds);
        } else {
          setShowTip((prev) => !prev);
        }
      }}
      {...pressHandlers}
    >
      <span className="research-name">{KO.researchNodes[props.row.nodeId]}</span>
      <span className="research-status">
        {showLock ? <Icon id="lock" size={14} /> : null}
        {status.label}
      </span>
      <span className="research-rp">
        {props.row.progress} / {props.row.cost}
      </span>
      {showUnlocks ? (
        <span className="research-unlocks">
          <span>{KO.researchTab.unlocks}</span>
          {props.row.unlocks.map((kind) => (
            <Icon key={kind} id={kind} size={14} />
          ))}
          {upcomingNames !== '' ? <span className="research-upcoming">{upcomingNames}</span> : null}
          {weekText !== null ? <span className="research-week">{weekText}</span> : null}
        </span>
      ) : null}
      {props.row.missingPrerequisites.length > 0 ? (
        <span className="research-prereq">
          <span>{KO.researchTab.prerequisites}</span>
          <span>{props.row.missingPrerequisites.map((id) => KO.researchNodes[id]).join(', ')}</span>
        </span>
      ) : null}
      {showTip ? <Tooltip text={tipText} anchor="top" /> : null}
    </button>
  );
}

export function ResearchPanel(props: {
  readonly world: WorldState;
  readonly config: SimConfig;
  readonly longPressMs: number;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
}): React.JSX.Element {
  const model = researchTabModel(props.world, props.config);
  const header = model.header;
  const activeName =
    header.activeId !== null ? KO.researchNodes[header.activeId] : KO.researchTab.chooseResearch;
  const stopCommands = researchStopCommands(props.world);
  return (
    <div className="research-panel" data-hub-section="research">
      <div className="sheet-section research-header" data-research-header="true">
        <div className="target-sheet-row">
          {header.activeId === null ? (
            <span className="target-sheet-row-label">{KO.researchTab.chooseResearch}</span>
          ) : (
            <>
              <span className="target-sheet-row-label">{activeName}</span>
              <span className="sheet-gauge" role="img" aria-label={`${activeName} ${header.progress} / ${header.cost}`}>
                <span className="sheet-gauge-track">
                  <span className="sheet-gauge-fill" style={{ width: `${header.ratio * 100}%` }} />
                </span>
              </span>
              <span className="target-sheet-row-value">
                {header.progress} / {header.cost}
              </span>
              <button
                type="button"
                className="sheet-button"
                data-research-stop="true"
                onClick={() => {
                  if (stopCommands.length > 0) props.onCommands(stopCommands);
                }}
              >
                {KO.researchTab.stop}
              </button>
            </>
          )}
        </div>
        {header.noBench || header.noResearcher ? (
          <div className="sheet-row">
            {header.noBench ? (
              <span className="target-sheet-tag sheet-warn" data-research-warn="noBench">
                {KO.researchTab.noBench}
              </span>
            ) : null}
            {header.noResearcher ? (
              <span className="target-sheet-tag sheet-warn" data-research-warn="noResearcher">
                {KO.researchTab.noResearcher}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      {model.groups.map((group) => (
        <section key={group.group} className="sheet-section">
          <h2 className="sheet-section-title">{KO.researchGroups[group.group]}</h2>
          <div className="research-rows">
            {group.nodes.map((row) => (
              <ResearchRow
                key={row.nodeId}
                row={row}
                activeId={header.activeId}
                world={props.world}
                config={props.config}
                longPressMs={props.longPressMs}
                onCommands={props.onCommands}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
