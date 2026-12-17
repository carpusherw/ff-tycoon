import { B } from './balance';
import { customerName } from './chain';
import { addLog } from './log';
import { SHIP_EVENTS, type EventId, type GateId, type MarketEvent, type MarketEvents, type WatersId } from './marketEvents';
import { CARRIER_NAMES, SHIP_NAMES } from './names';
import { farEndFor, lanesFor } from './network';
import { chance, nextFloat, pick, randInt, randRange } from './rng';
import { newId } from './ids';
import type { GameState, LogEntry, Msg, Shipment, Task } from './types';
import { holdShip, inWaters, passesGate, replan, type Closure } from './voyage';
import type { PortId } from './world';

/**
 * The life of a market event (§12): announcing it, its start, its turn (a tariff taking effect, the pandemic's
 * boom), a tariff's twist, and its end, each with a log line and a news line; its one card; the ships it holds and
 * the incident tasks it brings. Every random draw comes from `s.events.rngState`, never the main stream.
 *
 * An event acts on every day from `startDay` to `endDay`, both included, and leaves `live` on day `endDay + 1`. An
 * event with no warning starts the day it is announced.
 */

const E = B.events;

/** The East Asian ports a typhoon can close, and the neighbours that close with them half the time. */
const TYPHOON_PORTS: readonly PortId[] = ['TPE', 'SHA', 'SZX', 'PUS', 'TYO'];
const TYPHOON_NEIGHBOURS: readonly [PortId, PortId][] = [
  ['TPE', 'SHA'],
  ['TPE', 'SZX'],
  ['SHA', 'PUS'],
  ['PUS', 'TYO'],
];

/** Events that are good news: their lines are logged as good. */
const GOOD: readonly EventId[] = ['peak', 'ecom', 'toy', 'cover'];
/** Downturns: the first one's card says where to let staff go. */
const DOWNTURNS: readonly EventId[] = ['tariff', 'fuel', 'rateWar', 'pandemic'];
/** Ship events that bring an incident task: the ghost ship only makes its ship late. */
const INCIDENTS: readonly EventId[] = ['accident', 'duck', 'pirates', 'bankrupt'];
/** Pirates' waters other than the Caribbean, which counts only now and then. */
const OPEN_WATERS: readonly WatersId[] = ['aden', 'malacca', 'guinea'];

/** Days `ev` still acts from `day` on: `endDay − day + 1`. */
export function daysLeft(ev: MarketEvent, day: number): number {
  return ev.endDay - day + 1;
}

const lengthOf = (ev: Pick<MarketEvent, 'startDay' | 'endDay'>) => ev.endDay - ev.startDay + 1;
const between = (ev: MarketEvent, day: number) => ev.startDay <= day && day <= ev.endDay;

/** The ports of the company's offices and agents, each once, offices first. */
function companyPorts(s: GameState): string[] {
  return [...new Set([...s.offices.map((o) => o.portId), ...s.agents.map((a) => a.portId)])];
}

/**
 * What is shut or queuing on `day`: one closure per closed gate or port of each event acting that day. An event still
 * in its warning closes nothing. The pandemic's boom queues every company port.
 */
export function closuresOn(s: GameState, day: number): Closure[] {
  if (!s.events) return [];
  const out: Closure[] = [];
  for (const ev of s.events.live) {
    if (!between(ev, day)) continue;
    const base = { eventId: ev.id, event: ev.event, from: ev.startDay, until: ev.endDay };
    const queue = [...E.queueDays] as [number, number];
    switch (ev.event) {
      case 'stuck':
      case 'conflict':
      case 'monster':
        out.push({ ...base, at: { gate: ev.gate! }, queue: null });
        break;
      case 'drought':
        out.push({ ...base, at: { gate: ev.gate! }, queue });
        break;
      case 'strike':
      case 'typhoon':
      case 'gulls':
        for (const port of ev.portIds) out.push({ ...base, at: { port }, queue: null });
        break;
      case 'congestion':
        for (const port of ev.portIds) out.push({ ...base, at: { port }, queue });
        break;
      case 'pandemic':
        if (day < ev.turnDay!) break;
        for (const port of companyPorts(s)) out.push({ ...base, from: ev.turnDay!, at: { port }, queue });
        break;
      default:
        break;
    }
  }
  return out;
}

