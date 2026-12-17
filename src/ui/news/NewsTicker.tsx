import { forwardRef, useLayoutEffect, useRef, useState } from 'react';
import { useT } from '../../i18n/I18nProvider';
import { guideAttr } from '../guide/GuideBubble';
import { NewDot } from '../guide/NewDot';
import { useMediaQuery } from '../useMediaQuery';
import type { TickerLine } from './newsLines';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
/** How fast the line scrolls, in px a second, whatever its length. */
const SCROLL_SPEED = 40;
/** The slowest a short line loops, in seconds, so one headline doesn't race past. */
const MIN_LOOP = 12;

export interface NewsTickerProps {
  /** The ticker's lines, newest first (`tickerLines`); empty for the quiet line. */
  lines: TickerLine[];
  /** The news list is open. */
  open: boolean;
  /** It has just appeared: it carries the new dot until the list first opens. */
  fresh: boolean;
  /** A click (or N, handled by the screen) opens or closes the news list. */
  onOpen: () => void;
}

/** "Headline · in 10 days", or the headline alone. */
const named = (line: TickerLine) => (line.when ? `${line.text} · ${line.when}` : line.text);

/**
 * The news ticker along the map card's top edge (§12): one button. Its lines scroll past like a TV ticker, two copies
 * side by side so the loop never jumps, and stop while the mouse is over it or it has keyboard focus. Its speed comes
 * from the line's width. With reduced motion it shows the newest line still, with "+N" for the others. With nothing
 * to say it shows the quiet line at the same height. Its name is the newest headline and its timing; it is no live
 * region, since every event opens its own card.
 */
export const NewsTicker = forwardRef<HTMLButtonElement, NewsTickerProps>(function NewsTicker(
  { lines, open, fresh, onOpen },
  ref,
) {
  const { t } = useT();
  const still = useMediaQuery(REDUCED_MOTION);
  const trackRef = useRef<HTMLSpanElement>(null);
  const [seconds, setSeconds] = useState(MIN_LOOP);
  /** The width and loop length the line last scrolled with, to find where it is when they change. */
  const loopRef = useRef<{ width: number; seconds: number } | null>(null);
  /** Where on the loop (a share of it) to take up from once the new loop length is applied. */
  const resumeRef = useRef<number | null>(null);
  const quiet = lines.length === 0;
  const scrolling = !quiet && !still;
  const textKey = lines.map(named).join('\n');

  // Sets both copies' loops to a share of the way along a loop of `length` seconds.
  const resume = (share: number, length: number) => {
    for (const track of trackRef.current?.parentElement?.children ?? []) {
      for (const loop of track.getAnimations?.() ?? []) loop.currentTime = share * length * 1000;
    }
  };

  // One copy's width sets the loop's length, so every line passes at the same speed. When the lines change, the line
  // goes on from the same place (px along it) instead of jumping to where the new loop would put it.
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!scrolling || !track) {
      loopRef.current = null;
      return;
    }
    const measure = () => {
      const width = track.scrollWidth;
      const next = Math.max(MIN_LOOP, width / SCROLL_SPEED);
      const last = loopRef.current;
      loopRef.current = { width, seconds: next };
      const time = track.getAnimations?.()[0]?.currentTime;
      if (last && width > 0 && typeof time === 'number' && (last.width !== width || last.seconds !== next)) {
        const loop = last.seconds * 1000;
        const share = ((((time % loop) / loop) * last.width) % width) / width;
        // The page already runs a loop of this length; otherwise wait until it does.
        if (next === last.seconds) resume(share, next);
        else resumeRef.current = share;
      }
      setSeconds(next);
    };
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(track);
    return () => ro?.disconnect();
  }, [scrolling, textKey]);

  // The new loop length is on the page: take up from the same place.
  useLayoutEffect(() => {
    const share = resumeRef.current;
    if (share === null) return;
    resumeRef.current = null;
    resume(share, seconds);
  }, [seconds]);

  const label = `${t('news.title')}: ${quiet ? t('news.quiet') : named(lines[0])}`;
  const item = (line: TickerLine) => (
    <span key={line.id} className="news-item-line">
      <span className="news-text">{line.text}</span>
      {line.when && <span className="news-when">· {line.when}</span>}
    </span>
  );

  let body;
  if (quiet) {
    body = (
      <span className="news-line">
        <span className="news-text">{t('news.quiet')}</span>
      </span>
    );
  } else if (scrolling) {
    const style = { animationDuration: `${seconds}s` };
    body = (
      <span className="news-line is-scroll">
        <span ref={trackRef} className="news-track" style={style}>
          {lines.map(item)}
        </span>
        <span className="news-track" style={style} aria-hidden="true">
          {lines.map(item)}
        </span>
      </span>
    );
  } else {
    body = <span className="news-line">{item(lines[0])}</span>;
  }

  return (
    <button
      ref={ref}
      type="button"
      className={['news-ticker', quiet && 'is-quiet', fresh && 'has-dot'].filter(Boolean).join(' ')}
      aria-label={label}
      aria-keyshortcuts="N"
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={onOpen}
      {...guideAttr('news')}
    >
      <span className="news-badge">
        <NewsIcon />
        {t('news.title')}
      </span>
      {body}
      {still && lines.length > 1 && <span className="news-more">{t('news.more', { n: lines.length - 1 })}</span>}
      {fresh && <NewDot />}
    </button>
  );
});

/** A folded newspaper, in the badge's text color with the accent's lines. */
function NewsIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">
      <rect x="2.5" y="5" width="15.5" height="14" rx="2" fill="currentColor" />
      <rect x="18.5" y="8" width="3" height="11" rx="1.5" fill="currentColor" opacity=".7" />
      <rect x="5.5" y="8" width="9.5" height="2.2" rx="1" style={{ fill: 'var(--accent)' }} />
      <rect x="5.5" y="12" width="9.5" height="1.6" rx=".8" style={{ fill: 'var(--accent)' }} />
      <rect x="5.5" y="15" width="6" height="1.6" rx=".8" style={{ fill: 'var(--accent)' }} />
    </svg>
  );
}
