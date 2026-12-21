import { isValidSave } from '../app/validateSave';
import { carefulRun } from '../../scripts/save-fixtures';
import { B } from './balance';
import { cardWaiting, closuresOn, createIncidentTask, daysLeft, stepEvents, whereOf } from './eventStep';
import { foldEffects } from './effects';
import { EVENT_IDS, type EventId, type MarketEvent, type WatersId } from './marketEvents';
import { createGame } from './newGame';
import { lostPaperwork } from './overhead';
import { pruneState } from './prune';
import { dismissCard, launchDays } from './software';
import { stepDay } from './step';
import { ship } from './testShips';
import type { GameState, NewsCard, Shipment } from './types';
import { departNow, holdShip, inWaters, lateDays, passesGate } from './voyage';
import { transitDays, type PortId } from './world';

const E = B.events;

/** A game with events on, nothing scheduled, the owner alone at Taipei, and cash enough never to go bankrupt. */
function game(day: number, eventsSeed = 1): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', events: true });
  s.cash = 10_000_000;
  s.day = day - 1;
  s.events!.schedule = [];
  s.events!.rngState = eventsSeed;
  s.customers.push({ id: 'c1', name: 'Acme Toys', officeId: 'o1', status: 'active' });
  return s;
}

/** A ship of Acme Toys' sold by Taipei, sailing `from` → `to` since `departDay`, due after today. */
function sailing(s: GameState, from: PortId, to: PortId, departDay: number, over: Partial<Shipment> = {}): Shipment {
  if (departDay + transitDays(from, to) <= s.day) throw new Error(`${from} → ${to} from day ${departDay} has landed`);
  const [sh] = ship(s, 1, 'origin', {
    fromPortId: from,
    toPortId: to,
    destination: { kind: 'agent', agentId: s.agents[0].id },
    ...over,
  });
  const today = s.day;
  s.day = departDay;
  departNow(s, sh, []);
  s.day = today;
  return sh;
}

/** Lanes that between them pass every gate and every pirates' waters. */
const LANES: [PortId, PortId][] = [
  ['TPE', 'RTM'],
  ['SIN', 'RTM'],
  ['TPE', 'NYC'],
  ['SHA', 'LAX'],
  ['RTM', 'TPE'],
  ['BOM', 'SIN'],
  ['RTM', 'DUR'],
  ['HOU', 'RTM'],
  ['SSZ', 'HAM'],
  ['TPE', 'SIN'],
];

/** Ships on every lane, leaving every third day for the last month, so some are in each gate and waters. */
function fleet(s: GameState): Shipment[] {
  const out: Shipment[] = [];
  for (const [from, to] of LANES) {
    for (let k = 1; k <= 30 && k < transitDays(from, to); k += 3) out.push(sailing(s, from, to, s.day - k));
  }
  return out;
}

/** A game with ships at sea and one event in the schedule, announced on `day`. */
function withEvent(event: EventId, day = 400, eventsSeed = 1): GameState {
  const s = game(day, eventsSeed);
  fleet(s);
  s.events!.schedule = [{ event, day }];
  return s;
}

/** Plays a day as a player who reads every card at once. */
function play(s: GameState, days = 1): void {
  for (let i = 0; i < days; i++) {
    stepDay(s);
    s.pauseReasons = s.pauseReasons.filter((r) => r !== 'yearEnd');
    while (s.cards.length > 0) dismissCard(s);
  }
}

const eventCards = (s: GameState) => s.cards.filter((c): c is Extract<NewsCard, { kind: 'event' }> => c.kind === 'event');
const live = (s: GameState) => s.events!.live;
const within = (n: number, [min, max]: readonly [number, number]) => n >= min && n <= max;

/** The warning and length ranges an event's dates are drawn from. */
function ranges(event: EventId): { warning: readonly [number, number]; lasts: readonly [number, number] | null } {
  const spec = E[event] as { warning?: readonly [number, number]; lasts?: readonly [number, number] };
  return { warning: spec.warning ?? [0, 0], lasts: spec.lasts ?? null };
}

