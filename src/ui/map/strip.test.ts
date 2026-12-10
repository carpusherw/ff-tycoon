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
const scroll = (keep: StripPin[], office: StripPin = TAIPEI, centred = 75) =>
  stripScroll({ centred, office, keep, view: VIEW, max: MAX, margin: MARGIN });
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
