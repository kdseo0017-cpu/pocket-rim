import { LENS_IDS, ZOOM_PRESET_IDS } from '../../data/viewConfig';
import type { LensId, ZoomPresetId } from '../../data/viewConfig';
import { KO } from '../i18n/ko';
import type { IconId } from '../types';
import { HudButton } from './HudButton';

const ZOOM_ICONS: Readonly<Record<ZoomPresetId, IconId>> = {
  tactical: 'zoomTactical',
  base: 'zoomBase',
  strategic: 'zoomStrategic',
};

const LENS_ICONS: Readonly<Record<LensId, IconId>> = {
  power: 'lensPower',
  temp: 'lensTemp',
  zone: 'lensZone',
};

const LENS_TIPS: Readonly<Record<LensId, string>> = {
  power: KO.hudButtons.lensPower.tip,
  temp: KO.hudButtons.lensTemp.tip,
  zone: KO.hudButtons.lensZone.tip,
};

export function TopRightControls(props: {
  readonly lensOpen: boolean;
  readonly zoomPreset: ZoomPresetId | null;
  readonly activeLens: LensId | null;
  readonly onLens: () => void;
  readonly onPreset: (id: ZoomPresetId) => void;
  readonly onLensToggle: (id: LensId) => void;
  readonly onHub: () => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  return (
    <>
      <div data-hud="field" data-hud-band="top" className="hud-panel hud-top-right">
        <HudButton
          icon="lens"
          tip={KO.hudButtons.lens.tip}
          onPress={props.onLens}
          active={props.lensOpen}
          tooltipSide="bottom-end"
          longPressMs={props.longPressMs}
        />
        <HudButton
          icon="hub"
          tip={KO.hudButtons.hub.tip}
          onPress={props.onHub}
          tooltipSide="bottom-end"
          longPressMs={props.longPressMs}
        />
      </div>
      {props.lensOpen ? (
        <div data-hud="field" className="hud-panel hud-lens-bar">
          {ZOOM_PRESET_IDS.map((id) => (
            <HudButton
              key={id}
              icon={ZOOM_ICONS[id]}
              tip={KO.zoomPresets[id].tip}
              onPress={() => props.onPreset(id)}
              active={props.zoomPreset === id}
              tooltipSide="bottom-end"
              longPressMs={props.longPressMs}
            />
          ))}
          {LENS_IDS.map((id) => (
            <HudButton
              key={id}
              icon={LENS_ICONS[id]}
              tip={LENS_TIPS[id]}
              onPress={() => props.onLensToggle(id)}
              active={props.activeLens === id}
              tooltipSide="bottom-end"
              longPressMs={props.longPressMs}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}