/**
 * An incident task at the office that sold `sh`, named for the event. It draws its workload from the events' stream
 * and takes its deadline straight from `B.tasks.incident`: it is made before the day's effects are folded, and no
 * effect changes it. Finishing it changes nothing else; missing it costs the Operations late fee.
 */
export function createIncidentTask(s: GameState, sh: Shipment, what: Msg): Task {
  const spec = B.tasks.incident;
  const officeId = sh.sellingOfficeId!;
  const task: Task = {
    id: newId(s, 't'),
    kind: 'incident',
    officeId,
    dept: 'ops',
    shipmentId: sh.id,
    workload: randRange(s.events!, spec.workload[0], spec.workload[1]),
    progress: 0,
    minDuration: spec.minDuration,
    createdDay: s.day,
    deadline: s.day + spec.deadlineDays,
    assigneeId: null,
    late: false,
    what,
  };
  s.tasks.push(task);
  return task;
}

/** Days drawn from an inclusive range. */
const draw = (ev: MarketEvents, range: readonly [number, number]) => randInt(ev, range[0], range[1]);

/** "+30%" or "−50%" (a true minus sign) for a multiplier. */
function pct(mul: number): string {
  const n = Math.round((mul - 1) * 100);
  return n < 0 ? `−${-n}%` : `+${n}%`;
}

/**
 * What a demand or price event does as it starts, for its card's For you line: `lever:pct` pairs joined by commas,
 * each a `news.fx.<lever>` phrase (`renderMsg` joins them as a list).
 */
function effectsParam(event: EventId): string | null {
  const fx = (pairs: [string, number][]) => pairs.map(([lever, mul]) => `${lever}:${pct(mul)}`).join(',');
  switch (event) {
    case 'peak':
      return fx([['requests', E.peak.requests], ['margin', E.peak.margin]]);
    case 'ecom':
      return fx([['requests', E.ecom.requests]]);
    case 'tariff':
      return fx([['requests', E.tariff.rushRequests]]);
    case 'fuel':
      return fx([['margin', E.fuel.margin]]);
    case 'rateWar':
      return fx([['margin', E.rateWar.margin]]);
    case 'pandemic':
      return fx([['requests', E.pandemic.crashRequests]]);
    case 'toy':
      return fx([['requests', E.toy.requests]]);
    case 'cover':
      return fx([['newRequests', E.cover.newRequests]]);
    default:
      return null;
  }
}

/** The company's ships at sea it sold that no live event names, waiting or not: the ones a bankruptcy can strand. */
function unnamedShips(s: GameState): Shipment[] {
  const named = new Set(s.events!.live.flatMap((ev) => ev.shipmentIds));
  return s.shipments.filter((sh) => sh.kind === 'sale' && sh.status === 'atSea' && !named.has(sh.id));
}

/** Of those, the ones not held either: the ones an accident, duck or ghost ship can pick. */
function freeShips(s: GameState): Shipment[] {
  return unnamedShips(s).filter((sh) => !sh.voyage?.hold);
}

/** A ship name no live event uses. */
function shipName(s: GameState): string {
  const used = new Set(s.events!.live.map((ev) => ev.ship));
  const free = SHIP_NAMES.filter((n) => !used.has(n));
  return pick(s.events!, free.length > 0 ? free : SHIP_NAMES);
}

/** Suez or Panama, preferring one the company's lanes pass. */
function pickCanal(s: GameState): GateId {
  const canals: GateId[] = ['suez', 'panama'];
  const lanes: [string, string][] = [];
  for (const office of s.offices) {
    for (const region of lanesFor(s, office.id)) lanes.push([office.portId, farEndFor(s, region).portId]);
  }
  const used = canals.filter((gate) =>
    lanes.some(([from, to]) =>
      passesGate({ status: 'quoting', fromPortId: from, toPortId: to } as Shipment, gate, s.day),
    ),
  );
  return pick(s.events!, used.length > 0 ? used : canals);
}

