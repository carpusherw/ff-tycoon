import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { GuideTargetId } from '../../rules/guidance';
import type { HotkeyMap } from '../useHotkeys';
import { useModalKeys } from '../useModalKeys';

/** Marks an element as a guide target: bubbles that name `id` outline it. */
export const guideAttr = (id: GuideTargetId) => ({ 'data-guide': id });

export interface GuideBubbleProps {
  /** Every match of `[data-guide="<id>"]` is outlined; the first match anchors the arrow. */
  targets: readonly GuideTargetId[];
  /** The dialog's accessible name. */
  label: string;
  /** The text. */
  children: ReactNode;
  /** The buttons; the first takes focus. */
  actions: ReactNode;
  onEscape: () => void;
  /** The bubble's own keys, through `useModalKeys`. */
  keys?: HotkeyMap;
  /** Clicks reach the anchor (tour step 6) and nothing else. */
  passThrough?: boolean;
  /** Called after the bubble closes when the element focused before it is gone. */
  onClosed?: () => void;
  /** A selector for more the bubble keeps clear of, as of its targets, but without an outline. */
  avoid?: string;
  /** Wider, for a longer text: fewer lines, so it fits in less height. */
  wide?: boolean;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
type Side = 'top' | 'bottom' | 'left' | 'right';
interface Ring extends Box {
  radius: number;
  round: boolean;
}
interface Layout {
  width: number;
  height: number;
  rings: Ring[];
  /** The dimming: the screen, with a hole per target. */
  dim: string;
  /** With `passThrough`: the screen with one hole, the anchor's, where clicks go through. */
  catcher: string | null;
  /** Null: no target on screen, so the bubble sits in the middle without an arrow. */
  bubble: { x: number; y: number; side: Side; ax: number; ay: number } | null;
}

/** Room kept from the screen's edges, and between the bubble and the outline. */
const EDGE = 10;
const GAP = 14;
/** How far an outline sits outside its target (a map pin's, a little less). */
const PAD = 5;
const PIN_PAD = 3;
/** The arrow never comes closer than this to the bubble's corners. */
const ARROW_INSET = 26;

const grow = (r: Box, p: number): Box => ({ x: r.x - p, y: r.y - p, w: r.w + 2 * p, h: r.h + 2 * p });
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const round1 = (v: number) => Math.round(v * 10) / 10;
function roundRect({ x, y, w, h }: Box, radius: number): string {
  const r = round1(Math.min(radius, w / 2, h / 2));
  [x, y, w, h] = [x, y, w, h].map(round1);
  return `M${x + r},${y}H${x + w - r}A${r},${r} 0 0 1 ${x + w},${y + r}V${y + h - r}A${r},${r} 0 0 1 ${x + w - r},${y + h}H${x + r}A${r},${r} 0 0 1 ${x},${y + h - r}V${y + r}A${r},${r} 0 0 1 ${x + r},${y}Z`;
}
const rectPath = ({ x, y, w, h }: Box) => `M${round1(x)},${round1(y)}h${round1(w)}v${round1(h)}h${round1(-w)}Z`;

/**
 * Where a bubble of `bw` × `bh` goes around `a` on a `width` × `height` screen: the side with the most room that
 * fits it and covers none of `others`; failing that, the side with the most room, which still leaves `a` clear as
 * far as the screen allows: the bubble never leaves the screen, so it may cover the edge of a target too big for it.
 * With `near`, a side that doesn't fit counts too when the bubble, kept on screen, still covers none of `others`.
 */
function placeAround(a: Box, bw: number, bh: number, width: number, height: number, others: Box[], near = false) {
  const room: Record<Side, number> = {
    bottom: height - (a.y + a.h) - GAP - EDGE,
    top: a.y - GAP - EDGE,
    right: width - (a.x + a.w) - GAP - EDGE,
    left: a.x - GAP - EDGE,
  };
  const at = (side: Side) => {
    if (side === 'bottom' || side === 'top') {
      const x = clamp(a.x + a.w / 2 - bw / 2, EDGE, width - bw - EDGE);
      const y = clamp(side === 'bottom' ? a.y + a.h + GAP : a.y - GAP - bh, EDGE, height - bh - EDGE);
      return { x, y, w: bw, h: bh, fits: room[side] >= bh };
    }
    const y = clamp(a.y + a.h / 2 - bh / 2, EDGE, height - bh - EDGE);
    const x = clamp(side === 'right' ? a.x + a.w + GAP : a.x - GAP - bw, EDGE, width - bw - EDGE);
    return { x, y, w: bw, h: bh, fits: room[side] >= bw };
  };
  const sides = (Object.keys(room) as Side[]).sort((p, q) => room[q] - room[p]);
  const clear = sides.find((s) => {
    const p = at(s);
    return (p.fits || near) && !others.some((r) => overlaps(r, p));
  });
  const side = clear ?? sides[0];
  return { ...at(side), side, clear: clear !== undefined };
}

/**
 * How `r`, an element's box, sits within every ancestor that clips its overflow (the phone's map strip, a list that
 * scrolls): `none` when it's scrolled wholly out of sight, `part` when it's cut, else `whole`.
 */
function shown(el: Element, r: DOMRect): 'whole' | 'part' | 'none' {
  let { left, top, right, bottom } = r;
  for (let a = el.parentElement; a; a = a.parentElement) {
    const style = getComputedStyle(a);
    const clipsX = style.overflowX !== 'visible';
    const clipsY = style.overflowY !== 'visible';
    if (!clipsX && !clipsY) continue;
    const c = a.getBoundingClientRect();
    if (clipsX) [left, right] = [Math.max(left, c.left), Math.min(right, c.right)];
    if (clipsY) [top, bottom] = [Math.max(top, c.top), Math.min(bottom, c.bottom)];
  }
  if (right < left || bottom < top) return 'none';
  return left > r.left || right < r.right || top > r.top || bottom < r.bottom ? 'part' : 'whole';
}

/** Finds the targets on screen and works out the outline, the dimming and the bubble's place. */
function measure(targets: readonly GuideTargetId[], bubble: HTMLElement, width: number, height: number, pass: boolean,
  avoid: string | undefined): Layout {
  const found: { id: GuideTargetId; box: Box; radius: number; pin: boolean }[] = [];
  for (const id of targets) {
    for (const el of document.querySelectorAll(`[data-guide="${id}"]`)) {
      const r = el.getBoundingClientRect();
      const pin = id === 'agentPin';
      // A target scrolled out of sight gets no outline; nor does a pin cut at its strip's edge, whose round ring
      // would hang outside the strip.
      const seen = shown(el, r);
      if (seen === 'none' || (pin && seen === 'part')) continue;
      const pad = pin ? PIN_PAD : PAD;
      const corner = parseFloat(getComputedStyle(el).borderTopLeftRadius);
      const radius = pin ? 999 : Math.min(26, (Number.isFinite(corner) ? corner : 12) + pad);
      found.push({ id, box: grow({ x: r.left, y: r.top, w: r.width, h: r.height }, pad), radius, pin });
    }
  }
  const screen = `M0,0H${width}V${height}H0Z`;
  // The pins sit inside the lit map, so they get no hole of their own when the map is outlined too.
  const map = found.some((f) => f.id === 'map');
  const dim = screen + found.filter((f) => !f.pin || !map).map((f) => roundRect(f.box, f.radius)).join('');
  const rings = found.map(({ box, radius, pin }): Ring => {
    if (!pin) return { ...box, radius, round: false };
    const s = Math.max(box.w, box.h);
    return { x: box.x + box.w / 2 - s / 2, y: box.y + box.h / 2 - s / 2, w: s, h: s, radius: s / 2, round: true };
  });
  const anchor = found[0]?.box ?? null;
  const catcher = pass ? screen + (anchor ? rectPath(anchor) : '') : null;
  if (!anchor) return { width, height, rings, dim, catcher, bubble: null };

  const bw = bubble.offsetWidth;
  const bh = bubble.offsetHeight;
  const others = found.map((f) => f.box);
  for (const el of avoid ? document.querySelectorAll(avoid) : []) {
    const r = el.getBoundingClientRect();
    others.push({ x: r.left, y: r.top, w: r.width, h: r.height });
  }
  let pick = placeAround(anchor, bw, bh, width, height, others);
  if (!pick.clear) {
    // No side of the anchor leaves every target uncovered: sit beside all of them, still pointing at the anchor.
    const x = Math.min(...others.map((r) => r.x));
    const y = Math.min(...others.map((r) => r.y));
    const all = { x, y, w: Math.max(...others.map((r) => r.x + r.w)) - x, h: Math.max(...others.map((r) => r.y + r.h)) - y };
    const around = placeAround(all, bw, bh, width, height, others);
    // Failing that, nearer them than the gap if the screen is short, as long as that still covers none of them.
    const near = around.clear ? around : placeAround(all, bw, bh, width, height, others, true);
    if (near.clear) pick = near;
  }
  return {
    width,
    height,
    rings,
    dim,
    catcher,
    bubble: {
      x: round1(pick.x),
      y: round1(pick.y),
      side: pick.side,
      ax: round1(clamp(anchor.x + anchor.w / 2 - pick.x, ARROW_INSET, bw - ARROW_INSET)),
      ay: round1(clamp(anchor.y + anchor.h / 2 - pick.y, ARROW_INSET, bh - ARROW_INSET)),
    },
  };
}

const sameLayout = (a: Layout | null, b: Layout) => a !== null && JSON.stringify(a) === JSON.stringify(b);
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The guide's one bubble: a dialog that points at parts of the real screen. Every target is outlined and the rest
 * fades toward the page background; the bubble sits on the side of its anchor with the most room, so it never covers
 * it, and follows resizes and scrolls. The anchor is scrolled into view; with no target on screen the bubble sits in
 * the middle, without an arrow. Focus moves in (to the first action) and stays; Esc calls `onEscape`. Focus goes back
 * where it was when the bubble closes, else to `onClosed`.
 */
export function GuideBubble({ targets, label, children, actions, onEscape, keys, passThrough = false, onClosed, avoid,
  wide = false }: GuideBubbleProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const anchorRef = useRef<Element | null>(null);
  // What had focus as the bubble opened, read before the screen behind it goes inert.
  const [before] = useState(() => {
    const active = document.activeElement;
    return active instanceof HTMLElement && active !== document.body ? active : null;
  });
  const onClosedRef = useRef(onClosed);
  useEffect(() => {
    onClosedRef.current = onClosed;
  });

  useModalKeys(true, bubbleRef, onEscape, keys);

  useEffect(() => {
    (actionsRef.current?.querySelector<HTMLElement>(FOCUSABLE) ?? bubbleRef.current)?.focus({ preventScroll: true });
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true });
      else onClosedRef.current?.();
    };
  }, [before]);

  const key = targets.join(' ');
  // Measured before it's drawn and after every render (a tab switch can bring the target on screen), and again on
  // resizes, scrolls and size changes. A measure that changes nothing sets nothing.
  const update = useRef(() => {});
  update.current = () => {
    const layer = layerRef.current;
    const bubble = bubbleRef.current;
    if (!layer || !bubble) return;
    // A new anchor (the first match) is scrolled into view once: the phone's map strip, a long column.
    const anchor = targets.map((id) => document.querySelector(`[data-guide="${id}"]`)).find((el) => el) ?? null;
    if (anchor !== anchorRef.current) {
      anchorRef.current = anchor;
      anchor?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
    }
    const width = layer.clientWidth || window.innerWidth;
    const height = layer.clientHeight || window.innerHeight;
    const next = measure(targets, bubble, width, height, passThrough, avoid);
    setLayout((prev) => (sameLayout(prev, next) ? prev : next));
  };
  useLayoutEffect(() => update.current());
  useEffect(() => {
    const run = () => update.current();
    window.addEventListener('resize', run);
    window.addEventListener('scroll', run, true);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(run);
    if (bubbleRef.current) ro?.observe(bubbleRef.current);
    for (const id of key.split(' ')) document.querySelectorAll(`[data-guide="${id}"]`).forEach((el) => ro?.observe(el));
    return () => {
      window.removeEventListener('resize', run);
      window.removeEventListener('scroll', run, true);
      ro?.disconnect();
    };
  }, [key]);

  const b = layout?.bubble ?? null;
  const style = b ? ({ left: b.x, top: b.y, '--ax': `${b.ax}px`, '--ay': `${b.ay}px` } as CSSProperties) : undefined;
  const box = layout ? `0 0 ${layout.width} ${layout.height}` : undefined;
  return (
    <div ref={layerRef} className={passThrough ? 'guide-layer is-pass' : 'guide-layer'}>
      <svg className="guide-dim" viewBox={box} aria-hidden="true">
        <path d={layout?.dim ?? ''} />
        {passThrough && layout?.catcher && <path className="guide-catch" d={layout.catcher} />}
      </svg>
      {layout?.rings.map((r, i) => (
        <span
          key={i}
          className={r.round ? 'guide-ring is-round' : 'guide-ring'}
          style={{ left: `${round1(r.x)}px`, top: `${round1(r.y)}px`, width: `${round1(r.w)}px`, height: `${round1(r.h)}px`, borderRadius: r.round ? '50%' : `${r.radius}px` }}
        />
      ))}
      <div
        ref={bubbleRef}
        className={['card guide-bubble', !b && 'is-centered', wide && 'is-wide'].filter(Boolean).join(' ')}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        data-side={b?.side}
        style={style}
      >
        <div className="guide-text">{children}</div>
        <div ref={actionsRef} className="guide-actions">
          {actions}
        </div>
        {b && <span className="guide-arrow" aria-hidden="true" />}
      </div>
    </div>
  );
}
