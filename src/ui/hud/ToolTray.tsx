import { FOOD_STRUCTURE_TOOL_IDS, FORT_TOOL_IDS } from '../../data/viewConfig';
import type { FoodStructureToolId, FortToolId } from '../../data/viewConfig';
import { KO } from '../i18n/ko';
import { toolsForMode } from '../tools';
import type { ModeId, ToolId } from '../types';
import { HudButton } from './HudButton';

/**
 * UX-07 build / command tool tray (bottom centre, inside the bottom dock). [확정] stays here (two-step confirm); the
 * CoC build UI (director 2026-12-13) moved facility [회전] / [비우기] to the context bar above it.
 */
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
  /**
   * CoC build UI: the bottom-centre context bar shows line actions ([줄 선택][제거]). With a pending selection only the
   * current tool stays in the tray then (UX-16 budget at 780×360; changing the tool would clear the selection anyway).
   */
  readonly contextShown: boolean;
  readonly onFacility: () => void;
  readonly longPressMs: number;
}): React.JSX.Element | null {
  if (props.mode === 'select') return null;
  // PR-S S2 [방어 ▸]: the rampart / gate / upgrade tools replace the build tools while one of them is active.
  const fortActive = props.tool !== null && FORT_TOOL_IDS.includes(props.tool as FortToolId);
  // Overhaul R3: a field / rack card tool (picked from the card row) replaces the build tools with itself alone, so
  // the tray never grows past its widest state (UX-16 budget at 780×360). The build tools come back from [설비].
  const foodTool =
    props.tool !== null && FOOD_STRUCTURE_TOOL_IDS.includes(props.tool as FoodStructureToolId) ? props.tool : null;
  const pending = props.selectionCount > 0;
  const shown = (id: ToolId): boolean => !(pending && props.contextShown) || id === props.tool;
  const isBuild = props.mode === 'build';
  const firstBuildTool = toolsForMode('build')[0];
  const firstFortTool = FORT_TOOL_IDS[0];
  return (
    <div data-hud="field" className="hud-panel tool-tray">
      {props.facilitySelected ? null : isBuild && foodTool !== null ? (
        <HudButton
          key={foodTool}
          icon={foodTool}
          tip={KO.tools[foodTool].tip}
          onPress={() => props.onTool(foodTool)}
          active
          tooltipSide="top"
          longPressMs={props.longPressMs}
          className={`tool-food tool-${foodTool}`}
        />
      ) : isBuild && fortActive ? (
        FORT_TOOL_IDS.filter(shown).map((id) => (
          <HudButton
            key={id}
            icon={id}
            tip={KO.tools[id].tip}
            onPress={() => props.onTool(id)}
            active={props.tool === id}
            tooltipSide="top"
            longPressMs={props.longPressMs}
            className={`tool-fort tool-${id}`}
          />
        ))
      ) : (
        toolsForMode(props.mode).filter(shown).map((id) => (
          <HudButton
            key={id}
            icon={id}
            tip={KO.tools[id].tip}
            onPress={() => props.onTool(id)}
            active={props.tool === id}
            tooltipSide="top"
            longPressMs={props.longPressMs}
          />
        ))
      )}
      {isBuild && !props.facilitySelected && !pending && foodTool === null ? (
        <HudButton
          icon="fortTools"
          tip={KO.hudButtons.fortTools.tip}
          onPress={() => {
            if (fortActive) {
              if (firstBuildTool !== undefined) props.onTool(firstBuildTool);
            } else {
              if (firstFortTool !== undefined) props.onTool(firstFortTool);
            }
          }}
          active={fortActive}
          tooltipSide="top"
          longPressMs={props.longPressMs}
          className="tool-forts"
        />
      ) : null}
      {isBuild && !pending ? (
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
      {props.canUndo && !pending ? (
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
      {/* CoC build UI (2026-12-13): facility placement moves [비우기] / [회전] to the bottom-centre context bar. */}
      {props.selectionCount > 0 && !props.facilitySelected ? (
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
