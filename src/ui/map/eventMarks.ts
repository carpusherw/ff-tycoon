import { listOf } from '../../i18n';
import type { I18n } from '../../i18n/I18nProvider';
import { closuresOn, daysLeft } from '../../rules/eventStep';
import type { EventId, GateId, MarketEvent } from '../../rules/marketEvents';
import type { GameState, Shipment } from '../../rules/types';
import { GATES, laneCrosses, lateDays, passesGate, type Closure } from '../../rules/voyage';
import { coords, PORTS, type PortId } from '../../rules/world';
import { project, type XY } from './projection';

/**
 * What the map says about market events (§12, What the player sees): a marker on each closed or queuing canal, strait
 * and port, and why a late ship is late. The rules decide everything; this only reads the live events.
 */

/** One event's tag in a marker: "{what} · {n} d", split where the days begin so they can be drawn apart. */
export interface MarkLine {
  eventId: string;
  text: string;
  /** `text` up to the days, and the days with what follows them. */
  lead: string;
  days: string;
}

/** A marker: its place (a gate id or a port id), the point its ring sits on, and its events' tags, oldest first. */
export interface MarkSpec {
  key: string;
  x: number;
  y: number;
  lines: MarkLine[];
}

const isPort = (id: string): id is PortId => Object.hasOwn(PORTS, id);

