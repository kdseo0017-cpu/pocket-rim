import { useMemo, useState } from 'react';
import type { RaidDirection } from '../../sim/storyteller/types';
import type { Vec2 } from '../../sim/world/types';
import { KO } from '../i18n/ko';
import { formatTemplate } from '../hudModel';
import { Icon } from '../Icon';
import type { CombatControlsModel, RaidBannerModel, RaidResultModel } from '../types/combat';
import type { SupportKind } from '../../sim/combat/types';
import type { IconId } from '../types';
import { HudButton } from './HudButton';
import { Tooltip } from './Tooltip';
import { TwoLayerTip, useStickyTip } from './TwoLayerTip';
import { useLongPress } from './useLongPress';

/**
 * UX-04 raid banner (top of the top-right stack, under [렌즈][≡]): icons + numbers only (ARCH-15).
 * Warning: siren inside the remaining-time ring + whole seconds to the arrival (digits only — a `m:ss` colon would be
 * a lettered button glyph, UX-16 audit) + raider count. Combat: raiders left + commander alive / down.
 * Tap = camera jump (raiders, else the hatch); long press = tooltip (UX-15).
 */
/** 개편 R7 STY-73 raid direction → the existing N/E/S/W arrow icons. */
const DIRECTION_ICONS: Readonly<Record<RaidDirection, IconId>> = {
  north: 'outwardNorth',
  east: 'outwardEast',
  south: 'outwardSouth',
  west: 'outwardWest',
};

export function RaidBanner(props: {
  readonly model: RaidBannerModel | null;
  readonly lensBarOpen: boolean;
  readonly onJump: (at: Vec2) => void;
  readonly longPressMs: number;
}): React.JSX.Element | null {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress, ...press } = useLongPress(
    props.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  const model = props.model;
  if (model === null) return null;
  const warning = model.phase === 'warning';
  const tip = warning
    ? model.intel === 'sign'
      ? KO.combat.buttons.raidSign.tip
      : KO.combat.buttons.raidWarning.tip
    : KO.combat.buttons.raidCombat.tip;
  return (
    <div
      data-hud="field"
      data-raid-banner={model.phase}
      className={`hud-panel hud-raid-banner raid-${model.phase}${props.lensBarOpen ? ' below-lens-bar' : ''}`}
    >
      <button
        type="button"
        data-hud-button="true"
        aria-label={tip}
        className="raid-banner-button"
        onClick={() => {
          if (consumeLongPress()) return;
          props.onJump(model.at);
        }}
        {...press}
      >
        {warning ? (
          <>
            <span
              data-raid-ring={model.warningLeft === null ? 'sign' : Math.round(model.warningLeft * 100)}
              className="raid-banner-ring"
              style={{ '--raid-ring': `${(model.warningLeft ?? 1) * 360}deg` } as React.CSSProperties}
            >
              <Icon id="raid" size={18} />
            </span>
            {model.secondsLeft !== null ? (
              <span data-raid-seconds className="raid-banner-number">
                {model.secondsLeft}
              </span>
            ) : null}
            {model.directions.map((d) => (
              <span key={d} data-raid-direction={d} className="raid-banner-direction">
                <Icon id={DIRECTION_ICONS[d]} size={16} />
              </span>
            ))}
          </>
        ) : null}
        {model.enemies !== null ? (
          <>
            <Icon id="enemy" size={20} />
            <span data-raid-enemies className="raid-banner-number">
              {model.enemies}
            </span>
          </>
        ) : null}
        {model.commanderAlive !== null ? (
          <span data-raid-commander={model.commanderAlive ? 'alive' : 'down'} className="raid-banner-commander">
            <Icon id={model.commanderAlive ? 'commander' : 'commanderDown'} size={18} />
          </span>
        ) : null}
        {showTip ? <Tooltip text={tip} anchor="bottom-end" /> : null}
      </button>
    </div>
  );
}

/**
 * UX-08 hero label button (the one field text exception: 전투준비 / 소집해제). PR-W3-3B: long press on 전투준비 =
 * two-layer tooltip (one line + [자세히] with the gear swap / deploy estimates, computed when it opens).
 */