/** One or two neighbouring typhoon ports: the company's if any, and half the time a neighbour. */
function pickTyphoonPorts(s: GameState): string[] {
  const ours = TYPHOON_PORTS.filter((p) => companyPorts(s).includes(p));
  const first = pick(s.events!, ours.length > 0 ? ours : TYPHOON_PORTS);
  if (!chance(s.events!, E.typhoon.pairShare)) return [first];
  const neighbours = TYPHOON_NEIGHBOURS.flatMap(([a, b]) => (a === first ? [b] : b === first ? [a] : []));
  return [first, pick(s.events!, neighbours)];
}

/** A ship in pirates' waters today, and which waters; the Caribbean's ships count only with `caribbeanShare`. */
function pickPirateShip(s: GameState): { sh: Shipment; waters: WatersId } | null {
  const waters = chance(s.events!, E.pirates.caribbeanShare) ? [...OPEN_WATERS, 'caribbean' as const] : OPEN_WATERS;
  const found: { sh: Shipment; waters: WatersId }[] = [];
  for (const sh of freeShips(s)) {
    const w = waters.find((id) => inWaters(sh, id, s.day));
    if (w) found.push({ sh, waters: w });
  }
  return found.length > 0 ? pick(s.events!, found) : null;
}

/** An event being prepared: everything but its card's words, which it keeps once it is announced. */
type Draft = Omit<MarketEvent, 'card'>;

/** An announced event with nothing picked yet; it gets its id once it is announced. */
function blank(s: GameState, event: EventId): Draft {
  return {
    id: '',
    event,
    announcedDay: s.day,
    startDay: s.day,
    endDay: s.day,
    turnDay: null,
    twist: null,
    gate: null,
    waters: null,
    portIds: [],
    shipmentIds: [],
    ship: null,
    carrier: null,
    form: 1,
    late: null,
  };
}

/** Sets a warned event's start `warning` days ahead and its length. */
function schedule(ev: Draft, warning: number, lasts: number): void {
  ev.startDay = ev.announcedDay + warning;
  ev.endDay = ev.startDay + lasts - 1;
}

/** The ships of the company heading for `ports`, and those waiting to leave them. */
function portCounts(s: GameState, ports: readonly string[]): { heading: number; leaving: number } {
  let heading = 0;
  let leaving = 0;
  for (const sh of s.shipments) {
    if (sh.status === 'atSea' && ports.includes(sh.toPortId)) heading += 1;
    if (sh.status === 'origin' && ports.includes(sh.fromPortId)) leaving += 1;
  }
  return { heading, leaving };
}

const plural = (base: string, n: number) => `${base}.${n === 1 ? 'one' : 'other'}` as Msg['key'];

/** The card's For you line for a port event. */
function portYou(s: GameState, ports: readonly string[]): Msg {
  const port = ports.join(',');
  const { heading, leaving } = portCounts(s, ports);
  if (heading > 0) return { key: plural('news.you.heading', heading), params: { n: heading, port } };
  if (leaving > 0) return { key: plural('news.you.leaving', leaving), params: { n: leaving, port } };
  return { key: 'news.you.noPort', params: { port } };
}

/** The card's For you line for a gate event: the company's ships due to pass it. */
function gateYou(s: GameState, gate: GateId): Msg {
  const n = s.shipments.filter(
    (sh) => (sh.status === 'atSea' || sh.status === 'origin') && passesGate(sh, gate, s.day),
  ).length;
  if (n > 0) return { key: plural('news.you.pass', n), params: { n, place: gate } };
  return { key: 'news.you.none', params: { place: gate } };
}

/** The card's words, as announced, and for a ship event how many days its ship is held. */
interface Announced {
  ev: Draft;
  head: Msg;
  body: Msg;
  you: Msg;
  late?: number;
}

/**
 * Picks what an event acts on and draws its dates, and returns its card's words; null when a ship event finds no
 * ship (pirates may try again on a later day).
 */
