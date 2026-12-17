import { t, type Lang } from '../../i18n';
import { AGENT_NAMES } from '../../rules/names';
import { PORTS, type PortId } from '../../rules/world';
import {
  COMPACT_MAX_LEADER,
  DEFAULT_OBSTACLES,
  estimateWidth,
  headBox,
  MAP_VIEW,
  MARK,
  markRingBox,
  markStackSize,
  NEWS_OBSTACLE,
  placeMarks,
  pinBubbleSize,
  placeLabels,
  portLabelSize,
  shownShare,
  STRIP_PIN_SCALE,
  STRIP_VIEW,
  type Box,
  type MarkLabel,
  type PinLabel,
} from './labels';
import { project } from './projection';

const ALL = Object.keys(PORTS) as PortId[];
const LONGEST_AGENT = AGENT_NAMES.reduce((a, b) => (b.length > a.length ? b : a));

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const inside = (a: Box, v: Box = MAP_VIEW) => a.x >= v.x && a.y >= v.y && a.x + a.w <= v.x + v.w && a.y + a.h <= v.y + v.h;

/** Every port pinned: the first `offices` as offices, the rest as agents with the longest agent name. */
function allPinned(lang: Lang, k: number, compact: boolean, offices = 1): PinLabel[] {
  return ALL.map((port, i) => {
    const kind = i < offices ? 'office' : 'agent';
    const city = t(lang, PORTS[port].cityKey);
    const sub = compact ? null : kind === 'office' ? t(lang, 'map.office') : LONGEST_AGENT;
    return { port, kind, ...pinBubbleSize(estimateWidth(city, 10 * k), sub ? estimateWidth(sub, 7.5 * k) : 0, sub !== null, k) };
  });
}

/** The obstacles every label must clear: pin heads and the map's corner tags. */
function obstaclesFor(pins: PinLabel[], k: number, compact: boolean): Box[] {
  return [
    ...pins.map((p) => headBox(...project(PORTS[p.port].lon, PORTS[p.port].lat), k)),
    ...(compact ? DEFAULT_OBSTACLES.compact : DEFAULT_OBSTACLES.laptop),
  ];
}

