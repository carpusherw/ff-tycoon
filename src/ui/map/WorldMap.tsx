import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import type { GameStore } from '../../app/store';
import { useT } from '../../i18n/I18nProvider';
import { customerName } from '../../rules/chain';
import type { GameState, Shipment } from '../../rules/types';
import { kmLeft, pointOnCourse } from '../../rules/voyage';
import { coords, PORTS, route, type PortId } from '../../rules/world';
import { guideAttr } from '../guide/GuideBubble';
import { BoatIcon } from '../Icons';
import { useOpenPopover } from '../openPopovers';
import { useMediaQuery } from '../useMediaQuery';
import {
  dotsUnderHeads,
  DOT_RADIUS,
  HEAD_RISE,
  hitRadius,
  hitTargets,
  laptopViewTop,
  nearestTarget,
  portAtCentre,
  signAt,
  toMapPoint,
  viewScale,
  type RingTarget,
  type SignHit,
  type TagTarget,
  type ViewScale,
} from './hits';
import { eventMarks, holdOn, shipTitles, type MarkSpec } from './eventMarks';
import { CLOUDS, LAND, MOUNTAINS, TREES } from './land';
import {
  DEFAULT_OBSTACLES,
  estimateWidth,
  MAP_VIEW,
  MARK,
  markRingBox,
  markStackSize,
  NEWS_OBSTACLE,
  pinBubbleSize,
  placeLabels,
  placeMarks,
  portLabelSize,
  STRIP_PIN_SCALE,
  STRIP_VIEW,
  type Box,
  type MarkPlacement,
  type Placement,
} from './labels';
import { PinPopup, type PopupVariant } from './PinPopup';
import { stripScroll, type Span, type StripPin } from './strip';
import { headingDeg, MAP, project, projectPath, type Pose, type XY } from './projection';

