import { PORTS, type PortId } from '../../rules/world';
import css from '../styles.css?raw';
import { HEAD_RADIUS, HEAD_RISE } from './hits';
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

/** The phone strip at a screen size: its map's width and height, and px per map unit, as the stylesheet draws it. */
function strip(width: number, height: number) {
  const [, vw, vh] = rule('.map-strip .world-map').match(/width:\s*min\(([\d.]+)vw,\s*([\d.]+)vh\)/)!;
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