describe('placeLabels', () => {
  it.each<[Lang, number]>([
    ['en', 1],
    ['en', 4],
    ['zh-Hant', 1],
    ['zh-Hans', 4],
  ])('with every port pinned at laptop size, no two labels overlap and all stay inside the map (%s, %i offices)', (lang, offices) => {
    const pins = allPinned(lang, 1, false, offices);
    const placed = placeLabels(pins, [], { compact: false, k: 1 });
    expect(placed).toHaveLength(ALL.length);
    const boxes = placed.map((p) => {
      expect(p.box, p.port).not.toBeNull();
      return p.box!;
    });
    for (const [i, b] of boxes.entries()) {
      expect(inside(b), placed[i].port).toBe(true);
      for (const other of boxes.slice(i + 1)) expect(overlap(b, other), `${placed[i].port} overlaps a label`).toBe(false);
      for (const o of obstaclesFor(pins, 1, false)) expect(overlap(b, o), `${placed[i].port} covers a pin or tag`).toBe(false);
    }
  });

  it('places offices first, then agents, then plain ports', () => {
    const office: PinLabel = { port: 'SIN', kind: 'office', w: 60, h: 22 };
    const agent: PinLabel = { port: 'SGN', kind: 'agent', w: 60, h: 22 };
    const placed = placeLabels([agent, office], [{ port: 'LCH', ...portLabelSize(40, 8) }], { compact: false, k: 1 });
    expect(placed.map((p) => p.port)).toEqual(['SIN', 'SGN', 'LCH']);
    // The office got the first spot, to the right of its pin.
    const [x] = project(PORTS.SIN.lon, PORTS.SIN.lat);
    expect(placed[0].box!.x).toBeGreaterThan(x);
  });

  it('a label placed away from its pin gets a leader line; a close one does not', () => {
    const placed = placeLabels(allPinned('en', 1, false), [], { compact: false, k: 1 });
    expect(placed.some((p) => p.leader !== null)).toBe(true);
    expect(placed.find((p) => p.port === 'SYD')!.leader).toBeNull();
  });

  it('compact placement hides what doesn’t fit instead of overlapping', () => {
    const k = STRIP_PIN_SCALE;
    // Every port pinned, with bubbles far wider than any city name, so the crowds can't all fit.
    const pins = ALL.map((port, i): PinLabel => ({ port, kind: i === 0 ? 'office' : 'agent', w: 220, h: 14 * k }));
    const placed = placeLabels(pins, [], { compact: true, k });
    const shown = placed.filter((p) => p.box !== null);
    expect(shown.length).toBeLessThan(placed.length);
    expect(shown.length).toBeGreaterThan(0);
    // A laptop would place every one of them, even overlapping.
    expect(placeLabels(pins, [], { compact: false, k }).every((p) => p.box !== null)).toBe(true);
    for (const [i, p] of shown.entries()) {
      expect(inside(p.box!, STRIP_VIEW), p.port).toBe(true);
      for (const other of shown.slice(i + 1)) expect(overlap(p.box!, other.box!), `${p.port} / ${other.port}`).toBe(false);
      for (const o of obstaclesFor(pins, k, true)) expect(overlap(p.box!, o), `${p.port} covers a pin or tag`).toBe(false);
    }
  });

  it.each<Lang>(['en', 'zh-Hant', 'zh-Hans'])(
    'on the phone strip no label sits farther from its pin than the longest leader (%s, every port pinned, 4 offices)',
    (lang) => {
      const k = STRIP_PIN_SCALE;
      // Agents with the longest agent name: the crowd that once pushed Mumbai's label out past Tokyo.
      const pins = allPinned(lang, k, false, 4);
      const placed = placeLabels(pins, [], { compact: true, k });
      const shown = placed.filter((p) => p.box !== null);
      expect(shown.length).toBeGreaterThan(0);
      expect(shown.length).toBeLessThan(placed.length);
      for (const p of shown) {
        const [x, y] = project(PORTS[p.port].lon, PORTS[p.port].lat);
        const [hx, hy] = [x, y - 15.3 * k];
        const b = p.box!;
        const gap = Math.hypot(Math.max(b.x, Math.min(hx, b.x + b.w)) - hx, Math.max(b.y, Math.min(hy, b.y + b.h)) - hy);
        expect(gap, p.port).toBeLessThanOrEqual(COMPACT_MAX_LEADER);
        if (p.leader) expect(Math.hypot(p.leader[2] - p.leader[0], p.leader[3] - p.leader[1]), p.port).toBeLessThanOrEqual(COMPACT_MAX_LEADER);
      }
    },
  );

  it('a laptop label may still sit farther out than the phone allows', () => {
    const placed = placeLabels(allPinned('en', 1, false, 4), [], { compact: false, k: 1 });
    const longest = Math.max(...placed.map((p) => (p.leader ? Math.hypot(p.leader[2] - p.leader[0], p.leader[3] - p.leader[1]) : 0)));
    expect(longest).toBeGreaterThan(COMPACT_MAX_LEADER);
  });

  it('plain port names clear pins and each other, and keep a spot on a laptop', () => {
    const pins: PinLabel[] = [{ port: 'TPE', kind: 'office', w: 70, h: 22 }];
    const plain = ALL.filter((p) => p !== 'TPE').map((port) => ({ port, ...portLabelSize(estimateWidth(t('en', PORTS[port].cityKey), 8), 8) }));
    const placed = placeLabels(pins, plain, { compact: false, k: 1 });
    const boxes = placed.map((p) => p.box!);
    expect(boxes.every(Boolean)).toBe(true);
    for (const [i, b] of boxes.entries()) {
      for (const other of boxes.slice(i + 1)) expect(overlap(b, other), `${placed[i].port}`).toBe(false);
    }
  });
});

