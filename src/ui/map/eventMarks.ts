import type { I18n } from '../../i18n/I18nProvider';
import { closuresOn, daysLeft } from '../../rules/eventStep';
import type { EventId, GateId, MarketEvent } from '../../rules/marketEvents';
import type { GameState, Shipment } from '../../rules/types';
import { GATES, lateDays, passesGate, type Closure } from '../../rules/voyage';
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

/** Whether a ship's usual lane, from its port to its port, crosses `gate`. */
function onUsualLane(sh: Shipment, gate: GateId, day: number): boolean {
  return passesGate({ status: 'quoting', fromPortId: sh.fromPortId, toPortId: sh.toPortId } as Shipment, gate, day);
}

/** The running event behind a cause of a ship's: the one holding it, naming it, or shutting its way or its port. */
function causeEvent(s: GameState, sh: Shipment, cause: EventId): MarketEvent | undefined {
  const live = (s.events?.live ?? []).filter((ev) => ev.event === cause && ev.startDay <= s.day);
  return (
    live.find((ev) => ev.id === sh.voyage?.hold?.eventId) ??
    live.find((ev) => ev.shipmentIds.includes(sh.id)) ??
    live.find((ev) => ev.portIds.includes(sh.toPortId)) ??
    live.find((ev) => ev.gate !== null && (onUsualLane(sh, ev.gate, s.day) || passesGate(sh, ev.gate, s.day)))
  );
}

/**
 * Why a ship is late, for its tooltip: a bankrupt carrier's, when the ship is one it stranded (the rules keep the
 * hold of a closure it was already waiting at); else where it waits, while it waits there; else its latest cause, in
 * the words of that event's marker while the event runs, or by the event's name.
 */
function reasonOf(i18n: I18n, s: GameState, sh: Shipment): string | null {
  const { t } = i18n;
  const live = s.events?.live ?? [];
  if (live.some((ev) => ev.event === 'bankrupt' && ev.startDay <= s.day && ev.shipmentIds.includes(sh.id))) {
    return t('ev.bankrupt.name');
  }
  const hold = sh.voyage?.hold;
  if (hold?.place && holdOn(sh, s.day)) return t('map.shipWaiting', { place: placeName(i18n, hold.place) });
  const cause = sh.voyage?.causes.at(-1);
  if (!cause) return null;
  const ev = causeEvent(s, sh, cause);
  const c = ev && closuresOn(s, s.day).find((x) => x.eventId === ev.id && x.event !== 'pandemic' && placeOf(x, sh));
  return c ? whatOf(i18n, c) : t(`ev.${cause}.name`);
}

/** Whether a closure is at a ship's port, or at a gate. */
function placeOf(c: Closure, sh: Shipment): boolean {
  return 'gate' in c.at || c.at.port === sh.toPortId;
}

/** A ship's tooltip: its customer and lane, and when it's late, by how much and why. */
export function shipTitle(i18n: I18n, s: GameState, sh: Shipment, customer: string): string {
  const { t, tn } = i18n;
  const city = (id: string) => (isPort(id) ? t(PORTS[id].cityKey) : id);
  const ship = t('map.ship', { customer, from: city(sh.fromPortId), to: city(sh.toPortId) });
  const late = lateDays(sh);
  const reason = late > 0 ? reasonOf(i18n, s, sh) : null;
  return reason === null ? ship : tn('map.shipLate', late, { ship, reason });
}
