import { useEffect, useRef, useState } from 'react';
import { PALETTE } from '../../render/visuals/palette';
import { formatTemplate } from '../hudModel';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import { START_LOCK_ICONS, TALENT_GLYPHS } from '../icons';
import { useLongPress } from '../hud/useLongPress';
import type { StartCardModel, StartSetupModel } from '../types';
import './startSetup.css';

export interface StartSetupProps {
  readonly model: StartSetupModel;
  readonly longPressMs: number;
  readonly onReroll: () => void;
  readonly onLock: (index: number) => void;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  /** PR-W3-3A [전투 테스트 바로 시작]: the raid-imminent complete base preset (WLD-140). */
  readonly onQuickRaid?: () => void;
}

function StartCard(props: {
  readonly card: StartCardModel;
  readonly longPressMs: number;
  readonly onLock: (index: number) => void;
}): React.JSX.Element {
  const { card } = props;
  const [tipOpen, setTipOpen] = useState(false);
  const { consumeLongPress: _consume, ...longPressHandlers } = useLongPress(
    props.longPressMs,
    () => setTipOpen(true),
    () => setTipOpen(false),
  );
  const buttons = KO.startSetup.buttons;
  const color = PALETTE.colonist[card.index % PALETTE.colonist.length];
  const age = formatTemplate(KO.startSetup.texts.age, { n: card.age });
  const flawPending = KO.colonyHub.flawPending;
  const flawTip = KO.colonyHub.flawTip;
  return (
    <section className="start-card" data-setup-card={card.index} data-locked={card.locked ? 'true' : 'false'}>
      <div className="start-card-head">
        <span className="start-card-icon" style={{ color }}>
          <Icon id="colonist" size={22} />
        </span>
        <span className="start-card-name">
          <span className="start-card-occupation">{KO.occupations[card.occupationKey]}</span>
          <span className="start-card-age">{age}</span>
        </span>
        <button
          type="button"
          className="start-setup-button start-setup-icon start-card-lock"
          data-setup-lock={card.index}
          aria-pressed={card.locked}
          aria-label={card.locked ? buttons.unlock.label : buttons.lock.label}
          title={card.locked ? buttons.unlock.tip : buttons.lock.tip}
          onClick={() => props.onLock(card.index)}
        >
          <Icon id={START_LOCK_ICONS[card.locked ? 'locked' : 'unlocked']} size={22} />
        </button>
      </div>
      {card.hasPendingFlaw ? (
        <span className="start-card-flaw" title={flawTip} {...longPressHandlers}>
          {flawPending}
          {tipOpen ? (
            <span className="tooltip start-card-tip" role="tooltip">
              {flawTip}
            </span>
          ) : null}
        </span>
      ) : null}
      <ul className="start-card-skills">
        {card.skills.map((s) => (
          <li key={s.skill} className="start-card-skill">
            <span className="start-card-skill-name">{KO.skills[s.skill]}</span>
            <span className="start-card-skill-level">{s.level}</span>
            <span
              className="start-card-skill-talent"
              title={s.talent === 'none' ? undefined : KO.talents[s.talent]}
            >
              {TALENT_GLYPHS[s.talent]}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StartSetup(props: StartSetupProps): React.JSX.Element {
  const latestRef = useRef(props);
  latestRef.current = props;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        const latest = latestRef.current;
        if (latest.model.canCancel) latest.onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const { model } = props;
  const { buttons, texts } = KO.startSetup;
  const title = texts.title;
  return (
    <div
      data-hud="setup"
      className="start-setup"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onContextMenu={(e) => {
        e.preventDefault();
        if (props.model.canCancel) props.onCancel();
      }}
    >
      <img className="start-setup-bg" src="/assets/a03-reroll-bg.webp" alt="" draggable={false} />
      <div className="start-setup-scrim" />
      <div className="start-setup-body">
        <header className="start-setup-header">
          <h1 className="start-setup-title">{texts.title}</h1>
          <p className="start-setup-hint">{texts.hint}</p>
        </header>
        <div className="start-setup-cards" style={{ gridTemplateColumns: `repeat(${model.cards.length}, minmax(0, 1fr))` }}>
          {model.cards.map((card) => (
            <StartCard key={card.index} card={card} longPressMs={props.longPressMs} onLock={props.onLock} />
          ))}
        </div>
        <footer className="start-setup-actions">
          {model.canCancel ? (
            <button
              type="button"
              className="start-setup-button start-setup-icon"
              data-setup-action="cancel"
              aria-label={buttons.cancel.label}
              title={buttons.cancel.tip}
              onClick={props.onCancel}
            >
              <Icon id="close" size={22} />
            </button>
          ) : null}
          {props.onQuickRaid !== undefined ? (
            <button
              type="button"
              className="start-setup-button start-setup-quick"
              data-setup-action="quickRaid"
              title={KO.combat.texts.quickStartTip}
              onClick={props.onQuickRaid}
            >
              <Icon id="raid" size={18} />
              <span>{KO.combat.texts.quickStart}</span>
            </button>
          ) : null}
          <span className="start-setup-spacer" />
          <button
            type="button"
            className="start-setup-button"
            data-setup-action="reroll"
            title={buttons.reroll.tip}
            onClick={props.onReroll}
          >
            <Icon id="reroll" size={20} />
            <span>{buttons.reroll.label}</span>
          </button>
          <button
            type="button"
            className="start-setup-button start-setup-primary"
            data-setup-action="confirm"
            title={buttons.confirm.tip}
            onClick={props.onConfirm}
          >
            <span>{buttons.confirm.label}</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
