import { PORTS, type PortId } from '../../rules/world';
import { project } from './projection';

/** A rectangle in map units. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The part of the map the view shows (the svg's viewBox). */
export const MAP_VIEW: Box = { x: 0, y: 30, w: 1000, h: 360 };
/**
 * The phone strip's view. It starts 32 units above the laptop's, so the news ticker over the strip's top edge
 * covers only sea above the northernmost pin heads, and ends 8 below it, so the southern ports keep their room above
 * the ships tag and legend. The strip keeps its height, so the map is drawn a tenth narrower.
 */
export const STRIP_VIEW: Box = { x: 0, y: -2, w: 1000, h: 400 };
/** Pin size on the phone strip: 2 on its 400-unit-tall view keeps the size on screen that 1.8 gave on a 360-unit one. */
export const STRIP_PIN_SCALE = 2;
/** The view the map shows: the laptop's, or the phone strip's. */
export const mapView = (compact: boolean): Box => (compact ? STRIP_VIEW : MAP_VIEW);
/** Labels keep this far inside the view's edges. */
const EDGE = 2;

/**
 * Where the "Ships at sea" tag and the legend sit over the map, for before the page is laid out. The map measures
 * the real ones once it is. On a laptop they're in the top left and bottom right corners; on the phone both sit at
 * the bottom, and the strip scrolls under them, so together they cover one band across the whole map.
 */
export const DEFAULT_OBSTACLES: Record<'laptop' | 'compact', readonly Box[]> = {
  laptop: [
    { x: 0, y: 30, w: 165, h: 36 },
    { x: 700, y: 352, w: 300, h: 38 },
  ],
  compact: [{ x: 0, y: 354, w: 1000, h: 44 }],
};

/**
 * Where the news ticker sits over the map, for before the page is laid out: right of the ships tag along the top
 * edge on a laptop, and across the top of the phone strip, which scrolls under it. The map measures the real one.
 */
export const NEWS_OBSTACLE: Record<'laptop' | 'compact', Box> = {
  laptop: { x: 165, y: 30, w: 835, h: 40 },
  compact: { x: 0, y: -2, w: 1000, h: 58 },
};

/**
 * A market event's marker (§12): a dashed ring on its canal, strait or port, and beside it a stack of tags, one per
 * event there, each a bubble with an icon and "{what} · {n} d". Sizes are in map units at pin scale 1.
 */
export const MARK = {
  /** The ring's radius. */
  ring: 7,
  /** One tag's height, and the gap between two stacked tags. */
  tag: 16,
  gap: 3,
  /** The tag's text starts this far in, after the icon, and ends this far from its right edge. */
  textX: 17,
  padRight: 8,
  /** The label's font size, and its baseline from the tag's top. */
  font: 10,
  baseline: 11.4,
} as const;

