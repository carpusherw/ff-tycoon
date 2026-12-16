import { useCallback, useRef, type MouseEvent, type PointerEvent } from 'react';

let locks = 0;

/**
 * Keeps the page from scrolling until the returned function is called, for as many holders as ask: a swipe or the
 * wheel on a backdrop would otherwise move the page behind it. The page keeps its position. Where a scrollbar takes
 * up room, its gutter stays, so nothing moves sideways.
 */
function lockPage(): () => void {
  const root = document.documentElement;
  if (locks++ === 0) {
    const bar = window.innerWidth - root.clientWidth;
    root.style.overflow = 'hidden';
    if (bar > 0) root.style.scrollbarGutter = 'stable';
  }
  return () => {
    if (--locks > 0) return;
    root.style.overflow = '';
    root.style.scrollbarGutter = '';
  };
}

/**
 * Props for a dialog's backdrop: a click or tap on the backdrop itself calls `onDismiss`, the same
 * handler as the dialog's close button. A press that starts inside the dialog (selecting text, then
 * releasing outside) doesn't count. While the backdrop is on screen the page behind it doesn't scroll.
 */
export function useBackdropDismiss(onDismiss: () => void) {
  const pressedBackdrop = useRef(false);
  const ref = useCallback((el: HTMLElement | null) => (el ? lockPage() : undefined), []);
  return {
    ref,
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      pressedBackdrop.current = e.target === e.currentTarget;
    },
    onClick: (e: MouseEvent<HTMLElement>) => {
      const dismiss = pressedBackdrop.current && e.target === e.currentTarget;
      pressedBackdrop.current = false;
      if (dismiss) onDismiss();
    },
  };
}
