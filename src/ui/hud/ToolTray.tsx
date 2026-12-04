import { useState } from 'react';
import { ZONE_TOOL_IDS } from '../../data/viewConfig';
import { KO } from '../i18n/ko';
import { toolsForMode } from '../tools';
import { TOOL_SPECS } from '../tools';
import type { ModeId, ToolId } from '../types';
import { HudButton } from './HudButton';

export function ToolTray(props: {
  readonly mode: ModeId;
  readonly tool: ToolId | null;
  readonly onTool: (t: ToolId) => void;
  readonly selectionCount: number;
  readonly validCount: number;
  readonly onConfirm: () => void;
  readonly onClear: () => void;
  readonly canUndo: boolean;
  readonly onUndo: () => void;
  readonly facilitySelected: boolean;
  readonly onFacility: () => void;
  readonly onRotate: () => void;
  readonly longPressMs: number;
}): React.JSX.Element | null {
  const [zonesOpen, setZonesOpen] = useState(false);
  if (props.mode === 'select') return null;
  const zoneActive =
    props.tool !== null &&
    (TOOL_SPECS[props.tool].action.kind === 'zone' || TOOL_SPECS[props.tool].action.kind === 'zoneErase');
  return (
    <div data-hud="field" className="hud-panel tool-tray">
      {props.facilitySelected ? null : toolsForMode(props.mode).map((id) => (
        <HudButton
          key={id}
          icon={id}
          tip={KO.tools[id].tip}
          onPress={() => props.onTool(id)}
          active={props.tool === id}
          tooltipSide="top"
          longPressMs={props.longPressMs}
        />
      ))}
      {props.mode === 'build' && !props.facilitySelected ? (
        <HudButton
          icon="zones"
          tip={KO.hudButtons.zones.tip}
          onPress={() => setZonesOpen((open) => !open)}
          active={zoneActive || zonesOpen}
          tooltipSide="top"
          longPressMs={props.longPressMs}
          className="tool-zones"
        />
      ) : null}
      {props.mode === 'build' && zonesOpen && !props.facilitySelected
        ? ZONE_TOOL_IDS.map((id) => (
            <HudButton
              key={id}
              icon={id}
              tip={KO.tools[id].tip}
              onPress={() => props.onTool(id)}
              active={props.tool === id}
              tooltipSide="top"
              longPressMs={props.longPressMs}
              className="tool-zone"
            />
          ))
        : null}
      {props.mode === 'build' ? (
        <HudButton
          icon="facility"
          tip={KO.hudButtons.facility.tip}
          onPress={props.onFacility}
          active={props.facilitySelected}
          tooltipSide="top"
          longPressMs={props.longPressMs}
          className="tool-facility"
        />
      ) : null}
      {props.facilitySelected ? (
        <HudButton
          icon="rotate"
          tip={KO.hudButtons.rotate.tip}
          onPress={props.onRotate}
          tooltipSide="top"
          longPressMs={props.longPressMs}
          className="tool-rotate"
        />
      ) : null}
      {props.canUndo ? (
        <HudButton
          icon="undo"
          tip={KO.hudButtons.undo.tip}
          onPress={props.onUndo}
          tooltipSide="top"
          longPressMs={props.longPressMs}
        />
      ) : null}
      {props.selectionCount > 0 ? (
        <HudButton
          icon="confirm"
          tip={KO.hudButtons.confirm.tip}
          onPress={props.onConfirm}
          tone="confirm"
          badge={props.validCount}
          disabled={props.validCount === 0}
          tooltipSide="top"
          longPressMs={props.longPressMs}
        />
      ) : null}
      {props.selectionCount > 0 ? (
        <HudButton
          icon="clear"
          tip={KO.hudButtons.clear.tip}
          onPress={props.onClear}
          tone="danger"
          tooltipSide="top"
          longPressMs={props.longPressMs}
        />
      ) : null}
    </div>
  );
}
