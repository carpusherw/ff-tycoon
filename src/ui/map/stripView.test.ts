import { PORTS, type PortId } from '../../rules/world';
import css from '../styles.css?raw';
import { HEAD_RADIUS, HEAD_RISE, laptopViewTop } from './hits';
import { MAP_VIEW, STRIP_PIN_SCALE, STRIP_VIEW } from './labels';
import { project } from './projection';

/** The declarations of the stylesheet's first rule for exactly `selector`. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\>]/g, '\\$&');
  const body = css.match(new RegExp(`(?:^|[}/])\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1];
  if (body === undefined) throw new Error(`no rule for ${selector}`);
  return body;
}

/** A length in px declared in `selector`'s rule. */
function px(selector: string, prop: string): number {
  const value = rule(selector).match(new RegExp(`(?:^|[;\\s])${prop}:\\s*(-?[\\d.]+)px`))?.[1];
  if (value === undefined) throw new Error(`no ${prop} in px for ${selector}`);
  return Number(value);
}

/**
 * The phone strip at a screen size: its map's width and height, and px per map unit, as the stylesheet draws it. The
 * rule gives the width twice, in vh for an older browser and then in svh, the one a browser that knows it keeps; on a
 * screen whose bars don't move the two are one length, so both must carry the same numbers. The height is the window's.
 */
function strip(width: number, height: number) {
  const widths = [...rule('.map-strip .world-map').matchAll(/width:\s*min\(([\d.]+)vw,\s*([\d.]+)(s?vh)\)/g)];
  expect(widths.map((m) => m[3])).toEqual(['vh', 'svh']);
  expect(widths[1].slice(1, 3)).toEqual(widths[0].slice(1, 3));
  const [, vw, vh] = widths[1];
  const w = Math.min((Number(vw) * width) / 100, (Number(vh) * height) / 100);
  const s = w / STRIP_VIEW.w;
  return { w, h: STRIP_VIEW.h * s, s };
}

/** Where the ticker ends, in px below the strip's top edge: it is placed from the card's padding edge. */
function tickerBottom(): number {
  const ticker = '.map-card.is-compact > .news-ticker';
  return px(ticker, 'top') + px(ticker, 'height') - px('.map-card.is-compact', 'padding');
}

const PHONES = [
  [375, 667],
  [390, 844],
] as const;

describe('the phone strip', () => {
  it.each(PHONES)('is as tall as before at %s × %s, with its pins as big on screen', (width, height) => {
    const { h, s } = strip(width, height);
    // 57.6% of the screen's width, but never over 40% of its height.
    expect(h).toBeCloseTo(Math.min(0.576 * width, 0.4 * height), 1);
    // The pins were drawn 1.8 times their laptop size on a 360-unit-tall view; on screen they keep that size.
    expect(STRIP_PIN_SCALE * s).toBeCloseTo((1.8 * h) / MAP_VIEW.h, 5);
  });

  it.each(PHONES)("keeps every port's pin head clear of the news ticker at %s × %s", (width, height) => {
    const { s } = strip(width, height);
    const below = tickerBottom();
    const covered = (Object.keys(PORTS) as PortId[]).filter((port) => {
      const [, y] = project(PORTS[port].lon, PORTS[port].lat);
      const headTop = (y - (HEAD_RISE + HEAD_RADIUS) * STRIP_PIN_SCALE - STRIP_VIEW.y) * s;
      return headTop < below;
    });
    expect(covered).toEqual([]);
  });

  it.each(PHONES)('leaves the southern ports as much room above the ships tag and legend at %s × %s', (width, height) => {
    const { h, s } = strip(width, height);
    for (const port of ['DUR', 'SYD', 'SSZ'] as const) {
      const [, y] = project(PORTS[port].lon, PORTS[port].lat);
      const before = (MAP_VIEW.y + MAP_VIEW.h - y) * (h / MAP_VIEW.h);
      const now = (STRIP_VIEW.y + STRIP_VIEW.h - y) * s;
      expect(now, port).toBeGreaterThan(before - 0.5);
    }
  });
});

/**
 * Narrow laptop windows (769 to 1023 px wide). The map's width at each window size and where the ticker starts across
 * it (in px from the map's left edge, in English and in Chinese, whose shorter ships tag lets it start further left)
 * were measured in the browser: the ticker's left edge follows the tag, which only the page can lay out. So these
 * numbers are a snapshot, and the real guard is the e2e check that clicks a pin under the ticker at 800×700
 * (e2e/layout.spec.ts). What the stylesheet fixes, the card's padding and the ticker's top, height and right edge,
 * is read from it below.
 */
const NARROW_LAPTOPS = [
  [800, 428],
  [900, 528],
  [1023, 651],
] as const;
const TICKER_LEFT = { en: 148, zh: 138 };

/** A length in px a custom property of the stylesheet's root is set to. */
function token(name: string): number {
  const value = css.match(new RegExp(`\\s${name}:\\s*(-?[\\d.]+)px;`))?.[1];
  if (value === undefined) throw new Error(`no ${name} in px`);
  return Number(value);
}

/** The laptop card's padding: the map starts that far inside it, and the ticker is placed from its padding edge. */
function cardPadding(): number {
  const [, name] = rule('.map-card').match(/padding:\s*var\((--[\w-]+)\)/)!;
  return token(name);
}

describe('the laptop map in a narrow window', () => {
  const pad = cardPadding();
  // In px from the map's top-left corner: the ticker is placed from the card's padding edge, `pad` outside the map.
  const bottom = px('.map-card > .news-ticker', 'top') + px('.news-ticker', 'height') - pad;
  const right = (width: number) => width + pad - px('.map-card > .news-ticker', 'right');

  it.each(NARROW_LAPTOPS)(
    "reaches high enough at %s px that no port's pin head lies under the news ticker, taking at most 16 px more",
    (_window, width) => {
      const s = width / MAP_VIEW.w;
      for (const left of Object.values(TICKER_LEFT)) {
        const top = laptopViewTop({ left, right: right(width), bottom }, s);
        expect(top).toBeLessThanOrEqual(MAP_VIEW.y);
        // The map keeps its width and grows taller by the extra view.
        expect((MAP_VIEW.y - top) * s).toBeLessThanOrEqual(16);
        const covered = (Object.keys(PORTS) as PortId[]).filter((port) => {
          const [x, y] = project(PORTS[port].lon, PORTS[port].lat);
          const underSpan = (x + HEAD_RADIUS) * s > left && (x - HEAD_RADIUS) * s < right(width);
          return underSpan && (y - (HEAD_RISE + HEAD_RADIUS) - top) * s < bottom;
        });
        expect(covered, `ticker from ${left} px`).toEqual([]);
      }
    },
  );

  it('reaches no higher than it must: barely at 1023 px, and not at all where nothing is covered', () => {
    expect(MAP_VIEW.y - laptopViewTop({ left: TICKER_LEFT.en, right: right(651), bottom }, 651 / 1000)).toBeLessThan(3);
    // A ticker clear of every port's head leaves the view as it is.
    expect(laptopViewTop({ left: 148, right: 880, bottom: 2 }, 0.908)).toBe(MAP_VIEW.y);
  });
});