/** A marker's stack of tags to place: where its ring is, and the stack's size (`markStackSize`). */
export interface MarkLabel {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MarkPlacement {
  key: string;
  box: Box;
  /** From the ring's centre to the nearest point of the stack: [x1, y1, x2, y2]. */
  leader: [number, number, number, number];
}

/** A stack of tags from its labels' text widths: as wide as the widest tag, as tall as its tags and their gaps. */
export function markStackSize(textWidths: readonly number[], k: number): { w: number; h: number } {
  const n = textWidths.length;
  return { w: Math.max(...textWidths) + (MARK.textX + MARK.padRight) * k, h: (n * MARK.tag + (n - 1) * MARK.gap) * k };
}

/** A marker's ring as a box, which labels keep clear of. */
export function markRingBox(x: number, y: number, k: number): Box {
  const r = MARK.ring * k;
  return { x: x - r, y: y - r, w: 2 * r, h: 2 * r };
}

/** Spots for a marker's stack, best first: right and up from its ring as the mockup draws it, then round it, then farther out. */
function markSpots(x: number, y: number, w: number, h: number, k: number): [number, number][] {
  const gx = 12 * k;
  const up = 8 * k;
  const right = x + gx;
  const left = x - gx - w;
  const spots: [number, number][] = [
    [right, y - h - up],
    [left, y - h - up],
    [right, y + up],
    [left, y + up],
    [right, y - h / 2],
    [left, y - h / 2],
    [x - w / 2, y - h - 14 * k],
    [x - w / 2, y + 14 * k],
  ];
  // Then ring after ring around it, the stack's centre every 30°, a little farther out each time.
  for (let r = 24; r <= 320; r += 16) {
    for (let a = 0; a < 360; a += 30) {
      const rad = (a * Math.PI) / 180;
      spots.push([x + r * k * Math.cos(rad) - w / 2, y - r * k * Math.sin(rad) - h / 2]);
    }
  }
  return spots;
}

/**
 * Places each marker's stack of tags in turn, before any label: the first spot on its list that stays inside the map
 * and clears every pin head and port dot, every marker's ring, the stacks placed so far and whatever floats over the
 * map. On the phone strip a stack keeps within the longest leader when it can. A marker always shows (see below).
 */
export function placeMarks(
  marks: readonly MarkLabel[],
  pins: readonly PortId[],
  plainPorts: readonly PortId[],
  opts: PlaceOptions,
): MarkPlacement[] {
  const { compact, k } = opts;
  const at = (port: PortId) => project(PORTS[port].lon, PORTS[port].lat);
  const view = opts.view ?? mapView(compact);
  // What a stack keeps clear of, from the least it gives up to the most: what floats over the map and the stacks
  // placed so far always; then pin heads; then the other markers' rings and the port dots.
  const overlays: Box[] = [...(opts.obstacles ?? DEFAULT_OBSTACLES[compact ? 'compact' : 'laptop'])];
  const heads = pins.map((p) => headBox(...at(p), k));
  const rings = marks.map((m) => markRingBox(m.x, m.y, k));
  const dots = plainPorts.map((p) => dotBox(...at(p), k));
  const clear = (b: Box, boxes: readonly Box[]) => inView(b, view) && !boxes.some((t) => overlaps(b, t));
  const stacks: Box[] = [];
  // Whether a stack at `b` leaves at least half of every pin head it touches showing, counting what the stacks placed
  // so far cover. A head already under half shows (from a stack that had no better spot) may lose no more of it.
  const keepsHeads = (b: Box) =>
    heads.every((h) => {
      if (!overlaps(b, h)) return true;
      const after = shownShare(h, [...stacks, b]);
      return after >= 0.5 || after === shownShare(h, stacks);
    });
  return marks.map((m, i) => {
    const spots = markSpots(m.x, m.y, m.w, m.h, k).map(([x, y]) => ({ x, y, w: m.w, h: m.h }));
    const close = (b: Box) => !compact || gapTo(m.x, m.y, b) <= COMPACT_MAX_LEADER;
    const all = [...overlays, ...heads, ...rings, ...dots];
    const core = [...overlays, ...heads, rings[i]];
    // On the phone strip a stack stays near its place before it keeps off other rings and dots: farther out, it would
    // read as another place's. With no spot clear of pins, it still keeps off the overlays and the other stacks, and
    // leaves at least half of every pin head showing (near its place first), so a sign never hides a whole pin.
    const box =
      spots.find((b) => close(b) && clear(b, all)) ??
      spots.find((b) => close(b) && clear(b, core)) ??
      spots.find((b) => clear(b, all)) ??
      spots.find((b) => close(b) && clear(b, overlays) && keepsHeads(b)) ??
      spots.find((b) => clear(b, overlays) && keepsHeads(b)) ??
      spots.find((b) => clear(b, overlays)) ??
      spots[0];
    overlays.push(box);
    stacks.push(box);
    const [nx, ny] = nearestPoint(m.x, m.y, box);
    return { key: m.key, box, leader: [m.x, m.y, nx, ny] };
  });
}

/** How much of `box` is left showing under `covers`, from 0 to 1, counting the area under several of them once. */
export function shownShare(box: Box, covers: readonly Box[]): number {
  const cut = covers
    .map((c) => ({
      x0: Math.max(box.x, c.x),
      y0: Math.max(box.y, c.y),
      x1: Math.min(box.x + box.w, c.x + c.w),
      y1: Math.min(box.y + box.h, c.y + c.h),
    }))
    .filter((c) => c.x0 < c.x1 && c.y0 < c.y1);
  if (cut.length === 0) return 1;
  const xs = [...new Set(cut.flatMap((c) => [c.x0, c.x1]))].sort((a, b) => a - b);
  const ys = [...new Set(cut.flatMap((c) => [c.y0, c.y1]))].sort((a, b) => a - b);
  let covered = 0;
  for (let i = 0; i + 1 < xs.length; i++) {
    for (let j = 0; j + 1 < ys.length; j++) {
      const [cx, cy] = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2];
      if (cut.some((c) => cx > c.x0 && cx < c.x1 && cy > c.y0 && cy < c.y1)) covered += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
    }
  }
  return 1 - covered / (box.w * box.h);
}

