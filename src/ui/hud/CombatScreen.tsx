import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ViewConfig } from '../../data/viewConfig';
import type { AtlasManifest } from '../../render/gl/atlasTypes';
import type { AmmoKindId } from '../../sim/combat/types';
import type { ColonistId } from '../../sim/world/types';
import { cardTapDown, cardTapExpire, combatTimerLabel, hiddenCrisisSides, portraitCrop, scarfColour } from '../combatScreen';
import { formatTemplate, nextSpeed, speedIcon } from '../hudModel';
import { KO } from '../i18n/ko';
import { Icon } from '../Icon';
import type {
  AmmoButtonModel,
  ColonistCardModel,
  CombatTopModel,
  PendingCardTap,
  SpellCardId,
  SpellCardModel,
} from '../types/combat';
import type { IconId } from '../types';
import { HeroButton } from './CombatHud';
import { HudButton } from './HudButton';
import { Tooltip, type TooltipAnchor } from './Tooltip';
import { useLongPress } from './useLongPress';

/*
 * Combat screen HUD v4 (UX-12 v4 / UX-03 / UX-16, director 2026-12-13 — message T). Replaces the whole domestic HUD
 * while the formation is mustered: a read-only top band (enemies + morale | timer | battery) and the bottom "combat
 * dock" (colonist cards | ammo | spell cards) with the small aux row above it ([소집해제] [⏸|1×] [3× 자동 소탕]
 * [건설]). Long press = tooltip only (UX-15). Every press goes through the props (useCombatHud handlers).
 */

const texts = KO.combatScreen.texts;

function colonistName(index: number): string {
  return formatTemplate(KO.templates.colonistName, { n: index + 1 });
}

/** Long-press tooltip state shared by the read-only parts and the dock buttons (UX-15). */
function useTip(longPressMs: number): {
  readonly open: boolean;
  readonly press: Omit<ReturnType<typeof useLongPress>, 'consumeLongPress'>;
  readonly consume: () => boolean;
} {
  const [open, setOpen] = useState(false);
  const { consumeLongPress, ...press } = useLongPress(
    longPressMs,
    () => setOpen(true),
    () => setOpen(false),
  );
  return { open, press, consume: consumeLongPress };
}

/**
 * Long press inside the scrolled card strip: the tooltip is drawn by the strip wrapper (a scroller clips its children),
 * so the press only reports its line.
 */
function useStripTip(
  longPressMs: number,
  text: string,
  onTip: (text: string | null) => void,
): { readonly press: Omit<ReturnType<typeof useLongPress>, 'consumeLongPress'>; readonly consume: () => boolean } {
  const { consumeLongPress, ...press } = useLongPress(
    longPressMs,
    () => onTip(text),
    () => onTip(null),
  );
  return { press, consume: consumeLongPress };
}

