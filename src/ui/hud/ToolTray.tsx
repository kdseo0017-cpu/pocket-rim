import { KO } from '../i18n/ko';
import { toolsForMode } from '../tools';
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
  readonly longPressMs: number;
}): React.JSX.Element | null {
  if (props.mode === 'select') return null;
  return (
    <div data-hud="field" className="hud-panel tool-tray">
      {toolsForMode(props.mode).map((id) => (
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