/** A pin's label bubble to place: its port and the bubble's size. */
export interface PinLabel {
  port: PortId;
  kind: 'office' | 'agent';
  w: number;
  h: number;
}

/** A plain port's name to place; `labelled: false` keeps only its dot, as an obstacle. */
export interface PortLabel {
  port: PortId;
  w: number;
  h: number;
  labelled?: boolean;
}

export interface PlaceOptions {
  /** The phone strip: a pin label that fits nowhere is hidden instead of overlapping. */
  compact: boolean;
  /** Size multiplier of pins and labels: 1 on a laptop, bigger on the phone. */
  k: number;
  /** What floats over the map; defaults to `DEFAULT_OBSTACLES`. */
  obstacles?: readonly Box[];
  /** The view the map shows, if not `mapView(compact)` (a narrow laptop window's reaches higher). */
  view?: Box;
}

export interface Placement {
  port: PortId;
  kind: 'office' | 'agent' | 'port';
  /** Where the label goes, or null when it's hidden (or a plain port that has no label). */
  box: Box | null;
  /** A thin line from the pin head to a bubble placed away from it: [x1, y1, x2, y2]. */
  leader: [number, number, number, number] | null;
}

/** A rough text width for before the font has loaded (CJK glyphs are about 1em, Latin about 0.56em). */
export function estimateWidth(text: string, size: number): number {
  let em = 0;
  for (const ch of text) em += ch.codePointAt(0)! >= 0x2e80 ? 1 : 0.56;
  return em * size;
}

/** A pin bubble's size from its text widths: the city line, and the small second line when there is one. */
export function pinBubbleSize(cityW: number, subW: number, hasSub: boolean, k: number): { w: number; h: number } {
  return { w: Math.max(cityW, hasSub ? subW : 0) + 14 * k, h: (hasSub ? 22 : 14) * k };
}

/** A plain port name's box from its text width and font size. */
export function portLabelSize(textW: number, fontSize: number): { w: number; h: number } {
  return { w: textW + 2, h: fontSize * 1.1 };
}

/** A pin head's box, from the port it stands on. */
export function headBox(x: number, y: number, k: number): Box {
  return { x: x - 9 * k, y: y - 28 * k, w: 18 * k, h: 28 * k };
}

