import {
  cloneElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../i18n/I18nProvider';
import { Keys, type KeyCombo } from './Kbd';

/** How long the pointer rests on a button before its tooltip shows; tabbing onto it shows it at once. */
export const TOOLTIP_DELAY_MS = 300;
/** The smallest gap kept between a tooltip and the window's edge, and between it and its button. */
const EDGE = 8;
const GAP = 6;

export interface TooltipProps {
  /** The tooltip's label (the action's name when there are keys); null gives the button no tooltip but keeps the wrapper. */
  text: string | null;
  /** The button's hotkeys, shown as a `HotkeyHint` (alternatives split by a slash). */
  keys?: readonly KeyCombo[];
  /** Instead of `keys`: keycaps with words around them, for the parentheses ("⇧ S, or H when you work here"). */
  keysLabel?: ReactNode;
  /** A second line under the label. */
  hint?: string;
  /** One button (or other control). It gets `aria-describedby` pointing at the tooltip. */
  children: ReactElement<{ 'aria-describedby'?: string }>;
  /** Extra classes for the wrapper, which takes the button's place in the layout. */
  className?: string;
  /**
   * For a picture rather than a button (a row of stars): a tap shows the tooltip and the next tap, there or
   * anywhere else, hides it. A button's tap is its click, so a button's tooltip leaves taps alone.
   */
  tap?: boolean;
  /**
   * The tooltip is in the page only while it shows, and describes nothing while hidden: for a picture whose own name
   * (`aria-label`) already says the same words, in a list that can be long (each person's stars).
   */
  lazy?: boolean;
}

/**
 * The one format for a hotkey hint: the action's name, then its keys as keycaps in parentheses,
 * "3× speed (3)" ("3 倍速（3）" in Chinese). `keys` are split by a slash; `keysLabel` replaces them when
 * the keys need words around them.
 */
export function HotkeyHint({ action, keys = [], keysLabel }: { action: string; keys?: readonly KeyCombo[]; keysLabel?: ReactNode }) {
  const { tx } = useT();
  return tx('hotkey.hint', { action, keys: keysLabel ?? <Keys keys={keys} /> });
}

/**
 * Whether the latest focus change came from the user pressing Tab (or Shift+Tab). A Tab marks the focus that
 * follows it; any other focus, like a dialog giving focus back to the button that opened it, clears the mark.
 * The browser's `:focus-visible` can't tell these apart: after Escape it matches the focus the page gives back too.
 */
let tabPressed = false;
let focusFromTab = false;
if (typeof document !== 'undefined') {
  document.addEventListener(
    'keydown',
    (e) => {
      tabPressed = e.key === 'Tab';
    },
    true,
  );
  // A Tab that left the page doesn't count for the click that comes back to it.
  document.addEventListener(
    'pointerdown',
    () => {
      tabPressed = false;
    },
    true,
  );
  document.addEventListener(
    'focusin',
    () => {
      focusFromTab = tabPressed;
      tabPressed = false;
    },
    true,
  );
}

/**
 * A styled tooltip for a button: it shows after the pointer rests on the button for a moment, or at once
 * when the user tabs onto the button (not when the page moves focus there), and hides on leave, blur or Escape. The button sits in a wrapper
 * that takes the hover, so a disabled button (which some browsers give no pointer events) still shows it.
 * The tooltip floats over the page (no layout shift) and is kept inside the window.
 */
export function Tooltip({ text, keys, keysLabel, hint, children, className, tap = false, lazy = false }: TooltipProps) {
  const id = useId();
  const wrapRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<CSSProperties>({ left: 0, top: 0 });

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const show = () => {
    clearTimer();
    setOpen(true);
  };
  const hide = () => {
    clearTimer();
    setOpen(false);
  };
  useEffect(() => clearTimer, []);

  // Escape dismisses it without moving focus; the key still reaches whatever else listens (a dialog).
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // A tapped-open tooltip closes on a tap anywhere else.
  useEffect(() => {
    if (!open || !tap) return;
    const onPointerDown = (e: globalThis.PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) hide();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, tap]);

  // Below the button, or above it when there's no room below, and never past the window's edges.
  useLayoutEffect(() => {
    if (!open) return;
    const anchor = wrapRef.current?.getBoundingClientRect();
    const tip = tipRef.current?.getBoundingClientRect();
    if (!anchor || !tip) return;
    const maxLeft = Math.max(EDGE, window.innerWidth - tip.width - EDGE);
    const left = Math.min(maxLeft, Math.max(EDGE, anchor.left + anchor.width / 2 - tip.width / 2));
    const below = anchor.bottom + GAP;
    const top = below + tip.height + EDGE <= window.innerHeight ? below : Math.max(EDGE, anchor.top - GAP - tip.height);
    setPlace({ left, top });
  }, [open, text, hint]);

  if (text === null) return <span className={['tip', className].filter(Boolean).join(' ')}>{children}</span>;

  const present = open || !lazy;
  const describedBy = [children.props['aria-describedby'], present && id].filter(Boolean).join(' ') || undefined;
  return (
    <span
      ref={wrapRef}
      className={['tip', className].filter(Boolean).join(' ')}
      onPointerEnter={(e: PointerEvent) => {
        if (e.pointerType === 'touch') return;
        clearTimer();
        timer.current = setTimeout(show, TOOLTIP_DELAY_MS);
      }}
      onPointerLeave={(e: PointerEvent) => {
        // A finger leaves as it lifts; a tapped-open tooltip stays until the next tap.
        if (tap && e.pointerType !== 'mouse') return;
        hide();
      }}
      onPointerDown={(e: PointerEvent) => {
        if (tap && e.pointerType !== 'mouse') {
          if (open) hide();
          else show();
          return;
        }
        hide();
      }}
      onFocus={() => {
        if (focusFromTab) show();
      }}
      onBlur={hide}
    >
      {cloneElement(children, { 'aria-describedby': describedBy })}
      {present &&
        createPortal(
          <div ref={tipRef} id={id} role="tooltip" className="tooltip" hidden={!open} style={place}>
            <span className="tooltip-label">
              {keysLabel || (keys && keys.length > 0) ? <HotkeyHint action={text} keys={keys} keysLabel={keysLabel} /> : text}
            </span>
            {hint && <span className="tooltip-hint">{hint}</span>}
          </div>,
          document.body,
        )}
    </span>
  );
}
