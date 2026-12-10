import { createContext, useContext, useEffect } from 'react';

/**
 * How a popover inside the screen (a department's upgrades, the "+N" staff list, a map pin's popup) tells the screen
 * it's open, so a news card, a note or the year report waits for it to close, as each waits for a dialog. The screen
 * counts them; the default does nothing.
 */
export const OpenPopoverContext = createContext<(open: boolean) => void>(() => {});

/** Counts as an open popover while `open`, and stops counting when it closes or goes away. */
export function useOpenPopover(open: boolean): void {
  const report = useContext(OpenPopoverContext);
  useEffect(() => {
    if (!open) return;
    report(true);
    return () => report(false);
  }, [open, report]);
}
