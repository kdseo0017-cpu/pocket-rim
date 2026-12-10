import type { AmmoKindId } from '../../sim/combat/types';
import { combatTipLines } from '../hud/combatTips';
import { TwoLayerTip, useStickyTip } from '../hud/TwoLayerTip';
import { formatTemplate } from '../hudModel';
import { Icon } from '../Icon';
import { KO } from '../i18n/ko';
import type { AmmoOptionModel, CombatTipDetail } from '../types/combat';

function AmmoButton(props: {
  readonly option: AmmoOptionModel;
  readonly active: boolean;
  readonly tip: CombatTipDetail;
  readonly dataKey: string;
  readonly onPick: (ammo: AmmoKindId) => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  const { option } = props;
  const sticky = useStickyTip(props.longPressMs);
  const entry = KO.combat.ammo[option.kind];
  const stock =
    option.stock === null ? KO.combat.texts.ammoUnlimited : formatTemplate(KO.combat.texts.ammoStock, { n: option.stock });
  return (
    <span className="ammo-option-wrap" ref={sticky.wrapperRef}>
      <button
        type="button"
        className={`support-ammo-option${props.active ? ' active' : ''}`}
        {...{ [props.dataKey]: option.kind }}
        data-ammo-stock={option.stock ?? 'unlimited'}
        aria-pressed={props.active}
        aria-disabled={!option.enabled}
        title={entry.tip}
        onClick={() => {
          if (sticky.consumeLongPress()) return;
          if (option.enabled) props.onPick(option.kind);
        }}
        {...sticky.press}
      >
        <span className="ammo-option-label">{entry.label}</span>
        <span className="ammo-option-stock">{stock}</span>
      </button>
      {sticky.open ? <TwoLayerTip line={entry.tip} details={combatTipLines(props.tip)} anchor="top" /> : null}
    </span>
  );
}

/**
 * CMB-25 / CMB-27 shared ammo row (support popup and muster sheet): label + stock (∞ unlimited, n발 for EMP), an empty
 * stocked kind is shown but not selectable; long press = two-layer tooltip (PR-W3-3B).
 */
export function AmmoOptions(props: {
  readonly ammo: AmmoKindId;
  readonly options: readonly AmmoOptionModel[];
  readonly tips: Readonly<Record<AmmoKindId, CombatTipDetail>>;
  /** data attribute carrying the kind (`data-support-ammo` / `data-muster-ammo`). */
  readonly dataKey: 'data-support-ammo' | 'data-muster-ammo';
  readonly onAmmo: (ammo: AmmoKindId) => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  return (
    <div className="support-ammo">
      <span className="support-ammo-title">
        <Icon id="ammo" size={18} />
        {KO.combat.texts.ammoTitle}
      </span>
      {props.options.map((option) => (
        <AmmoButton
          key={option.kind}
          option={option}
          active={props.ammo === option.kind}
          tip={props.tips[option.kind]}
          dataKey={props.dataKey}
          onPick={props.onAmmo}
          longPressMs={props.longPressMs}
        />
      ))}
    </div>
  );
}