/** The middle of a canal or strait, where its ring goes. */
export function gatePoint(gate: GateId): XY {
  const [a, b] = GATES[gate].map((id) => project(...coords(id)));
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/** A gate's or a port's name. */
function placeName({ t }: I18n, place: string): string {
  return isPort(place) ? t(PORTS[place].cityKey) : t(`place.${place as GateId}`);
}

/** What a closure does at its place, as the news list says it: closed, on strike, or ships queuing. */
function whatOf(i18n: I18n, c: Closure): string {
  const place = placeName(i18n, 'gate' in c.at ? c.at.gate : c.at.port);
  if (c.queue) return i18n.t('news.fx.queue', { min: c.queue[0], max: c.queue[1], place });
  if (c.event === 'strike') return i18n.t('news.fx.strike', { port: place });
  return i18n.t('news.fx.closed', { place });
}

/** "{what} · {n} d", with the days apart. */
function markLine({ t }: I18n, ev: MarketEvent, what: string, day: number): MarkLine {
  const n = daysLeft(ev, day);
  const text = t('map.evMark', { what, n });
  const template = t('map.evMark', { what: '\u0000', n: '\u0001' });
  const lead = template.slice(0, template.indexOf('\u0001')).replace('\u0000', what);
  return { eventId: ev.id, text, lead, days: text.slice(lead.length) };
}

/**
 * Today's markers: one per canal, strait or port that a running route or port event closes or queues, with a tag per
 * event there and its days left. An event still in its warning closes nothing yet, and the pandemic's boom, a demand
 * event (§12), marks no port.
 */
export function eventMarks(i18n: I18n, s: GameState): MarkSpec[] {
  const live = s.events?.live ?? [];
  const byPlace = new Map<string, { ev: MarketEvent; what: string }[]>();
  for (const c of closuresOn(s, s.day)) {
    if (c.event === 'pandemic') continue;
    const ev = live.find((e) => e.id === c.eventId);
    const key = 'gate' in c.at ? c.at.gate : c.at.port;
    if (!ev || !(isPort(key) || key in GATES)) continue;
    const list = byPlace.get(key) ?? [];
    list.push({ ev, what: whatOf(i18n, c) });
    byPlace.set(key, list);
  }
  return [...byPlace].map(([key, list]) => {
    const [x, y] = isPort(key) ? project(PORTS[key].lon, PORTS[key].lat) : gatePoint(key as GateId);
    const lines = [...list]
      .sort((a, b) => a.ev.startDay - b.ev.startDay || a.ev.id.localeCompare(b.ev.id))
      .map(({ ev, what }) => markLine(i18n, ev, what, s.day));
    return { key, x, y, lines };
  });
}

/** Whether a ship's hold covers `day`: from the evening it was set to its last day held. */
export function holdOn(sh: Shipment, day: number): boolean {
  const hold = sh.voyage?.hold;
  return !!hold && hold.since <= day && day <= hold.until;
}

/** The running event behind a cause of a ship's: the one holding it, naming it, or shutting its way or its port. */
function causeEvent(live: readonly MarketEvent[], sh: Shipment, cause: EventId, day: number): MarketEvent | undefined {
  const running = live.filter((ev) => ev.event === cause && ev.startDay <= day);
  return (
    running.find((ev) => ev.id === sh.voyage?.hold?.eventId) ??
    running.find((ev) => ev.shipmentIds.includes(sh.id)) ??
    running.find((ev) => ev.portIds.includes(sh.toPortId)) ??
    running.find((ev) => ev.gate !== null && (laneCrosses(sh.fromPortId, sh.toPortId, ev.gate) || passesGate(sh, ev.gate, day)))
  );
}

/** Whether a closure is at a ship's port, or at a gate. */
function placeOf(c: Closure, sh: Shipment): boolean {
  return 'gate' in c.at || c.at.port === sh.toPortId;
}

/**
 * Tooltips for the ships at sea on `s`'s day: each one's customer and lane, and when it's late, by how much (its
 * whole delay) and why. The reason names every cause once, oldest first, joined as the language joins a list: a
 * running closure in its marker's words ("Southern Red Sea closed"), anything else by its event's name. While the
 * ship waits at a place, its last entry says where instead ("waiting at Panama Canal"), unless what it waits for has
 * no marker to explain it (the pandemic's queue), or a bankrupt carrier stranded it there since (the rules keep the
 * hold of the closure it was waiting at): those are named.
 */
export function shipTitles(i18n: I18n, s: GameState): (sh: Shipment, customer: string) => string {
  const { t, tn, lang } = i18n;
  const live = s.events?.live ?? [];
  // Today's closures are worked out once, for every ship.
  let today: Closure[] | null = null;
  const closures = () => (today ??= closuresOn(s, s.day));
  const city = (id: string) => (isPort(id) ? t(PORTS[id].cityKey) : id);

  const phrase = (sh: Shipment, cause: EventId): string => {
    const ev = causeEvent(live, sh, cause, s.day);
    const c = ev && closures().find((x) => x.eventId === ev.id && x.event !== 'pandemic' && placeOf(x, sh));
    return c ? whatOf(i18n, c) : t(`ev.${cause}.name`);
  };

  // Most late ships have one cause: only a longer list is joined.
  const joined = (parts: string[]) => (parts.length === 1 ? parts[0] : listOf(lang, parts));
  const reasonOf = (sh: Shipment): string | null => {
    const causes = [...new Set(sh.voyage?.causes ?? [])];
    if (causes.length === 0) return null;
    const hold = sh.voyage!.hold;
    // What it waits for: the event holding it, or its latest cause once that event has left the news.
    const waitsFor =
      hold?.place && holdOn(sh, s.day) ? (live.find((ev) => ev.id === hold.eventId)?.event ?? causes.at(-1)) : undefined;
    const stranded = sh.voyage!.causes.at(-1) === 'bankrupt';
    if (hold?.place && waitsFor !== undefined && waitsFor !== 'pandemic' && !stranded) {
      const rest = causes.filter((cause) => cause !== waitsFor).map((cause) => phrase(sh, cause));
      return joined([...rest, t('map.shipWaiting', { place: placeName(i18n, hold.place) })]);
    }
    return joined(causes.map((cause) => phrase(sh, cause)));
  };

  return (sh, customer) => {
    const ship = t('map.ship', { customer, from: city(sh.fromPortId), to: city(sh.toPortId) });
    const late = lateDays(sh);
    const reason = late > 0 ? reasonOf(sh) : null;
    return reason === null ? ship : tn('map.shipLate', late, { ship, reason });
  };
}
