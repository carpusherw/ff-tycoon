import { PORTS, type PortId } from '../../rules/world';
import { MAP_VIEW, type Box } from './labels';
import { project } from './projection';

/** How the map is drawn on the page: CSS px per map unit, where the view's top left corner is, and the view. */
export interface ViewScale {
  left: number;
  top: number;
  s: number;
  view: Box;
}

/** The view an svg shows: its viewBox. */
function viewOf(svg: SVGSVGElement): Box {
  const [x, y, w, h] = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  return [x, y, w, h].every(Number.isFinite) && w > 0 && h > 0 ? { x, y, w, h } : MAP_VIEW;
}

/** The svg's scale on the page, or null before it's laid out. */
export function viewScale(svg: SVGSVGElement | null): ViewScale | null {
  const r = svg?.getBoundingClientRect();
  if (!svg || !r || r.width <= 0 || r.height <= 0) return null;
  const view = viewOf(svg);
  // preserveAspectRatio="xMidYMid meet": the view is scaled to fit and centred.
  const s = Math.min(r.width / view.w, r.height / view.h);
  return { left: r.left + (r.width - view.w * s) / 2, top: r.top + (r.height - view.h * s) / 2, s, view };
}

/** A point on the page in map units. */
export function toMapPoint({ left, top, s, view }: ViewScale, clientX: number, clientY: number): [number, number] {
  return [view.x + (clientX - left) / s, view.y + (clientY - top) / s];
}

/** A point in map units on the page. */
export function toPagePoint({ left, top, s, view }: ViewScale, x: number, y: number): [number, number] {
  return [left + (x - view.x) * s, top + (y - view.y) * s];
}

/**
 * Hit circle radius in map units, before the map is measured: 36 across on a laptop and 62 on the phone strip (about
 * 33 px on a 375 px phone).
 */
export const HIT_RADIUS = { laptop: 18, compact: 31 } as const;

/** The smallest a hit circle may be across on the page, in CSS px. */
export const MIN_HIT_PX = 32;

/**
 * The hit circle radius in map units for the map as drawn (`s` CSS px per map unit, null before layout). On a
 * laptop and on the phone strip alike, it grows where 36 or 62 units would come out under 32 px.
 */
export function hitRadius(compact: boolean, s: number | null): number {
  const r = HIT_RADIUS[compact ? 'compact' : 'laptop'];
  // Rounded up to a tenth of a unit, so the drawn size never falls a hair under the minimum.
  return s ? Math.max(r, Math.ceil((MIN_HIT_PX / 2 / s) * 10) / 10) : r;
}

/** A port dot's radius, per unit of pin size. A tap this close to where a port is goes to that port first. */
export const DOT_RADIUS = 2.6;

/** How far a pin's head centre sits above its port, per unit of pin size. */
export const HEAD_RISE = 15.3;
/** A pin head's radius, per unit of pin size. */
export const HEAD_RADIUS = 8.5;

/** Room kept between the news ticker and the pin heads below it, in px. */
const TICKER_GAP = 2;

/**
 * The top of the laptop map's view in a narrow window. The map is drawn small there, and the ticker (a fixed size in
 * px) would cover the pin heads under it: the view reaches higher, just enough that every port's head under the
 * ticker clears it, and the map keeps its width and grows taller. `ticker` is the ticker's box in px from the map's
 * left and top edges, `s` the px per map unit. `MAP_VIEW.y` when no head is covered.
 */
export function laptopViewTop(ticker: { left: number; right: number; bottom: number }, s: number): number {
  let top = MAP_VIEW.y;
  for (const port of Object.keys(PORTS) as PortId[]) {
    const [x, y] = project(PORTS[port].lon, PORTS[port].lat);
    if ((x + HEAD_RADIUS) * s <= ticker.left || (x - HEAD_RADIUS) * s >= ticker.right) continue;
    top = Math.min(top, y - (HEAD_RISE + HEAD_RADIUS) - (ticker.bottom + TICKER_GAP) / s);
  }
  // Whole tenths of a unit, so a fraction of a px of layout doesn't redraw the map.
  return Math.floor(top * 10) / 10;
}

/** The plain ports whose dot a pin's head covers, even in part (Shanghai's under Taipei's, in a Taipei game). */
export function dotsUnderHeads(pins: readonly PortId[], plainPorts: readonly PortId[], k: number): PortId[] {
  const at = (port: PortId) => project(PORTS[port].lon, PORTS[port].lat);
  const heads = pins.map((port) => {
    const [x, y] = at(port);
    return [x, y - HEAD_RISE * k] as const;
  });
  return plainPorts.filter((port) => {
    const [x, y] = at(port);
    return heads.some(([hx, hy]) => Math.hypot(x - hx, y - hy) < (HEAD_RADIUS + DOT_RADIUS) * k);
  });
}

