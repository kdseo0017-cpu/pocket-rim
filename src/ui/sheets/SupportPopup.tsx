import type { AmmoKindId, BaseSupportKind } from '../../sim/combat/types';
import { KO } from '../i18n/ko';
import { formatTemplate } from '../hudModel';
import { Icon } from '../Icon';
import type { SupportPopupModel, SupportPulseOption } from '../types/combat';

function pct(part: number, whole: number): number {
  return whole > 0 ? Math.min(100, Math.max(0, (part / whole) * 100)) : 0;
}

function reasonText(option: SupportPulseOption): string | null {
  if (option.reason === 'coolingDown') return formatTemplate(KO.combat.texts.coolingDown, { s: option.cooldownSeconds });
  if (option.reason === 'insufficientEnergy') return KO.combat.texts.insufficientEnergy;
  return null;
}

/**
 * PR-W3-3A `[기지 지원]` popup (UX-12; the app pauses the game while it is open): battery 🔋 bar with the PWR-35
 * reserve line, the two discharge pulses (disabled with the reason on cooldown / short energy; picking one closes the
 * popup and starts the one-tap map aim) and the CMB-25 shared ammo toggle.
 */
export function SupportPopup(props: {
  readonly model: SupportPopupModel;
  readonly onPulse: (kind: BaseSupportKind) => void;
  readonly onAmmo: (ammo: AmmoKindId) => void;
  readonly onClose: () => void;
}): React.JSX.Element {
  const { model } = props;
  const texts = KO.combat.texts;
  const reservePct = pct(model.reserve, model.capacity);
  return (
    <div data-sheet="support" className="support-popup-scrim" onClick={props.onClose}>
      <div className="support-popup" role="dialog" aria-label={texts.supportTitle} onClick={(e) => e.stopPropagation()}>
        <div className="support-popup-header">
          <Icon id="support" size={22} />
          <span className="support-popup-title">{texts.supportTitle}</span>
          <button type="button" className="support-popup-close" aria-label={KO.app.close} onClick={props.onClose}>
            <Icon id="close" size={22} />
          </button>
        </div>
        <div className="support-battery" data-support-battery>
          <div className="support-battery-bar">
            <div className="support-battery-fill" style={{ width: `${pct(model.stored, model.capacity)}%` }} />
            <div
              className="support-battery-reserve"
              data-support-reserve={Math.round(reservePct)}
              style={{ left: `${reservePct}%` }}
            />
          </div>
          <div className="support-battery-text">
            <span>
              {formatTemplate(texts.battery, {
                available: Math.floor(model.available),
                stored: Math.floor(model.stored),
                capacity: Math.round(model.capacity),
              })}
            </span>
            <span className="support-battery-reserve-label">{formatTemplate(texts.reserve, { pct: Math.round(reservePct) })}</span>
          </div>
        </div>
        <div className="support-pulses">
          {model.pulses.map((option) => {
            const reason = reasonText(option);
            return (
              <button
                key={option.kind}
                type="button"
                className={`support-pulse pulse-${option.kind}`}
                data-support-pulse={option.kind}
                disabled={!option.available}
                title={KO.combat.pulses[option.kind].tip}
                onClick={() => props.onPulse(option.kind)}
              >
                <Icon id={option.kind} size={24} />
                <span className="support-pulse-label">{KO.combat.pulses[option.kind].label}</span>
                <span className="support-pulse-cost">{formatTemplate(texts.pulseCost, { cost: option.cost })}</span>
                {reason !== null ? (
                  <span className="support-pulse-reason" data-support-reason={option.reason ?? ''}>
                    {reason}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <div className="support-ammo">
          <span className="support-ammo-title">
            <Icon id="ammo" size={18} />
            {texts.ammoTitle}
          </span>
          {model.ammoOptions.map((ammo) => (
            <button
              key={ammo}
              type="button"
              className={`support-ammo-option${model.ammo === ammo ? ' active' : ''}`}
              data-support-ammo={ammo}
              aria-pressed={model.ammo === ammo}
              title={KO.combat.ammo[ammo].tip}
              onClick={() => props.onAmmo(ammo)}
            >
              {KO.combat.ammo[ammo].label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