describe('the life of an event', () => {
  it.each(EVENT_IDS)('each of the 22 events runs from announcement to end: %s', (event) => {
    const s = withEvent(event);
    stepDay(s);
    let cardsSeen = eventCards(s).length;
    const card = eventCards(s)[0];
    expect(card?.event).toBe(event);
    s.pauseReasons = [];
    while (s.cards.length > 0) dismissCard(s);
    // As announced, before anything moves it.
    const announced = structuredClone(live(s).find((e) => e.event === event)) as MarketEvent;
    expect(announced, `${event} is announced`).toBeDefined();
    expect(announced.announcedDay).toBe(400);
    expect(s.log.some((l) => l.day === 400)).toBe(true);

    const { warning, lasts } = ranges(event);
    expect(within(announced.startDay - announced.announcedDay, warning)).toBe(true);
    if (lasts) expect(within(announced.endDay - announced.startDay + 1, lasts)).toBe(true);
    if (event === 'tariff') {
      expect(within(announced.turnDay! - announced.startDay, E.tariff.rush)).toBe(true);
      // Its first slump end, before any twist.
      expect(within(announced.endDay - announced.turnDay! + 1, E.tariff.slump)).toBe(true);
    }
    if (event === 'pandemic') {
      expect(announced.turnDay! - announced.startDay).toBe(E.pandemic.crash);
      expect(announced.endDay - announced.turnDay! + 1).toBe(E.pandemic.boom);
    }
    let shipLate: number | null = null;
    if (['accident', 'duck', 'ghost', 'pirates'].includes(event)) {
      const sh = s.shipments.find((x) => x.id === announced.shipmentIds[0])!;
      expect(sh.kind).toBe('sale');
      shipLate = lateDays(sh);
      expect(within(shipLate, E[event as 'accident'].late)).toBe(true);
      expect(announced.endDay).toBe(sh.voyage!.hold!.until);
    }

    let ev = announced;
    // The log keeps 60 lines, so its lines are gathered day by day.
    const logged = new Map<number, string[]>();
    while (live(s).some((e) => e.id === ev.id)) {
      ev = live(s).find((e) => e.id === ev.id)!;
      expect(s.day).toBeLessThanOrEqual(ev.endDay);
      stepDay(s);
      logged.set(s.day, s.log.filter((l) => l.day === s.day).map((l) => l.msg.key));
      cardsSeen += eventCards(s).length;
      s.pauseReasons = [];
      while (s.cards.length > 0) dismissCard(s);
    }
    // Gone the day after its last.
    expect(s.day).toBe(ev.endDay + 1);
    expect(cardsSeen).toBe(1);

    if (ev.startDay > ev.announcedDay) {
      const started = event === 'bankrupt' ? 'ev.bankrupt.head2' : whereOf(ev) ? 'news.startedAt' : 'news.started';
      expect(logged.get(ev.startDay)).toContain(started);
    }
    const lastsAsSuch = !['accident', 'duck', 'ghost', 'pirates', 'bankrupt'].includes(event);
    if (lastsAsSuch && ev.twist?.kind !== 'paused') {
      // Named as the news list names it: the event, then where, for an event that acts somewhere.
      const where = whereOf(ev);
      const over = where ? { key: 'news.overAt', params: { event, where } } : { key: 'news.over', params: { event } };
      expect(['stuck', 'drought', 'conflict', 'strike', 'congestion', 'typhoon', 'gulls', 'monster', 'cyber'].includes(event))
        .toBe(where !== null);
      expect(s.log).toContainEqual({ day: s.day, tone: 'info', msg: over });
      expect(s.events!.news).toContainEqual({ day: s.day, untilDay: s.day + E.news.over - 1, msg: over, eventId: ev.id });
    }
    if (ev.twist?.kind === 'paused') expect(logged.get(s.day)).toContain('ev.tariff.paused');

    // The card's numbers are the days played: the warning, the length (first and last day included), a ship's delay.
    const said = card.body.params ?? {};
    if ('n' in said) expect(said.n).toBe((event === 'tariff' ? ev.turnDay! : ev.startDay) - ev.announcedDay);
    if (event === 'pandemic') {
      expect(said.days).toBe(ev.turnDay! - ev.startDay);
      expect(said.boom).toBe(ev.endDay - ev.turnDay! + 1);
    } else if (shipLate !== null) {
      expect(said.days).toBe(shipLate);
    } else if ('days' in said) {
      expect(said.days).toBe(ev.endDay - ev.startDay + 1);
    }
    if (event === 'congestion' || event === 'drought') expect([said.min, said.max]).toEqual([...E.queueDays]);
    if (event === 'bankrupt') {
      expect([said.min, said.max]).toEqual([...E.bankrupt.late]);
      for (const id of ev.shipmentIds) expect(within(lateDays(s.shipments.find((x) => x.id === id)!), E.bankrupt.late)).toBe(true);
    }
    // Which cards say a warning and which a length, so the checks above are not skipped.
    expect('n' in said).toBe(!['stuck', 'gulls', 'cover', 'cyber', 'accident', 'duck', 'ghost', 'pirates'].includes(event));
    expect('days' in said).toBe(!['tariff', 'bankrupt'].includes(event));
    expect(isValidSave(JSON.parse(JSON.stringify(s)))).toBe(true);
  });

  describe('a bankruptcy strands ships that are already waiting', () => {
    /** The day the bankruptcy starts: announced a week before. */
    const D = 420;
    /** An event already running since day 390 that closes `at` through `until`. */
    const closing = (event: EventId, until: number, at: Partial<MarketEvent>): MarketEvent => ({
      id: 'evShut', event, announcedDay: 380, startDay: 390, endDay: until, turnDay: null, twist: null, gate: null,
      waters: null, portIds: [], shipmentIds: [], ship: null, carrier: null, form: 1, late: null,
      card: { head: { key: `ev.${event}.name` }, body: { key: `ev.${event}.name` }, you: { key: `ev.${event}.name` } }, ...at,
    });
    /** Leaves from `from` to `to` so as to be due on `due`. */
    const dueOn = (s: GameState, from: PortId, to: PortId, due: number) => sailing(s, from, to, due - transitDays(from, to));

    /** Ships bound for Rotterdam, all waiting on the bankruptcy's first day: at the shut port, at Suez, or queuing. */
    function waiting(kind: 'port' | 'gate' | 'queue', eventsSeed: number): GameState {
      const s = game(D - 7, eventsSeed);
      if (kind === 'port') {
        s.events!.live = [closing('strike', D + 15, { portIds: ['RTM'] })];
        for (const due of [D - 3, D - 2, D - 1, D]) dueOn(s, 'SIN', 'RTM', due);
        for (const due of [D - 1, D]) dueOn(s, 'TPE', 'RTM', due);
      } else if (kind === 'queue') {
        s.events!.live = [closing('congestion', D + 15, { portIds: ['RTM'] })];
        // Each queues 3 to 6 days from the evening before it is due.
        for (const due of [D - 2, D - 1, D]) dueOn(s, 'SIN', 'RTM', due);
        for (const due of [D - 1, D]) dueOn(s, 'TPE', 'RTM', due);
      } else {
        // Suez is stuck until a few days after; the ships that reach it the evening before wait (sailing round the
        // Cape takes longer). Which ships those are is found on a copy with the same closure.
        const stuck = closing('stuck', D + 3, { gate: 'suez' });
        const trial = game(D - 7);
        trial.events!.live = [structuredClone(stuck)];
        const tries = new Map<Shipment, number>();
        for (let d = D - 8; d > D - 8 - transitDays('SIN', 'RTM') + 1; d--) tries.set(sailing(trial, 'SIN', 'RTM', d), d);
        play(trial, 7);
        const departs = [...tries].filter(([sh]) => sh.voyage?.hold && sh.voyage.hold.until >= D).map(([, d]) => d);
        expect(departs.length).toBeGreaterThan(0);
        s.events!.live = [stuck];
        for (const d of departs) sailing(s, 'SIN', 'RTM', d);
      }
      s.events!.schedule = [{ event: 'bankrupt', day: D - 7 }];
      play(s, 7);
      expect(s.day).toBe(D - 1);
      return s;
    }

    it.each(['port', 'gate', 'queue'] as const)('every ship at sea waiting (%s): at least one is stranded, 10 to 20 days later, with its task', (kind) => {
      for (let seed = 1; seed <= 8; seed++) {
        const s = waiting(kind, seed);
        const atSea = s.shipments.filter((sh) => sh.status === 'atSea');
        expect(atSea.length).toBeGreaterThan(0);
        for (const sh of atSea) expect(sh.voyage?.hold?.until, sh.id).toBeGreaterThanOrEqual(D);
        const wouldLand = new Map(atSea.map((sh) => [sh.id, sh.arriveDay!]));
        const bankrupt = live(s).find((e) => e.event === 'bankrupt')!;
        expect(bankrupt.startDay).toBe(D);

        play(s);
        const stranded = bankrupt.shipmentIds;
        expect(stranded.length, `seed ${seed}`).toBeGreaterThanOrEqual(1);
        for (const sh of atSea) {
          const later = sh.arriveDay! - wouldLand.get(sh.id)!;
          if (stranded.includes(sh.id)) {
            expect(within(later, E.bankrupt.late), `${sh.id} ${later}`).toBe(true);
            expect(s.tasks.filter((t) => t.kind === 'incident' && t.shipmentId === sh.id)).toHaveLength(1);
          } else {
            expect(later).toBe(0);
          }
        }
        expect(bankrupt.endDay).toBe(Math.max(...stranded.map((id) => s.shipments.find((x) => x.id === id)!.voyage!.hold!.until)));
        expect(isValidSave(JSON.parse(JSON.stringify(s)))).toBe(true);
        // Each lands on the day it was moved to.
        const due = new Map(atSea.map((sh) => [sh.id, sh.arriveDay!]));
        const landed = new Map<string, number>();
        while (landed.size < atSea.length && s.day < D + 60) {
          play(s);
          for (const sh of atSea) if (sh.status !== 'atSea' && !landed.has(sh.id)) landed.set(sh.id, s.day);
        }
        expect(landed).toEqual(due);
        expect(isValidSave(JSON.parse(JSON.stringify(s)))).toBe(true);
      }
    });

    it("the card counts the ships it can strand: not one another event names", () => {
      for (let seed = 1; seed <= 8; seed++) {
        const s = game(400, seed);
        const [named, ...free] = [sailing(s, 'TPE', 'RTM', 399), sailing(s, 'TPE', 'NYC', 399), sailing(s, 'SHA', 'LAX', 399)];
        s.events!.live = [{
          ...closing('accident', 450, { shipmentIds: [named.id], ship: 'Puffin Bay' }), startDay: 399, announcedDay: 399,
        }];
        s.events!.schedule = [{ event: 'bankrupt', day: 400 }];
        stepDay(s);
        const card = eventCards(s)[0];
        expect(card.you).toEqual({ key: 'news.you.atSea.other', params: { n: free.length } });
        while (s.cards.length > 0) dismissCard(s);
        play(s, E.bankrupt.warning[0]);
        const bankrupt = live(s).find((e) => e.event === 'bankrupt')!;
        expect(bankrupt.shipmentIds.length).toBeGreaterThanOrEqual(1);
        expect(bankrupt.shipmentIds.every((id) => free.some((sh) => sh.id === id))).toBe(true);
      }
    });
  });

  it.each(EVENT_IDS)("an announced event keeps its card's words, the card it brought, until it is over: %s", (event) => {
    const s = withEvent(event);
    stepDay(s);
    const [card] = eventCards(s);
    const ev = live(s).find((e) => e.event === event)!;
    expect(ev.card).toEqual({ head: card.head, body: card.body, you: card.you });
    // Its card waits until it is read, in the save too.
    expect(cardWaiting(s, ev)).toBe(true);
    expect(cardWaiting(JSON.parse(JSON.stringify(s)) as GameState, ev)).toBe(true);
    dismissCard(s);
    expect(cardWaiting(s, ev)).toBe(false);
    const words = structuredClone(ev.card);
    // The words stay as they were made, whatever happens after the card is put away.
    play(s, 3);
    const still = live(s).find((e) => e.id === ev.id);
    if (still) expect(still.card).toEqual(words);
    // A save with them loads; the words come back as they were.
    const saved = JSON.parse(JSON.stringify(s)) as GameState;
    expect(isValidSave(saved)).toBe(true);
    if (still) expect(saved.events!.live.find((e) => e.id === ev.id)!.card).toEqual(words);
  });

  it('a warned event pauses at the warning, a surprise when it starts, and neither pauses again later', () => {
    for (const event of ['strike', 'stuck'] as const) {
      const s = withEvent(event);
      stepDay(s);
      const ev = live(s)[0];
      expect(eventCards(s)).toHaveLength(1);
      expect(s.pauseReasons).toContain('news');
      if (event === 'strike') expect(ev.startDay).toBe(s.day + E.strike.warning[0]);
      else expect(ev.startDay).toBe(s.day);
      dismissCard(s);
      expect(s.pauseReasons).not.toContain('news');
      while (live(s).length > 0) {
        stepDay(s);
        expect(s.cards).toEqual([]);
        expect(s.pauseReasons).not.toContain('news');
      }
    }
  });

  it('the card counts your ships', () => {
    // Three ships heading for each port of the company, so whichever is struck has three.
    const s = game(400);
    const ports = [...new Set([...s.offices.map((o) => o.portId), ...s.agents.map((a) => a.portId)])] as PortId[];
    for (const port of ports) for (let i = 0; i < 3; i++) sailing(s, port === 'SIN' ? 'TPE' : 'SIN', port, 395);
    s.events!.schedule = [{ event: 'strike', day: 400 }];
    stepDay(s);
    const struck = live(s)[0].portIds[0];
    expect(eventCards(s)[0].you).toEqual({ key: 'news.you.heading.other', params: { n: 3, port: struck } });

    const none = game(400);
    none.events!.schedule = [{ event: 'strike', day: 400 }];
    stepDay(none);
    const port = live(none)[0].portIds[0];
    expect(eventCards(none)[0].you).toEqual({ key: 'news.you.noPort', params: { port } });
    expect(none.pauseReasons).toContain('news');

    // A canal: the ships due to pass it, or none.
    const canal = withEvent('drought');
    const due = canal.shipments.filter((sh) => passesGate(sh, 'panama', 400)).length;
    expect(due).toBeGreaterThan(1);
    stepDay(canal);
    expect(eventCards(canal)[0].you).toEqual({ key: 'news.you.pass.other', params: { n: due, place: 'panama' } });
    const empty = game(400);
    empty.events!.schedule = [{ event: 'drought', day: 400 }];
    stepDay(empty);
    expect(eventCards(empty)[0].you).toEqual({ key: 'news.you.none', params: { place: 'panama' } });
  });

  it('a bankruptcy or a cyberattack with nothing of yours to hit says so instead of counting none', () => {
    const bankrupt = game(400);
    bankrupt.events!.schedule = [{ event: 'bankrupt', day: 400 }];
    stepDay(bankrupt);
    expect(eventCards(bankrupt)[0].you).toEqual({ key: 'news.you.atSeaNone' });

    const cyber = game(400);
    expect(cyber.tasks.some((t) => t.kind === 'booking')).toBe(false);
    cyber.events!.schedule = [{ event: 'cyber', day: 400 }];
    stepDay(cyber);
    expect(eventCards(cyber)[0].you).toEqual({ key: 'news.you.noBookings' });
  });

  it('a ship event takes only sold ships and is dropped with none at sea', () => {
    for (const event of ['accident', 'duck', 'ghost'] as const) {
      // Only an agent's ships at sea: the event is dropped without a word.
      const s = game(400);
      for (const [from, to] of LANES) sailing(s, from, to, 395, { kind: 'handling', customerId: null, sellingOfficeId: null });
      s.events!.schedule = [{ event, day: 400 }];
      const before = structuredClone(s);
      stepEvents((s.day += 1, s));
      expect(s.events!.schedule).toEqual([]);
      expect(live(s)).toEqual([]);
      expect(s.cards).toEqual([]);
      expect(s.log).toEqual(before.log);
      expect(s.events!.news).toEqual([]);
      expect(s.nextId).toBe(before.nextId);
      expect(s.shipments).toEqual(before.shipments);
      expect(isValidSave(JSON.parse(JSON.stringify(s)))).toBe(true);

      // With one sold ship among them, that one is picked.
      const one = game(400);
      for (const [from, to] of LANES) sailing(one, from, to, 395, { kind: 'handling', customerId: null, sellingOfficeId: null });
      const sold = sailing(one, 'TPE', 'RTM', 395);
      one.events!.schedule = [{ event, day: 400 }];
      stepDay(one);
      expect(live(one)[0].shipmentIds).toEqual([sold.id]);
      expect(sold.voyage!.hold!.eventId).toBe(live(one)[0].id);
      const tasks = one.tasks.filter((t) => t.kind === 'incident');
      expect(tasks).toHaveLength(event === 'ghost' ? 0 : 1);
    }
  });

  it('pirates wait for a ship to enter their waters, then give up after 10 days', () => {
    // A Taipei to Rotterdam ship: find a day it is in no waters, with the Gulf of Aden a few days ahead.
    const probe = game(400);
    const sh = sailing(probe, 'TPE', 'RTM', 400);
    const waters: WatersId[] = ['aden', 'malacca', 'guinea', 'caribbean'];
    const inAny = (day: number) => waters.some((w) => inWaters(sh, w, day));
    let enters = 401;
    while (!inWaters(sh, 'aden', enters)) enters++;
    const day = enters - 4;
    for (let d = day; d < enters; d++) expect(inAny(d)).toBe(false);

    const s = game(day);
    const target = sailing(s, 'TPE', 'RTM', 400);
    s.events!.schedule = [{ event: 'pirates', day }];
    for (let d = day; d < enters; d++) {
      stepDay(s);
      expect(s.cards).toEqual([]);
      expect(s.events!.schedule).toEqual([{ event: 'pirates', day }]);
      expect(isValidSave(JSON.parse(JSON.stringify(s)))).toBe(true);
    }
    stepDay(s);
    expect(s.day).toBe(enters);
    expect(eventCards(s)).toHaveLength(1);
    expect(live(s)[0]).toMatchObject({ event: 'pirates', announcedDay: enters, waters: 'aden', shipmentIds: [target.id] });
    expect(eventCards(s)[0].head).toEqual({
      key: 'ev.pirates.head',
      params: { ship: live(s)[0].ship!, waters: 'aden' },
    });
    expect(s.events!.schedule).toEqual([]);

    // No ship ever comes: after 10 days of trying the event is dropped without a word.
    const quiet = game(400);
    quiet.events!.schedule = [{ event: 'pirates', day: 400 }];
    for (let i = 0; i < E.pirates.waitDays - 1; i++) {
      stepDay(quiet);
      expect(quiet.events!.schedule).toHaveLength(1);
      expect(isValidSave(JSON.parse(JSON.stringify(quiet)))).toBe(true);
    }
    stepDay(quiet);
    expect(quiet.day).toBe(400 + E.pirates.waitDays - 1);
    expect(quiet.events!.schedule).toEqual([]);
    expect(quiet.cards).toEqual([]);
    expect(live(quiet)).toEqual([]);
    expect(quiet.events!.news).toEqual([]);
    expect(isValidSave(JSON.parse(JSON.stringify(quiet)))).toBe(true);
  });

  it('a bankruptcy strands from 1 ship to its cap, each with a task', () => {
    const counts = new Set<number>();
    for (let seed = 1; seed <= 50; seed++) {
      const s = game(400, seed);
      // Long lanes only, so all 40 are still at sea when it starts, a week after the news.
      const long = LANES.filter(([from, to]) => transitDays(from, to) >= 20);
      const ships = long.flatMap(([from, to]) => [1, 2, 3, 4, 5, 6, 7, 8].map((k) => sailing(s, from, to, 400 - k)));
      expect(ships).toHaveLength(40);
      s.events!.schedule = [{ event: 'bankrupt', day: 400 }];
      play(s);
      const ev = live(s)[0];
      expect(eventCards(s)).toHaveLength(0);
      // The newest news line: the day's own work may log after it.
      expect(s.log.find((e) => e.msg.key.startsWith('ev.'))?.msg.key).toBe('ev.bankrupt.head');
      play(s, ev.startDay - s.day);
      const stranded = ev.shipmentIds;
      counts.add(stranded.length);
      expect(stranded.length).toBeGreaterThanOrEqual(1);
      expect(stranded.length).toBeLessThanOrEqual(E.bankrupt.max);
      for (const id of stranded) {
        const sh = s.shipments.find((x) => x.id === id)!;
        expect(within(lateDays(sh), E.bankrupt.late)).toBe(true);
        expect(s.tasks.filter((t) => t.kind === 'incident' && t.shipmentId === id)).toEqual([
          expect.objectContaining({
            officeId: 'o1',
            dept: 'ops',
            what: { key: 'ev.bankrupt.head2', params: { carrier: ev.carrier! } },
          }),
        ]);
      }
      expect(ev.endDay).toBe(Math.max(...stranded.map((id) => s.shipments.find((x) => x.id === id)!.voyage!.hold!.until)));
    }
    // With 40 at sea about 10 would be stranded, so some bankruptcies reach the cap.
    expect(counts.has(E.bankrupt.max)).toBe(true);

    // With two at sea, often neither draws its one in four: then one of them is stranded anyway.
    const few: number[] = [];
    for (let seed = 1; seed <= 50; seed++) {
      const s = game(400, seed);
      sailing(s, 'TPE', 'RTM', 399);
      sailing(s, 'TPE', 'NYC', 399);
      s.events!.schedule = [{ event: 'bankrupt', day: 400 }];
      play(s, 1 + E.bankrupt.warning[0]);
      few.push(s.events!.live[0].shipmentIds.length);
    }
    expect(Math.min(...few)).toBe(1);
    expect(few.filter((n) => n === 1).length).toBeGreaterThan(20);

    // With none at sea it only makes news.
    const none = game(400);
    none.events!.schedule = [{ event: 'bankrupt', day: 400 }];
    play(none, 1 + E.bankrupt.warning[0]);
    expect(none.log.find((e) => e.msg.key.startsWith('ev.'))?.msg)
      .toEqual({ key: 'ev.bankrupt.head2', params: { carrier: live(none)[0].carrier! } });
    expect(none.tasks.filter((t) => t.kind === 'incident')).toEqual([]);
    play(none);
    expect(live(none)).toEqual([]);
  });

  it('one tariff in three ends early and one in five runs longer, and the state before that day gives the UI no other sign', () => {
    let paused = 0;
    let extended = 0;
    const seeds = 600;
    for (let seed = 1; seed <= seeds; seed++) {
      const s = game(400, seed);
      s.events!.schedule = [{ event: 'tariff', day: 400 }];
      s.day += 1;
      stepEvents(s);
      const twist = live(s)[0].twist;
      if (twist?.kind === 'paused') paused += 1;
      if (twist?.kind === 'extended') extended += 1;
    }
    expect(Math.abs(paused / seeds - E.tariff.pausedShare)).toBeLessThan(0.05);
    expect(Math.abs(extended / seeds - E.tariff.extendedShare)).toBeLessThan(0.05);

    // The same tariff with and without its twist: until the twist's day nothing but `twist` differs.
    for (const kind of ['paused', 'extended'] as const) {
      let seed = 1;
      let s: GameState;
      for (;;) {
        s = withEvent('tariff', 400, seed++);
        play(s);
        if (live(s)[0].twist?.kind === kind) break;
      }
      const ev = live(s)[0];
      const twistDay = ev.twist!.day;
      const plain = structuredClone(s);
      plain.events!.live[0].twist = null;
      while (s.day < twistDay - 1) {
        play(s);
        play(plain);
        const strip = (st: GameState) => ({ ...st, events: { ...st.events!, live: st.events!.live.map((e) => ({ ...e, twist: null })) } });
        expect(strip(s)).toEqual(strip(plain));
      }
      const original = ev.endDay;
      play(s);
      play(plain);
      const today = s.log.filter((l) => l.day === s.day).map((l) => l.msg.key);
      if (kind === 'paused') {
        expect(live(s)).toEqual([]);
        expect(today).toContain('ev.tariff.paused');
        expect(today).not.toContain('news.over');
        expect(live(plain)).toHaveLength(1);
      } else {
        expect(within(live(s)[0].endDay - original, E.tariff.extendedBy)).toBe(true);
        expect(today).toContain('ev.tariff.extended');
        expect(s.events!.news.filter((l) => l.msg.key.startsWith('ev.tariff'))).toEqual([
          { day: s.day, untilDay: live(s)[0].endDay, msg: { key: 'ev.tariff.extended' }, eventId: ev.id },
        ]);
      }
    }
  });

  it('a missed incident task costs the Operations fee and holds up nothing', () => {
    const s = game(400);
    // Paid already, so the shipment is done the day it lands.
    const sh = sailing(s, 'TPE', 'SIN', 398, { paid: true });
    const due = sh.arriveDay!;
    s.events!.schedule = [{ event: 'accident', day: 400 }];
    stepDay(s);
    const head = eventCards(s)[0].head;
    dismissCard(s);
    const task = s.tasks.find((t) => t.kind === 'incident')!;
    expect(task).toMatchObject({
      kind: 'incident', officeId: 'o1', dept: 'ops', shipmentId: sh.id, createdDay: 400,
      deadline: 400 + B.tasks.incident.deadlineDays, minDuration: B.tasks.incident.minDuration, what: head,
    });
    expect(within(task.workload, B.tasks.incident.workload)).toBe(true);
    const late = lateDays(sh);
    const cash = s.cash;
    while (s.day < task.deadline + 1) play(s);
    expect(s.cash).toBe(cash - B.penalties.opsMissFee);
    expect(task.late).toBe(true);
    expect(s.log.some((l) => l.msg.key === 'log.opsLate')).toBe(true);
    // The ship lands on its own late day, and the shipment is done with the task still open.
    while (sh.status === 'atSea') play(s);
    expect(s.day).toBe(due + late);
    expect(sh.status).toBe('done');
    expect(s.tasks).toContain(task);
    // Month ends keep the shipment while its task is open.
    while (s.day % B.daysPerMonth !== 0) play(s);
    expect(s.shipments).toContain(sh);
    expect(isValidSave(JSON.parse(JSON.stringify(s)))).toBe(true);
  });

  it('lost paperwork never picks an incident task', () => {
    const s = game(400);
    // 60 shipments booked at Taipei: overhead well past noticeable, so paperwork gets lost often.
    ship(s, 60, 'origin');
    const [sh] = ship(s, 1, 'atSea', { departDay: 395, arriveDay: 420 });
    const task = createIncidentTask(s, sh, { key: 'ev.ghost.head', params: { ship: 'Puffin Bay' } });
    task.progress = 1;
    s.day = 400;
    const fx = foldEffects(s, s.day);
    for (let i = 0; i < 300; i++) lostPaperwork(s, fx);
    expect(task.progress).toBe(1);
  });

  it('events never touch the main random stream', () => {
    for (const event of EVENT_IDS) {
      const s = withEvent(event);
      for (let i = 0; i < 400 && (s.events!.schedule.length > 0 || live(s).length > 0); i++) {
        s.day += 1;
        const rng = s.rngState;
        const events = s.events!.rngState;
        stepEvents(s);
        expect(s.rngState, `${event} on day ${s.day}`).toBe(rng);
        if (s.day === 400) expect(s.events!.rngState).not.toBe(events);
      }
    }
  });

  it('nothing is announced after the run ends; a run that ends mid-event still validates as a save', () => {
    const s = withEvent('conflict', B.runDays - 20);
    s.events!.schedule.push({ event: 'peak', day: B.runDays + 1 });
    while (!s.ended) play(s);
    expect(s.ended).toEqual({ reason: 'completed', day: B.runDays });
    expect(live(s).map((e) => e.event)).toEqual(['conflict']);
    expect(live(s)[0].endDay).toBeGreaterThan(B.runDays);
    expect(isValidSave(JSON.parse(JSON.stringify(s)))).toBe(true);
    const before = structuredClone(s);
    stepDay(s);
    s.day += 1;
    stepEvents(s);
    s.day -= 1;
    expect(s).toEqual(before);

    // Bankrupt with a typhoon on the way: nothing more is announced or started.
    const broke = withEvent('typhoon', 600);
    play(broke);
    broke.ended = { reason: 'bankrupt', day: broke.day };
    const frozen = structuredClone(broke);
    broke.day += 10;
    stepEvents(broke);
    broke.day -= 10;
    expect(broke).toEqual(frozen);
    expect(isValidSave(JSON.parse(JSON.stringify(broke)))).toBe(true);
  });

  it('two port closures at once, and a card for an event already over, both read right', () => {
    const s = game(400);
    s.agents = s.agents.slice(0, 1);
    // A strike announced on day 400 starts on 410; seagulls take a port on 412 for 2 or 3 days.
    s.events!.schedule = [{ event: 'strike', day: 400 }, { event: 'gulls', day: 412 }];
    const ports = [s.offices[0].portId, s.agents[0].portId] as PortId[];
    for (const port of ports) for (let k = 0; k < 4; k++) sailing(s, port === 'SIN' ? 'TPE' : 'SIN', port, 395 + k);
    stepDay(s);
    const strikeCard = eventCards(s)[0];
    dismissCard(s);
    while (s.day < 411) play(s);
    stepDay(s);
    const gullsCard = eventCards(s)[0];
    expect(gullsCard.event).toBe('gulls');
    const [strike, gulls] = live(s);
    // Both ports may be the same; either way each closure stands for its own event.
    const today = closuresOn(s, s.day);
    expect(today.map((c) => [c.event, c.at])).toEqual([
      ['strike', { port: strike.portIds[0] }],
      ['gulls', { port: gulls.portIds[0] }],
    ]);
    expect(daysLeft(strike, s.day)).toBe(strike.endDay - s.day + 1);
    // Nobody reads the seagulls' card until they're gone: it says what it said.
    const keep = structuredClone(gullsCard);
    while (live(s).some((e) => e.event === 'gulls')) {
      stepDay(s);
      s.pauseReasons = [];
    }
    expect(s.cards[0]).toEqual(keep);
    expect(keep.body).toEqual({ key: 'card.gulls', params: { port: gulls.portIds[0], days: gulls.endDay - gulls.startDay + 1 } });
    expect(strikeCard.body).toEqual({
      key: 'card.strike',
      params: { port: strike.portIds[0], n: E.strike.warning[0], days: strike.endDay - strike.startDay + 1 },
    });
    // No ship landed in a port while it was shut.
    for (const sh of s.shipments) {
      if (sh.status === 'atSea') continue;
      const closedOn = (day: number) =>
        [strike, gulls].some((e) => e.portIds.includes(sh.toPortId) && e.startDay <= day && day <= e.endDay);
      expect(closedOn(sh.arriveDay!), sh.id).toBe(false);
    }
  });
});

