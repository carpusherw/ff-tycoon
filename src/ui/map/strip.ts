/** A stretch of the phone's map strip, in px from the map's left end. */
export interface Span {
  left: number;
  right: number;
}

/** A pin on the strip: its head, and the head together with its label. */
export interface StripPin {
  head: Span;
  whole: Span;
}

export interface StripScrollInput {
  /** Where the strip would scroll on its own: the office centred, kept to [0, max]. */
  centred: number;
  /** The office's pin; its head always stays on screen. */
  office: StripPin;
  /** Pins to bring onto the screen too, as many as fit. */
  keep: readonly StripPin[];
  /** The strip's visible width. */
  view: number;
  /** The strip's furthest scroll (its scroll width less `view`). */
  max: number;
  /** Room wanted between a pin and the strip's edge, so it isn't cut. */
  margin: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

/** Where the strip scrolls, and whether that shows the office's head and every kept pin's head together. */
export interface StripView {
  left: number;
  fits: boolean;
}

/** A closed range of scroll positions; empty when `lo > hi`. */
interface Range {
  lo: number;
  hi: number;
}

/**
 * Where the strip scrolls so the office and as many of `keep` as possible are on screen. Ranked in order: the kept
 * pins' heads on screen, the office clear of the edges, the kept heads clear of the edges, then whole pins (labels
 * too) on screen and clear of the edges. So the margin is given up before a pin is. Of the best positions it takes
 * the one closest to `centred`, so nothing moves when everything is already in view. The office's head never leaves
 * the screen.
 *
 * The positions that show a span (with or without the margin) form a range, so the best positions are where the
 * most of these ranges overlap: a set bounded by range ends, 0 and `max`. The best position closest to `centred` is
 * `centred` itself or one of those bounds, so trying each finds it exactly. It fits when that position shows every
 * kept head: no other position does better.
 */
export function stripScroll({ centred, office, keep, view, max, margin }: StripScrollInput): StripView {
  const range = (s: Span, pad: number): Range => ({ lo: s.right + pad - view, hi: s.left - pad });
  const holds = (r: Range, left: number) => left >= r.lo && left <= r.hi;
  const officeShown = range(office.head, 0);
  const pins = [office, ...keep];
  const tiers: Range[][] = [
    keep.map((p) => range(p.head, 0)),
    [range(office.head, margin)],
    keep.map((p) => range(p.head, margin)),
    pins.map((p) => range(p.whole, 0)),
    pins.map((p) => range(p.whole, margin)),
  ];
  const home = clamp(centred, 0, max);
  const bounds = [officeShown, ...tiers.flat()].flatMap((r) => [r.lo, r.hi]);
  let best: { left: number; score: number[] } | null = null;
  for (const left of [home, 0, max, ...bounds].map((l) => clamp(l, 0, max))) {
    if (!holds(officeShown, left)) continue;
    const score = tiers.map((rs) => rs.filter((r) => holds(r, left)).length);
    const diff = best ? score.findIndex((v, i) => v !== best!.score[i]) : -1;
    const better =
      best === null ||
      (diff >= 0 ? score[diff] > best.score[diff] : Math.abs(left - home) < Math.abs(best.left - home));
    if (better) best = { left, score };
  }
  if (!best) return { left: home, fits: keep.length === 0 };
  return { left: best.left, fits: best.score[0] === keep.length };
}