function prepare(s: GameState, event: EventId): Announced | null {
  const rng = s.events!;
  const ev = blank(s, event);
  const n = () => ev.startDay - ev.announcedDay;
  const days = () => lengthOf(ev);
  switch (event) {
    case 'stuck': {
      ev.gate = pickCanal(s);
      schedule(ev, 0, draw(rng, E.stuck.lasts));
      return {
        ev,
        head: { key: 'ev.stuck.head', params: { canal: ev.gate } },
        body: { key: ev.gate === 'panama' ? 'card.stuck.panama' : 'card.stuck', params: { canal: ev.gate, days: days() } },
        you: gateYou(s, ev.gate),
      };
    }
    case 'drought': {
      ev.gate = 'panama';
      schedule(ev, draw(rng, E.drought.warning), draw(rng, E.drought.lasts));
      const [min, max] = E.queueDays;
      return {
        ev,
        head: { key: 'ev.drought.head' },
        body: { key: 'card.drought', params: { n: n(), days: days(), canal: ev.gate, min, max } },
        you: gateYou(s, ev.gate),
      };
    }
    case 'conflict': {
      ev.gate = 'redSea';
      schedule(ev, draw(rng, E.conflict.warning), draw(rng, E.conflict.lasts));
      return {
        ev,
        head: { key: 'ev.conflict.head' },
        body: { key: 'card.conflict', params: { n: n(), days: days() } },
        you: gateYou(s, ev.gate),
      };
    }
    case 'monster': {
      ev.gate = 'malacca';
      schedule(ev, draw(rng, E.monster.warning), draw(rng, E.monster.lasts));
      return {
        ev,
        head: { key: 'ev.monster.head' },
        body: { key: 'card.monster', params: { n: n(), days: days() } },
        you: gateYou(s, ev.gate),
      };
    }
    case 'strike':
    case 'congestion':
    case 'gulls': {
      const port = pick(rng, companyPorts(s));
      ev.portIds = [port];
      if (event === 'strike') schedule(ev, draw(rng, E.strike.warning), draw(rng, E.strike.lasts));
      else if (event === 'congestion') schedule(ev, draw(rng, E.congestion.warning), draw(rng, E.congestion.lasts));
      else schedule(ev, 0, draw(rng, E.gulls.lasts));
      const [min, max] = E.queueDays;
      const body: Msg =
        event === 'strike'
          ? { key: 'card.strike', params: { port, n: n(), days: days() } }
          : event === 'congestion'
            ? { key: 'card.congestion', params: { n: n(), days: days(), port, min, max } }
            : { key: 'card.gulls', params: { port, days: days() } };
      return { ev, head: { key: `ev.${event}.head`, params: { port } }, body, you: portYou(s, ev.portIds) };
    }
    case 'typhoon': {
      ev.portIds = pickTyphoonPorts(s);
      schedule(ev, draw(rng, E.typhoon.warning), draw(rng, E.typhoon.lasts));
      return {
        ev,
        head: { key: 'ev.typhoon.head', params: { port: ev.portIds[0] } },
        body: { key: 'card.typhoon', params: { n: n(), ports: ev.portIds.join(','), days: days() } },
        you: portYou(s, ev.portIds),
      };
    }
    case 'accident':
    case 'duck':
    case 'ghost':
    case 'pirates': {
      let sh: Shipment;
      if (event === 'pirates') {
        const found = pickPirateShip(s);
        if (!found) return null;
        sh = found.sh;
        ev.waters = found.waters;
      } else {
        const ships = freeShips(s);
        if (ships.length === 0) return null;
        sh = pick(rng, ships);
      }
      ev.shipmentIds = [sh.id];
      ev.ship = shipName(s);
      if (event === 'accident') ev.form = pick(rng, [1, 2] as const);
      const late = draw(rng, E[event].late);
      ev.late = late;
      const ship = ev.ship;
      const head: Msg =
        event === 'pirates'
          ? { key: 'ev.pirates.head', params: { ship, waters: ev.waters! } }
          : { key: ev.form === 2 ? 'ev.accident.head2' : `ev.${event}.head`, params: { ship } };
      const body: Msg = { key: ev.form === 2 ? 'card.accident2' : `card.${event}`, params: { days: late } };
      const customer = customerName(s, sh);
      const you: Msg = { key: event === 'ghost' ? 'news.you.shipOnly' : 'news.you.ship', params: { ship, customer } };
      return { ev, head, body, you, late };
    }
    case 'bankrupt': {
      ev.carrier = pick(rng, CARRIER_NAMES);
      schedule(ev, draw(rng, E.bankrupt.warning), 1);
      const [min, max] = E.bankrupt.late;
      const atSea = unnamedShips(s).length;
      return {
        ev,
        head: { key: 'ev.bankrupt.head', params: { carrier: ev.carrier } },
        body: { key: 'card.bankrupt', params: { carrier: ev.carrier, n: n(), min, max } },
        you: atSea === 0 ? { key: 'news.you.atSeaNone' } : { key: plural('news.you.atSea', atSea), params: { n: atSea } },
      };
    }
    case 'cyber': {
      ev.carrier = pick(rng, CARRIER_NAMES);
      schedule(ev, 0, draw(rng, E.cyber.lasts));
      const bookings = s.tasks.filter((t) => t.kind === 'booking').length;
      return {
        ev,
        head: { key: 'ev.cyber.head', params: { carrier: ev.carrier } },
        body: { key: 'card.cyber', params: { days: days() } },
        you: bookings === 0 ? { key: 'news.you.noBookings' } : { key: plural('news.you.bookings', bookings), params: { n: bookings } },
      };
    }
    case 'tariff': {
      const rush = draw(rng, E.tariff.rush);
      const slump = draw(rng, E.tariff.slump);
      // Both drawn every time, so a tariff that will be paused or extended leaves the stream as one that won't.
      const kind = nextFloat(rng);
      const at = randRange(rng, E.tariff.pausedAt[0], E.tariff.pausedAt[1]);
      ev.turnDay = ev.startDay + rush;
      ev.endDay = ev.turnDay + slump - 1;
      if (kind < E.tariff.pausedShare) {
        ev.twist = { kind: 'paused', day: ev.turnDay + Math.max(1, Math.round(slump * at)) };
      } else if (kind < E.tariff.pausedShare + E.tariff.extendedShare) {
        ev.twist = { kind: 'extended', day: ev.endDay };
      }
      return {
        ev,
        head: { key: 'ev.tariff.head' },
        body: { key: 'card.tariff', params: { n: rush } },
        you: { key: 'news.you.effects', params: { effects: effectsParam(event)! } },
      };
    }
    case 'pandemic': {
      schedule(ev, draw(rng, E.pandemic.warning), E.pandemic.crash + E.pandemic.boom);
      ev.turnDay = ev.startDay + E.pandemic.crash;
      return {
        ev,
        head: { key: 'ev.pandemic.head' },
        body: { key: 'card.pandemic', params: { n: n(), days: E.pandemic.crash, boom: E.pandemic.boom } },
        you: { key: 'news.you.effects', params: { effects: effectsParam(event)! } },
      };
    }
    case 'peak':
    case 'ecom':
    case 'fuel':
    case 'rateWar':
    case 'toy':
    case 'cover': {
      const spec = E[event];
      schedule(ev, 'warning' in spec ? draw(rng, spec.warning) : 0, draw(rng, spec.lasts));
      const params: Record<string, number> = event === 'cover' ? { days: days() } : { n: n(), days: days() };
      return {
        ev,
        head: { key: `ev.${event}.head` },
        body: { key: `card.${event}`, params },
        you: { key: 'news.you.effects', params: { effects: effectsParam(event)! } },
      };
    }
  }
}

