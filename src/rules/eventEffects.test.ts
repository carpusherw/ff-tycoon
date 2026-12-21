import { B } from './balance';
import { onTaskCompleted, shipmentsById } from './chain';
import { eventEffects } from './eventEffects';
import { stepEvents } from './eventStep';
import {
  foldEffects,
  handlingRate,
  marginOf,
  nextDayEffects,
  progressOf,
  requestRate,
  type EffectTable,
} from './effects';
import type { EventId, MarketEvent } from './marketEvents';
import { createGame } from './newGame';
import { stepDay } from './step';
import { ship } from './testShips';
import type { GameState, Shipment, Task } from './types';

const E = B.events;

/** A game with events on, nothing scheduled, the owner alone at Taipei, and cash enough never to go bankrupt. */
function game(day = 400): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', events: true });
  s.cash = 10_000_000;
  s.day = day - 1;
  s.events!.schedule = [];
  s.customers.push({ id: 'c1', name: 'Acme Toys', officeId: 'o1', status: 'active' });
  return s;
}

/** A live event of `event`, acting from `startDay` to `endDay`, announced the day before it starts. */
function live(s: GameState, event: EventId, startDay: number, endDay: number,
  over: Partial<MarketEvent> = {}): MarketEvent {
  const ev: MarketEvent = { id: `ev-${event}`, event, announcedDay: startDay - 1, startDay, endDay, turnDay: null,
    twist: null, gate: null, waters: null, portIds: [], shipmentIds: [], ship: null, carrier: null, form: 1, late: null,
    card: { head: { key: `ev.${event}.name` }, body: { key: `ev.${event}.name` }, you: { key: `ev.${event}.name` } }, ...over };
  s.events!.live.push(ev);
  return ev;
}

/** The three request multipliers and margin's, as Taipei's Sales reads them on a table. */
function levers(fx: EffectTable) {
  return {
    newRequests: requestRate(fx, 'o1', 'newRequests', 1),
    repeatRequests: requestRate(fx, 'o1', 'repeatRequests', 1),
    handling: handlingRate(fx, 1),
    margin: marginOf(fx, 'o1', 1),
  };
}

const all = (requests: number, margin: number) =>
  ({ newRequests: requests, repeatRequests: requests, handling: requests, margin });

function expectLevers(fx: EffectTable, want: ReturnType<typeof levers>): void {
  const got = levers(fx);
  for (const key of Object.keys(want) as (keyof typeof want)[]) expect(got[key], key).toBeCloseTo(want[key], 10);
}