describe('what an event picks, closes and says', () => {
  it('the news: an announcement until the start, a running event until its end, its end for 5 days', () => {
    const s = withEvent('strike');
    play(s);
    const ev = live(s)[0];
    const head = { key: 'ev.strike.head', params: { port: ev.portIds[0] } };
    expect(s.events!.news).toEqual([{ day: 400, untilDay: ev.startDay - 1, msg: head, eventId: ev.id }]);
    play(s, ev.startDay - s.day);
    const started = { key: 'news.startedAt', params: { event: 'strike', where: ev.portIds.join(',') } };
    expect(s.events!.news).toEqual([{ day: ev.startDay, untilDay: ev.endDay, msg: started, eventId: ev.id }]);
    play(s, ev.endDay + 1 - s.day);
    const over = { key: 'news.overAt', params: { event: 'strike', where: ev.portIds.join(',') } };
    // Its last line names it after it has left `live`.
    expect(live(s)).toEqual([]);
    expect(s.events!.news).toEqual([{ day: s.day, untilDay: s.day + E.news.over - 1, msg: over, eventId: ev.id }]);
    play(s, E.news.over);
    expect(s.events!.news).toEqual([]);

    // A surprise's one line runs from the day it happens to its end; the pandemic's halves each have theirs.
    const stuck = withEvent('stuck');
    play(stuck);
    expect(stuck.events!.news).toEqual([
      { day: 400, untilDay: live(stuck)[0].endDay, msg: { key: 'ev.stuck.head', params: { canal: live(stuck)[0].gate! } },
        eventId: live(stuck)[0].id },
    ]);
    const pandemic = withEvent('pandemic');
    play(pandemic);
    const p = live(pandemic)[0];
    play(pandemic, p.turnDay! - pandemic.day);
    expect(pandemic.events!.news).toEqual([
      { day: p.turnDay, untilDay: p.endDay, msg: { key: 'ev.pandemic.boom' }, eventId: p.id },
    ]);
  });

  it('two events announced close together that start the same day: each news line names its own event', () => {
    const s = game(400);
    fleet(s);
    // A strike announced on day 400 and congestion on 403 both start on 410.
    s.events!.schedule = [{ event: 'strike', day: 400 }, { event: 'congestion', day: 403 }];
    const names = new Map<string, EventId>();
    const seen: { day: number; key: string; event: EventId | undefined; eventId: string | null }[] = [];
    for (let day = 400; day <= 500 && (day <= 410 || live(s).length > 0 || s.events!.news.length > 0); day++) {
      play(s);
      for (const e of live(s)) names.set(e.id, e.event);
      for (const l of s.events!.news) if (l.day === s.day) seen.push({ day: s.day, key: l.msg.key, event: names.get(l.eventId!), eventId: l.eventId });
    }
    const [strike, congestion] = [...names.keys()];
    expect([...names.values()]).toEqual(['strike', 'congestion']);
    // Every line an event wrote names it, the ended ones too; the two starts are one line each.
    expect(seen.every((l) => l.eventId !== null && names.has(l.eventId))).toBe(true);
    expect(seen.filter((l) => l.day === 410)).toEqual([
      { day: 410, key: 'news.startedAt', event: 'congestion', eventId: congestion },
      { day: 410, key: 'news.startedAt', event: 'strike', eventId: strike },
    ]);
    expect(seen.filter((l) => l.key === 'ev.strike.head' || l.key === 'ev.congestion.head').map((l) => [l.day, l.event]))
      .toEqual([[400, 'strike'], [403, 'congestion']]);
    expect(seen.filter((l) => l.key === 'news.overAt').map((l) => l.event).sort()).toEqual(['congestion', 'strike']);
    expect(isValidSave(JSON.parse(JSON.stringify(s)))).toBe(true);
  });

  it('a GoFreight launch is in the news for 10 days when events are on', () => {
    const day = launchDays(1, 'normal').gofreightFms;
    const s = game(day);
    stepDay(s);
    expect(s.cards).toContainEqual(expect.objectContaining({ kind: 'launch', productId: 'gofreightFms' }));
    expect(s.events!.news).toEqual([
      { day, untilDay: day + E.news.launch - 1, msg: { key: 'card.news.gofreightFms' }, eventId: null },
    ]);
    const off = game(day);
    off.events = null;
    stepDay(off);
    expect(off.cards).toContainEqual(expect.objectContaining({ kind: 'launch', productId: 'gofreightFms' }));
  });

  it("the first downturn's card says where to let staff go, and no later card does", () => {
    const s = game(400);
    s.events!.schedule = [{ event: 'peak', day: 400 }, { event: 'rateWar', day: 420 }, { event: 'fuel', day: 440 }];
    const tips: [string, boolean][] = [];
    while (s.events!.schedule.length > 0) {
      stepDay(s);
      for (const c of eventCards(s)) tips.push([c.event, c.tip]);
      s.pauseReasons = [];
      while (s.cards.length > 0) dismissCard(s);
    }
    expect(tips).toEqual([['peak', false], ['rateWar', true], ['fuel', false]]);
    expect(s.events!.tipShown).toBe(true);
  });

  it('demand and price cards say what they do in every office', () => {
    const effects: Partial<Record<EventId, string>> = {
      peak: 'requests:+30%,margin:+15%', ecom: 'requests:+20%', tariff: 'requests:+40%', fuel: 'margin:−15%',
      rateWar: 'margin:−10%', pandemic: 'requests:−50%', toy: 'requests:+50%', cover: 'newRequests:+25%',
    };
    for (const [event, value] of Object.entries(effects)) {
      const s = withEvent(event as EventId);
      stepDay(s);
      expect(eventCards(s)[0].you).toEqual({ key: 'news.you.effects', params: { effects: value } });
    }
  });

  it('a typhoon closes one of the East Asian ports, the company’s if it has one, and half the time a neighbour', () => {
    const neighbours = new Set(['TPE-SHA', 'TPE-SZX', 'SHA-PUS', 'PUS-TYO']);
    let pairs = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const s = game(400, seed);
      s.events!.schedule = [{ event: 'typhoon', day: 400 }];
      stepDay(s);
      const ev = live(s)[0];
      expect(ev.portIds[0]).toBe('TPE');
      if (ev.portIds.length === 2) {
        pairs += 1;
        expect(neighbours.has(ev.portIds.join('-')) || neighbours.has([...ev.portIds].reverse().join('-'))).toBe(true);
      }
      expect(eventCards(s)[0].head).toEqual({ key: 'ev.typhoon.head', params: { port: 'TPE' } });
      expect(eventCards(s)[0].body.params!.ports).toBe(ev.portIds.join(','));
    }
    expect(Math.abs(pairs / 200 - E.typhoon.pairShare)).toBeLessThan(0.1);

    // A company with no East Asian port: any of the five.
    const away = createGame({ seed: 1, homePortId: 'RTM', mode: 'normal', events: true });
    away.agents = away.agents.filter((a) => !['TPE', 'SHA', 'SZX', 'PUS', 'TYO'].includes(a.portId));
    away.events!.schedule = [{ event: 'typhoon', day: 1 }];
    stepDay(away);
    expect(['TPE', 'SHA', 'SZX', 'PUS', 'TYO']).toContain(live(away)[0].portIds[0]);
  });

  it('a stuck ship blocks a canal the company’s lanes pass', () => {
    // From Taipei with agents in Europe only, every lane uses Suez and none Panama.
    for (let seed = 1; seed <= 30; seed++) {
      const s = game(400, seed);
      s.agents = s.agents.slice(0, 1);
      s.agents[0] = { ...s.agents[0], portId: 'RTM', regionId: 'NL' };
      s.events!.schedule = [{ event: 'stuck', day: 400 }];
      stepDay(s);
      expect(live(s)[0].gate).toBe('suez');
    }
  });

  it('closures: none while an event is only announced; a closed gate turns ships the day it shuts', () => {
    const s = game(400);
    const sh = sailing(s, 'TPE', 'RTM', 399);
    s.events!.schedule = [{ event: 'conflict', day: 400 }];
    play(s);
    const ev = live(s)[0];
    for (let d = 400; d < ev.startDay; d++) expect(closuresOn(s, d)).toEqual([]);
    expect(closuresOn(s, ev.startDay)).toEqual([
      { eventId: ev.id, event: 'conflict', from: ev.startDay, until: ev.endDay, at: { gate: 'redSea' }, queue: null },
    ]);
    expect(closuresOn(s, ev.endDay + 1)).toEqual([]);
    expect(sh.voyage).toBeNull();
    play(s, ev.startDay - s.day);
    // Round the Cape: the long way, chosen the day the Red Sea shut.
    expect(sh.voyage!.path).not.toBeNull();
    expect(sh.voyage!.causes).toEqual(['conflict']);
    expect(passesGate(sh, 'redSea', s.day)).toBe(false);

    // The pandemic's boom queues every port of the company, and only the boom.
    const p = withEvent('pandemic');
    play(p);
    const pandemic = live(p)[0];
    expect(closuresOn(p, pandemic.turnDay! - 1)).toEqual([]);
    const ports = [...new Set([...p.offices.map((o) => o.portId), ...p.agents.map((a) => a.portId)])];
    expect(closuresOn(p, pandemic.turnDay!).map((c) => [c.at, c.queue])).toEqual(
      ports.map((port) => [{ port }, [...E.queueDays]]),
    );
  });
});

