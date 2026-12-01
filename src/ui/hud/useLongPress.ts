import { useEffect, useRef } from 'react';
import type { MouseEventHandler, PointerEventHandler } from 'react';

export interface LongPressHandlers {
  readonly onPointerDown: PointerEventHandler<HTMLElement>;
  readonly onPointerUp: PointerEventHandler<HTMLElement>;
  readonly onPointerLeave: PointerEventHandler<HTMLElement>;
  readonly onPointerCancel: PointerEventHandler<HTMLElement>;
  readonly onContextMenu: MouseEventHandler<HTMLElement>;
}

export interface LongPressResult extends LongPressHandlers {
  readonly consumeLongPress: () => boolean;
}

export function useLongPress(ms: number, onLongPress: () => void, onRelease?: () => void): LongPressResult {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firedRef = useRef(false);
  const longPressRef = useRef(onLongPress);
  longPressRef.current = onLongPress;
  const releaseRef = useRef(onRelease);
  releaseRef.current = onRelease;

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    },
    [],
  );

  const clearTimer = (): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const release = (): void => {
    if (firedRef.current) releaseRef.current?.();
  };

  return {
    onPointerDown: () => {
      firedRef.current = false;
      clearTimer();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        firedRef.current = true;
        longPressRef.current();
      }, ms);
    },
    onPointerUp: () => {
      clearTimer();
      release();
    },
    onPointerLeave: () => {
      clearTimer();
      release();
    },
    onPointerCancel: () => {
      clearTimer();
      release();
    },
    onContextMenu: (event) => {
      event.preventDefault();
    },
    consumeLongPress: () => {
      const fired = firedRef.current;
      firedRef.current = false;
      return fired;
    },
  };
}
