import { useState } from 'react';
import type { Vec2 } from '../../sim/world/types';
import { KO } from '../i18n/ko';
import { formatTemplate } from '../hudModel';
import { Icon } from '../Icon';
import type { CombatControlsModel, RaidBannerModel, RaidResultModel } from '../types/combat';
import type { BaseSupportKind } from '../../sim/combat/types';
import { HudButton } from './HudButton';
import { Tooltip } from './Tooltip';
import { useLongPress } from './useLongPress';

/**
 * UX-04 raid banner (top of the top-right stack, under [렌즈][≡]): icons + numbers only (ARCH-15).
 * Warning: siren inside the remaining-time ring + whole seconds to the arrival (digits only — a `m:ss` colon would be
 * a lettered button glyph, UX-16 audit) + raider count. Combat: raiders left + commander alive / down.
 * Tap = camera jump (canyon mouth / raiders); long press = tooltip (UX-15).
 */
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
  const tip = warning ? KO.combat.buttons.raidWarning.tip : KO.combat.buttons.raidCombat.tip;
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
              data-raid-ring={Math.round((model.warningLeft ?? 0) * 100)}
              className="raid-banner-ring"
              style={{ '--raid-ring': `${(model.warningLeft ?? 0) * 360}deg` } as React.CSSProperties}
            >
              <Icon id="raid" size={18} />
            </span>
            <span data-raid-seconds className="raid-banner-number">
              {model.secondsLeft ?? 0}
            </span>
          </>
        ) : null}
        <Icon id="enemy" size={20} />
        <span data-raid-enemies className="raid-banner-number">
          {model.enemies}
        </span>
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

/** UX-08 hero label button (the one field text exception: 전투준비 / 소집해제). */
function HeroButton(props: {
  readonly action: 'muster' | 'dismiss';
  readonly urgent: boolean;
  readonly onPress: () => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  const [showTip, setShowTip] = useState(false);
  const { consumeLongPress, ...press } = useLongPress(
    props.longPressMs,
    () => setShowTip(true),
    () => setShowTip(false),
  );
  const entry = KO.combat.hero[props.action];
  return (
    <button
      type="button"
      data-hud-button="true"
      data-hud-label="hero"
      data-hero={props.action}
      aria-label={entry.tip}
      className={`hud-hero hero-${props.action}${props.urgent ? ' urgent' : ''}`}
      onClick={() => {
        if (consumeLongPress()) return;
        props.onPress();
      }}
      {...press}
    >
      {entry.label}
      {showTip ? <Tooltip text={entry.tip} anchor="top" /> : null}
    </button>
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
            longPressMs={props.longPressMs}
          />
        </div>
      ) : null}
    </div>
  );
}

/** Aim hint (an overlay, not field HUD): which pulse fires where the map is tapped. */
export function SupportAimHint(props: { readonly kind: BaseSupportKind | null }): React.JSX.Element | null {
  if (props.kind === null) return null;
  return (
    <div data-hud="alert" data-aim-hint={props.kind} role="status" className="support-aim-hint">
      <Icon id={props.kind} size={20} />
      <span>{formatTemplate(KO.combat.texts.aimHint, { pulse: KO.combat.pulses[props.kind].label })}</span>
    </div>
  );
}

const RESULT_TEXT = {
  repelled: 'resultRepelled',
  retreated: 'resultRetreated',
  moppedUp: 'resultMoppedUp',
  wiped: 'resultWiped',
} as const;

/** One-line raid result banner (raidEnded / ally wipe); any tap closes it. */
export function RaidResultBanner(props: {
  readonly model: RaidResultModel | null;
  /** A death banner is up: sit one row below it. */
  readonly stacked?: boolean;
  readonly onClose: () => void;
  readonly longPressMs: number;
}): React.JSX.Element | null {
  const model = props.model;
  if (model === null) return null;
  const text = formatTemplate(KO.combat.texts[RESULT_TEXT[model.kind]], {
    killed: model.killed,
    injured: model.injured,
    spent: Math.round(model.energySpent),
  });
  return (
    <div
      data-hud="alert"
      data-raid-result={model.kind}
      role="alert"
      className={`raid-result-banner result-${model.kind}${props.stacked === true ? ' stacked' : ''}`}
      onClick={props.onClose}
    >
      <Icon id={model.kind === 'wiped' ? 'death' : 'commander'} size={22} />
      <span data-raid-result-text>{text}</span>
      <HudButton
        icon="confirm"
        tip={KO.combat.buttons.resultClose.tip}
        onPress={props.onClose}
        tone="confirm"
        tooltipSide="bottom"
        longPressMs={props.longPressMs}
      />
    </div>
  );
}