export function HeroButton(props: {
  readonly action: 'muster' | 'dismiss';
  readonly urgent: boolean;
  readonly onPress: () => void;
  readonly tipLines: () => readonly string[];
  readonly longPressMs: number;
}): React.JSX.Element {
  const sticky = useStickyTip(props.longPressMs);
  const entry = KO.combat.hero[props.action];
  const { tipLines } = props;
  const details = useMemo(() => (sticky.open ? tipLines() : []), [sticky.open, tipLines]);
  return (
    <span className="hero-wrap" ref={sticky.wrapperRef}>
      <button
        type="button"
        data-hud-button="true"
        data-hud-label="hero"
        data-hero={props.action}
        aria-label={entry.tip}
        className={`hud-hero hero-${props.action}${props.urgent ? ' urgent' : ''}`}
        onClick={() => {
          if (sticky.consumeLongPress()) return;
          props.onPress();
        }}
        {...sticky.press}
      >
        {entry.label}
      </button>
      {sticky.open ? (
        props.action === 'muster' ? (
          <TwoLayerTip line={entry.tip} details={details} anchor="top-end" />
        ) : (
          <Tooltip text={entry.tip} anchor="top-end" />
        )
      ) : null}
    </span>
  );
}

/**
 * Bottom-right combat group (UX-08 / UX-12): [기지 지원] (warning / combat; lit when a pulse can fire), [취소] while
 * aiming, and the hero one-touch [전투준비] / [소집해제].
 */