export interface WorldMapProps {
  state: GameState;
  /** How far the current in-game day has run (0 to 1), read every frame for smooth sailing. */
  fraction: () => number;
  /**
   * Phone layout: the map is drawn wider than the screen in a strip that scrolls sideways, centred on the office on
   * screen, with bigger pins, ships and labels, and only ports with a ship at sea are named.
   */
  compact?: boolean;
  /** The store the pin popup signs agents and opens offices through. */
  store: GameStore;
  /** The office on screen; its pin gets a dashed ring. */
  viewedOfficeId: string;
  /** An own-office pin was pressed: switch to that office. */
  onSelectOffice: (officeId: string) => void;
  /** An office was just opened from the popup: switch to it. */
  onOfficeOpened: (officeId: string) => void;
  /** How the pin popup shows: anchored to the pin on a laptop, or a bottom sheet on the phone. */
  popupVariant: PopupVariant;
  /**
   * Phone layout: pins the strip brings on screen beside the office, as many as fit, while set (the tour's first
   * step shows the starter agents). Without them, or once cleared, the strip centres the office again.
   */
  keepInView?: readonly PortId[];
  /**
   * The news ticker, laid over the map along the card's top edge: right of the ships tag on a laptop, across the
   * strip on the phone. The labels keep clear of it.
   */
  ticker?: ReactNode;
  /**
   * A market event's sign was clicked (its tag, or the ring at a canal or strait with only it there): open its card
   * again. Focus is already on its tag, for the card to give back.
   */
  onOpenEvent?: (eventId: string) => void;
  /** The ring at a canal or strait with several events was clicked: open the news list. */
  onOpenNews?: () => void;
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
/** Laptop windows narrower than this draw the map small enough that the news ticker would cover pins. */
const NARROW_LAPTOP = '(max-width: 1023px)';
/**
 * Pin size on the phone strip while it shows the whole map fitted to its width, about 0.63 as wide as the close view
 * at 375 px: drawn bigger on it, the pins keep about three quarters of their size on screen, which leaves their
 * labels room to show.
 */
const FITTED_SCALE = 2.4;
/** Half a pin head's width in map units at scale 1: its 15-unit focus circle at 0.85, which a guide ring rings. */
const PIN_HALF_WIDTH = 12.75;
/** Room kept between a pin brought into view on the phone strip and the strip's edge, in px. */
const KEEP_MARGIN = 16;

/** One cloud: four overlapping puffs as [dx, dy, r]. */
const CLOUD_PUFFS = [
  [0, 0, 9],
  [10, -4, 11],
  [21, 0, 8],
  [10, 3, 9],
] as const;

/** The laptop's view with its top at `top`, its bottom where it was. */
const withTop = (top: number): Box => ({ ...MAP_VIEW, y: top, h: MAP_VIEW.y + MAP_VIEW.h - top });
const isPort = (id: string | null | undefined): id is PortId => !!id && Object.hasOwn(PORTS, id);
const at = (id: PortId): XY => project(PORTS[id].lon, PORTS[id].lat);
const lineD = (pts: XY[]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
const LAND_D = LAND.map((poly) => `${lineD(poly.map(([lon, lat]) => project(lon, lat)))}Z`);

/** The usual lanes as drawn, by `from>to`, and the courses of ships that turned, by their points. */
const laneCache = new Map<string, XY[][]>();
const turnCache = new Map<string, XY[][]>();
const turnKey = (path: NonNullable<NonNullable<Shipment['voyage']>['path']>) =>
  path.map((p) => (typeof p === 'string' ? p : `${p[0]},${p[1]}`)).join(' ');

/** A ship's course as drawn: its usual lane, or the course it sailed after waiting or turning, cut at the seam. */
function coursePath(sh: Shipment): XY[][] {
  const path = sh.voyage?.path;
  const cache = path ? turnCache : laneCache;
  const key = path ? turnKey(path) : `${sh.fromPortId}>${sh.toPortId}`;
  let pieces = cache.get(key);
  if (!pieces) {
    pieces = projectPath(path ? path.map((p) => (typeof p === 'string' ? coords(p) : p)) : route(sh.fromPortId as PortId, sh.toPortId as PortId).waypoints);
    cache.set(key, pieces);
  }
  return pieces;
}

/** Forgets the turned courses no ship at sea sails any more: each turn has its own open-sea point. */
function forgetTurns(atSea: readonly Shipment[]): void {
  if (turnCache.size === 0) return;
  const kept = new Set(atSea.flatMap((sh) => (sh.voyage?.path ? [turnKey(sh.voyage.path)] : [])));
  for (const key of turnCache.keys()) if (!kept.has(key)) turnCache.delete(key);
}

/**
 * The most ships the map draws: every ship of a late game at double volume was measured too slow to paint on a
 * laptop. The ships tag still counts them all.
 */
export const MAP_SHIPS = 250;

/** A ship's fixed place in the even pick, from its id alone (FNV-1a), so the pick doesn't reshuffle as ships come and go. */
function pickRank(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * The ships at sea the map draws, in their own order: never more than `MAP_SHIPS`. With more at sea, they are picked
 * in this order and cut at `MAP_SHIPS`: ships a live event names, then ships with a hold, then the rest; within each
 * group by `pickRank`, an even pick by id. A ship stays drawn from day to day until it lands or one picked before it
 * pushes it out, so a handful of held ships are always drawn, and a mass hold fills the map with held ships.
 */
function shipsToDraw(atSea: readonly Shipment[], s: GameState): readonly Shipment[] {
  if (atSea.length <= MAP_SHIPS) return atSea;
  const named = new Set((s.events?.live ?? []).flatMap((ev) => ev.shipmentIds));
  const group = (sh: Shipment) => (named.has(sh.id) ? 0 : sh.voyage?.hold ? 1 : 2);
  const picked = atSea
    .map((sh) => ({ id: sh.id, group: group(sh), rank: pickRank(sh.id) }))
    .sort((a, b) => a.group - b.group || a.rank - b.rank || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, MAP_SHIPS);
  const kept = new Set(picked.map((p) => p.id));
  return atSea.filter((sh) => kept.has(sh.id));
}

/** km along the course over which a ship's heading is read. */
const HEADING_KM = 1;

/** A ship `km` from the end of its course, on the map, heading along it. */
function poseAt(sh: Shipment, km: number): Pose {
  const here = project(...pointOnCourse(sh, km).lonLat);
  const angle =
    km >= HEADING_KM
      ? headingDeg(here, project(...pointOnCourse(sh, km - HEADING_KM).lonLat))
      : headingDeg(project(...pointOnCourse(sh, km + HEADING_KM).lonLat), here);
  return { x: here[0], y: here[1], angle };
}

/** Map units between two ships waiting in line, at pin scale 1, and about how many km a map unit is. */
const QUEUE_GAP = 12;
const KM_PER_UNIT = (180 / MAP.height) * 111.2;

/**
 * Where ships wait, as each one is drawn: ships waiting at the same spot stand in a line behind it along their
 * courses, the first to arrive at the spot itself. A ship moves up when the one ahead sails on. Returns the km left
 * each held ship is drawn at on `day`, for the ships at their spot that day.
 */
function queueKm(ships: readonly Shipment[], day: number, k: number): Map<string, number> {
  const lines = new Map<string, Shipment[]>();
  for (const sh of ships) {
    const hold = sh.voyage?.hold;
    // On the day a hold is set the ship is still sailing to its spot, and on its last day the rules have let it go
    // already: it sails on from the spot itself.
    if (!hold || day <= hold.since || day >= hold.until) continue;
    const [lon, lat] = pointOnCourse(sh, hold.atKm).lonLat;
    const key = `${hold.place}@${lon.toFixed(2)},${lat.toFixed(2)}`;
    lines.set(key, [...(lines.get(key) ?? []), sh]);
  }
  const out = new Map<string, number>();
  for (const line of lines.values()) {
    line.sort((a, b) => a.voyage!.hold!.since - b.voyage!.hold!.since || a.id.localeCompare(b.id));
    line.forEach((sh, i) => {
      const hold = sh.voyage!.hold!;
      out.set(sh.id, Math.min(hold.fromKm, hold.atKm + i * QUEUE_GAP * k * KM_PER_UNIT));
    });
  }
  return out;
}

/** A ship at sea as the map draws it today. */
interface ShipView {
  id: string;
  sh: Shipment;
  path: XY[][];
  /** km left drawn at the start of today and of tomorrow: it glides from one to the other. */
  km: [number, number];
  /** It waits all day: no wake, and nothing to move. */
  held: boolean;
  title: string;
}

/** Ships stay upright: they face left or right and only tilt a little with the route. */
function shipTransforms(pose: Pose, k: number): { move: string; turn: string } {
  const left = Math.abs(pose.angle) > 90;
  const norm = (deg: number) => ((((deg + 540) % 360) + 360) % 360) - 180;
  const tilt = Math.max(-20, Math.min(20, norm(left ? 180 - pose.angle : pose.angle)));
  return {
    move: `translate(${pose.x.toFixed(2)},${pose.y.toFixed(2)})`,
    turn: `scale(${left ? -k : k},${k}) rotate(${tilt.toFixed(1)})`,
  };
}

/** One text the map measures: its class and font size decide its width. */
interface Measure {
  text: string;
  cls: 'pin-city' | 'pin-sub' | 'port-label' | 'ev-label';
  size: number;
}
const measureKey = (m: Measure) => `${m.cls}|${m.size}|${m.text}`;

/** A box on the page (an element over the map) in map units, a little padded. */
function toMapBox(rect: DOMRect, view: ViewScale): Box | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const pad = 4;
  const [x, y] = toMapPoint(view, rect.left, rect.top);
  return { x: x - pad, y: y - pad, w: rect.width / view.s + pad * 2, h: rect.height / view.s + pad * 2 };
}

/** A marker as drawn: its ring's place, its leader, and its tags, one per line, stacked in the box it was given. */
interface MarkView {
  key: string;
  x: number;
  y: number;
  leader: MarkPlacement['leader'];
  tags: { id: string; x: number; y: number; w: number; line: MarkSpec['lines'][number] }[];
}

function markView(m: MarkSpec, placed: MarkPlacement, k: number, widthOf: (text: string) => number, idBase: string): MarkView {
  const { box } = placed;
  // A stack left of its place hugs its leader with its right edge.
  const rightAligned = box.x + box.w / 2 < m.x;
  return {
    key: m.key,
    x: m.x,
    y: m.y,
    leader: placed.leader,
    tags: m.lines.map((line, i) => {
      const w = markStackSize([widthOf(line.text)], k).w;
      return {
        // Named by its event, not its place in the stack: it stays the same element while others come and go.
        id: `${idBase}-${m.key}-${line.eventId}`,
        x: rightAligned ? box.x + box.w - w : box.x,
        y: box.y + i * (MARK.tag + MARK.gap) * k,
        w,
        line,
      };
    }),
  };
}

interface PinSpec {
  port: PortId;
  kind: 'office' | 'agent';
  officeId: string | null;
  city: string;
  sub: string | null;
  label: string;
}

export function WorldMap({
  state,
  fraction,
  compact = false,
  store,
  viewedOfficeId,
  onSelectOffice,
  onOfficeOpened,
  popupVariant,
  keepInView,
  ticker,
  onOpenEvent,
  onOpenNews,
}: WorldMapProps) {
  const i18n = useT();
  const { t, tn } = i18n;
  const reducedMotion = useMediaQuery(REDUCED_MOTION);
  const viewedPort = state.offices.find((o) => o.id === viewedOfficeId)?.portId;
  // Ports the phone strip keeps in view with the office, as a key (empty with none).
  const keepPorts = compact && keepInView ? keepInView.filter((p) => isPort(p) && p !== viewedPort) : [];
  const keepPortsKey = keepPorts.length > 0 ? [viewedPort, ...keepPorts].join(' ') : '';
  // When no scroll position shows the office's pin and every kept pin, the strip draws the whole map fitted to its
  // width, at its usual height, for as long as those ports are kept.
  const [fit, setFit] = useState<{ key: string; height: number } | null>(null);
  const fitted = keepPortsKey !== '' && fit?.key === keepPortsKey;
  const k = compact ? (fitted ? FITTED_SCALE : STRIP_PIN_SCALE) : 1;
  // A narrow laptop window's view reaches higher, as far as the ticker needs (measured below); the bottom stays.
  const narrow = useMediaQuery(NARROW_LAPTOP) && !compact;
  const [laptopTop, setLaptopTop] = useState(MAP_VIEW.y);
  const drawn = compact ? STRIP_VIEW : withTop(laptopTop);
  const viewBox = `${drawn.x} ${drawn.y} ${drawn.w} ${drawn.h}`;
  const wavesId = `waves-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const markIdBase = `ev-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const shipEls = useRef(new Map<string, { move: SVGGElement; turn: SVGGElement }>());
  const cardRef = useRef<HTMLElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const measureRef = useRef<SVGTextElement>(null);
  const tagRef = useRef<HTMLDivElement>(null);
  const legendRef = useRef<HTMLDivElement>(null);
  const day = state.day;

  const atSea = useMemo(
    () => state.shipments.filter(
      (sh) => sh.status === 'atSea' && sh.departDay !== null && sh.arriveDay !== null && isPort(sh.fromPortId) && isPort(sh.toPortId),
    ),
    [state],
  );
  const voyages = useMemo<ShipView[]>(() => {
    const today = queueKm(atSea, state.day, k);
    const tomorrow = queueKm(atSea, state.day + 1, k);
    const titleOf = shipTitles(i18n, state);
    forgetTurns(atSea);
    return shipsToDraw(atSea, state).map((sh) => {
      const km: [number, number] = [today.get(sh.id) ?? kmLeft(sh, state.day), tomorrow.get(sh.id) ?? kmLeft(sh, state.day + 1)];
      return {
        id: sh.id,
        sh,
        path: coursePath(sh),
        km,
        held: holdOn(sh, state.day) && Math.abs(km[0] - km[1]) < 1e-6,
        title: titleOf(sh, customerName(state, sh)),
      };
    });
  }, [atSea, state, k, i18n]);

  // Between days the ships glide on every animation frame; React only redraws them when the day changes. A ship that
  // waits all day stays where React drew it.
  useEffect(() => {
    const moving = voyages.filter((v) => v.km[0] !== v.km[1]);
    if (reducedMotion || moving.length === 0) return;
    let lastFraction = -1;
    let frame = 0;
    const tick = () => {
      const f = fraction();
      if (f !== lastFraction) {
        lastFraction = f;
        for (const v of moving) {
          const el = shipEls.current.get(v.id);
          if (!el) continue;
          const { move, turn } = shipTransforms(poseAt(v.sh, v.km[0] + (v.km[1] - v.km[0]) * f), k);
          el.move.setAttribute('transform', move);
          el.turn.setAttribute('transform', turn);
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [voyages, fraction, reducedMotion, k]);

  // Every office is a pin; an agent is a pin where there's no office of the player's own.
  const officePins: PinSpec[] = [];
  const officeAt = new Map<PortId, string>();
  for (const o of state.offices) {
    if (!isPort(o.portId) || officeAt.has(o.portId)) continue;
    officeAt.set(o.portId, o.id);
    const city = t(PORTS[o.portId].cityKey);
    officePins.push({
      port: o.portId,
      kind: 'office',
      officeId: o.id,
      city,
      sub: compact ? null : t('map.office'),
      label: t('map.officePin', { city }),
    });
  }
  const agentPins: PinSpec[] = [];
  for (const a of state.agents) {
    if (!isPort(a.portId) || officeAt.has(a.portId) || agentPins.some((p) => p.port === a.portId)) continue;
    const city = t(PORTS[a.portId].cityKey);
    agentPins.push({
      port: a.portId,
      kind: 'agent',
      officeId: null,
      city,
      // The agent's name shows on the phone too; when the bubble can't fit, the whole label is hidden.
      sub: a.name,
      label: t('map.agentPin', { city, name: a.name }),
    });
  }
  const pins = [...agentPins, ...officePins];
  const pinned = new Set(pins.map((p) => p.port));
  const plainPorts = (Object.keys(PORTS) as PortId[]).filter((p) => !pinned.has(p));
  const activePorts = new Set<PortId>(atSea.flatMap((sh) => [sh.fromPortId as PortId, sh.toPortId as PortId]));
  // The phone map only names the ports in play, at the pins' size, so it stays readable.
  const portFont = compact ? 10 * k : 8;

  // Label widths come from the real text once it's laid out (and again once the web font arrives); until then, an estimate.
  const measures: Measure[] = [
    ...pins.flatMap((p): Measure[] => [
      { text: p.city, cls: 'pin-city', size: 10 * k },
      ...(p.sub ? [{ text: p.sub, cls: 'pin-sub' as const, size: 7.5 * k }] : []),
    ]),
    ...plainPorts.map((p): Measure => ({ text: t(PORTS[p].cityKey), cls: 'port-label', size: portFont })),
  ];
  const signature = `${compact}\n${measures.map(measureKey).join('\n')}`;
  const [widths, setWidths] = useState<Map<string, number>>(() => new Map());
  const [overlays, setOverlays] = useState<Box[] | null>(null);
  const [scale, setScale] = useState<number | null>(null);
  const widthOf = (m: Measure) => widths.get(measureKey(m)) ?? estimateWidth(m.text, m.size);

  const hasTicker = ticker != null;
  const measureOverlays = useCallback(() => {
    let view = viewScale(svgRef.current);
    const card = cardRef.current;
    const tagEl = tagRef.current;
    // On a laptop the ticker starts right of the ships tag, whatever the language and the count make its width.
    if (!compact && card && tagEl) card.style.setProperty('--news-left', `${tagEl.offsetLeft + tagEl.offsetWidth + 10}px`);
    const tag = tagEl?.getBoundingClientRect();
    const legend = legendRef.current?.getBoundingClientRect();
    const news = card?.querySelector(':scope > .news-ticker')?.getBoundingClientRect();
    if (!compact && view) {
      // The map keeps its width (and its top edge on the page), so only the view's top moves: measure in the new view.
      const ticker = news && { left: news.left - view.left, right: news.right - view.left, bottom: news.bottom - view.top };
      const top = narrow && ticker ? laptopViewTop(ticker, view.s) : MAP_VIEW.y;
      setLaptopTop(top);
      view = { ...view, view: withTop(top) };
    }
    let boxes = view && tag && legend ? [toMapBox(tag, view), toMapBox(legend, view)].filter((b): b is Box => b !== null) : [];
    const newsBox = view && news ? toMapBox(news, view) : null;
    if (boxes.length === 2 && newsBox) boxes.push(newsBox);
    // The phone strip scrolls under the tag, the legend and the ticker, so each covers its whole band across the map.
    if (compact) boxes = boxes.map((b) => ({ x: STRIP_VIEW.x, y: b.y, w: STRIP_VIEW.w, h: b.h }));
    setOverlays(boxes.length >= 2 ? boxes : null);
    setScale(view?.s ?? null);
    // The ticker's presence is read from the card, so measure again when it comes or goes.
  }, [compact, hasTicker, narrow]);

  useLayoutEffect(() => {
    let alive = true;
    const run = () => {
      if (!alive) return;
      const el = measureRef.current;
      const next = new Map<string, number>();
      if (el && typeof el.getComputedTextLength === 'function') {
        for (const m of measures) {
          el.setAttribute('class', m.cls);
          el.style.fontSize = `${m.size}px`;
          el.textContent = m.text;
          const w = el.getComputedTextLength();
          if (w > 0) next.set(measureKey(m), w);
        }
        el.textContent = '';
      }
      setWidths(next);
      measureOverlays();
    };
    run();
    document.fonts?.ready.then(run, () => {});
    return () => {
      alive = false;
    };
    // `measures` is fully described by `signature`, so a new array with the same texts doesn't measure again.
  }, [signature, measureOverlays]);

  // The tag and legend keep their CSS size as the map scales, so their footprint in map units changes with it.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measureOverlays());
    ro.observe(svg);
    // The tag grows with the ship count, and the ticker follows it.
    if (tagRef.current) ro.observe(tagRef.current);
    return () => ro.disconnect();
  }, [measureOverlays]);

  // The markers' tags, measured like the labels but on their own: their days left change every day.
  const marks = useMemo(() => eventMarks(i18n, state), [i18n, state]);
  const markTexts = [...new Set(marks.flatMap((m) => m.lines.map((l) => l.text)))];
  const markSignature = `${MARK.font * k}\n${markTexts.join('\n')}`;
  const [markWidths, setMarkWidths] = useState<Map<string, number>>(() => new Map());
  useLayoutEffect(() => {
    let alive = true;
    const run = () => {
      const el = measureRef.current;
      if (!alive || !el || typeof el.getComputedTextLength !== 'function') return;
      const next = new Map<string, number>();
      el.setAttribute('class', 'ev-label');
      el.style.fontSize = `${MARK.font * k}px`;
      for (const text of markTexts) {
        el.textContent = text;
        const w = el.getComputedTextLength();
        if (w > 0) next.set(text, w);
      }
      el.textContent = '';
      setMarkWidths((prev) => (next.size === prev.size && [...next].every(([key, w]) => prev.get(key) === w) ? prev : next));
    };
    run();
    document.fonts?.ready.then(run, () => {});
    return () => {
      alive = false;
    };
    // `markTexts` and `k` are fully described by `markSignature`.
  }, [markSignature]);

  const pinLabels = pins.map((p) => {
    const cityW = widthOf({ text: p.city, cls: 'pin-city', size: 10 * k });
    const subW = p.sub ? widthOf({ text: p.sub, cls: 'pin-sub', size: 7.5 * k }) : 0;
    return { port: p.port, kind: p.kind, ...pinBubbleSize(cityW, subW, p.sub !== null, k) };
  });
  const portLabels = plainPorts.map((port) => {
    const w = widthOf({ text: t(PORTS[port].cityKey), cls: 'port-label', size: portFont });
    return { port, ...portLabelSize(w, portFont), labelled: !compact || activePorts.has(port) };
  });
  const obstacles = overlays ?? [
    ...DEFAULT_OBSTACLES[compact ? 'compact' : 'laptop'],
    ...(hasTicker ? [NEWS_OBSTACLE[compact ? 'compact' : 'laptop']] : []),
  ];
  // Markers go first, beside their places; the labels then keep clear of them and of their rings.
  const markWidthOf = (text: string) => markWidths.get(text) ?? estimateWidth(text, MARK.font * k);
  const markPlaced = placeMarks(
    marks.map((m) => ({ key: m.key, x: m.x, y: m.y, ...markStackSize(m.lines.map((l) => markWidthOf(l.text)), k) })),
    pins.map((p) => p.port),
    plainPorts,
    { compact, k, view: drawn, obstacles },
  );
  const markViews = marks.map((m, i) => markView(m, markPlaced[i], k, markWidthOf, markIdBase));
  const describedBy = new Map(markViews.map((m) => [m.key, m.tags.map((tag) => tag.id).join(' ')]));
  const placements = new Map<PortId, Placement>(
    placeLabels(pinLabels, portLabels, {
      compact,
      k,
      view: drawn,
      obstacles: [...obstacles, ...markPlaced.map((p) => p.box), ...marks.map((m) => markRingBox(m.x, m.y, k))],
    }).map((p) => [p.port, p]),
  );

  // ---------- Pins, ports and the popup ----------
  const [popPort, setPopPort] = useState<PortId | null>(null);
  // Once its port has an office of the player's own, a popup has nothing left to offer.
  const shownPort = popPort && !officeAt.has(popPort) ? popPort : null;
  const focusNext = useRef<PortId | null>(null);
  const hitR = hitRadius(compact, scale);
  const allPorts = Object.keys(PORTS) as PortId[];
  const targets = hitTargets(
    pins.map((p) => p.port),
    plainPorts,
    k,
  );
  // The market events' signs that take clicks: every tag, and the rings at canals and straits. A port's ring sits on
  // its dot, which opens the port, as its pin and ring do.
  const tagTargets: TagTarget[] = markViews.flatMap((m) =>
    m.tags.map((tag) => ({ id: tag.id, eventId: tag.line.eventId, x: tag.x, y: tag.y, w: tag.w, h: MARK.tag * k })),
  );
  const ringTargets: RingTarget[] = markViews
    .filter((m) => !isPort(m.key))
    .map((m) => ({ place: m.key, eventIds: m.tags.map((tag) => tag.line.eventId), x: m.x, y: m.y, r: MARK.ring * k }));

  // Focus goes back to a pin after its popup closes, once the pin is drawn (an office just opened redraws it).
  useEffect(() => {
    const port = focusNext.current;
    if (!port) return;
    focusNext.current = null;
    svgRef.current?.querySelector<SVGGElement>(`[role="button"][data-port="${port}"]`)?.focus();
  });

  const close = useCallback((returnFocus: boolean) => {
    setPopPort((port) => {
      if (returnFocus) focusNext.current = port;
      return null;
    });
  }, []);
  // Cards and the year report wait while it's open; the screen may close it to bring them up.
  useOpenPopover(shownPort !== null, () => close(true));

  const activate = (port: PortId) => {
    const officeId = officeAt.get(port);
    if (officeId) {
      setPopPort(null);
      onSelectOffice(officeId);
    } else if (shownPort === port) {
      close(true);
    } else {
      setPopPort(port);
    }
  };

  // Where a finger or pen last went down on the map. Chrome's touch adjustment moves a tap's click onto the nearest
  // button-like element, so a tap on a port dot under a pin head would land on the pin; the map picks the target from
  // where the finger really was. A mouse click is taken where it lands.
  const touchAt = useRef<[number, number] | null>(null);
  const onMapPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    touchAt.current = e.pointerType === 'mouse' ? null : [e.clientX, e.clientY];
  };
  const onMapPointerCancel = () => {
    touchAt.current = null;
  };

  // A market event's sign: its tag takes focus (the card gives it back there) and opens its card; a canal's ring does
  // the same for its one event, or opens the news list for several. An open popup goes.
  const openSign = (hit: SignHit) => {
    if (shownPort) close(false);
    const eventIds = 'tag' in hit ? [hit.tag.eventId] : hit.ring.eventIds;
    if (eventIds.length > 1) return onOpenNews?.();
    const tagId = 'tag' in hit ? hit.tag.id : tagTargets.find((tag) => tag.eventId === eventIds[0])?.id;
    svgRef.current?.querySelector<SVGGElement>(`[data-tag="${tagId}"]`)?.focus({ preventScroll: true });
    onOpenEvent?.(eventIds[0]);
  };

  // The port whose label (a pin's bubble or a plain port's name) is drawn at a map point.
  const labelAt = (x: number, y: number): PortId | null => {
    for (const [port, { box }] of placements) {
      if (box && x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return port;
    }
    return null;
  };

  // A tag is drawn over everything, so a click on one is its event's. Then a click right where a port is (on its dot,
  // or its pin's tip) goes to that port; inside a canal's ring as drawn, to the ring, over a pin's head or label under
  // it; and on a label, to its pin or port. Anywhere else it goes to the nearest pin head, port dot, tag or canal ring
  // within reach, counted from the edge of what is drawn, so where hit areas overlap the one you aimed at wins. Off
  // every target, it closes the popup.
  const onMapClick = (e: MouseEvent<SVGSVGElement>) => {
    const [clientX, clientY] = touchAt.current ?? [e.clientX, e.clientY];
    touchAt.current = null;
    const target = e.target as Element;
    const view = viewScale(svgRef.current);
    const point = view ? toMapPoint(view, clientX, clientY) : null;
    if (!point) {
      // Not laid out: the element clicked says.
      const tagId = target.closest('[data-tag]')?.getAttribute('data-tag');
      const tag = tagTargets.find((x) => x.id === tagId);
      const ring = ringTargets.find((x) => x.place === target.closest('[data-ring-for]')?.getAttribute('data-ring-for'));
      if (tag || ring) return openSign(tag ? { tag, gap: 0 } : { ring: ring!, gap: 0 });
    }
    // Everything from here goes by where the click (or the finger) was, never by the element the browser picked:
    // Chrome moves a finger's click onto a button-like element nearby, often a port's label.
    const sign = point ? signAt(tagTargets, ringTargets, ...point, hitR) : null;
    if (sign && 'tag' in sign && sign.gap === 0) return openSign(sign);
    let port: PortId | null = point ? portAtCentre(allPorts, ...point, DOT_RADIUS * k) : null;
    if (!port && sign && sign.gap === 0) return openSign(sign);
    // How far the click is from the port's pin head or dot: 0 when it is right on its place or its label.
    let portGap = 0;
    if (!port && point) {
      port = labelAt(...point);
      if (!port) {
        port = nearestTarget(targets, ...point, hitR);
        const hit = targets.find((x) => x.port === port);
        if (hit) portGap = Math.max(0, Math.hypot(hit.x - point[0], hit.y - point[1]) - hit.r);
      }
    } else if (!port) {
      const el = target.closest('[data-label-for], [data-port], [data-hit]');
      const id = el?.getAttribute('data-label-for') ?? el?.getAttribute('data-port') ?? el?.getAttribute('data-hit');
      port = isPort(id) ? id : null;
    }
    if (sign && (!port || sign.gap < portGap)) openSign(sign);
    else if (port) activate(port);
    else if (shownPort) close(true);
  };

  const onTagKey = (tag: TagTarget) => (e: KeyboardEvent) => {
    // Enter only, as on a pin: the focus comes back here when the card closes, and Space must pause then too.
    if (e.key !== 'Enter') return;
    e.preventDefault();
    openSign({ tag, gap: 0 });
  };

  const onPinKey = (port: PortId) => (e: KeyboardEvent) => {
    // Enter only: Space stays the game's pause key, even on a pin.
    if (e.key !== 'Enter') return;
    e.preventDefault();
    activate(port);
  };

  // Esc closes the popup, and a press outside the map closes it too; neither holds the game's other keys.
  useEffect(() => {
    if (!shownPort) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || cardRef.current?.closest('[inert]')) return;
      close(true);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && cardRef.current?.contains(e.target)) return;
      close(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [shownPort, close]);

  const officeOpened = (officeId: string) => {
    close(true);
    onOfficeOpened(officeId);
  };

  // The anchored popup sits beside the pin's head, or the port's dot.
  let popAt: XY | null = null;
  if (shownPort) {
    const [x, y] = at(shownPort);
    popAt = pinned.has(shownPort) ? [x, y - HEAD_RISE * k] : [x, y];
  }

  // The phone strip centres the office on screen: at once when the map is first drawn, then gliding to each office
  // switched to (a jump under reduced motion). Pins to keep in view move it just enough to show them too, or, when
  // they can't share its window with the office, fit the whole map in it.
  // Each pin's head, and the head with its label, in map units; the key changes when one moves (a label is measured
  // again once the font is in).
  const stripPin = (port: PortId): StripPin => {
    const [x] = at(port);
    const head = { left: x - PIN_HALF_WIDTH * k, right: x + PIN_HALF_WIDTH * k };
    const box = placements.get(port)?.box;
    const whole = box ? { left: Math.min(head.left, box.x), right: Math.max(head.right, box.x + box.w) } : head;
    return { head, whole };
  };
  const keepPins = keepPorts.map(stripPin);
  const officePin = isPort(viewedPort) ? stripPin(viewedPort) : null;
  const pinKey = (p: StripPin | null) =>
    p ? [p.head.left, p.whole.left, p.whole.right].map((v) => v.toFixed(1)).join(':') : '';
  const keepKey = keepPins.length > 0 ? [officePin, ...keepPins].map(pinKey).join(' ') : '';
  const centred = useRef(false);
  const wasFitted = useRef(false);
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!strip || !isPort(viewedPort)) return;
    if (fitted) {
      centred.current = true;
      wasFitted.current = true;
      strip.scrollTo({ left: 0, behavior: 'instant' });
      return;
    }
    const [x] = at(viewedPort);
    // Map units to px along the strip.
    const px = (u: number) => ((u - STRIP_VIEW.x) / STRIP_VIEW.w) * strip.scrollWidth;
    const view = strip.clientWidth;
    // An office near the map's end can't reach the middle: the strip stops at that end, with the office in view.
    const max = Math.max(0, strip.scrollWidth - view);
    let left = Math.max(0, Math.min(px(x) - view / 2, max));
    if (keepPins.length > 0 && officePin) {
      const toPx = (sp: Span): Span => ({ left: px(sp.left), right: px(sp.right) });
      const onStrip = (p: StripPin): StripPin => ({ head: toPx(p.head), whole: toPx(p.whole) });
      const office = onStrip(officePin);
      const shown = stripScroll({ centred: left, office, keep: keepPins.map(onStrip), view, max, margin: KEEP_MARGIN });
      if (!shown.fits) {
        setFit({ key: keepPortsKey, height: strip.getBoundingClientRect().height });
        return;
      }
      left = shown.left;
    }
    // Back from the fitted map, which changed the map's size at once, it jumps too.
    const behavior = centred.current && !wasFitted.current && !reducedMotionRef.current ? 'smooth' : 'instant';
    centred.current = true;
    wasFitted.current = false;
    strip.scrollTo({ left, behavior });
    // The pins are read through `keepKey`, which changes whenever they do (and stays empty with nothing to keep, so
    // the office-centred strip runs exactly as before).
  }, [viewedOfficeId, viewedPort, keepKey, fitted]);

  // Under reduced motion ships still move, but a day at a time.
  const nowFraction = reducedMotion ? 0 : fraction();

  return (
    <section ref={cardRef} className={compact ? 'card map-card is-compact' : 'card map-card'} {...guideAttr('map')}>
      <MapStrip on={compact} stripRef={stripRef} fitHeight={fitted ? fit.height : null}>
        <svg
          ref={svgRef}
          className="world-map"
          viewBox={viewBox}
          preserveAspectRatio="xMidYMid meet"
          role="group"
          aria-label={t('map.label')}
          onPointerDown={onMapPointerDown}
          onPointerCancel={onMapPointerCancel}
          onClick={onMapClick}
        >
          <defs>
            <pattern id={wavesId} width="34" height="22" patternUnits="userSpaceOnUse">
              <path className="map-wave" d="M3 7q3-3 6 0t6 0M20 18q3-3 6 0t6 0" />
            </pattern>
          </defs>
          <rect className="map-sea" x="0" y="0" width={MAP.width} height={MAP.height} />
          <rect x="0" y="0" width={MAP.width} height={MAP.height} fill={`url(#${wavesId})`} />

          <g className="map-land">
            {LAND_D.map((d, i) => (
              <path key={`shadow-${i}`} className="land-shadow" d={d} />
            ))}
            {LAND_D.map((d, i) => (
              <path key={`sand-${i}`} className="land-sand" d={d} />
            ))}
            {LAND_D.map((d, i) => (
              <path key={`land-${i}`} className="land-main" d={d} />
            ))}
            {MOUNTAINS.map(([lon, lat], i) => {
              const [x, y] = project(lon, lat);
              return (
                <g key={`mtn-${i}`}>
                  <path className="mtn" d={`M${x - 9},${y + 5}L${x},${y - 8}L${x + 9},${y + 5}Z`} />
                  <path
                    className="mtn-snow"
                    d={`M${x - 3.5},${y - 3}L${x},${y - 8}L${x + 3.5},${y - 3}L${x + 1},${y - 4}L${x - 1},${y - 2.5}Z`}
                  />
                </g>
              );
            })}
            {TREES.map(([lon, lat], i) => {
              const [x, y] = project(lon, lat);
              return (
                <g key={`tree-${i}`}>
                  <rect className="tree-trunk" x={x - 0.9} y={y} width="1.8" height="4" />
                  <circle className={i % 2 ? 'tree-top' : 'tree-top-2'} cx={x} cy={y - 1} r="3.6" />
                </g>
              );
            })}
          </g>

          <g className="map-routes">
            {voyages.map((v) => (
              <g key={v.id} data-route={v.id}>
                {v.path.map((piece, i) => (
                  <path key={`halo-${i}`} className="route-halo" d={lineD(piece)} />
                ))}
                {v.path.map((piece, i) => (
                  <path key={`dots-${i}`} className="route-dots" d={lineD(piece)} />
                ))}
              </g>
            ))}
          </g>

          {/* Clouds drift over the sea and routes but under ports, pins and ships, so they never hide a ship. */}
          <g className="map-clouds">
            {CLOUDS.map((c, i) => (
              <g key={i} className={c.reverse ? 'cloud is-reverse' : 'cloud'}>
                {CLOUD_PUFFS.map(([dx, dy, r], j) => (
                  <circle key={j} cx={c.x + dx} cy={c.y + dy} r={r} />
                ))}
              </g>
            ))}
          </g>

          {/* Transparent hit circles keep every pin and port at least 32 px across. They sit under everything; which
              one a click is for is worked out from where it landed (see onMapClick). */}
          <g className="map-hits">
            {targets.map((h) => (
              <circle key={h.port} className="pin-hit" data-hit={h.port} cx={h.x} cy={h.y} r={hitR} />
            ))}
            {/* A tag's and a canal ring's, as far as `signAt` reaches. */}
            {tagTargets.map((tag) => {
              const h = Math.max(tag.h, hitR * 2);
              const w = Math.max(tag.w, hitR * 2);
              return (
                <rect
                  key={tag.id}
                  className="ev-hit"
                  data-hit-for={tag.id}
                  x={tag.x + tag.w / 2 - w / 2}
                  y={tag.y + tag.h / 2 - h / 2}
                  width={w}
                  height={h}
                />
              );
            })}
            {ringTargets.map((ring) => (
              <circle key={ring.place} className="ev-hit" data-hit-for={ring.place} cx={ring.x} cy={ring.y} r={Math.max(ring.r, hitR)} />
            ))}
          </g>

          <g className="map-ports">
            {plainPorts.map((id) => {
              const [x, y] = at(id);
              const box = placements.get(id)?.box ?? null;
              return (
                <g
                  key={id}
                  className="port-btn"
                  data-port={id}
                  role="button"
                  tabIndex={0}
                  aria-label={t('map.portPin', { city: t(PORTS[id].cityKey) })}
                  aria-expanded={shownPort === id}
                  aria-describedby={describedBy.get(id)}
                  onKeyDown={onPinKey(id)}
                >
                  <circle className="port-focus" cx={x} cy={y} r={7 * k} />
                  <circle className="port" cx={x} cy={y} r={DOT_RADIUS * k} />
                  {box && (
                    <text
                      className="port-label"
                      data-label-for={id}
                      x={box.x + 1}
                      y={box.y + portFont * 0.85}
                      style={compact ? { fontSize: portFont, strokeWidth: 2.4 * k } : undefined}
                    >
                      {t(PORTS[id].cityKey)}
                    </text>
                  )}
                </g>
              );
            })}
          </g>

          <g className="map-pins">
            {pins.map((p) => (
              <Pin
                key={p.port}
                spec={p}
                k={k}
                placement={placements.get(p.port) ?? null}
                viewed={p.officeId !== null && p.officeId === viewedOfficeId}
                expanded={p.kind === 'agent' ? shownPort === p.port : undefined}
                describedBy={describedBy.get(p.port)}
                onKeyDown={onPinKey(p.port)}
              />
            ))}
          </g>

          {/* A port dot inside a pin's head is drawn again over the pins, so the spot that opens that port shows. */}
          <g className="map-dots-over" aria-hidden="true">
            {dotsUnderHeads(
              pins.map((p) => p.port),
              plainPorts,
              k,
            ).map((id) => {
              const [x, y] = at(id);
              return <circle key={id} className="port" data-dot-for={id} cx={x} cy={y} r={DOT_RADIUS * k} />;
            })}
          </g>

          <g className="map-ships">
            {voyages.map((v) => {
              const { move, turn } = shipTransforms(poseAt(v.sh, v.km[0] + (v.km[1] - v.km[0]) * nowFraction), k);
              return (
                <g
                  key={v.id}
                  data-testid="ship"
                  data-ship={v.id}
                  className={v.held ? 'ship is-held' : 'ship'}
                  transform={move}
                  ref={(el) => {
                    const turnEl = el?.querySelector<SVGGElement>('.ship-turn');
                    if (el && turnEl) shipEls.current.set(v.id, { move: el, turn: turnEl });
                    else shipEls.current.delete(v.id);
                  }}
                >
                  <title>{v.title}</title>
                  <g className="ship-turn" transform={turn}>
                    <g className="ship-bob">
                      <path className="ship-wake" d="M-12,3 q2,-2 4,0 M-15,1 q2,-2 4,0" />
                      <rect className="ship-cargo-1" x="-5.5" y="-4.6" width="3.2" height="3.2" rx="0.6" />
                      <rect className="ship-cargo-2" x="-2" y="-4.6" width="3.2" height="3.2" rx="0.6" />
                      <rect className="ship-cabin" x="2" y="-6.5" width="4" height="5" rx="1" />
                      <path className="ship-hull" d="M-8,-1.4 L9,-1.4 L6,3.6 L-6.5,3.6Z" />
                    </g>
                  </g>
                </g>
              );
            })}
          </g>

          {/* Market events' markers, over everything. Each tag is a button that opens its event's card again, and a
              canal's ring opens its event (or the news list); which one a click is for is worked out from where it
              landed (see onMapClick). A port's ring takes no clicks: they go to the port under it. Every ring is
              drawn above every tag, so a crowded tag never hides another place's ring. */}
          <g className="map-events">
            {markViews.map((m) => (
              <g key={m.key} className="ev-mark" data-mark-for={m.key}>
                <path
                  className="ev-leader"
                  aria-hidden="true"
                  pointerEvents="none"
                  d={`M${m.leader[0]},${m.leader[1]}L${m.leader[2].toFixed(1)},${m.leader[3].toFixed(1)}`}
                />
                {m.tags.map((tag) => (
                  <g
                    key={tag.id}
                    className="ev-tag"
                    data-tag={tag.id}
                    data-event-id={tag.line.eventId}
                    role="button"
                    tabIndex={0}
                    onKeyDown={onTagKey(tagTargets.find((x) => x.id === tag.id)!)}
                  >
                    <rect
                      className="ev-focus"
                      aria-hidden="true"
                      x={tag.x - 2.5 * k}
                      y={tag.y - 2.5 * k}
                      width={tag.w + 5 * k}
                      height={(MARK.tag + 5) * k}
                      rx={(MARK.tag / 2 + 2.5) * k}
                    />
                    <rect className="ev-bubble" aria-hidden="true" x={tag.x} y={tag.y} width={tag.w} height={MARK.tag * k} rx={(MARK.tag / 2) * k} />
                    <circle className="ev-icon" aria-hidden="true" cx={tag.x + 9 * k} cy={tag.y + (MARK.tag / 2) * k} r={5 * k} />
                    <rect
                      className="ev-icon-bar"
                      aria-hidden="true"
                      x={tag.x + 6 * k}
                      y={tag.y + (MARK.tag / 2 - 1) * k}
                      width={6 * k}
                      height={2 * k}
                      rx={k}
                    />
                    <text
                      id={tag.id}
                      className="ev-label"
                      x={tag.x + MARK.textX * k}
                      y={tag.y + MARK.baseline * k}
                      style={compact ? { fontSize: MARK.font * k } : undefined}
                    >
                      {tag.line.lead}
                      <tspan className="ev-days">{tag.line.days}</tspan>
                    </text>
                  </g>
                ))}
              </g>
            ))}
            <g className="ev-rings" aria-hidden="true">
              {markViews.map((m) => (
                <circle
                  key={m.key}
                  className={isPort(m.key) ? 'ev-ring' : 'ev-ring is-gate'}
                  data-ring-for={m.key}
                  pointerEvents={isPort(m.key) ? 'none' : undefined}
                  cx={m.x}
                  cy={m.y}
                  r={MARK.ring * k}
                />
              ))}
            </g>
          </g>

          {/* Measures label text in the label's own font; never shown. */}
          <text ref={measureRef} className="label-measure" aria-hidden="true" x="0" y="0" />
        </svg>
      </MapStrip>

      <div ref={tagRef} className="map-tag">
        <span className="map-tag-icon">
          <BoatIcon size={compact ? 14 : 16} />
        </span>
        {tn('map.shipsAtSea', atSea.length)}
      </div>
      <div ref={legendRef} className="map-legend">
        <span>
          <i className="is-office" />
          {t('map.offices', { n: state.offices.length })}
        </span>
        <span>
          <i className="is-agent" />
          {t('map.agents', { n: state.agents.length })}
        </span>
      </div>

      {ticker}

      {shownPort && (
        <PinPopup
          key={shownPort}
          state={state}
          portId={shownPort}
          variant={popupVariant}
          store={store}
          onClose={() => close(true)}
          onOfficeOpened={officeOpened}
          cardRef={cardRef}
          svgRef={svgRef}
          at={popAt}
        />
      )}
    </section>
  );
}

/** On the phone, the map sits in a strip that scrolls sideways; on a laptop it's drawn straight into the card. */
function MapStrip({
  on,
  stripRef,
  fitHeight,
  children,
}: {
  on: boolean;
  stripRef: RefObject<HTMLDivElement | null>;
  /** The strip's height while it shows the whole map fitted to its width (the height it had before); null otherwise. */
  fitHeight: number | null;
  children: ReactNode;
}) {
  if (!on) return children;
  const fitted = fitHeight !== null;
  return (
    <div ref={stripRef} className={fitted ? 'map-strip is-fitted' : 'map-strip'} style={fitted ? { height: fitHeight } : undefined}>
      {children}
    </div>
  );
}

interface PinProps {
  spec: PinSpec;
  /** Size multiplier: 1 on laptop, bigger on phone. */
  k: number;
  /** Where its label bubble goes; null hides it (a crowded phone strip). */
  placement: Placement | null;
  /** The office on screen. */
  viewed: boolean;
  /** For a pin that opens the popup: whether its popup is open. */
  expanded: boolean | undefined;
  /** The ids of its market event marker's tags, which describe it. */
  describedBy: string | undefined;
  onKeyDown: (e: KeyboardEvent) => void;
}

function Pin({ spec, k, placement, viewed, expanded, describedBy, onKeyDown }: PinProps) {
  const { port, kind, city, sub, label } = spec;
  const [x, y] = at(port);
  const box = placement?.box ?? null;
  const leader = placement?.leader ?? null;
  const fill = kind === 'office' ? 'var(--office)' : 'var(--agent)';

  return (
    <g
      className={viewed ? 'pin is-viewed' : 'pin'}
      data-testid={`pin-${kind}`}
      data-port={port}
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-expanded={expanded}
      aria-describedby={describedBy}
      aria-current={viewed ? 'true' : undefined}
      onKeyDown={onKeyDown}
    >
      {leader && <path className="pin-leader" d={`M${leader[0].toFixed(1)},${leader[1].toFixed(1)}L${leader[2].toFixed(1)},${leader[3].toFixed(1)}`} />}
      {/* An agent's pin head is what a guide bubble rings (tour step 1). */}
      <g transform={`translate(${x},${y}) scale(${0.85 * k})`} {...(kind === 'agent' ? guideAttr('agentPin') : {})}>
        {viewed && <circle className="pin-ring" cx="0" cy="-18" r="15" />}
        <circle className="pin-focus" cx="0" cy="-18" r="15" />
        <path className="pin-shape" style={{ fill }} d="M0,0 C-5,-7 -10,-11 -10,-18 A10,10 0 1 1 10,-18 C10,-11 5,-7 0,0Z" />
        {kind === 'office' ? (
          <path className="pin-house" d="M-5,-16 L0,-22 L5,-16 L5,-12 L-5,-12Z" />
        ) : (
          <path className="pin-flag" d="M-3,-11 L-3,-24 M-3,-24 L5,-21 L-3,-18" />
        )}
      </g>
      {box && (
        <g data-label-for={port}>
          <rect className="pin-bubble" x={box.x} y={box.y} width={box.w} height={box.h} rx={8 * k} />
          <text className="pin-city" x={box.x + 7 * k} y={box.y + (sub ? 10 : 10.3) * k} style={{ fontSize: 10 * k }}>
            {city}
          </text>
          {sub && (
            <text className="pin-sub" x={box.x + 7 * k} y={box.y + 18.5 * k} style={{ fontSize: 7.5 * k }}>
              {sub}
            </text>
          )}
        </g>
      )}
    </g>
  );
}