const toneOf = (event: EventId): LogEntry['tone'] => (GOOD.includes(event) ? 'good' : 'bad');

/** A line in the log, and in the news from today through `untilDay` (newest first), naming the event that wrote it. */
function tell(s: GameState, ev: MarketEvent, tone: LogEntry['tone'], untilDay: number, msg: Msg): void {
  addLog(s, tone, msg);
  s.events!.news.unshift({ day: s.day, untilDay, msg, eventId: ev.id });
}

/** The last day an event's first line stays in the news: until it starts, turns or ends. */
function firstLineUntil(ev: MarketEvent): number {
  if (ev.startDay > ev.announcedDay) return ev.startDay - 1;
  if (ev.turnDay !== null) return ev.turnDay - 1;
  return ev.endDay;
}

/** Holds a ship for an event from today, with an incident task when the event brings one. */
function strand(s: GameState, ev: MarketEvent, sh: Shipment, days: number, what: Msg): number {
  holdShip(s, sh, days, { event: ev.event, eventId: ev.id });
  if (INCIDENTS.includes(ev.event)) createIncidentTask(s, sh, what);
  return sh.voyage!.hold!.until;
}

/**
 * What an event does as it starts: a ship event holds its ship `late` days, its last day held being the event's
 * last; a bankruptcy strands up to `max` of the ships at sea (each with `share`, at least one); a closed gate lets
 * every ship at sea choose its course again. A ship event's incident task is named `what`, its headline.
 */
