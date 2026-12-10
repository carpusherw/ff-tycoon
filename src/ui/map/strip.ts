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

/**
 * Where the strip scrolls so the office and as many of `keep` as possible are on screen. It counts, in order: the
 * office clear of the edges, the kept pins' heads on screen, those clear of the edges, then whole pins (labels too)
 * on screen and clear of the edges. Of the positions that count the most, it takes the one closest to `centred`, so
 * nothing moves when everything is already in view. The office's head never leaves the screen.
 */
export function stripScroll({ centred, office, keep, view, max, margin }: StripScrollInput): number {
  const shows = (s: Span, left: number) => s.left >= left && s.right <= left + view;
  const clear = (s: Span, left: number) => s.left >= left + margin && s.right <= left + view - margin;
  const pins = [office, ...keep];
  const score = (left: number) => [
    clear(office.head, left) ? 1 : 0,
    keep.filter((p) => shows(p.head, left)).length,
    keep.filter((p) => clear(p.head, left)).length,
    pins.filter((p) => shows(p.whole, left)).length,
    pins.filter((p) => clear(p.whole, left)).length,
  ];
  // The best position is where the strip stands now or one that just clears some pin's edge.
  const edges = pins.flatMap((p) => [p.head, p.whole]).flatMap((s) => [s.left - margin, s.right + margin - view]);
  let best: { left: number; score: number[] } | null = null;
  for (const left of [centred, ...edges].map((l) => clamp(l, 0, max))) {
    if (!shows(office.head, left)) continue;
    const s = score(left);
    const diff = best ? s.findIndex((v, i) => v !== best!.score[i]) : -1;
    const better =
      best === null ||
      (diff >= 0 ? s[diff] > best.score[diff] : Math.abs(left - centred) < Math.abs(best.left - centred));
    if (better) best = { left, score: s };
  }
  return best?.left ?? clamp(centred, 0, max);
}
