import { stripScroll, type Span, type StripPin } from './strip';

// A 375 px phone: a 340 px window onto a 600 px map, so the strip scrolls from 0 to 260. Taipei's pin is near the
// middle; centred on it, the strip sits at 75.
const VIEW = 340;
const MAX = 260;
const MARGIN = 16;
/** A pin whose head runs from `left` to `left + 18`, and its label on to `labelRight` (none by default). */
const pin = (left: number, labelRight = left + 18): StripPin => ({
  head: { left, right: left + 18 },
  whole: { left, right: Math.max(left + 18, labelRight) },
});
const TAIPEI = pin(236, 300);
const strip = (keep: StripPin[], office: StripPin = TAIPEI, centred = 75) =>
  stripScroll({ centred, office, keep, view: VIEW, max: MAX, margin: MARGIN });
const scroll = (keep: StripPin[], office: StripPin = TAIPEI, centred = 75) => strip(keep, office, centred).left;
/** Whether a span is inside the window at `left`, `MARGIN` from either edge. */
const clear = (s: Span, left: number) => s.left >= left + MARGIN && s.right <= left + VIEW - MARGIN;
/** Whether a span is on screen at all at `left`. */
const shows = (s: Span, left: number) => s.left >= left && s.right <= left + VIEW;

describe('stripScroll', () => {
  it('leaves the strip where it is when everything already fits', () => {
    expect(scroll([])).toBe(75);
    expect(scroll([pin(150, 230), pin(300, 380)])).toBe(75);
  });

  it('scrolls just far enough to bring a pin and its label in, with the margin', () => {
    const west = pin(49, 130);
    expect(scroll([west])).toBe(33);
    expect(clear(west.whole, 33) && clear(TAIPEI.whole, 33)).toBe(true);

    const east = pin(400, 480);
    expect(scroll([east])).toBe(156);
    expect(clear(east.whole, 156) && clear(TAIPEI.whole, 156)).toBe(true);

    const both = [west, pin(300, 340)];
    const left = scroll(both);
    expect([TAIPEI, ...both].every((p) => clear(p.whole, left))).toBe(true);
  });

  it('a label too wide to fit beside the office still brings its pin in', () => {
    const west = pin(49, 420);
    const left = scroll([west]);
    expect(clear(west.head, left) && clear(TAIPEI.head, left)).toBe(true);
  });

  it("when they can't all fit, keeps the office and shows as many pins as it can", () => {
    const keep = [pin(40), pin(100), pin(550)];
    const left = scroll(keep);
    expect(left).toBe(24);
    expect(clear(TAIPEI.whole, left)).toBe(true);
    expect(keep.filter((p) => shows(p.head, left))).toEqual(keep.slice(0, 2));

    // Pins on both sides that each fit alone: the one that needs the smaller move.
    expect(scroll([pin(30), pin(450)])).toBe(14);
    // A pin that can't share the window with the office never pushes it off screen.
    const office = pin(40);
    expect(shows(office.head, scroll([pin(520)], office, 0))).toBe(true);
  });

  it('whenever one position shows the office and every pin, picks one, the closest to centred', () => {
    // The review's case: only 20 shows all three, and the margin can't be kept there.
    const office = { head: { left: 70, right: 80 }, whole: { left: 70, right: 80 } };
    const keep = [20, 110].map((l) => ({ head: { left: l, right: l + 10 }, whole: { left: l, right: l + 10 } }));
    expect(stripScroll({ centred: 25, office, keep, view: 100, max: 100, margin: 16 }).left).toBe(20);
  });

  it('gives up the margin, the office\'s too, before it gives up a pin', () => {
    // Only 40 shows both pins, and there the office's head is inside the margin: the pins win.
    const office = pin(45);
    const keep = [pin(40), pin(362)];
    expect(scroll(keep, office, 0)).toBe(40);
    // A pin's label doesn't count against a head: both heads in, the wide label cut.
    const wide = [pin(40, 420), pin(362)];
    expect(scroll(wide, office, 0)).toBe(40);
  });

  it('fits pins that just fit, at either end of the strip and between', () => {
    // At the left end: heads at 0 and at 322 (ending at the window's right edge), office far from both edges.
    const atZero = [pin(0), pin(322)];
    expect(scroll(atZero, pin(200), 30)).toBe(0);
    // At the right end: heads at 260 and 582, the strip as far right as it goes.
    const atMax = [pin(260), pin(582)];
    expect(scroll(atMax, pin(400), 230)).toBe(MAX);
    // Between: heads 340 px apart edge to edge fit at exactly one position, 100.
    const between = [pin(100), pin(422)];
    expect(scroll(between, pin(250), 80)).toBe(100);
    for (const [keep, left] of [[atZero, 0], [atMax, MAX], [between, 100]] as const) {
      expect(keep.every((p) => shows(p.head, left))).toBe(true);
    }
  });

  it('finds what trying every position finds, on 2,000 made-up strips', () => {
    // A fixed sequence of whole numbers, so every run checks the same strips.
    let n = 7;
    const next = (below: number) => {
      n = (n * 1103515245 + 12345) % 2147483648;
      return n % below;
    };
    const rank = (office: StripPin, keep: StripPin[], left: number) => {
      const on = (s: Span, pad: number) => s.left >= left + pad && s.right <= left + VIEW - pad;
      const pins = [office, ...keep];
      return [
        keep.filter((p) => on(p.head, 0)).length,
        on(office.head, MARGIN) ? 1 : 0,
        keep.filter((p) => on(p.head, MARGIN)).length,
        pins.filter((p) => on(p.whole, 0)).length,
        pins.filter((p) => on(p.whole, MARGIN)).length,
      ];
    };
    for (let i = 0; i < 2000; i++) {
      const office = pin(next(582), 0);
      const keep = Array.from({ length: 1 + next(3) }, () => {
        const left = next(582);
        return pin(left, left + next(120));
      });
      const centred = Math.max(0, Math.min(office.head.left + 9 - VIEW / 2, MAX));
      let best = { left: -1, rank: [] as number[] };
      for (let left = 0; left <= MAX; left++) {
        if (!shows(office.head, left)) continue;
        const r = rank(office, keep, left);
        const d = r.findIndex((v, j) => v !== best.rank[j]);
        const better =
          best.left < 0 || (d >= 0 ? r[d] > best.rank[d] : Math.abs(left - centred) < Math.abs(best.left - centred));
        if (better) best = { left, rank: r };
      }
      const got = strip(keep, office, centred);
      expect(rank(office, keep, got.left), `strip ${i}`).toEqual(best.rank);
      expect(Math.abs(got.left - centred), `strip ${i}`).toBe(Math.abs(best.left - centred));
      // It fits when some position shows the office's head and every kept head.
      expect(got.fits, `strip ${i}`).toBe(best.rank[0] === keep.length);
    }
  });

  it("reports whether the office's head and every kept pin's head fit on screen together", () => {
    // They fit: the scrolled view as today.
    expect(strip([])).toEqual({ left: 75, fits: true });
    expect(strip([pin(49, 130)])).toEqual({ left: 33, fits: true });
    // A pin whose label can't fit beside the office still fits: only heads count.
    expect(strip([pin(49, 420)]).fits).toBe(true);
    // Heads that just fit, the office's at one edge and the pin's at the other; one px further apart, they don't.
    expect(strip([pin(558)])).toEqual({ left: 236, fits: true });
    expect(strip([pin(559)]).fits).toBe(false);
    const east = pin(400);
    expect(strip([pin(78)], east, 245).fits).toBe(true);
    expect(strip([pin(77)], east, 245).fits).toBe(false);
    // Pins on both sides that each fit alone don't fit together.
    expect(strip([pin(30), pin(450)]).fits).toBe(false);
  });

  it('stops at both ends of the strip', () => {
    // An office at the left end: the strip can't scroll past 0, though a pin there sits inside the margin.
    const atZero = scroll([pin(0)], pin(20), 0);
    expect(atZero).toBe(0);
    expect(shows(pin(0).head, atZero)).toBe(true);
    // And at the right end, no further than 260.
    const atMax = scroll([pin(582)], pin(560), 260);
    expect(atMax).toBe(MAX);
    expect(shows(pin(582).head, atMax)).toBe(true);
  });
});