/** Where a pin or port is tapped, and the radius of what is drawn there. */
export interface HitTarget {
  port: PortId;
  x: number;
  y: number;
  r: number;
}

/** The point each pin (its head) and each plain port (its dot) is tapped at. */
export function hitTargets(pins: readonly PortId[], plainPorts: readonly PortId[], k: number): HitTarget[] {
  const at = (port: PortId) => project(PORTS[port].lon, PORTS[port].lat);
  return [
    ...pins.map((port) => {
      const [x, y] = at(port);
      return { port, x, y: y - HEAD_RISE * k, r: HEAD_RADIUS * k };
    }),
    ...plainPorts.map((port) => {
      const [x, y] = at(port);
      return { port, x, y, r: DOT_RADIUS * k };
    }),
  ];
}

/**
 * The port whose own spot on the map a tap at (x, y) lands on: the nearest port within `r` of where it is (its dot,
 * or its pin's tip), or null. This comes before the pin heads, so a port next to another's pin stays tappable.
 */
export function portAtCentre(ports: readonly PortId[], x: number, y: number, r: number): PortId | null {
  let best: PortId | null = null;
  let bestD = r;
  for (const port of ports) {
    const [px, py] = project(PORTS[port].lon, PORTS[port].lat);
    const d = Math.hypot(px - x, py - y);
    if (d <= bestD) {
      best = port;
      bestD = d;
    }
  }
  return best;
}

/**
 * Which pin or port a tap at (x, y) is for. Hit circles overlap where pins crowd (Singapore, Ho Chi Minh City,
 * Laem Chabang and Jakarta), so the nearest centre within `r` wins, whichever circle is drawn on top.
 */
export function nearestTarget(targets: readonly HitTarget[], x: number, y: number, r: number): PortId | null {
  let best: PortId | null = null;
  let bestD = r;
  for (const t of targets) {
    const d = Math.hypot(t.x - x, t.y - y);
    if (d <= bestD) {
      best = t.port;
      bestD = d;
    }
  }
  return best;
}

/** A market event's tag on the map as drawn (its box, in map units), its element's id, and the event it opens. */
export interface TagTarget {
  id: string;
  eventId: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A ring at a canal or strait (`place`, a gate id), with the events there. A port's ring opens the port instead. */
export interface RingTarget {
  place: string;
  eventIds: string[];
  x: number;
  y: number;
  r: number;
}

/** The sign a tap is for, and how far the tap is from what is drawn of it (0 on it). */
export type SignHit = { tag: TagTarget; gap: number } | { ring: RingTarget; gap: number };

/**
 * The market event sign a tap at (x, y) is for. Tags are drawn over the map, so a tap on one is that tag's (the last
 * drawn, on top, where two overlap). Otherwise each tag reaches until it is `reach` × 2 tall and wide, and each gate
 * ring `reach` around its centre (or its own radius), so every sign is a big enough target; the nearest to the tap,
 * counted from its edge, wins. Null when the tap is out of every sign's reach. The map weighs the `gap` against the
 * pin or port the tap is nearest, so the one aimed at wins (see `WorldMap`'s click).
 */
export function signAt(tags: readonly TagTarget[], rings: readonly RingTarget[], x: number, y: number, reach: number): SignHit | null {
  const gapX = (t: TagTarget) => Math.max(0, t.x - x, x - (t.x + t.w));
  const gapY = (t: TagTarget) => Math.max(0, t.y - y, y - (t.y + t.h));
  for (let i = tags.length - 1; i >= 0; i--) if (gapX(tags[i]) === 0 && gapY(tags[i]) === 0) return { tag: tags[i], gap: 0 };
  let best: SignHit | null = null;
  for (const tag of tags) {
    const [dx, dy] = [gapX(tag), gapY(tag)];
    if (dx > Math.max(0, reach - tag.w / 2) || dy > Math.max(0, reach - tag.h / 2)) continue;
    const gap = Math.hypot(dx, dy);
    if (!best || gap < best.gap) best = { tag, gap };
  }
  for (const ring of rings) {
    const d = Math.hypot(ring.x - x, ring.y - y);
    if (d > Math.max(ring.r, reach)) continue;
    const gap = Math.max(0, d - ring.r);
    if (!best || gap < best.gap) best = { ring, gap };
  }
  return best;
}
