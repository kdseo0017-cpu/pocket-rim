import { useEffect, useRef, useState } from 'react';
import { KO } from '../i18n/ko';
import type { TooltipAnchor } from './Tooltip';
import { useLongPress } from './useLongPress';
import type { LongPressHandlers } from './useLongPress';

/**
 * PR-W3-3B two-layer tooltip (UX-15 long press): layer 1 = one natural-language line, layer 2 = the numbers behind
 * `[자세히]`. Stays open after the finger lifts (so `[자세히]` can be tapped) until a tap outside its owner.
 */
export function TwoLayerTip(props: {
  readonly line: string;
  readonly details: readonly string[];
  readonly anchor: TooltipAnchor;
}): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  return (
    <span
      className={`tooltip two-layer-tip tooltip-${props.anchor}`}
      role="tooltip"
      data-two-layer-tip={expanded ? 'details' : 'line'}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <span className="tip-line">{props.line}</span>
      {expanded ? (
        <span className="tip-details">
          {props.details.map((line) => (
            <span key={line} className="tip-detail">
              {line}
            </span>
          ))}
        </span>
      ) : (
        <button type="button" className="tip-more" data-tip-more="true" onClick={() => setExpanded(true)}>
          {KO.combat.texts.tipMore}
        </button>
      )}
    </span>
  );
}

export interface StickyTip {
  readonly open: boolean;
  /** Spread on the element that owns the tip (long press opens it). */
  readonly press: LongPressHandlers;
  /** true once after a long press: the owner's click handler skips its action. */
  readonly consumeLongPress: () => boolean;
  /** Put on the wrapper holding the owner and the tip: a pointerdown outside it closes the tip. */
  readonly wrapperRef: React.RefObject<HTMLElement | null>;
}

/** Long press opens a sticky two-layer tip; a pointerdown outside `wrapperRef` (or ESC) closes it. */
export function useStickyTip(longPressMs: number): StickyTip {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLElement | null>(null);
  const { consumeLongPress, ...press } = useLongPress(longPressMs, () => setOpen(true));
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event: PointerEvent): void => {
      const wrapper = wrapperRef.current;
      if (wrapper !== null && event.target instanceof Node && wrapper.contains(event.target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown, { capture: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, { capture: true });
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return { open, press, consumeLongPress, wrapperRef };
}
