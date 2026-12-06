import { KO } from '../i18n/ko';
import { formatTemplate } from '../hudModel';
import type { DeathBannerModel } from '../types/alerts';
import { Icon } from '../Icon';
import { HudButton } from './HudButton';

export function DeathBanner(props: {
  readonly model: DeathBannerModel | null;
  readonly onJump: () => void;
  readonly onConfirm: () => void;
  readonly longPressMs: number;
}): React.JSX.Element | null {
  if (props.model === null) return null;
  const title = formatTemplate(KO.alerts.texts.deathTitle, { name: props.model.name });
  return (
    <div data-hud="alert" data-death-banner="true" role="alert" className="death-banner">
      <Icon id="death" size={26} />
      <span data-death-title>{title}</span>
      <span data-death-causes>{props.model.causeText}</span>
      {props.model.more > 0 ? <span data-death-more>{`+${props.model.more}`}</span> : null}
      <HudButton
        icon="jump"
        tip={KO.alerts.bannerButtons.jump.tip}
        onPress={props.onJump}
        tooltipSide="bottom"
        longPressMs={props.longPressMs}
      />
      <HudButton
        icon="confirm"
        tip={KO.alerts.bannerButtons.confirm.tip}
        onPress={props.onConfirm}
        tone="confirm"
        tooltipSide="bottom"
        longPressMs={props.longPressMs}
      />
    </div>
  );
}