function dotBox(x: number, y: number, k: number): Box {
  return { x: x - 3 * k, y: y - 3 * k, w: 6 * k, h: 6 * k };
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const inView = (a: Box, view: Box) =>
  a.x >= view.x + EDGE && a.x + a.w <= view.x + view.w - EDGE && a.y >= view.y + EDGE && a.y + a.h <= view.y + view.h - EDGE;

/** Spots for a pin bubble, best first: beside the head, then above and below, then farther out (with a leader line). */
function pinSpots(x: number, y: number, w: number, h: number, k: number): [number, number][] {
  const gap = 11 * k;
  const right = x + gap;
  const left = x - gap - w;
  const spots: [number, number][] = [
    [right, y - h / 2 - 12 * k],
    [left, y - h / 2 - 12 * k],
    [right, y - h - 18 * k],
    [left, y - h - 18 * k],
    [right, y - 4 * k],
    [left, y - 4 * k],
    [x - w / 2, y - 30 * k - h],
    [x - w / 2, y + 4 * k],
    [right, y - h - 34 * k],
    [left, y - h - 34 * k],
    [right, y + 10 * k],
    [left, y + 10 * k],
  ];
  for (const far of [20, 40, 60, 80, 110, 140]) {
    for (const dy of [-12, -36, 12, -60, 36, 60]) {
      spots.push([right + far * k, y - h / 2 + dy * k], [left - far * k, y - h / 2 + dy * k]);
    }
    spots.push([x - w / 2, y - 30 * k - h - far * k], [x - w / 2, y + 4 * k + far * k]);
  }
  return spots;
}

/** Spots for a plain port's name, best first: right, left, above and below, at one height and then the next, farther out. */
function portSpots(x: number, y: number, w: number, h: number, k: number): [number, number][] {
  const spots: [number, number][] = [];
  for (const d of [5, 10, 16, 24]) {
    const near = d * k;
    spots.push(
      [x + near, y - h / 2],
      [x - near - w, y - h / 2],
      [x - w / 2, y - near - h],
      [x - w / 2, y + near],
      [x + near, y - h * 1.5],
      [x - near - w, y - h * 1.5],
      [x + near, y + h / 2],
      [x - near - w, y + h / 2],
    );
  }
  return spots;
}

/** How far a bubble may sit from its pin head before it gets a leader line. */
const LEADER_AT = 24;

/**
 * The longest leader on the phone strip, in map units (about 50 CSS px there). The strip shows only part of the map,
 * so a label farther out reads as another port's; a pin whose label can't sit this close keeps no label.
 */
export const COMPACT_MAX_LEADER = 80;

/**
 * Greedy label placement. Offices go first, then agents, then plain ports; each label takes the first spot on its
 * list that stays inside the map and clears every label placed so far, every pin head and port dot, and whatever
 * floats over the map. On a laptop every label gets a spot (the first one, if nothing fits); on the phone strip a
 * pin label that fits nowhere is hidden, and plain ports go unnamed.
 */
export function placeLabels(pins: readonly PinLabel[], plainPorts: readonly PortLabel[], opts: PlaceOptions): Placement[] {
  const { compact, k } = opts;
  const at = (port: PortId) => project(PORTS[port].lon, PORTS[port].lat);
  const taken: Box[] = [
    ...pins.map((p) => headBox(...at(p.port), k)),
    ...plainPorts.map((p) => dotBox(...at(p.port), k)),
    ...(opts.obstacles ?? DEFAULT_OBSTACLES[compact ? 'compact' : 'laptop']),
  ];
  const view = opts.view ?? mapView(compact);
  const free = (b: Box) => inView(b, view) && !taken.some((t) => overlaps(b, t));
  const firstFree = (spots: [number, number][], w: number, h: number, near?: (b: Box) => boolean) => {
    for (const [x, y] of spots) {
      const b = { x, y, w, h };
      if (free(b) && (!near || near(b))) return b;
    }
    return null;
  };

  const out: Placement[] = [];
  const ordered = [...pins.filter((p) => p.kind === 'office'), ...pins.filter((p) => p.kind === 'agent')];
  for (const p of ordered) {
    const [x, y] = at(p.port);
    const spots = pinSpots(x, y, p.w, p.h, k);
    const hy = y - 15.3 * k;
    let box = firstFree(spots, p.w, p.h, compact ? (b) => gapTo(x, hy, b) <= COMPACT_MAX_LEADER : undefined);
    if (!box && !compact) box = { x: spots[0][0], y: spots[0][1], w: p.w, h: p.h };
    if (box) taken.push(box);
    out.push({ port: p.port, kind: p.kind, box, leader: box ? leaderTo(x, hy, box, LEADER_AT * k) : null });
  }
  for (const p of plainPorts) {
    if (p.labelled === false) {
      out.push({ port: p.port, kind: 'port', box: null, leader: null });
      continue;
    }
    const [x, y] = at(p.port);
    const spots = portSpots(x, y, p.w, p.h, k);
    let box = firstFree(spots, p.w, p.h);
    if (!box && !compact) box = { x: spots[0][0], y: spots[0][1], w: p.w, h: p.h };
    if (box) taken.push(box);
    out.push({ port: p.port, kind: 'port', box, leader: null });
  }
  return out;
}

/** The point of `box` nearest the head (hx, hy). */
function nearestPoint(hx: number, hy: number, box: Box): [number, number] {
  return [Math.max(box.x, Math.min(hx, box.x + box.w)), Math.max(box.y, Math.min(hy, box.y + box.h))];
}

/** How far `box` is from the head (hx, hy): the length its leader line would have. */
function gapTo(hx: number, hy: number, box: Box): number {
  const [nx, ny] = nearestPoint(hx, hy, box);
  return Math.hypot(nx - hx, ny - hy);
}

/** A line from the head (hx, hy) to the nearest edge of `box`, when that's farther than `min`. */
function leaderTo(hx: number, hy: number, box: Box, min: number): Placement['leader'] {
  const [nx, ny] = nearestPoint(hx, hy, box);
  return gapTo(hx, hy, box) > min ? [hx, hy, nx, ny] : null;
}