function begin(s: GameState, ev: MarketEvent, ship?: { what: Msg; late: number }): void {
  const rng = s.events!;
  if (ship) {
    const sh = s.shipments.find((x) => x.id === ev.shipmentIds[0])!;
    ev.endDay = strand(s, ev, sh, ship.late, ship.what);
  } else if (ev.event === 'bankrupt') {
    // A ship already waiting at a port, a gate or in a queue waits that much longer (`holdShip`).
    const ships = unnamedShips(s);
    let chosen = ships.filter(() => chance(rng, E.bankrupt.share));
    if (chosen.length === 0 && ships.length > 0) chosen = [pick(rng, ships)];
    while (chosen.length > E.bankrupt.max) chosen.splice(randInt(rng, 0, chosen.length - 1), 1);
    const what: Msg = { key: 'ev.bankrupt.head2', params: { carrier: ev.carrier! } };
    ev.shipmentIds = chosen.map((sh) => sh.id);
    for (const sh of chosen) ev.endDay = Math.max(ev.endDay, strand(s, ev, sh, draw(rng, E.bankrupt.late), what));
  }
  if (ev.gate && ev.event !== 'drought') {
    const today = closuresOn(s, s.day);
    for (const sh of s.shipments) if (sh.status === 'atSea') replan(s, sh, today);
  }
}

/** Announces a scheduled event: its card, the news pause, its first log and news line; it starts now if unwarned. */
function announce(s: GameState, a: Announced): void {
  const events = s.events!;
  const ev: MarketEvent = Object.assign(a.ev, { card: { head: a.head, body: a.body, you: a.you } });
  ev.id = newId(s, 'ev');
  events.live.push(ev);
  const tip = DOWNTURNS.includes(ev.event) && !events.tipShown;
  if (tip) events.tipShown = true;
  s.cards.push({ kind: 'event', event: ev.event, ...ev.card, tip });
  if (!s.pauseReasons.includes('news')) s.pauseReasons.push('news');
  if (ev.startDay === s.day) begin(s, ev, a.late === undefined ? undefined : { what: a.head, late: a.late });
  tell(s, ev, toneOf(ev.event), firstLineUntil(ev), a.head);
}

/** Whether the card `ev` was announced with still waits to be read: one with its words, in `s.cards`. */
export function cardWaiting(s: GameState, ev: MarketEvent): boolean {
  const same = (a: Msg, b: Msg) => JSON.stringify(a) === JSON.stringify(b);
  return s.cards.some(
    (c) => c.kind === 'event' && c.event === ev.event && same(c.head, ev.card.head) && same(c.body, ev.card.body) && same(c.you, ev.card.you),
  );
}

/**
 * Where an event acts, as the news list names it after the event: its canal or strait (a gate id), its ports (port ids
 * joined by commas), its ship or its carrier; null for an event that acts everywhere.
 */
export function whereOf(ev: MarketEvent): string | null {
  if (ev.gate) return ev.gate;
  if (ev.portIds.length > 0) return ev.portIds.join(',');
  return ev.ship ?? ev.carrier;
}

