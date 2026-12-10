import type { AmmoKindId } from '../../sim/combat/types';
import { formatTemplate } from '../hudModel';
import { Icon } from '../Icon';
import { KO } from '../i18n/ko';
import type { CombatTipDetail, MusterMode, MusterSheetModel } from '../types/combat';
import { AmmoOptions } from './AmmoOptions';

const MODE_TEXT = {
  standard: { title: 'musterStandard', hint: 'musterStandardHint' },
  emergency: { title: 'musterEmergency', hint: 'musterEmergencyHint' },
} as const;

/**
 * UX-08 / PR-W3-3B [전투 준비 시트] (the app pauses while it is open): wave summary during a warning / combat, the two
 * deploy choices — `환복 후 배치` (ORD-36, change at the combat locker) and `비상 즉시 배치` (ORD-37, work clothes) —
 * each with its estimated time, and the shared ammo choice with the stock. Picking a deploy choice musters and closes.
 */
export function MusterSheet(props: {
  readonly model: MusterSheetModel;
  readonly ammoTips: Readonly<Record<AmmoKindId, CombatTipDetail>>;
  readonly onMuster: (mode: MusterMode) => void;
  readonly onAmmo: (ammo: AmmoKindId) => void;
  readonly onClose: () => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  const { model } = props;
  const texts = KO.combat.texts;
  const wave = model.wave;
  return (
    <div data-sheet="muster" className="support-popup-scrim" onClick={props.onClose}>
      <div
        className="support-popup muster-sheet"
        role="dialog"
        aria-label={texts.musterTitle}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="support-popup-header">
          <Icon id="draft" size={22} />
          <span className="support-popup-title">{texts.musterTitle}</span>
          <button type="button" className="support-popup-close" aria-label={KO.app.close} onClick={props.onClose}>
            <Icon id="close" size={22} />
          </button>
        </div>
        {wave !== null ? (
          <div className="muster-wave" data-muster-wave={wave.secondsLeft === null ? 'combat' : 'warning'}>
            <Icon id="enemy" size={18} />
            <span>
              {wave.secondsLeft === null
                ? formatTemplate(texts.musterWaveCombat, { n: wave.enemies })
                : formatTemplate(texts.musterWaveWarning, { n: wave.enemies, s: wave.secondsLeft })}
            </span>
            {wave.commander ? (
              <span className="muster-wave-commander" data-muster-commander="true">
                <Icon id="commander" size={16} />
                {texts.musterCommander}
              </span>
            ) : null}
          </div>
        ) : null}
        <div className="muster-options">
          {model.options.map((option) => (
            <button
              key={option.mode}
              type="button"
              className={`muster-option muster-${option.mode}`}
              data-muster-mode={option.mode}
              onClick={() => props.onMuster(option.mode)}
            >
              <span className="muster-option-title">{texts[MODE_TEXT[option.mode].title]}</span>
              <span className="muster-option-hint">{texts[MODE_TEXT[option.mode].hint]}</span>
              <span className="muster-option-eta" data-muster-eta={option.seconds ?? 'none'}>
                {option.seconds === null ? texts.musterEtaNone : formatTemplate(texts.musterEta, { s: option.seconds })}
              </span>
            </button>
          ))}
        </div>
        <AmmoOptions
          ammo={model.ammo}
          options={model.ammoOptions}
          tips={props.ammoTips}
          dataKey="data-muster-ammo"
          onAmmo={props.onAmmo}
          longPressMs={props.longPressMs}
        />
      </div>
    </div>
  );
}