describe('demand and price events', () => {
  it('peak season raises new, repeat and agents\' requests by 30% and margin by 15%', () => {
    const s = game();
    live(s, 'peak', 400, 459);
    expect(E.peak.requests).toBe(1.3);
    expect(E.peak.margin).toBe(1.15);
    const fx = foldEffects(s, 420);
    expectLevers(fx, all(1.3, 1.15));
    // Each one names its event, company-wide, in every department, until the event's last day.
    expect(fx.effects).toHaveLength(4);
    for (const e of fx.effects) {
      expect(e.source).toEqual({ kind: 'event', event: 'peak' });
      expect(e.officeId).toBeNull();
      expect(e.untilDay).toBe(459);
    }
    // A second office reads the same.
    s.offices.push({ id: 'o2', portId: 'SIN', regionId: 'SG', rent: 2000 });
    expect(requestRate(foldEffects(s, 420), 'o2', 'newRequests', 1)).toBeCloseTo(1.3, 10);
  });

  it('the magazine cover raises only new customers\' requests', () => {
    const s = game();
    live(s, 'cover', 400, 429);
    expect(E.cover.newRequests).toBe(1.25);
    expectLevers(foldEffects(s, 410), { newRequests: 1.25, repeatRequests: 1, handling: 1, margin: 1 });
  });

  it('an event acts on its first and its last day, and not on the day before or after', () => {
    const s = game();
    live(s, 'toy', 400, 420);
    expectLevers(foldEffects(s, 399), all(1, 1));
    expectLevers(foldEffects(s, 400), all(1.5, 1));
    expectLevers(foldEffects(s, 420), all(1.5, 1));
    expectLevers(foldEffects(s, 421), all(1, 1));
    // The evening before it starts, the next day's table shows it, as a purchase does.
    s.day = 399;
    expectLevers(nextDayEffects(s), all(1.5, 1));
    s.day = 420;
    expectLevers(nextDayEffects(s), all(1, 1));
  });

  it('a tariff raises requests until it takes effect, then cuts them', () => {
    const s = game();
    const ev = live(s, 'tariff', 400, 549, { announcedDay: 400, turnDay: 440 });
    expectLevers(foldEffects(s, 400), all(1.4, 1));
    expectLevers(foldEffects(s, 439), all(1.4, 1));
    expectLevers(foldEffects(s, 440), all(0.75, 1));
    expectLevers(foldEffects(s, 549), all(0.75, 1));
    expectLevers(foldEffects(s, 550), all(1, 1));
    // Its end is never shown.
    expect(foldEffects(s, 400).effects.every((e) => e.untilDay === null)).toBe(true);
    expect(foldEffects(s, 440).effects.every((e) => e.untilDay === null)).toBe(true);

    // Paused on day 480: the evening before still shows the slump tomorrow; on the day it acts no more.
    ev.twist = { kind: 'paused', day: 480 };
    s.day = 479;
    expectLevers(nextDayEffects(s), all(0.75, 1));
    s.day = 480;
    stepEvents(s);
    expect(s.events!.live).toEqual([]);
    expectLevers(foldEffects(s, 480), all(1, 1));
    expectLevers(nextDayEffects(s), all(1, 1));
  });

  it('two slumps at once multiply', () => {
    const s = game();
    live(s, 'tariff', 300, 549, { announcedDay: 300, turnDay: 340 });
    live(s, 'rateWar', 400, 579);
    expect(E.tariff.slumpRequests).toBe(0.75);
    expect(E.rateWar.margin).toBe(0.9);
    expectLevers(foldEffects(s, 420), all(0.75, 0.9));
    // A fuel surcharge on top: margin × 0.9 × 0.85.
    live(s, 'fuel', 410, 469);
    expectLevers(foldEffects(s, 420), all(0.75, 0.9 * 0.85));
    // The pandemic's crash on top of the tariff's slump: requests × 0.75 × 0.5.
    live(s, 'pandemic', 415, 669, { turnDay: 490 });
    expect(E.pandemic.crashRequests).toBe(0.5);
    expectLevers(foldEffects(s, 420), all(0.75 * 0.5, 0.9 * 0.85));
  });

  it('the pandemic halves requests, then gives 1.5× requests and 2.5× margin', () => {
    const s = game();
    live(s, 'pandemic', 400, 654, { turnDay: 475 });
    expectLevers(foldEffects(s, 400), all(0.5, 1));
    expectLevers(foldEffects(s, 474), all(0.5, 1));
    expect(foldEffects(s, 474).effects.every((e) => e.untilDay === 474)).toBe(true);
    expectLevers(foldEffects(s, 475), all(1.5, 2.5));
    expectLevers(foldEffects(s, 654), all(1.5, 2.5));
    expect(foldEffects(s, 475).effects.every((e) => e.untilDay === 654)).toBe(true);
    expectLevers(foldEffects(s, 655), all(1, 1));
  });

  it.each(['peak', 'ecom', 'tariff', 'fuel', 'rateWar', 'pandemic', 'toy', 'cover'] as EventId[])(
    "the card's effects are the ones acting on the first day: %s",
    (event) => {
      const s = game();
      s.events!.schedule = [{ event, day: 400 }];
      s.day = 400;
      stepEvents(s);
      const card = s.cards.find((c) => c.kind === 'event');
      expect(card?.kind === 'event' && card.you.key).toBe('news.you.effects');
      const said = card?.kind === 'event' ? String(card.you.params?.effects).split(',') : [];
      const ev = s.events!.live[0];
      const acting = eventEffects(s, ev.startDay).map((e) => e.effect);
      expect(acting.every((e) => e.op === 'mul')).toBe(true);
      const amount = new Map(acting.map((e) => [e.lever, e.amount]));
      expect(acting).toHaveLength(amount.size);
      const pct = (mul: number) => {
        const n = Math.round((mul - 1) * 100);
        return n < 0 ? `−${-n}%` : `+${n}%`;
      };
      // The card says "requests" for the three request levers together, and names the others one by one.
      const pairs: string[] = [];
      const req = amount.get('newRequests');
      if (req !== undefined && amount.get('repeatRequests') === req && amount.get('handlingRate') === req) {
        pairs.push(`requests:${pct(req)}`);
        ['newRequests', 'repeatRequests', 'handlingRate'].forEach((l) => amount.delete(l as never));
      }
      for (const [lever, mul] of amount) pairs.push(`${lever}:${pct(mul)}`);
      expect(pairs.sort()).toEqual([...said].sort());
    },
  );

  it('route, port and ship events change no lever', () => {
    const s = game();
    for (const event of ['stuck', 'strike', 'accident', 'bankrupt', 'gulls', 'monster'] as EventId[]) {
      live(s, event, 400, 410);
    }
    expect(eventEffects(s, 405)).toEqual([]);
    expect(foldEffects(s, 405).effects).toEqual([]);
  });

  it('with events off nothing is folded', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    expect(s.events).toBeNull();
    expect(eventEffects(s, 400)).toEqual([]);
  });
});

