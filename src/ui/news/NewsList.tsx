import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react';
import { useT } from '../../i18n/I18nProvider';
import type { GameState } from '../../rules/types';
import { useOpenPopover } from '../openPopovers';
import { Tooltip } from '../Tooltip';
import { POPOVER_EDGE, POPOVER_GAP } from '../Upgrades';
import { useBackdropDismiss } from '../useBackdropDismiss';
import { useModalKeys } from '../useModalKeys';
import { visibleBox } from '../visibleBox';
import { newsGroups, type NewsRow } from './newsLines';

export interface NewsListProps {
  state: GameState;
  open: boolean;
  /** Under the ticker on the laptop; a modal bottom sheet on the phone. */
  variant: 'popover' | 'sheet';
  /** The ticker, which the popover hangs from and focus goes back to. */
  tickerRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  /** A row was clicked: its event's id, to open its card again, or null for a GoFreight launch. */
  onOpen: (eventId: string | null) => void;
}

/**
 * The news list (§12): what's coming, with its first day and the days until then, and what's happening now, with its
 * effect and timing. It never holds the clock. On the laptop it's a popover under the ticker, like a department's
 * upgrades list: cards and the year report wait for it, and Esc or a click anywhere else closes it. On the phone it's
 * a bottom sheet, a modal like a department's Upgrades sheet. N opens and closes it (the screen's key, and the
 * sheet's own while it's open). Each row is a button: an event's opens its card again, a launch's the Software
 * screen; the screen closes the list as it does. Renders nothing while closed.
 */
export function NewsList({ variant, ...props }: NewsListProps) {
  return variant === 'sheet' ? <NewsSheet {...props} /> : <NewsPopover {...props} />;
}

type PartProps = Omit<NewsListProps, 'variant'>;

function NewsPopover({ state, open, tickerRef, onClose, onOpen }: PartProps) {
  const { t } = useT();
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = () => {
    onClose();
    tickerRef.current?.focus({ preventScroll: true });
  };
  useOpenPopover(open, onClose);
  // Under the ticker, from its left end, kept inside the screen; a list taller than the room left scrolls. Placed
  // again whenever the ticker moves.
  const [place, setPlace] = useState<CSSProperties>({ visibility: 'hidden' });
  useLayoutEffect(() => {
    const pop = ref.current;
    const ticker = tickerRef.current;
    if (!open || !pop || !ticker) return;
    const measure = () => {
      const anchor = ticker.getBoundingClientRect();
      const room = visibleBox(pop);
      const top = anchor.bottom + POPOVER_GAP;
      const left = Math.max(room.left + POPOVER_EDGE, Math.min(anchor.left, room.right - POPOVER_EDGE - pop.offsetWidth));
      const maxHeight = Math.max(0, Math.floor(room.bottom - POPOVER_EDGE - top));
      setPlace((prev) =>
        prev.top === top && prev.left === left && prev.maxHeight === maxHeight ? prev : { top, left, maxHeight },
      );
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    // The ticker also moves without a resize or a scroll: the pause banner coming above the map pushes it down.
    let at = '';
    let frame = 0;
    const follow = () => {
      const r = ticker.getBoundingClientRect();
      const now = `${r.left},${r.bottom}`;
      if (at && now !== at) measure();
      at = now;
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      cancelAnimationFrame(frame);
      setPlace({ visibility: 'hidden' });
    };
  }, [open, tickerRef]);
  // It takes focus once it is placed: hidden while it's measured, it can't take it before.
  const placed = place.visibility !== 'hidden';
  // Whether focus is in the list, so closing it with N or Space (the screen's keys) can give focus back to the ticker,
  // as Esc does, instead of leaving it on the page. Focus a click put elsewhere, or a card that came up, stays.
  const focusInside = useRef(false);
  useEffect(() => {
    if (open) {
      if (placed) ref.current?.focus({ preventScroll: true });
      return;
    }
    const active = document.activeElement;
    if (focusInside.current && (!active || active === document.body || !active.isConnected)) {
      tickerRef.current?.focus({ preventScroll: true });
    }
    focusInside.current = false;
  }, [open, placed, tickerRef]);
  // A click anywhere else closes it; a click on the ticker is the ticker's own (it toggles the list).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !tickerRef.current?.contains(target)) onClose();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open, onClose, tickerRef]);

  if (!open) return null;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    close();
  };
  return (
    <div
      ref={ref}
      className="news-pop"
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      style={place}
      onKeyDown={onKeyDown}
      onFocus={() => (focusInside.current = true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) focusInside.current = false;
      }}
    >
      <h3 id={titleId}>{t('news.title')}</h3>
      <NewsGroups state={state} onOpen={onOpen} />
    </div>
  );
}

function NewsSheet({ state, open, tickerRef, onClose, onOpen }: PartProps) {
  const { t } = useT();
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const wasOpen = useRef(false);
  useModalKeys(open, ref, onClose, { n: onClose });
  const backdrop = useBackdropDismiss(onClose);

  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      ref.current?.focus({ preventScroll: true });
    } else if (wasOpen.current) {
      wasOpen.current = false;
      tickerRef.current?.focus({ preventScroll: true });
    }
  }, [open, tickerRef]);

  if (!open) return null;
  return (
    <div className="dialog-backdrop sheet-backdrop" {...backdrop}>
      <div ref={ref} className="card sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="sheet-head">
          <h2 id={titleId}>{t('news.title')}</h2>
          <Tooltip text={t('pop.close')} keys={['Esc']}>
            <button type="button" className="close" aria-label={t('pop.close')} aria-keyshortcuts="Escape" onClick={onClose}>
              <span aria-hidden="true">✕</span>
            </button>
          </Tooltip>
        </div>
        <NewsGroups state={state} onOpen={onOpen} />
      </div>
    </div>
  );
}

/** "Coming" and "Now", each only when it has rows, each row a button; the quiet line when neither does. */
function NewsGroups({ state, onOpen }: { state: GameState; onOpen: (eventId: string | null) => void }) {
  const i18n = useT();
  const { t } = i18n;
  const { coming, now } = newsGroups(i18n, state);
  if (coming.length === 0 && now.length === 0) return <p className="news-empty">{t('news.quiet')}</p>;
  const group = (title: string, rows: NewsRow[]) =>
    rows.length > 0 && (
      <section className="news-group">
        <h4>{title}</h4>
        <ul className="news-list">
          {rows.map((r) => (
            <li key={r.id}>
              <button type="button" className="news-item" onClick={() => onOpen(r.eventId)}>
                <b>{r.title}</b>
                {(r.detail || r.when) && (
                  <small>
                    {r.detail}
                    {r.detail && r.when && ' · '}
                    {r.when && <span className="is-left">{r.when}</span>}
                  </small>
                )}
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <>
      {group(t('news.coming'), coming)}
      {group(t('news.now'), now)}
    </>
  );
}