/** A start or an end in the news: the event, then where, as the news list names it. */
export function stageMsg(ev: MarketEvent, stage: 'started' | 'over'): Msg {
  const where = whereOf(ev);
  if (where === null) return { key: `news.${stage}`, params: { event: ev.event } };
  return { key: `news.${stage}At`, params: { event: ev.event, where } };
}

/** A warned event's first day. */
function start(s: GameState, ev: MarketEvent): void {
  if (ev.event === 'bankrupt') {
    begin(s, ev);
    tell(s, ev, 'bad', ev.endDay, { key: 'ev.bankrupt.head2', params: { carrier: ev.carrier! } });
    return;
  }
  begin(s, ev);
  tell(s, ev, toneOf(ev.event), ev.turnDay !== null ? ev.turnDay - 1 : ev.endDay, stageMsg(ev, 'started'));
}

/** The second half's first day: a tariff takes effect, the pandemic's boom begins. */
function turn(s: GameState, ev: MarketEvent): void {
  if (ev.event === 'tariff') tell(s, ev, 'bad', ev.endDay, { key: 'ev.tariff.start' });
  else tell(s, ev, 'good', ev.endDay, { key: 'ev.pandemic.boom' });
}

/** Drops this tariff's news lines that run until its end, which its twist has just moved. */
function dropTariffLines(s: GameState, ev: MarketEvent): void {
  s.events!.news = s.events!.news.filter(
    (l) => l.eventId !== ev.id || (l.msg.key !== 'ev.tariff.start' && l.msg.key !== 'ev.tariff.extended'));
}

/**
 * A tariff's twist, on its day: paused, it ends yesterday (its slump is over today); extended, it runs on for
 * `extendedBy` days, drawn now. Until this day nothing in the state but `twist` says either is coming.
 */
function applyTwist(s: GameState, ev: MarketEvent): void {
  dropTariffLines(s, ev);
  if (ev.twist!.kind === 'paused') {
    ev.endDay = s.day - 1;
    tell(s, ev, 'good', s.day + E.news.over - 1, { key: 'ev.tariff.paused' });
  } else {
    ev.endDay += draw(s.events!, E.tariff.extendedBy);
    tell(s, ev, 'bad', ev.endDay, { key: 'ev.tariff.extended' });
  }
}

/** Takes an event out of `live` the day after its last; one that lasts says it is over, unless a pause said so. */
function end(s: GameState, ev: MarketEvent): void {
  const events = s.events!;
  events.live = events.live.filter((e) => e !== ev);
  // Ship events hold their ship and none of them lasts as such, so they end without a line.
  if (SHIP_EVENTS.includes(ev.event) || ev.event === 'bankrupt') return;
  if (ev.twist?.kind === 'paused' && ev.twist.day === s.day) return;
  tell(s, ev, 'info', s.day + E.news.over - 1, stageMsg(ev, 'over'));
}

/** Announces the schedule's events due today. Pirates without a ship wait for one, up to `waitDays`. */
function announceDue(s: GameState): void {
  const events = s.events!;
  while (events.schedule.length > 0 && events.schedule[0].day <= s.day) {
    const due = events.schedule[0];
    const a = prepare(s, due.event);
    if (!a && due.event === 'pirates' && s.day < due.day + E.pirates.waitDays - 1) return;
    events.schedule.shift();
    if (a) announce(s, a);
  }
}

/**
 * The events' day, run after the software day starts and before the effects are folded: what ended yesterday goes
 * (a tariff's twist first, which may end it), what is due is announced, and live events start and turn. Each stage
 * writes a log line and a news line; news past its last day is dropped. Nothing with events off or the run ended.
 */
export function stepEvents(s: GameState): void {
  const events = s.events;
  if (!events || s.ended) return;
  events.news = events.news.filter((l) => l.untilDay >= s.day);
  for (const ev of [...events.live]) {
    if (ev.twist?.day === s.day) applyTwist(s, ev);
    if (ev.endDay < s.day) end(s, ev);
  }
  announceDue(s);
  for (const ev of events.live) {
    if (ev.startDay === s.day && ev.announcedDay < s.day) start(s, ev);
    if (ev.turnDay === s.day) turn(s, ev);
  }
}