/** A read-only group of the top band: no action, long press shows what it is. */
function ReadOnly(props: {
  readonly tip: string;
  readonly anchor: TooltipAnchor;
  readonly longPressMs: number;
  readonly className: string;
  readonly attrs?: Readonly<Record<string, string>>;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const tip = useTip(props.longPressMs);
  return (
    <div role="img" aria-label={props.tip} className={props.className} {...props.attrs} {...tip.press}>
      {props.children}
      {tip.open ? <Tooltip text={props.tip} anchor={props.anchor} /> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Top band (read only)
// ---------------------------------------------------------------------------

export function CombatTopBar(props: { readonly model: CombatTopModel; readonly longPressMs: number }): React.JSX.Element {
  const { enemies, morale, timer, battery } = props.model;
  const capacity = Math.max(battery.capacity, 1);
  const storedShare = Math.min(1, Math.max(0, battery.stored / capacity));
  const reserveShare = Math.min(1, Math.max(0, battery.reserve / capacity));
  const timerTemplates = { arrival: texts.timerArrival, assault: texts.timerAssault, engaged: texts.timerEngaged };
  return (
    <div data-hud="field" data-combat-top="true" className="combat-top">
      <div className="combat-top-left">
        {enemies !== null ? (
          <ReadOnly
            tip={enemies.commanderAlive ? `${texts.enemiesTip} · ${texts.commanderTip}` : texts.enemiesTip}
            anchor="bottom-start"
            longPressMs={props.longPressMs}
            className="combat-pill combat-enemies"
            attrs={{ 'data-combat-enemies': `${enemies.left}/${enemies.total}` }}
          >
            <Icon id="enemy" size={18} />
            <span className="combat-number">
              {enemies.left}/{enemies.total}
            </span>
            {enemies.commanderAlive ? (
              <span className="combat-commander" data-combat-commander="alive">
                <Icon id="commander" size={16} />
              </span>
            ) : null}
          </ReadOnly>
        ) : null}
        {morale !== null ? (
          <ReadOnly
            tip={texts.moraleTip}
            anchor="bottom-start"
            longPressMs={props.longPressMs}
            className="combat-pill combat-morale"
            attrs={{ 'data-combat-morale': String(Math.round(morale.remaining * 100)) }}
          >
            <Icon id="morale" size={16} />
            <span className="combat-bar morale-bar">
              <span className="combat-bar-fill morale-fill" style={{ width: `${morale.remaining * 100}%` }} />
              <span
                className="combat-bar-tick"
                data-combat-retreat-line={Math.round(morale.retreatLine * 100)}
                style={{ left: `${morale.retreatLine * 100}%` }}
              />
            </span>
          </ReadOnly>
        ) : null}
      </div>
      {timer !== null ? (
        <ReadOnly
          tip={texts.timerTip}
          anchor="bottom"
          longPressMs={props.longPressMs}
          className="combat-timer"
          attrs={{ 'data-combat-timer': timer.mode }}
        >
          <span className="combat-timer-text">{combatTimerLabel(timer, timerTemplates)}</span>
        </ReadOnly>
      ) : (
        <span className="combat-timer-spacer" />
      )}
      <ReadOnly
        tip={texts.batteryTip}
        anchor="bottom-end"
        longPressMs={props.longPressMs}
        className="combat-pill combat-battery"
        attrs={{ 'data-combat-battery': `${Math.floor(battery.available)}/${Math.floor(battery.capacity)}` }}
      >
        <Icon id="battery" size={18} />
        <span className="combat-bar battery-bar">
          <span className="combat-bar-fill battery-fill" style={{ width: `${storedShare * 100}%` }} />
          <span className="combat-bar-tick" data-combat-reserve-line="true" style={{ left: `${reserveShare * 100}%` }} />
        </span>
        <span className="combat-number">
          {Math.floor(battery.available)}/{Math.floor(battery.capacity)}
        </span>
      </ReadOnly>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Colonist cards
// ---------------------------------------------------------------------------

/** The unit atlas manifest (portrait crops), loaded once on demand: the GL chunk stays lazy. */
let atlasPromise: Promise<AtlasManifest> | null = null;
function useUnitAtlas(): AtlasManifest | null {
  const [atlas, setAtlas] = useState<AtlasManifest | null>(null);
  useEffect(() => {
    let alive = true;
    atlasPromise ??= import('../../render/gl/atlas/manifest60').then((m) => m.ATLAS_60);
    void atlasPromise.then((manifest) => {
      if (alive) setAtlas(manifest);
    });
    return () => {
      alive = false;
    };
  }, []);
  return atlas;
}

function Portrait(props: {
  readonly atlas: AtlasManifest | null;
  readonly assetBase: string;
  readonly index: number;
  readonly view: Pick<ViewConfig, 'combatHud'>;
  readonly size: number;
}): React.JSX.Element {
  const crop = props.atlas === null ? null : portraitCrop(props.atlas, props.index, props.view);
  if (crop === null) {
    return (
      <span className="combat-portrait placeholder" style={{ width: props.size, height: props.size }}>
        <Icon id="colonist" size={props.size * 0.7} />
      </span>
    );
  }
  const scale = props.size / crop.size;
  return (
    <span
      className="combat-portrait"
      data-combat-portrait={crop.file}
      style={{
        width: props.size,
        height: props.size,
        backgroundImage: `url(${props.assetBase}${crop.file})`,
        backgroundSize: `${crop.pageSize * scale}px ${crop.pageSize * scale}px`,
        backgroundPosition: `${-crop.x * scale}px ${-crop.y * scale}px`,
      }}
    />
  );
}

/** One column of the strip: the two half-width slots (consumable | wrench) over the colonist card. */
function ColonistColumn(props: {
  readonly card: ColonistCardModel;
  readonly atlas: AtlasManifest | null;
  readonly assetBase: string;
  readonly view: Pick<ViewConfig, 'combatHud'>;
  readonly selected: boolean;
  readonly working: boolean;
  readonly onCardTap: (id: ColonistId, at: number) => void;
  readonly onCover: (id: ColonistId) => void;
  readonly onTend: (id: ColonistId) => void;
  readonly onSmoke: (id: ColonistId) => void;
  readonly onWork: (id: ColonistId) => void;
  readonly longPressMs: number;
  readonly onTip: (text: string | null) => void;
  readonly columnRef: (el: HTMLDivElement | null) => void;
}): React.JSX.Element {
  const { card } = props;
  const name = colonistName(card.index);
  const scarf = props.atlas === null ? null : scarfColour(props.atlas, card.index, props.view);
  const tipLine =
    card.life === 'incapacitated' ? formatTemplate(texts.downTip, { name }) : formatTemplate(texts.cardTip, { name });
  const able = card.life === 'active';
  const buttons = KO.combatScreen.buttons;
  const smokeLine = card.smokeCharges > 0 ? buttons.smoke.tip : texts.noticeSmokeEmpty;
  const crisisLine = formatTemplate(texts.crisisTip, { name });
  const cardTip = useStripTip(props.longPressMs, tipLine, props.onTip);
  const smokeTip = useStripTip(props.longPressMs, smokeLine, props.onTip);
  const workTip = useStripTip(props.longPressMs, buttons.work.tip, props.onTip);
  const coverTip = useStripTip(props.longPressMs, crisisLine, props.onTip);
  const tendTip = useStripTip(props.longPressMs, buttons.tend.tip, props.onTip);
  return (
    <div
      ref={props.columnRef}
      className={`combat-column${props.selected ? ' selected' : ''}${props.working ? ' working' : ''}`}
      data-combat-card={card.id}
      data-combat-life={card.life}
      data-combat-crisis={card.crisis ? 'true' : undefined}
      data-combat-waiting={card.waiting ? 'true' : undefined}
      data-combat-working={props.working ? 'true' : undefined}
      style={scarf === null ? undefined : ({ '--scarf': scarf } as React.CSSProperties)}
    >
      <div className="combat-slots">
        <button
          type="button"
          data-hud-button="true"
          data-combat-slot="smoke"
          aria-label={smokeLine}
          className={`combat-slot slot-smoke${card.smokeCharges > 0 ? '' : ' empty'}`}
          disabled={!able}
          onClick={() => {
            if (smokeTip.consume()) return;
            props.onSmoke(card.id);
          }}
          {...smokeTip.press}
        >
          <span className="combat-slot-face">
            {card.smokeCharges > 0 ? (
              <>
                <Icon id="smoke" size={16} />
                <span className="combat-slot-count">{card.smokeCharges}</span>
              </>
            ) : null}
          </span>
        </button>
        <button
          type="button"
          data-hud-button="true"
          data-combat-slot="work"
          aria-label={buttons.work.tip}
          aria-pressed={props.working}
          className={`combat-slot slot-work${props.working ? ' active' : ''}`}
          disabled={!card.canWork}
          onClick={() => {
            if (workTip.consume()) return;
            props.onWork(card.id);
          }}
          {...workTip.press}
        >
          <span className="combat-slot-face">
            <Icon id="wrench" size={16} />
          </span>
        </button>
      </div>
      <div className="combat-card">
        <button
          type="button"
          data-hud-button="true"
          data-combat-card-button="true"
          aria-label={tipLine}
          aria-pressed={props.selected}
          className="combat-card-button"
          {...cardTip.press}
          onClick={(event) => {
            if (cardTip.consume()) return;
            props.onCardTap(card.id, event.timeStamp);
          }}
        >
          <span className="combat-card-scarf" />
          <Portrait atlas={props.atlas} assetBase={props.assetBase} index={card.index} view={props.view} size={44} />
          {card.covered ? (
            <span className="combat-card-shield" data-combat-covered="true">
              <Icon id="cover" size={14} />
            </span>
          ) : null}
          {/* Review B-7-2: an able bleeding colonist shows the tend button instead (no duplicate bleed icon). */}
          {card.bleeding && !able ? (
            <span className="combat-card-bleed" data-combat-bleed="true">
              <Icon id="bleed" size={14} />
            </span>
          ) : null}
          {card.waiting ? <span className="combat-card-tag waiting">{texts.waiting}</span> : null}
          {card.life !== 'active' ? (
            <span className="combat-card-down">
              <Icon id="injury" size={22} />
            </span>
          ) : null}
        </button>
        {card.crisis ? (
          <button
            type="button"
            data-hud-button="true"
            data-combat-cover-overlay="true"
            aria-label={crisisLine}
            className={`combat-cover-overlay${card.bleeding && able ? ' with-tend' : ''}`}
            onClick={() => {
              if (coverTip.consume()) return;
              props.onCover(card.id);
            }}
            {...coverTip.press}
          >
            <span className="combat-cover-face">
              <Icon id="cover" size={16} />
              <span>{texts.cover}</span>
            </span>
          </button>
        ) : null}
        {card.bleeding && able ? (
          <button
            type="button"
            data-hud-button="true"
            data-combat-tend="true"
            data-combat-bleed="true"
            aria-label={buttons.tend.tip}
            aria-pressed={card.tending}
            disabled={card.tending}
            className={`combat-tend${card.tending ? ' active' : ''}`}
            onClick={() => {
              if (tendTip.consume()) return;
              props.onTend(card.id);
            }}
            {...tendTip.press}
          >
            <span className="combat-tend-face">
              <Icon id="bleed" size={18} />
            </span>
          </button>
        ) : null}
        <span className={`combat-hp hp-${card.hpBand}`} data-combat-hp={Math.round(card.hpRatio * 100)}>
          <span className="combat-hp-fill" style={{ width: `${card.hpRatio * 100}%` }} />
        </span>
      </div>
    </div>
  );
}

function ColonistStrip(props: {
  readonly cards: readonly ColonistCardModel[];
  readonly assetBase: string;
  readonly view: Pick<ViewConfig, 'combatHud'>;
  readonly selectedId: ColonistId | null;
  readonly workActorId: ColonistId | null;
  readonly onSelect: (id: ColonistId) => void;
  readonly onCover: (id: ColonistId) => void;
  readonly onTend: (id: ColonistId) => void;
  readonly onSmoke: (id: ColonistId) => void;
  readonly onWork: (id: ColonistId) => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  const atlas = useUnitAtlas();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const columnsRef = useRef(new Map<ColonistId, HTMLDivElement>());
  const [sides, setSides] = useState({ left: false, right: false });
  const [tip, setTip] = useState<string | null>(null);
  const pendingRef = useRef<PendingCardTap | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const windowMs = props.view.combatHud.cardDoubleTapMs;
  const { onSelect, onCover, cards } = props;

  const fire = useCallback(
    (kind: 'single' | 'double', id: ColonistId): void => {
      if (kind === 'single') onSelect(id);
      else onCover(id);
    },
    [onSelect, onCover],
  );

  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    },
    [],
  );

  const handleCardTap = (id: ColonistId, at: number): void => {
    const step = cardTapDown(pendingRef.current, id, at, windowMs);
    pendingRef.current = step.pending;
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (step.fire !== null) fire(step.fire.kind, step.fire.id);
    if (step.pending !== null) {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        const pending = pendingRef.current;
        if (pending === null) return;
        const expired = cardTapExpire(pending, pending.at + windowMs, windowMs);
        pendingRef.current = expired.pending;
        if (expired.fire !== null) fire(expired.fire.kind, expired.fire.id);
      }, windowMs);
    }
  };

  const measure = useCallback((): void => {
    const scroller = scrollRef.current;
    if (scroller === null) return;
    const boxes = cards.map((card) => {
      const el = columnsRef.current.get(card.id);
      return { left: el?.offsetLeft ?? 0, width: el?.offsetWidth ?? 0, crisis: card.crisis };
    });
    const next = hiddenCrisisSides(boxes, scroller.scrollLeft, scroller.clientWidth);
    setSides((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
  }, [cards]);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (scroller === null) return undefined;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => measure());
    observer?.observe(scroller);
    return () => observer?.disconnect();
  }, [measure]);

  return (
    <div className="combat-strip-wrap">
      <div ref={scrollRef} className="combat-strip" data-combat-strip="true" onScroll={measure}>
        {cards.map((card) => (
          <ColonistColumn
            key={card.id}
            card={card}
            atlas={atlas}
            assetBase={props.assetBase}
            view={props.view}
            selected={props.selectedId === card.id}
            working={props.workActorId === card.id}
            onCardTap={handleCardTap}
            onCover={props.onCover}
            onTend={props.onTend}
            onSmoke={props.onSmoke}
            onWork={props.onWork}
            longPressMs={props.longPressMs}
            onTip={setTip}
            columnRef={(el) => {
              if (el === null) columnsRef.current.delete(card.id);
              else columnsRef.current.set(card.id, el);
            }}
          />
        ))}
      </div>
      {sides.left ? <span className="combat-strip-dot left" data-combat-strip-dot="left" role="img" aria-label={texts.stripMore} /> : null}
      {sides.right ? <span className="combat-strip-dot right" data-combat-strip-dot="right" role="img" aria-label={texts.stripMore} /> : null}
      {tip !== null ? <Tooltip text={tip} anchor="top-start" /> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ammo buttons
// ---------------------------------------------------------------------------

/** Text-less bullet picture of an ammo kind: case + tip (+ band / bolt), coloured per kind in CSS. */
function Bullet(props: { readonly kind: AmmoKindId }): React.JSX.Element {
  return (
    <span className={`combat-bullet bullet-${props.kind}`} aria-hidden="true">
      <span className="bullet-layer bullet-case">
        <Icon id="bulletCase" size={64} />
      </span>
      <span className="bullet-layer bullet-tip">
        <Icon id="bulletTip" size={64} />
      </span>
      {props.kind === 'armorPiercing' ? (
        <span className="bullet-layer bullet-band">
          <Icon id="bulletBand" size={64} />
        </span>
      ) : null}
      {props.kind === 'emp' ? (
        <span className="bullet-layer bullet-bolt">
          <Icon id="bolt" size={16} />
        </span>
      ) : null}
    </span>
  );
}

function AmmoButton(props: {
  readonly model: AmmoButtonModel;
  readonly onPick: (kind: AmmoKindId) => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  const { model } = props;
  const tip = useTip(props.longPressMs);
  const base = KO.combat.ammo[model.kind].tip;
  const line = model.stock === null ? base : `${base} · ${formatTemplate(texts.ammoStockTip, { n: model.stock })}`;
  return (
    <button
      type="button"
      data-hud-button="true"
      data-combat-ammo={model.kind}
      data-combat-ammo-selected={model.selected ? 'true' : undefined}
      aria-label={line}
      aria-pressed={model.selected}
      disabled={!model.enabled}
      className={`combat-ammo-button${model.selected ? ' selected' : ''}`}
      onClick={() => {
        if (tip.consume()) return;
        if (!model.selected) props.onPick(model.kind);
      }}
      {...tip.press}
    >
      <Bullet kind={model.kind} />
      {model.stock !== null ? (
        <span className="combat-ammo-stock" data-combat-ammo-stock={model.stock}>
          {model.stock}
        </span>
      ) : null}
      {tip.open ? <Tooltip text={line} anchor="top" /> : null}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Spell cards
// ---------------------------------------------------------------------------

const SPELL_ICONS: Readonly<Record<SpellCardId, IconId>> = {
  emPulse: 'emPulse',
  barrierPulse: 'barrierPulse',
  emergencyReinforce: 'reinforce',
};

function SpellCard(props: {
  readonly model: SpellCardModel;
  readonly aiming: boolean;
  readonly onPress: (id: SpellCardId) => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  const { model } = props;
  const tip = useTip(props.longPressMs);
  const entry = KO.combatScreen.spells[model.id];
  const stateLine =
    model.state === 'locked'
      ? texts.spellLocked
      : model.state === 'coolingDown'
        ? formatTemplate(texts.spellCooling, { s: model.cooldownSeconds })
        : model.state === 'insufficientEnergy'
          ? texts.spellEnergy
          : model.state === 'noFortPower'
            ? texts.spellNoFortPower
          : model.cost === null
            ? ''
            : formatTemplate(texts.spellCost, { cost: model.cost });
  const line = [entry.label, stateLine, entry.tip].filter((part) => part !== '').join(' · ');
  return (
    <button
      type="button"
      data-hud-button="true"
      data-combat-spell={model.id}
      data-combat-spell-state={model.state}
      aria-label={line}
      aria-pressed={props.aiming}
      className={`combat-spell state-${model.state}${props.aiming ? ' aiming' : ''}`}
      onClick={() => {
        if (tip.consume()) return;
        props.onPress(model.id);
      }}
      {...tip.press}
    >
      {model.state === 'locked' ? (
        <span className="combat-spell-art locked">
          <Icon id="lock" size={22} />
        </span>
      ) : (
        <span className="combat-spell-art">
          <Icon id={SPELL_ICONS[model.id]} size={36} />
        </span>
      )}
      {model.cost !== null ? (
        <span className="combat-spell-cost" data-combat-spell-cost={model.cost}>
          <Icon id="battery" size={11} />
          {model.cost}
        </span>
      ) : null}
      {model.provisional ? <span className="combat-card-tag provisional">{texts.provisional}</span> : null}
      {model.state === 'coolingDown' ? (
        <span
          className="combat-spell-cooldown"
          data-combat-spell-cooldown={Math.round(model.cooldownLeft * 100)}
          style={{ height: `${model.cooldownLeft * 100}%` }}
        />
      ) : null}
      {tip.open ? <Tooltip text={line} anchor="top-end" /> : null}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Dock + aux row
// ---------------------------------------------------------------------------

export function CombatDock(props: {
  readonly cards: readonly ColonistCardModel[];
  readonly ammo: readonly AmmoButtonModel[];
  readonly spells: readonly SpellCardModel[];
  readonly aimingSpell: SpellCardId | null;
  readonly selectedId: ColonistId | null;
  readonly workActorId: ColonistId | null;
  readonly assetBase: string;
  readonly view: Pick<ViewConfig, 'combatHud'>;
  readonly onSelect: (id: ColonistId) => void;
  readonly onCover: (id: ColonistId) => void;
  readonly onTend: (id: ColonistId) => void;
  readonly onSmoke: (id: ColonistId) => void;
  readonly onWork: (id: ColonistId) => void;
  readonly onAmmo: (kind: AmmoKindId) => void;
  readonly onSpell: (id: SpellCardId) => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  return (
    <div data-hud="field" data-combat-dock="true" className="combat-dock">
      <div className="combat-zone zone-colonists" data-combat-zone="colonists">
        <ColonistStrip
          cards={props.cards}
          assetBase={props.assetBase}
          view={props.view}
          selectedId={props.selectedId}
          workActorId={props.workActorId}
          onSelect={props.onSelect}
          onCover={props.onCover}
          onTend={props.onTend}
          onSmoke={props.onSmoke}
          onWork={props.onWork}
          longPressMs={props.longPressMs}
        />
      </div>
      <div className="combat-zone zone-ammo" data-combat-zone="ammo">
        {props.ammo.map((model) => (
          <AmmoButton key={model.kind} model={model} onPick={props.onAmmo} longPressMs={props.longPressMs} />
        ))}
      </div>
      <div className="combat-zone zone-spells" data-combat-zone="spells">
        {props.spells.map((model) => (
          <SpellCard
            key={model.id}
            model={model}
            aiming={props.aimingSpell === model.id}
            onPress={props.onSpell}
            longPressMs={props.longPressMs}
          />
        ))}
      </div>
    </div>
  );
}

/** Aux row over the dock's left end: [소집해제] · [⏸ | 1×] · [3× 자동 소탕] (victory) · [건설]. */
export function CombatAux(props: {
  readonly paused: boolean;
  readonly speed: number;
  readonly speedOptions: readonly number[];
  readonly mopUp: boolean;
  readonly mopUpSpeed: number;
  readonly onDismiss: () => void;
  readonly onPause: () => void;
  readonly onSpeed: () => void;
  readonly onMopUp: () => void;
  readonly onBuild: () => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  const buttons = KO.combatScreen.buttons;
  return (
    <div data-hud="field" data-combat-aux="true" className="combat-aux">
      <HeroButton action="dismiss" urgent={false} onPress={props.onDismiss} tipLines={() => []} longPressMs={props.longPressMs} />
      <div className="hud-time combat-time" data-combat-time="true">
        <HudButton
          icon={props.paused ? 'play' : 'pause'}
          tip={KO.hudButtons.pause.tip}
          onPress={props.onPause}
          active={props.paused}
          tooltipSide="top"
          longPressMs={props.longPressMs}
          className="combat-time-half"
        />
        <HudButton
          icon={speedIcon(props.speed, props.speedOptions) ?? 'speed1'}
          tip={formatTemplate(KO.templates.speedTip, {
            current: props.speed,
            next: nextSpeed(props.speed, props.speedOptions),
          })}
          onPress={props.onSpeed}
          tooltipSide="top"
          longPressMs={props.longPressMs}
          className="combat-time-half"
        />
      </div>
      {props.mopUp ? (
        <MopUpButton speed={props.mopUpSpeed} tip={buttons.mopUp.tip} onPress={props.onMopUp} longPressMs={props.longPressMs} />
      ) : null}
      <HudButton
        icon="modeBuild"
        tip={buttons.build.tip}
        onPress={props.onBuild}
        tooltipSide="top"
        longPressMs={props.longPressMs}
        className="combat-build"
      />
    </div>
  );
}

function MopUpButton(props: {
  readonly speed: number;
  readonly tip: string;
  readonly onPress: () => void;
  readonly longPressMs: number;
}): React.JSX.Element {
  const tip = useTip(props.longPressMs);
  const icon = speedIcon(props.speed, [props.speed]) ?? 'speed3';
  return (
    <button
      type="button"
      data-hud-button="true"
      data-combat-mopup="true"
      aria-label={props.tip}
      className="hud-button tone-confirm combat-mopup"
      onClick={() => {
        if (tip.consume()) return;
        props.onPress();
      }}
      {...tip.press}
    >
      <Icon id={icon} size={22} />
      <Icon id="mopUp" size={22} />
      {tip.open ? <Tooltip text={props.tip} anchor="top" /> : null}
    </button>
  );
}

/** Build sub-screen opened from the combat screen: one button back to the combat screen. */
export function CombatBuildReturn(props: { readonly onPress: () => void; readonly longPressMs: number }): React.JSX.Element {
  return (
    <div data-hud="field" data-combat-build-return="true" className="hud-panel combat-build-return">
      <HudButton
        icon="raid"
        tip={KO.combatScreen.buttons.buildClose.tip}
        onPress={props.onPress}
        tone="danger"
        tooltipSide="top-start"
        longPressMs={props.longPressMs}
      />
    </div>
  );
}

/** A short notice line over the aux row (e.g. cover not open yet). */
export function CombatNotice(props: { readonly text: string | null }): React.JSX.Element | null {
  if (props.text === null) return null;
  return (
    <div data-hud="alert" data-combat-notice="true" role="status" className="combat-notice">
      {props.text}
    </div>
  );
}

/** Wrench picking: which colonist and what a map tap means. */
export function WorkOrderHint(props: { readonly index: number | null }): React.JSX.Element | null {
  if (props.index === null) return null;
  return (
    <div data-hud="alert" data-work-hint="true" role="status" className="support-aim-hint combat-hint">
      <Icon id="wrench" size={20} />
      <span>{formatTemplate(texts.workHint, { name: colonistName(props.index) })}</span>
    </div>
  );
}
