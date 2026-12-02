import { BODY_PART_IDS } from '../../sim/health/types';
import { RESOURCE_IDS } from '../../sim/map/types';
import type { ColonistId, SimConfig, WorldState } from '../../sim/world/types';
import { colonistActivity } from '../../render/look';
import { PALETTE } from '../../render/visuals/palette';
import { formatTemplate } from '../hudModel';
import { KO } from '../i18n/ko';
import { objectSheetModel } from '../targets';
import type { ObjectSheetAction, ObjectSheetModel, SheetDetent, TargetRef } from '../types';
import { Icon } from '../Icon';
import '../panels.css';

export function TargetSheet(props: {
  readonly world: WorldState;
  readonly target: TargetRef;
  readonly detent: SheetDetent;
  readonly config: SimConfig;
  readonly followId: ColonistId | null;
  readonly onDetent: (d: SheetDetent) => void;
  readonly onObjectAction: (model: ObjectSheetModel, action: ObjectSheetAction) => void;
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
    const color = PALETTE.colonist[index % PALETTE.colonist.length] ?? PALETTE.colonist[0];
    const stateText = `${KO.lifeStates[props.world.lifeById[id] ?? 'active']} · ${KO.activities[colonistActivity(props.world.jobById[id] ?? null)]}`;
    return (
      <div data-sheet="target" className={`target-sheet detent-${detent}`}>
        <div className="target-sheet-header">
          <span className="target-sheet-icon" style={{ color }}>
            <Icon id="colonist" size={24} />
          </span>
          <span className="target-sheet-title">{formatTemplate(KO.templates.colonistName, { n: index + 1 })}</span>
          <span className="target-sheet-state">{stateText}</span>
          {props.followId === id ? <span className="target-sheet-tag">{KO.colonistSheet.following}</span> : null}
          {toggle}
          {close}
        </div>
        {detent === 'full' ? (
          <div className="target-sheet-body">
            <h2 className="sheet-section-title">{KO.colonistSheet.health}</h2>
            {BODY_PART_IDS.map((part) => (
              <div key={part} className="target-sheet-row">
                <span className="target-sheet-row-label">{KO.bodyParts[part]}</span>
                <span className="target-sheet-row-value">{`${Math.ceil(health.partHp[part])}/${props.config.health.parts[part].maxHp}`}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  const model = objectSheetModel(props.world, props.target.tile, props.config);
  if (model === null) return null;
  return (
    <div data-sheet="target" className={`target-sheet detent-${detent}`}>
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
