import { BODY_PART_IDS } from '../../sim/health/types';
import { RESOURCE_IDS } from '../../sim/map/types';
import { VIEW_CONFIG } from '../../data/viewConfig';
import type { ColonistId, SimCommand, SimConfig, WorldState } from '../../sim/world/types';
import { colonistActivity, colonistAppearances } from '../../render/look';
import { formatTemplate } from '../hudModel';
import { KO } from '../i18n/ko';
import {
  buildingHeaderStatus,
  growingSheetModel,
  stockpileSheetModel,
  stoveSheetModel,
} from '../needsFood';
import { buildingSheetModel, roomSheetModel } from '../powerTemp';
import { objectSheetModel } from '../targets';
import { combatControlsModel, draftCommand, draftToggleModel } from '../combatHud';
import type {
  BuildingHeaderStatus,
  BuildingSheetAction,
  BuildingSheetModel,
  ObjectSheetAction,
  ObjectSheetModel,
  RoomSheetModel,
  SheetDetent,
  StoveSheetModel,
  TargetRef,
} from '../types';
import { Icon } from '../Icon';
import { GrowingSheet, StockpileSheet } from './ZoneSheets';
import { MoodBlock } from './MoodBlock';
import { StoveSection } from './StoveSection';
import { NeedsBlock } from './NeedsBlock';
import '../panels.css';

function BuildingSheet(props: {
  readonly model: BuildingSheetModel;
  readonly detent: SheetDetent;
  readonly headerStatus: BuildingHeaderStatus;
  readonly stove: StoveSheetModel | null;
  readonly config: SimConfig;
  readonly world: WorldState;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
  readonly onDetent: (d: SheetDetent) => void;
  readonly onAction: (model: BuildingSheetModel, action: BuildingSheetAction) => void;
  readonly onClose: () => void;
}): React.JSX.Element {
  const model = props.model;
  const powerWord = model.broken
    ? KO.buildingSheet.broken
    : model.shed
      ? KO.buildingSheet.shed
      : model.powered
        ? KO.buildingSheet.powered
        : KO.buildingSheet.unpowered;
  const toggleWord = model.isVent
    ? model.enabled
      ? KO.buildingSheet.open
      : KO.buildingSheet.closed
    : model.enabled
      ? KO.buildingSheet.on
      : KO.buildingSheet.off;
  const toggle =
    props.detent === 'half' ? (
      <button
        type="button"
        className="target-sheet-toggle"
        aria-label={KO.objectSheet.expand}
        onClick={() => props.onDetent('full')}
      >
        <Icon id="expand" size={24} />
      </button>
    ) : (
      <button
        type="button"
        className="target-sheet-toggle"
        aria-label={KO.objectSheet.collapse}
        onClick={() => props.onDetent('half')}
      >
        <Icon id="collapse" size={24} />
      </button>
    );
  const close = (
    <button type="button" className="target-sheet-close" aria-label={KO.app.close} onClick={props.onClose}>
      <Icon id="close" size={24} />
    </button>
  );
  return (
    <div data-sheet="target" data-target-kind="building" className={`target-sheet detent-${props.detent}`}>
      <div className="target-sheet-header">
        <span className="target-sheet-icon">
          <Icon id={model.kind} size={24} />
        </span>
        <span className="target-sheet-title">{KO.buildings[model.kind].label}</span>
        <span className="target-sheet-state">
          {powerWord}
          {props.headerStatus !== null ? (
            <span className="target-sheet-header-status">
              <span className="sheet-status-dot" data-status={props.headerStatus} />
              <span>{KO.buildingHeaderStatus[props.headerStatus]}</span>
            </span>
          ) : null}
          {model.repairRequested ? ` · ${KO.buildingSheet.repairRequested}` : null}
        </span>
        {toggle}
        {close}
      </div>
      <div className="target-sheet-values">
        {model.role === 'fuelGenerator' || model.role === 'solar' ? (
          <div className="target-sheet-row">
            <span className="target-sheet-row-label">{KO.buildingSheet.output}</span>
            <span className="target-sheet-row-value">
              <Icon id="bolt" size={16} />
              <span>{Math.round(model.output)}</span>
            </span>
          </div>
        ) : null}
        {model.role === 'consumer' ? (
          <div className="target-sheet-row">
            <span className="target-sheet-row-label">{KO.buildingSheet.consumption}</span>
            <span className="target-sheet-row-value">
              <Icon id="bolt" size={16} />
              <span>{Math.round(model.consumption)}</span>
            </span>
          </div>
        ) : null}
        {model.generator !== null ? (
          <div className="target-sheet-row">
            <span className="target-sheet-row-label">{KO.buildingSheet.fuel}</span>
            <span className="target-sheet-row-value">
              {Math.round(model.generator.fuel)}/{model.generator.fuelCapacity}
            </span>
          </div>
        ) : null}
        {model.generator !== null ? (
          <div className="target-sheet-row">
            <span className="target-sheet-row-label">{KO.buildingSheet.heat}</span>
            <span className={`target-sheet-row-value${model.generator.heatWarn ? ' heat-warn' : ''}`}>
              {Math.round(model.generator.heat * 100)}%
            </span>
          </div>
        ) : null}
        {model.battery !== null ? (
          <div className="target-sheet-row">
            <span className="target-sheet-row-label">{KO.buildingSheet.stored}</span>
            <span className="target-sheet-row-value">
              {Math.round(model.battery.stored)}/{model.battery.capacity}
            </span>
          </div>
        ) : null}
      </div>
      <div className="target-sheet-verbs">
        {model.canToggle ? (
          <button
            type="button"
            data-sheet-verb="toggleEnabled"
            className="sheet-button"
            onClick={() => props.onAction(model, 'toggleEnabled')}
          >
            <Icon id="powerToggle" size={16} />
            <span>
              {KO.buildingSheet.power} {toggleWord}
            </span>
          </button>
        ) : null}
        {model.generator !== null ? (
          <button
            type="button"
            data-sheet-verb="toggleOverdrive"
            className="sheet-button"
            aria-pressed={model.generator.overdrive}
            onClick={() => props.onAction(model, 'toggleOverdrive')}
          >
            <Icon id="overdrive" size={16} />
            <span>{KO.buildingSheet.overdrive}</span>
          </button>
        ) : null}
        {model.generator !== null ? (
          <button
            type="button"
            data-sheet-verb="toggleAutoRefuel"
            className="sheet-button"
            aria-pressed={model.generator.autoRefuel}
            onClick={() => props.onAction(model, 'toggleAutoRefuel')}
          >
            <Icon id="autoRefuel" size={16} />
            <span>{KO.buildingSheet.autoRefuel}</span>
          </button>
        ) : null}
        {model.broken && !model.repairRequested ? (
          <button
            type="button"
            data-sheet-verb="repair"
            className="sheet-button"
            onClick={() => props.onAction(model, 'repair')}
          >
            <Icon id="repair" size={16} />
            <span>{KO.buildingSheet.repair}</span>
          </button>
        ) : null}
        {model.target !== null ? (
          <div className="target-stepper">
            <button
              type="button"
              data-sheet-verb="targetDown"
              className="sheet-button target-step"
              aria-label={`${KO.buildingSheet.target} -`}
              disabled={!model.canTargetDown}
              onClick={() => props.onAction(model, 'targetDown')}
            >
              <Icon id="targetDown" size={16} />
            </button>
            <span className="target-sheet-row-value">
              {KO.buildingSheet.target} {formatTemplate(KO.templates.celsius, { t: model.target })}
            </span>
            <button
              type="button"
              data-sheet-verb="targetUp"
              className="sheet-button target-step"
              aria-label={`${KO.buildingSheet.target} +`}
              disabled={!model.canTargetUp}
              onClick={() => props.onAction(model, 'targetUp')}
            >
              <Icon id="targetUp" size={16} />
            </button>
          </div>
        ) : null}
      </div>
      {props.stove !== null ? (
        <div className="target-sheet-body">
          <StoveSection model={props.stove} config={props.config} world={props.world} onCommands={props.onCommands} />
        </div>
      ) : null}
    </div>
  );
}

