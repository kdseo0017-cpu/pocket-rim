import { useEffect, useState } from 'react';
import type { AmmoKindId } from '../../sim/combat/types';
import { formatTemplate } from '../hudModel';
import { Icon } from '../Icon';
import { KO } from '../i18n/ko';
import type { CombatTipDetail, MusterChoice, MusterSheetModel } from '../types/combat';
import { AmmoOptions } from './AmmoOptions';

/**
 * UX-08 / PR-W3-3B [전투 준비 시트] (the app pauses while it is open): wave summary during a warning / combat, the single
 * 개편 R5 [전투 소집] (WLD-213, two checkboxes — MusterChoice) with its estimated time, and the shared ammo choice with
 * the stock. Pressing [전투 소집] musters and closes.
 */
export function MusterSheet(props: {
  readonly model: MusterSheetModel;
  readonly ammoTips: Readonly<Record<AmmoKindId, CombatTipDetail>>;
  readonly onMuster: (choice: MusterChoice) => void;
  readonly onAmmo: (ammo: AmmoKindId) => void;
  readonly onClose: () => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  const { model } = props;
  const texts = KO.combat.texts;
  const wave = model.wave;
  const locked = model.powerSwitch === 'locked';
  const [powerOn, setPowerOn] = useState(locked);
  const [evacuate, setEvacuate] = useState(true);
  useEffect(() => {
    if (locked) setPowerOn(true);
  }, [locked]);
  const effectivePower = locked || powerOn;
  const eta = effectivePower ? model.seconds.powerOn : model.seconds.powerOff;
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
        {!model.canMuster ? (
          <div className="muster-hint" data-muster-no-locker="true" role="status">
            {texts.musterNoLocker}
          </div>
        ) : null}
        <div className="muster-options">
          {model.powerSwitch !== 'hidden' ? (
            <label className="muster-check" data-muster-power-switch={model.powerSwitch}>
              <input
                type="checkbox"
                data-muster-power="true"
                checked={effectivePower}
                disabled={locked}
                onChange={(e) => setPowerOn(e.target.checked)}
              />
              <span>{texts.musterPowerSwitch}</span>
              <span className="muster-option-hint">
                {locked ? texts.musterPowerLocked : texts.musterPowerSwitchHint}
              </span>
            </label>
          ) : null}
          <label className="muster-check" data-muster-evacuate-row="true">
            <input
              type="checkbox"
              data-muster-evacuate="true"
              checked={evacuate}
              onChange={(e) => setEvacuate(e.target.checked)}
            />
            <span>{texts.musterEvacuate}</span>
          </label>
          <button
            type="button"
            className="muster-option muster-go"
            data-muster-go="true"
            data-muster-mode="standard"
            disabled={!model.canMuster}
            onClick={() =>
              props.onMuster({ combatPowerSwitch: effectivePower, evacuateNonCombatants: evacuate })
            }
          >
            <span className="muster-option-title">{texts.musterGo}</span>
            <span className="muster-option-hint">{texts.musterGoHint}</span>
            <span className="muster-option-eta" data-muster-eta={eta ?? 'none'}>
              {eta === null ? texts.musterEtaNone : formatTemplate(texts.musterEta, { s: eta })}
            </span>
          </button>
          <button
            type="button"
            className="muster-option muster-alias"
            data-muster-mode="emergency"
            data-muster-eta={eta ?? 'none'}
            aria-hidden="true"
            tabIndex={-1}
            style={{ width: 1, height: 1, padding: 0, margin: 0, border: 0, opacity: 0, overflow: 'hidden' }}
            disabled={!model.canMuster}
            onClick={() => props.onMuster({ combatPowerSwitch: effectivePower, evacuateNonCombatants: evacuate })}
          />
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