describe('margin events price quotes as they are decided', () => {
  /** A quote of Acme Toys' at Taipei, its base margin 1000, decided by a salesperson on `day` and won. */
  function decide(s: GameState, day: number): Shipment {
    for (let seed = 1; seed <= 50; seed++) {
      const copy = structuredClone(s);
      copy.day = day;
      copy.rngState = seed;
      const [sh] = ship(copy, 1, 'quoting', { margin: 1000, id: 'q1' });
      const seller = copy.employees[0];
      seller.dept = 'sales';
      seller.winRate = 1;
      const task: Task = { id: 'tq', kind: 'quote', officeId: 'o1', dept: 'sales', shipmentId: sh.id, workload: 1,
        progress: 1, minDuration: 1, createdDay: day - 3, deadline: day + 2, assigneeId: seller.id, late: false,
        what: null };
      onTaskCompleted(copy, foldEffects(copy, day), task, [], shipmentsById(copy));
      if (sh.status === 'origin') return sh;
    }
    throw new Error(`the quote decided on day ${day} was never won`);
  }

  it("a quote decided during a rate war earns 10% less, one decided the day after it ends doesn't", () => {
    const s = game();
    live(s, 'rateWar', 400, 549);
    expect(decide(s, 549).margin).toBe(900);
    expect(decide(s, 550).margin).toBe(1000);

    // A shipment sold before keeps its margin; a handling fee and local charges keep their amounts.
    const [sold] = ship(s, 1, 'atSea', { margin: 1000, agentShare: 250 });
    const [handled] = ship(s, 1, 'atSea', { kind: 'handling', customerId: null, sellingOfficeId: null,
      localCharges: 300 });
    const [charged] = ship(s, 1, 'atSea', { localCharges: 200, margin: 900 });
    s.day = 450;
    const fx = foldEffects(s, 450);
    expect(marginOf(fx, 'o1', 1)).toBeCloseTo(0.9, 10);
    const done = (sh: Shipment, kind: Task['kind']): Task => ({ id: `t-${sh.id}`, kind, officeId: 'o1',
      dept: 'accounting', shipmentId: sh.id, workload: 1, progress: 1, minDuration: 1, createdDay: 440,
      deadline: 460, assigneeId: null, late: false, what: null });
    const cash = s.cash;
    onTaskCompleted(s, fx, done(sold, 'invoice'), [], shipmentsById(s));
    expect(s.cash - cash).toBe(750);
    onTaskCompleted(s, fx, done(handled, 'charges'), [], shipmentsById(s));
    expect(s.cash - cash).toBe(750 + 300);
    onTaskCompleted(s, fx, done(charged, 'charges'), [], shipmentsById(s));
    expect(s.cash - cash).toBe(750 + 300 + 200);
    expect([sold.margin, charged.margin]).toEqual([1000, 900]);
  });
});

describe('a cyberattack', () => {
  it('stalls every booking for its days, and nothing else', () => {
    const s = game();
    live(s, 'cyber', 400, 405, { carrier: 'Blue Gull Lines' });
    const booking = { kind: 'booking', officeId: 'o1', dept: 'ops' } as Task;
    const arrival = { kind: 'arrival', officeId: 'o1', dept: 'ops' } as Task;
    expect(progressOf(foldEffects(s, 399), booking)).toBe(1);
    expect(progressOf(foldEffects(s, 400), booking)).toBe(0);
    expect(progressOf(foldEffects(s, 405), booking)).toBe(0);
    expect(progressOf(foldEffects(s, 406), booking)).toBe(1);
    expect(progressOf(foldEffects(s, 400), arrival)).toBe(1);
    const [fx] = foldEffects(s, 400).effects;
    expect(fx).toMatchObject({ lever: 'progress', op: 'mul', amount: 0, kinds: ['booking'], untilDay: 405,
      source: { kind: 'event', event: 'cyber' } });
  });

  it('a booking handled for an agent stalls too, while a shipment starting at an agent still sails on its day', () => {
    const s = game();
    const owner = s.employees[0];
    owner.dept = 'ops';
    const agent = s.agents[0];
    live(s, 'cyber', 400, 405);
    // An agent's export to Taipei, ready at the agent on day 402, and Taipei's export handled for the agent.
    const [inbound] = ship(s, 1, 'origin', { kind: 'handling', customerId: null, sellingOfficeId: null,
      direction: 'import', fromPortId: agent.portId, toPortId: 'TPE', origin: { kind: 'agent', agentId: agent.id },
      destination: { kind: 'office', officeId: 'o1' }, agentReadyDay: 402, localCharges: 300 });
    const [outbound] = ship(s, 1, 'origin', { kind: 'handling', customerId: null, sellingOfficeId: null,
      destination: { kind: 'agent', agentId: agent.id }, localCharges: 300 });
    const task: Task = { id: 'tb', kind: 'booking', officeId: 'o1', dept: 'ops', shipmentId: outbound.id,
      workload: 1, progress: 0, minDuration: 1, createdDay: 398, deadline: 408, assigneeId: owner.id, late: false,
      what: null };
    s.tasks.push(task);

    for (let day = 400; day <= 405; day++) stepDay(s);
    expect(task.progress).toBe(0);
    expect(s.tasks).toContain(task);
    expect(task.deadline).toBe(414);
    expect(outbound.status).toBe('origin');
    expect(inbound.departDay).toBe(402);
    expect(inbound.status).toBe('atSea');

    stepDay(s);
    expect(s.tasks).not.toContain(task);
    expect(outbound.departDay).toBe(406);
  });
});