describe('long runs with events on', () => {
  it('stay valid saves every few days, through consumed entries, waiting pirates and dropped ship events', { timeout: 150_000 }, () => {
    const seen = { announced: 0, waited: 0, dropped: 0, incidents: 0, holds: 0 };
    // Three full runs, with pirates waiting in two; two that go bankrupt early, each after a ship event found no ship.
    const runs = [[2, 'RTM'], [3, 'TPE'], [3, 'LAX'], [7, 'SIN'], [19, 'RTM']] as const;
    const ends: string[] = [];
    for (const [seed, port] of runs) {
      let schedule = '';
      const end = carefulRun(seed, port, B.runDays, {
        events: true,
        everyDay(s) {
          const ev = s.events!;
          const before = schedule;
          schedule = JSON.stringify(ev.schedule);
          if (before && before !== schedule && !ev.live.some((e) => e.announcedDay === s.day)) seen.dropped += 1;
          if (ev.schedule[0]?.event === 'pirates' && ev.schedule[0].day < s.day) seen.waited += 1;
          seen.announced += ev.live.filter((e) => e.announcedDay === s.day).length;
          seen.incidents += s.tasks.filter((t) => t.kind === 'incident' && t.createdDay === s.day).length;
          seen.holds += s.shipments.filter((sh) => sh.voyage?.hold?.since === s.day).length;
          if (s.day % 5 === 0 || before !== schedule || s.ended) {
            expect(isValidSave(JSON.parse(JSON.stringify(s))), `seed ${seed} ${port} day ${s.day}`).toBe(true);
            // As it is loaded: read back, then pruned.
            const loaded = JSON.parse(JSON.stringify(s)) as GameState;
            pruneState(loaded);
            expect(isValidSave(loaded), `seed ${seed} ${port} day ${s.day}, loaded`).toBe(true);
          }
        },
      });
      ends.push(`${end.ended!.reason} ${end.ended!.day}`);
    }
    expect(ends).toEqual(['completed 3600', 'completed 3600', 'completed 3600', 'bankrupt 360', 'bankrupt 540']);
    expect(seen.announced).toBeGreaterThan(100);
    expect(seen.waited).toBeGreaterThan(0);
    expect(seen.dropped).toBeGreaterThan(0);
    expect(seen.incidents).toBeGreaterThan(0);
    expect(seen.holds).toBeGreaterThan(0);
  });
});

