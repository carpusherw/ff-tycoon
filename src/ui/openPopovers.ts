import { createContext, useContext, useEffect, useRef } from 'react';

/**
 * How a popover inside the screen (a department's upgrades, the "+N" staff list, a map pin's popup) tells the screen
 * it's open, so a news card, a note or the year report waits for it to close, as each waits for a dialog. It hands
 * over a way to close it, so the screen can put it away to bring up what waits behind it. Registering returns the
 * unregistering; the default does nothing.
 */
export const OpenPopoverContext = createContext<(close: () => void) => () => void>(() => () => {});

/** Counts as an open popover while `open`, and stops counting when it closes or goes away. */
export function useOpenPopover(open: boolean, close: () => void): void {
  const register = useContext(OpenPopoverContext);
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    if (!open) return;
    return register(() => closeRef.current());
  }, [open, register]);
}