export function CombatControls(props: {
  readonly model: CombatControlsModel;
  readonly aiming: boolean;
  readonly onSupport: () => void;
  readonly onAimCancel: () => void;
  readonly onHero: (action: 'muster' | 'dismiss') => void;
  /** PR-W3-3B layer-2 lines of the 전투준비 tooltip (called only when it opens). */
  readonly heroTipLines: () => readonly string[];
  readonly longPressMs: number;
}): React.JSX.Element | null {
  const { model } = props;
  if (!model.support && model.hero === null) return null;
  return (
    <div data-hud="field" data-combat-controls="true" className="hud-panel hud-combat">
      {props.aiming || model.support ? (
        <div className="hud-combat-row">
          {props.aiming ? (
            <HudButton
              icon="close"
              tip={KO.combat.buttons.aimCancel.tip}
              onPress={props.onAimCancel}
              tone="danger"
              tooltipSide="top"
              longPressMs={props.longPressMs}
              className="hud-aim-cancel"
            />
          ) : null}
          {model.support ? (
            <HudButton
              icon="support"
              tip={KO.combat.buttons.support.tip}
              onPress={props.onSupport}
              active={props.aiming}
              tone={model.supportReady ? 'confirm' : 'default'}
              tooltipSide="top"
              longPressMs={props.longPressMs}
              className="hud-support"
            />
          ) : null}
        </div>
      ) : null}
      {model.hero !== null ? (
        <div className="hud-combat-hero">
          <HeroButton
            action={model.hero}
            urgent={model.heroUrgent}
            onPress={() => {
              if (model.hero !== null) props.onHero(model.hero);
            }}
            tipLines={props.heroTipLines}
            longPressMs={props.longPressMs}
          />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Aim hint (an overlay, not field HUD): which pulse fires where the map is tapped. On the combat screen (UX-12 v4) it
 * names the spell card (`label`) and sits above the combat dock's aux row.
 */
export function SupportAimHint(props: {
  readonly kind: SupportKind | null;
  readonly label?: string;
  readonly icon?: IconId;
  readonly placement?: 'domestic' | 'combat';
}): React.JSX.Element | null {
  if (props.kind === null) return null;
  const legacy = props.kind === 'weakPulse' || props.kind === 'strongPulse';
  const pulse = props.label ?? (legacy ? KO.combat.pulses[props.kind].label : props.kind);
  const iconId: IconId =
    props.icon ??
    (legacy
      ? props.kind
      : props.kind === 'empPulse'
        ? 'weakPulse'
        : props.kind === 'rampartPulse'
          ? 'strongPulse'
          : 'reinforce');
  return (
    <div
      data-hud="alert"
      data-aim-hint={props.kind}
      role="status"
      className={`support-aim-hint${props.placement === 'combat' ? ' combat-hint' : ''}`}
    >
      <Icon id={iconId} size={20} />
      <span>{formatTemplate(KO.combat.texts.aimHint, { pulse })}</span>
    </div>
  );
}

const RESULT_TEXT = {
  repelled: { line: 'resultRepelled', title: 'resultTitleRepelled' },
  retreated: { line: 'resultRetreated', title: 'resultTitleRetreated' },
  moppedUp: { line: 'resultMoppedUp', title: 'resultTitleMoppedUp' },
  wiped: { line: 'resultWiped', title: 'resultTitleWiped' },
} as const;

/**
 * PR-W3-3B UX-14 battle result card (raidEnded / ally wipe; an alert overlay, the game keeps running): outcome title,
 * kills, allies hit, 🔋 spent, the loot summary (WLD-131 drops of the killed raiders) and [확인] — the only way to
 * close it, so a stray map tap does not skip the summary.
 */
export function RaidResultCard(props: {
  readonly model: RaidResultModel | null;
  /** A death banner is up: sit below it. */
  readonly stacked?: boolean;
  readonly onClose: () => void;
}): React.JSX.Element | null {
  const model = props.model;
  if (model === null) return null;
  const texts = KO.combat.texts;
  const keys = RESULT_TEXT[model.kind];
  const summary = formatTemplate(texts[keys.line], {
    killed: model.killed,
    injured: model.injured,
    spent: Math.round(model.energySpent),
  });
  const loot =
    model.loot.length === 0
      ? texts.resultLootNone
      : model.loot
          .map((entry) => formatTemplate(texts.resultLootItem, { item: KO.resources[entry.resource].label, n: entry.amount }))
          .join(' · ');
  const rows: readonly { readonly key: string; readonly label: string; readonly value: string }[] = [
    { key: 'kills', label: texts.resultKills, value: String(model.killed) },
    { key: 'injured', label: texts.resultInjured, value: String(model.injured) },
    { key: 'energy', label: texts.resultEnergy, value: String(Math.round(model.energySpent)) },
    { key: 'loot', label: texts.resultLoot, value: loot },
  ];
  return (
    <div
      data-hud="alert"
      data-raid-result={model.kind}
      role="alertdialog"
      aria-label={summary}
      className={`raid-result-card result-${model.kind}${props.stacked === true ? ' stacked' : ''}`}
    >
      <div className="raid-result-title">
        <Icon id={model.kind === 'wiped' ? 'death' : 'commander'} size={22} />
        <span data-raid-result-title>{texts[keys.title]}</span>
      </div>
      <dl className="raid-result-rows">
        {rows.map((row) => (
          <div key={row.key} className="raid-result-row" data-raid-result-row={row.key}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      <button type="button" className="raid-result-confirm" data-raid-result-confirm="true" onClick={props.onClose}>
        {texts.resultConfirm}
      </button>
    </div>
  );
}

/**
 * PR-W3-3B UX-08 [소집해제] confirm bubble (an alert overlay above the bottom-right group; on the combat screen above
 * the aux row's [소집해제] pill at the bottom left).
 */
export function DismissConfirm(props: {
  readonly placement?: 'domestic' | 'combat';
  readonly open: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}): React.JSX.Element | null {
  if (!props.open) return null;
  const texts = KO.combat.texts;
  return (
    <div data-hud="alert" data-dismiss-confirm="true" role="alertdialog" aria-label={texts.dismissConfirm} className={`dismiss-confirm${props.placement === 'combat' ? ' in-combat' : ''}`}>
      <span className="dismiss-confirm-text">{texts.dismissConfirm}</span>
      <div className="dismiss-confirm-actions">
        <button type="button" className="dismiss-confirm-no" data-dismiss-action="cancel" onClick={props.onCancel}>
          {texts.dismissNo}
        </button>
        <button type="button" className="dismiss-confirm-yes" data-dismiss-action="confirm" onClick={props.onConfirm}>
          {texts.dismissYes}
        </button>
      </div>
    </div>
  );
}