function RoomSheet(props: {
  readonly model: RoomSheetModel;
  readonly detent: SheetDetent;
  readonly onDetent: (d: SheetDetent) => void;
  readonly onClose: () => void;
}): React.JSX.Element {
  const model = props.model;
  const bandClass = model.band === 'cold' ? ' temp-cold' : model.band === 'hot' ? ' temp-hot' : '';
  const toggle =
    props.detent === 'half' ? (
      <button
        type="button"
        className="target-sheet-toggle"
        aria-label={KO.objectSheet.expand}
        onClick={() => props.onDetent('full')}
      >
        <Icon id="expand" size={24} />
      </button>
    ) : (
      <button
        type="button"
        className="target-sheet-toggle"
        aria-label={KO.objectSheet.collapse}
        onClick={() => props.onDetent('half')}
      >
        <Icon id="collapse" size={24} />
      </button>
    );
  const close = (
    <button type="button" className="target-sheet-close" aria-label={KO.app.close} onClick={props.onClose}>
      <Icon id="close" size={24} />
    </button>
  );
  return (
    <div data-sheet="target" data-target-kind="room" className={`target-sheet detent-${props.detent}`}>
      <div className="target-sheet-header">
        <span className="target-sheet-icon">
          <Icon id="room" size={24} />
        </span>
        <span className="target-sheet-title">{KO.roomSheet.title}</span>
        <span className="target-sheet-state">{KO.roomStatus[model.status]}</span>
        {toggle}
        {close}
      </div>
      <div className="target-sheet-values">
        <div className="target-sheet-row">
          <span className="target-sheet-row-label">{KO.roomSheet.temperature}</span>
          <span className={`target-sheet-row-value${bandClass}`}>
            {formatTemplate(KO.templates.celsius, { t: Math.round(model.tempC) })}
          </span>
        </div>
        <div className="target-sheet-row">
          <span className="target-sheet-row-label">{KO.roomSheet.size}</span>
          <span className="target-sheet-row-value">{formatTemplate(KO.templates.tileCount, { n: model.tileCount })}</span>
        </div>
        <div className="target-sheet-row">
          <span className="target-sheet-row-label">{KO.roomSheet.insulation}</span>
          <span className="target-sheet-row-value">
            {KO.roomSheet.exposed} {model.exposedEdges} · {KO.roomSheet.insulated} {model.insulatedEdges} ·{' '}
            {KO.roomSheet.doors} {model.doorEdges}
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * PR-W3-3A ORD-38 individual draft toggle in the colonist sheet header. Shown with the combat hero (a formation preset,
 * a draft, a warning or combat — the peacetime sheet without any formation stays unchanged), living colonists only.
 */
function draftButton(
  world: WorldState,
  id: ColonistId,
  config: SimConfig,
  onCommands: (commands: readonly SimCommand[]) => void,
): React.JSX.Element | null {
  const toggle = draftToggleModel(world, id);
  if (!toggle.enabled) return null;
  if (!toggle.drafted && combatControlsModel(world, config).hero === null) return null;
  const entry = toggle.drafted ? KO.combat.buttons.undraft : KO.combat.buttons.draft;
  return (
    <button
      type="button"
      className={`target-sheet-draft${toggle.drafted ? ' active' : ''}`}
      data-draft-toggle={toggle.drafted ? 'drafted' : 'free'}
      aria-pressed={toggle.drafted}
      title={entry.tip}
      onClick={() => onCommands([draftCommand(world, id)])}
    >
      <Icon id="draft" size={18} />
      <span>{entry.label}</span>
    </button>
  );
}

export function TargetSheet(props: {
  readonly world: WorldState;
  readonly target: TargetRef;
  readonly detent: SheetDetent;
  readonly config: SimConfig;
  readonly followId: ColonistId | null;
  readonly onCommands: (commands: readonly SimCommand[]) => void;
  readonly onDetent: (d: SheetDetent) => void;
  readonly onObjectAction: (model: ObjectSheetModel, action: ObjectSheetAction) => void;
  readonly onBuildingAction: (model: BuildingSheetModel, action: BuildingSheetAction) => void;
  readonly onClose: () => void;
}): React.JSX.Element | null {
  const detent = props.detent;
  const toggle =
    detent === 'half' ? (
      <button
        type="button"
        className="target-sheet-toggle"
        aria-label={KO.objectSheet.expand}
        onClick={() => props.onDetent('full')}
      >
        <Icon id="expand" size={24} />
      </button>
    ) : (
      <button
        type="button"
        className="target-sheet-toggle"
        aria-label={KO.objectSheet.collapse}
        onClick={() => props.onDetent('half')}
      >
        <Icon id="collapse" size={24} />
      </button>
    );
  const close = (
    <button type="button" className="target-sheet-close" aria-label={KO.app.close} onClick={props.onClose}>
      <Icon id="close" size={24} />
    </button>
  );

  if (props.target.kind === 'colonist') {
    const id = props.target.id;
    if (!props.world.colonistIds.includes(id)) return null;
    const index = props.world.colonistIds.indexOf(id);
    const health = props.world.healthById[id];
    if (health === undefined) return null;
    const color = colonistAppearances(props.world)[id]?.shirtColour;
    const stateText = `${KO.lifeStates[props.world.lifeById[id] ?? 'active']} · ${KO.activities[colonistActivity(props.world.jobById[id] ?? null)]}`;
    return (
      <div data-sheet="target" data-target-kind="colonist" className={`target-sheet detent-${detent}`}>
        <div className="target-sheet-header">
          <span className="target-sheet-icon" style={{ color }}>
            <Icon id="colonist" size={24} />
          </span>
          <span className="target-sheet-title">{formatTemplate(KO.templates.colonistName, { n: index + 1 })}</span>
          <span className="target-sheet-state">{stateText}</span>
          {props.followId === id ? <span className="target-sheet-tag">{KO.colonistSheet.following}</span> : null}
          {draftButton(props.world, id, props.config, props.onCommands)}
          {toggle}
          {close}
        </div>
        {detent === 'full' ? (
          <div className="target-sheet-body">
            <MoodBlock world={props.world} colonistId={id} config={props.config} />
            <h2 className="sheet-section-title">{KO.colonistSheet.health}</h2>
            {BODY_PART_IDS.map((part) => (
              <div key={part} className="target-sheet-row">
                <span className="target-sheet-row-label">{KO.bodyParts[part]}</span>
                <span className="target-sheet-row-value">{`${Math.ceil(health.partHp[part])}/${props.config.health.parts[part].maxHp}`}</span>
              </div>
            ))}
            <NeedsBlock
              world={props.world}
              colonistId={id}
              config={props.config}
              onCommands={props.onCommands}
            />
          </div>
        ) : (
          <div className="target-sheet-body">
            <MoodBlock world={props.world} colonistId={id} config={props.config} compact />
            <NeedsBlock
              world={props.world}
              colonistId={id}
              config={props.config}
              compact
              onCommands={props.onCommands}
            />
          </div>
        )}
      </div>
    );
  }

  if (props.target.kind === 'building') {
    const model = buildingSheetModel(props.world, props.target.id, props.config);
    if (model === null) return null;
    const stove = stoveSheetModel(props.world, props.target.id, props.config);
    return (
      <BuildingSheet
        model={model}
        detent={detent}
        headerStatus={buildingHeaderStatus(model)}
        stove={stove}
        config={props.config}
        world={props.world}
        onCommands={props.onCommands}
        onDetent={props.onDetent}
        onAction={props.onBuildingAction}
        onClose={props.onClose}
      />
    );
  }

  if (props.target.kind === 'room') {
    const model = roomSheetModel(props.world, props.target.roomId, props.config);
    if (model === null) return null;
    return <RoomSheet model={model} detent={detent} onDetent={props.onDetent} onClose={props.onClose} />;
  }

  if (props.target.kind === 'zone') {
    const id = props.target.id;
    if (stockpileSheetModel(props.world, id, props.config, VIEW_CONFIG) !== null) {
      return (
        <StockpileSheet
          world={props.world}
          zoneId={id}
          detent={detent}
          config={props.config}
          onDetent={props.onDetent}
          onClose={props.onClose}
          onCommands={props.onCommands}
        />
      );
    }
    if (growingSheetModel(props.world, id, props.config) !== null) {
      return (
        <GrowingSheet
          world={props.world}
          zoneId={id}
          detent={detent}
          config={props.config}
          onDetent={props.onDetent}
          onClose={props.onClose}
          onCommands={props.onCommands}
        />
      );
    }
    return null;
  }

  const model = objectSheetModel(props.world, props.target.tile, props.config);
  if (model === null) return null;
  return (
    <div data-sheet="target" data-target-kind="object" className={`target-sheet detent-${detent}`}>
      <div className="target-sheet-header">
        <span className="target-sheet-icon">
          <Icon id={model.designation} size={24} />
        </span>
        <span className="target-sheet-title">{KO.objects[model.object].label}</span>
        {model.designated ? <span className="target-sheet-state">{KO.objectSheet.designated}</span> : null}
        {toggle}
        {close}
      </div>
      <div className="target-sheet-verbs">
        {model.designated ? (
          <button
            type="button"
            data-sheet-verb="cancel"
            className="sheet-button"
            onClick={() => props.onObjectAction(model, 'cancel')}
          >
            {KO.objectSheet.cancel}
          </button>
        ) : (
          <button
            type="button"
            data-sheet-verb="designate"
            className="sheet-button"
            onClick={() => props.onObjectAction(model, 'designate')}
          >
            {KO.tools[model.designation].label}
          </button>
        )}
        {model.clusterTiles.length >= 2 ? (
          <button
            type="button"
            data-sheet-verb="designateCluster"
            className="sheet-button"
            disabled={model.clusterOpenTiles.length === 0}
            onClick={() => props.onObjectAction(model, 'designateCluster')}
          >
            {KO.objectSheet.clusterAll}
            <span className="target-sheet-badge">{model.clusterOpenTiles.length}</span>
          </button>
        ) : null}
      </div>
      {detent === 'full' ? (
        <div className="target-sheet-body">
          <h2 className="sheet-section-title">{KO.objectSheet.yield}</h2>
          <div className="target-sheet-row">
            {RESOURCE_IDS.filter((id) => (model.yield[id] ?? 0) > 0).map((id) => (
              <span key={id} className="target-sheet-yield">
                <Icon id={id} size={16} />
                <span>{model.yield[id] ?? 0}</span>
              </span>
            ))}
          </div>
          {model.clusterTiles.length >= 2 ? (
            <div className="target-sheet-row">
              <span className="target-sheet-row-label">{KO.objectSheet.clusterPieces}</span>
              <span className="target-sheet-row-value">{model.clusterTiles.length}</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