describe('a ship event keeps the delay its card promised', () => {
  type Kind = 'onTime' | 'late' | 'dueToday' | 'portCloses';
  /** Ports the ships of `LANES` land at. */
  const DESTINATIONS = [...new Set(LANES.map(([, to]) => to))];

  /**
   * A game on day 399 whose ships at sea are all of one kind: on time; late, held a few days by an earlier event that
   * has let them go; due on day 400; or bound for ports a strike shuts from day 402.
   */
  function ships(kind: Kind, eventsSeed: number): GameState {
    const s = game(390, eventsSeed);
    s.day = 389;
    if (kind === 'dueToday') {
      for (const [from, to] of LANES) sailing(s, from, to, 400 - transitDays(from, to));
    } else {
      const out = fleet(s);
      if (kind === 'late') out.forEach((sh, i) => holdShip(s, sh, 2 + (i % 3), { event: 'ghost', eventId: 'evOld' }));
    }
    if (kind === 'portCloses') {
      s.events!.live = [{
        id: 'evShut', event: 'strike', announcedDay: 385, startDay: 402, endDay: 430, turnDay: null, twist: null,
        gate: null, waters: null, portIds: DESTINATIONS, shipmentIds: [], ship: null, carrier: null, form: 1, late: null,
        card: { head: { key: 'ev.strike.name' }, body: { key: 'ev.strike.name' }, you: { key: 'ev.strike.name' } },
      }];
    }
    play(s, 10);
    expect(s.day).toBe(399);
    return s;
  }

  it.each(['accident', 'duck', 'ghost', 'pirates'] as const)('%s: keeps the delay drawn, which its ship is late by', (event) => {
    const seen = new Map<Kind, number>();
    for (const kind of ['onTime', 'late', 'dueToday', 'portCloses'] as const) {
      for (let seed = 1; seed <= 30; seed++) {
        const s = ships(kind, seed);
        const before = new Map(s.shipments.map((sh) => [sh.id, structuredClone(sh)]));
        s.events!.schedule = [{ event, day: 400 }];
        // Pirates wait for a ship in their waters.
        let card: Extract<NewsCard, { kind: 'event' }> | undefined;
        for (let i = 0; i < E.pirates.waitDays && !card; i++) {
          stepDay(s);
          card = eventCards(s).find((c) => c.event === event);
        }
        if (!card) continue;
        const ev = live(s).find((e) => e.event === event)!;
        const was = before.get(ev.shipmentIds[0])!;
        const drawn = card.body.params!.days as number;
        expect(within(drawn, E[event].late)).toBe(true);
        // The card's days, the event's `late` and the day the ship lands agree. The event's own days don't give them, as a ship at sea is held through the day it would
        // have sailed on (one day more), and one at its port only until the day before it lands.
        expect(ev.late, `${kind} seed ${seed}`).toBe(drawn);
        expect(ev.endDay - ev.startDay + 1 - drawn).toBe(was.arriveDay === ev.startDay ? 0 : 1);

        const sh = s.shipments.find((x) => x.id === was.id)!;
        // The ship is that many days later than it was.
        expect(lateDays(sh) - lateDays(was)).toBe(drawn);
        const fits =
          kind === 'onTime' ? lateDays(was) === 0
          : kind === 'late' ? lateDays(was) > 0
          : kind === 'dueToday' ? was.arriveDay === ev.startDay
          : ev.startDay <= 402 && 402 <= ev.endDay;
        if (fits) seen.set(kind, (seen.get(kind) ?? 0) + 1);

        // Its days stay as they were set when the ship's port closes meanwhile.
        s.pauseReasons = [];
        while (s.cards.length > 0) dismissCard(s);
        const endDay = ev.endDay;
        while (live(s).includes(ev)) {
          expect(ev.endDay).toBe(endDay);
          play(s);
        }
        expect(s.day).toBe(endDay + 1);
        // And the ship lands the promised days after it would have; a strike at its port can keep it out longer.
        while (sh.status === 'atSea') play(s);
        const landed = s.day;
        if (kind === 'portCloses') expect(landed).toBeGreaterThanOrEqual(was.arriveDay! + drawn);
        else expect(landed, `${kind} seed ${seed}`).toBe(was.arriveDay! + drawn);
      }
    }
    for (const kind of ['onTime', 'late', 'portCloses'] as const) expect(seen.get(kind), kind).toBeGreaterThan(0);
    if (event !== 'pirates') expect(seen.get('dueToday'), 'dueToday').toBeGreaterThan(0);
  });
});