describe('placeMarks', () => {
  /**
   * A marker on every canal and strait, on Rotterdam with two events and on Singapore: more at once than a run
   * brings, round the most crowded corners of the map.
   */
  function crowd(k: number): MarkLabel[] {
    const gates: [string, [number, number]][] = [
      ['suez', [32.475, 30.725]],
      ['redSea', [42.675, 13.55]],
      ['malacca', [100.6, 3.2]],
      ['panama', [-79.65, 9.1]],
    ];
    const mark = (key: string, [x, y]: [number, number], widths: number[]) => ({ key, x, y, ...markStackSize(widths, k) });
    return [
      ...gates.map(([key, [lon, lat]]) => mark(key, project(lon, lat), [140])),
      mark('RTM', project(PORTS.RTM.lon, PORTS.RTM.lat), [110, 170]),
      mark('SIN', project(PORTS.SIN.lon, PORTS.SIN.lat), [110]),
    ];
  }
  /** The pins: every port on a laptop; on the phone a Taipei company's starter agents and a few in the crowds. */
  const pinsFor = (compact: boolean): PortId[] =>
    compact ? ['TPE', 'SHA', 'PUS', 'RTM', 'HAM', 'SIN', 'JKT', 'LAX'] : allPinned('en', 1, false, 4).map((p) => p.port);

  it.each<[string, boolean, number]>([
    ['laptop', false, 1],
    ['phone', true, STRIP_PIN_SCALE],
  ])('on the %s, every marker shows near its place, clear of pins, overlays and the other markers', (_name, compact, k) => {
    const marks = crowd(k);
    const pins = pinsFor(compact);
    const obstacles = [...DEFAULT_OBSTACLES[compact ? 'compact' : 'laptop'], NEWS_OBSTACLE[compact ? 'compact' : 'laptop']];
    const placed = placeMarks(marks, pins, [], { compact, k, obstacles });
    expect(placed.map((p) => p.key)).toEqual(marks.map((m) => m.key));
    const view = compact ? STRIP_VIEW : MAP_VIEW;
    const heads = pins.map((p) => headBox(...project(PORTS[p].lon, PORTS[p].lat), k));
    const rings = marks.map((m) => markRingBox(m.x, m.y, k));
    for (const [i, p] of placed.entries()) {
      expect(p.box.w).toBe(marks[i].w);
      expect(p.box.h).toBe(marks[i].h);
      expect(inside(p.box, view), p.key).toBe(true);
      // On the phone strip, short of room near its place, a stack may lie over another marker's ring (the map draws
      // every ring above every tag), never over its own.
      const keepOff = compact ? [...heads, rings[i], ...obstacles] : [...heads, ...rings, ...obstacles];
      for (const o of keepOff) expect(overlap(p.box, o), `${p.key} covers something`).toBe(false);
      for (const other of placed.slice(i + 1)) expect(overlap(p.box, other.box), `${p.key} / ${other.key}`).toBe(false);
      // The leader runs from the ring's centre to the tag; on the phone strip no farther than a label's may.
      expect(p.leader.slice(0, 2)).toEqual([marks[i].x, marks[i].y]);
      if (compact) expect(Math.hypot(p.leader[2] - p.leader[0], p.leader[3] - p.leader[1]), p.key).toBeLessThanOrEqual(COMPACT_MAX_LEADER);
    }
  });

  it('a marker goes beside its place, as the mockup draws it: right and up when that is free', () => {
    const [x, y] = project(32.475, 30.725);
    const [p] = placeMarks([{ key: 'suez', x, y, ...markStackSize([120], 1) }], [], [], { compact: false, k: 1 });
    expect(p.box.x).toBeGreaterThan(x);
    expect(p.box.y + p.box.h).toBeLessThan(y);
    expect(Math.hypot(p.box.x - x, p.box.y + p.box.h / 2 - y)).toBeLessThan(30);
  });

  it('a stack of tags is as tall as its lines with a gap between them, and as wide as the widest', () => {
    expect(markStackSize([80, 120], 1)).toEqual({ w: 120 + 25, h: 16 * 2 + 3 });
    expect(markStackSize([80], 2)).toEqual({ w: 80 + 50, h: 32 });
  });

  describe('with no spot clear of every pin, a stack still leaves half of each pin head showing', () => {
    const ALL_PINS = Object.keys(PORTS) as PortId[];
    const head = (p: PortId, k: number) => headBox(...project(PORTS[p].lon, PORTS[p].lat), k);
    const obstaclesOf = (compact: boolean) => [...DEFAULT_OBSTACLES[compact ? 'compact' : 'laptop'], NEWS_OBSTACLE[compact ? 'compact' : 'laptop']];
    /** The share of each pin's head the stacks leave showing, for the pins they touch. */
    const shares = (placed: readonly { box: Box }[], k: number): Record<string, number> =>
      Object.fromEntries(
        ALL_PINS.map((p) => [p, shownShare(head(p, k), placed.map((m) => m.box))] as const).filter(([, s]) => s < 1),
      );
    /** A marker at a canal or strait, or a port, with its tags' text widths (at pin scale 1). */
    const mark = (key: string, [lon, lat]: [number, number], widths: number[], k: number): MarkLabel => {
      const [x, y] = project(lon, lat);
      return { key, x, y, ...markStackSize(widths.map((w) => w * k), k) };
    };
    const GATES: Record<string, [number, number]> = {
      suez: [32.475, 30.725],
      redSea: [42.675, 13.55],
      malacca: [100.6, 3.2],
      panama: [-79.65, 9.1],
    };
    /**
     * The busiest the rules allow (a drought and a stuck ship at Panama, an event at each other canal and strait),
     * with an agent at every port, its tags' widths as the map estimates them before the font has loaded.
     */
    const busiest = (k: number): MarkLabel[] => {
      const w = (text: string) => estimateWidth(text, MARK.font);
      return [
        mark('suez', GATES.suez, [w('Suez Canal closed · 7 d')], k),
        mark('panama', GATES.panama, [w('ships wait 3–6 days at Panama Canal · 81 d'), w('Panama Canal closed · 10 d')], k),
        mark('redSea', GATES.redSea, [w('Southern Red Sea closed · 121 d')], k),
        mark('malacca', GATES.malacca, [w('Strait of Malacca closed · 13 d')], k),
      ];
    };

    it('on the phone at the busiest, where the last resort lay Panama\'s stack over Manzanillo\'s whole pin', () => {
      const k = STRIP_PIN_SCALE;
      const placed = placeMarks(busiest(k), ALL_PINS, [], { compact: true, k, obstacles: obstaclesOf(true) });
      for (const [port, share] of Object.entries(shares(placed, k))) expect(share, port).toBeGreaterThanOrEqual(0.5);
      expect(shares(placed, k).ZLO ?? 1).toBeGreaterThanOrEqual(0.5);
    });

    it('counting what the stacks placed before already cover: two stacks never take more than half a head between them', () => {
      // Found by search: a later stack here has spots that each leave half of Busan's head showing by themselves, but
      // with what an earlier stack already covers of it, under a fifth (19.5%).
      const k = STRIP_PIN_SCALE;
      const at = (p: PortId): [number, number] => [PORTS[p].lon, PORTS[p].lat];
      const marks = [
        mark('panama', GATES.panama, [101], k),
        mark('malacca', GATES.malacca, [106], k),
        mark('SIN', at('SIN'), [69], k),
        mark('SHA', at('SHA'), [75, 150], k),
        mark('LAX', at('LAX'), [117], k),
        mark('HAM', at('HAM'), [183], k),
      ];
      const placed = placeMarks(marks, ALL_PINS, [], { compact: true, k, obstacles: obstaclesOf(true) });
      const touched = Object.entries(shares(placed, k));
      expect(touched.length).toBeGreaterThan(0);
      for (const [port, share] of touched) expect(share, port).toBeGreaterThanOrEqual(0.5);
    });

    it('where every stack fits clear of the pins, nothing moves: the busiest on a laptop', () => {
      const placed = placeMarks(busiest(1), ALL_PINS, [], { compact: false, k: 1, obstacles: obstaclesOf(false) });
      expect(placed.map((p) => [p.key, Math.round(p.box.x), Math.round(p.box.y)])).toEqual([
        ['suez', 83, 135],
        ['panama', 576, 233],
        ['redSea', 89, 226],
        ['malacca', 138, 249],
      ]);
      expect(shares(placed, 1)).toEqual({});
    });

    it('a head\'s share showing counts the area under every box once', () => {
      const h: Box = { x: 0, y: 0, w: 10, h: 20 };
      expect(shownShare(h, [])).toBe(1);
      expect(shownShare(h, [{ x: -5, y: -5, w: 30, h: 15 }])).toBe(0.5);
      expect(shownShare(h, [{ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 5, w: 10, h: 10 }])).toBe(0.25);
      expect(shownShare(h, [{ x: 20, y: 0, w: 5, h: 5 }])).toBe(1);
    });
  });

  it('labels placed after the markers keep clear of them', () => {
    const k = 1;
    const marks = crowd(k);
    const pins = allPinned('en', k, false, 4);
    const placedMarks = placeMarks(marks, pins.map((p) => p.port), [], { compact: false, k });
    const markBoxes = [...placedMarks.map((p) => p.box), ...marks.map((m) => markRingBox(m.x, m.y, k))];
    const labels = placeLabels(pins, [], { compact: false, k, obstacles: [...DEFAULT_OBSTACLES.laptop, ...markBoxes] });
    for (const l of labels) {
      for (const b of placedMarks) expect(overlap(l.box!, b.box), `${l.port} on ${b.key}`).toBe(false);
    }
  });
});
