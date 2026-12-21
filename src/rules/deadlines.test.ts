import { B } from './balance';
import { createTask } from './chain';
import { dueSoonDays, handleMissedDeadlines, isDueSoon } from './deadlines';
import { foldEffects, type EffectTable } from './effects';
import { newId } from './ids';
import { openOffice } from './network';
import { createGame } from './newGame';
import { stepDay } from './step';
import type { Customer, GameState, Shipment, Task } from './types';
import { PORTS, type PortId } from './world';

/** Today's effects, as the daily loop folds them. */
const fx = (s: GameState): EffectTable => foldEffects(s, s.day);

function setup(): { s: GameState; customer: Customer; shipment: Shipment } {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  const home = s.offices[0];
  const agent = s.agents[0];
  const customer: Customer = { id: newId(s, 'c'), name: 'Test Co', officeId: home.id, status: 'prospect' };
  s.customers.push(customer);
  const shipment: Shipment = {
    id: newId(s, 'sh'),
    kind: 'sale',
    customerId: customer.id,
    sellingOfficeId: home.id,
    direction: 'export',
    fromPortId: home.portId,
    toPortId: agent.portId,
    origin: { kind: 'office', officeId: home.id },
    destination: { kind: 'agent', agentId: agent.id },
    status: 'quoting',
    margin: 2000,
    agentShare: 500,
    localCharges: 0,
    chargesPaid: false,
    departDay: null,
    arriveDay: null,
    agentReadyDay: null,
    arrived: false,
    paid: false,
    arrivalDone: false, voyage: null, readyDay: null,
  };
  s.shipments.push(shipment);
  return { s, customer, shipment };
}

describe('missed deadlines', () => {
  it('an expired quote is lost', () => {
    const { s, customer, shipment } = setup();
    const task = createTask(s, fx(s), 'quote', shipment, shipment.sellingOfficeId!);
    const cash = s.cash;

    s.day = task.deadline;
    handleMissedDeadlines(s, fx(s));
    expect(s.tasks).toContain(task);

    s.day = task.deadline + 1;
    handleMissedDeadlines(s, fx(s));
    expect(s.tasks).not.toContain(task);
    expect(shipment.status).toBe('lost');
    expect(s.stats.quotesLost).toBe(1);
    expect(s.customers).not.toContain(customer);
    expect(s.cash).toBe(cash);
    expect(s.log[0].msg).toEqual({ key: 'log.quoteExpired', params: { customer: 'Test Co' } });
  });

  it('a late booking costs the Ops late fee once', () => {
    const { s, customer, shipment } = setup();
    customer.status = 'active';
    shipment.status = 'origin';
    const task = createTask(s, fx(s), 'booking', shipment, shipment.sellingOfficeId!);
    const cash = s.cash;

    s.day = task.deadline + 1;
    handleMissedDeadlines(s, fx(s));
    expect(s.cash).toBe(cash - B.penalties.opsMissFee);
    expect(B.penalties.opsMissFee).toBe(300);
    expect(task.late).toBe(true);
    expect(s.tasks).toContain(task);
    expect(s.log[0].msg).toEqual({ key: 'log.opsLate', params: { customer: 'Test Co', fee: B.penalties.opsMissFee } });

    s.day += 1;
    handleMissedDeadlines(s, fx(s));
    expect(s.cash).toBe(cash - B.penalties.opsMissFee);
    expect(s.log.filter((e) => e.msg.key === 'log.opsLate')).toHaveLength(1);
  });

  it('a late invoice costs the invoice late fee and the task stays', () => {
    const { s, customer, shipment } = setup();
    customer.status = 'active';
    shipment.status = 'atSea';
    const task = createTask(s, fx(s), 'invoice', shipment, shipment.sellingOfficeId!);
    const cash = s.cash;

    s.day = task.deadline + 1;
    handleMissedDeadlines(s, fx(s));
    expect(s.cash).toBe(cash - B.penalties.invoiceLateFee);
    expect(task.late).toBe(true);
    expect(s.tasks).toContain(task);
    expect(shipment.status).toBe('atSea');
    expect(s.customers).toContain(customer);
    expect(s.log[0].msg).toEqual({ key: 'log.invoiceLate', params: { customer: 'Test Co', fee: B.penalties.invoiceLateFee } });
  });

  it('late charges cost the invoice late fee once', () => {
    const { s, customer, shipment } = setup();
    s.cash = 100000;
    expect(openOffice(s, 'LAX')).toEqual({ ok: true });
    const lax = s.offices[1];
    customer.status = 'active';
    Object.assign(shipment, {
      toPortId: lax.portId,
      destination: { kind: 'office', officeId: lax.id },
      status: 'destination',
      agentShare: 0,
      localCharges: 300,
    });
    const task = createTask(s, fx(s), 'charges', shipment, lax.id);
    const cash = s.cash;

    s.day = task.deadline;
    handleMissedDeadlines(s, fx(s));
    expect(s.cash).toBe(cash);

    s.day = task.deadline + 1;
    handleMissedDeadlines(s, fx(s));
    expect(s.cash).toBe(cash - B.penalties.invoiceLateFee);
    expect(s.yearTotals.fees).toBe(B.penalties.invoiceLateFee);
    expect(task.late).toBe(true);
    expect(s.tasks).toContain(task);
    expect(s.log[0].msg).toEqual({ key: 'log.chargesLate', params: { city: 'LAX', fee: B.penalties.invoiceLateFee } });

    s.day += 1;
    handleMissedDeadlines(s, fx(s));
    expect(s.cash).toBe(cash - B.penalties.invoiceLateFee);
    expect(s.log.filter((e) => e.msg.key === 'log.chargesLate')).toHaveLength(1);
  });
});

describe('late fees under effects', () => {
  it('the wall calendar makes a late booking cost less in that office only', () => {
    const calendarFee = B.penalties.opsMissFee + B.upgrades.wallCalendar.lateFeeAdd;
    const { s, customer, shipment } = setup();
    customer.status = 'active';
    shipment.status = 'origin';
    expect(openOffice(s, 'LAX')).toEqual({ ok: true });
    const lax = s.offices[1];
    s.upgrades.push({ upgradeId: 'wallCalendar', officeId: 'o1', level: 1, startDay: 0, endDay: null });
    const home = createTask(s, fx(s), 'booking', shipment, 'o1');
    const far = createTask(s, fx(s), 'arrival', shipment, lax.id);
    const cash = s.cash;

    s.day = Math.max(home.deadline, far.deadline) + 1;
    handleMissedDeadlines(s, fx(s));
    expect(home.late && far.late).toBe(true);
    expect(s.cash).toBe(cash - calendarFee - B.penalties.opsMissFee);
    expect(s.yearTotals.fees).toBe(calendarFee + B.penalties.opsMissFee);
    const fees = s.log.filter((e) => e.msg.key === 'log.opsLate').map((e) => e.msg.params?.fee);
    expect(fees.sort((a, b) => Number(a) - Number(b))).toEqual([calendarFee, B.penalties.opsMissFee]);
  });

  it('reminder letters make a late invoice cost less', () => {
    const letterFee = B.penalties.invoiceLateFee + B.upgrades.reminderLetters.lateFeeAdd;
    const { s, customer, shipment } = setup();
    customer.status = 'active';
    shipment.status = 'atSea';
    s.upgrades.push({ upgradeId: 'reminderLetters', officeId: 'o1', level: 1, startDay: 0, endDay: null });
    const task = createTask(s, fx(s), 'invoice', shipment, 'o1');
    const cash = s.cash;

    s.day = task.deadline + 1;
    handleMissedDeadlines(s, fx(s));
    expect(s.cash).toBe(cash - letterFee);
    expect(s.log[0].msg).toEqual({ key: 'log.invoiceLate', params: { customer: 'Test Co', fee: letterFee } });
  });
});

/** A cyberattack on days `from` to `to`, the only live event of a game that had events off. */
function attack(s: GameState, from: number, to: number): void {
  s.events = { rngState: 1, schedule: [], news: [], tipShown: false, live: [{ id: 'ev1', event: 'cyber',
    announcedDay: from, startDay: from, endDay: to, turnDay: null, twist: null, gate: null, waters: null,
    portIds: [], shipmentIds: [], ship: null, carrier: 'Blue Gull Lines', form: 1, late: null,
    card: { head: { key: 'ev.cyber.name' }, body: { key: 'ev.cyber.name' }, you: { key: 'ev.cyber.name' } } }] };
}

/** An unworked booking (nobody is in Ops) due `daysLeft` days after today, made with a normal window. */
function bookingDueIn(s: GameState, shipment: Shipment, daysLeft: number): Task {
  const task = createTask(s, fx(s), 'booking', shipment, 'o1');
  task.deadline = s.day + daysLeft;
  task.createdDay = task.deadline - B.tasks.booking.deadlineDays;
  return task;
}

describe('deadlines during a cyberattack', () => {
  it('a booking due in 3 days is still due in 3 days when a 6-day attack ends', () => {
    const { s, customer, shipment } = setup();
    customer.status = 'active';
    shipment.status = 'origin';
    s.cash = 10_000_000;
    s.day = 400;
    const booking = bookingDueIn(s, shipment, 3);
    const arrival = createTask(s, fx(s), 'arrival', shipment, 'o1');
    const arrivalDeadline = arrival.deadline;
    attack(s, 401, 406);

    for (let day = 401; day <= 406; day++) {
      stepDay(s);
      expect(booking.deadline - s.day).toBe(3);
      expect(booking.late).toBe(false);
    }
    expect(arrival.deadline).toBe(arrivalDeadline);

    // After it, the days count down again, and a miss costs as before.
    while (s.day < booking.deadline) stepDay(s);
    expect(booking.late).toBe(false);
    stepDay(s);
    expect(booking.late).toBe(true);
    expect(s.log.filter((l) => l.day === s.day && l.msg.key === 'log.opsLate').map((l) => l.msg.params?.fee))
      .toContain(B.penalties.opsMissFee);
  });

  it("a booking's due-soon mark is the same before, during and after the attack", () => {
    const { s, shipment } = setup();
    shipment.status = 'origin';
    s.cash = 10_000_000;
    s.day = 399;
    const due = [3, 4, 5, 6, 7];
    const bookings = due.map((n) => bookingDueIn(s, shipment, n));
    const before = bookings.map((b) => isDueSoon(b, s.day));
    // A 10-day booking is due soon with 4 days left or fewer.
    expect(before).toEqual([true, true, false, false, false]);
    attack(s, 400, 407);

    for (let day = 400; day <= 407; day++) {
      stepDay(s);
      expect(bookings.map((b) => b.deadline - s.day)).toEqual(due);
      expect(bookings.map((b) => isDueSoon(b, s.day))).toEqual(before);
    }
    // The day after, each counts down one day and is marked as a booking never stalled with those days left.
    stepDay(s);
    expect(bookings.map((b) => b.deadline - s.day)).toEqual(due.map((n) => n - 1));
    expect(bookings.map((b) => isDueSoon(b, s.day))).toEqual([true, true, true, false, false]);
    expect(bookings.map((b) => b.deadline - b.createdDay)).toEqual(due.map(() => B.tasks.booking.deadlineDays));
  });

  it("a booking from a quote and one from an agent, both made on an attack day, keep their normal days", () => {
    const { s, shipment } = setup();
    s.cash = 10_000_000;
    s.day = 399;
    attack(s, 400, 405);
    const owner = s.employees[0];
    owner.winRate = 2;
    s.employees.push({ ...owner, id: 'e-ops', name: 'Test Staff', dept: 'ops', isOwner: false, winRate: 0.4 });
    // Agents everywhere but Taipei's region, so one of them sends a booking to Taipei most days.
    for (const port of Object.keys(PORTS) as PortId[]) {
      if (PORTS[port].regionId === 'TW' || s.agents.some((a) => a.portId === port)) continue;
      s.agents.push({ id: `ag-${port}`, portId: port, regionId: PORTS[port].regionId, name: `Agent ${port}`,
        signedDay: 0 });
    }

    // Day 402's work wins the quote (its booking comes after the work) and an agent sends a booking (before it).
    function playToDay402(seed: number) {
      const copy = structuredClone(s);
      copy.rngState = seed;
      stepDay(copy);
      stepDay(copy);
      const sh = copy.shipments.find((x) => x.id === shipment.id)!;
      copy.tasks.push({ id: 'tq', kind: 'quote', officeId: 'o1', dept: 'sales', shipmentId: sh.id, workload: 1,
        progress: 0.99, minDuration: 1, createdDay: 399, deadline: 402, assigneeId: owner.id, late: false,
        what: null });
      const handlingBefore = new Set(copy.tasks.map((t) => t.id));
      stepDay(copy);
      const fromQuote = copy.tasks.find((t) => t.kind === 'booking' && t.shipmentId === sh.id);
      const fromAgent = copy.tasks.find((t) => t.kind === 'booking' && !handlingBefore.has(t.id) &&
        copy.shipments.find((x) => x.id === t.shipmentId)?.kind === 'handling');
      return fromQuote && fromAgent ? { copy, fromQuote, fromAgent } : null;
    }
    let found: NonNullable<ReturnType<typeof playToDay402>> | null = null;
    for (let seed = 1; seed <= 50 && !found; seed++) found = playToDay402(seed);
    if (!found) throw new Error('no seed made both bookings on day 402');
    const { copy, fromQuote, fromAgent } = found;

    while (copy.day < 405) stepDay(copy);
    // Normally a booking from a quote, made after the day's work, has its 10 days to work from the next day on; one
    // from an agent, made before it, also has the day it was made: 11. The attack's last day is day 405.
    expect(fromQuote.deadline - 405).toBe(B.tasks.booking.deadlineDays);
    expect(fromAgent.deadline - 405).toBe(B.tasks.booking.deadlineDays + 1);
    expect([fromQuote.progress, fromAgent.progress]).toEqual([0, 0]);
    expect([fromQuote.late, fromAgent.late]).toEqual([false, false]);
  });
});

describe('due soon', () => {
  it("flags the last 40% of each task kind's own deadline window, at least one day", () => {
    expect(B.dueSoonShare).toBe(0.4);
    expect(dueSoonDays(B.tasks.quote.deadlineDays)).toBe(2);
    expect(dueSoonDays(B.tasks.booking.deadlineDays)).toBe(4);
    expect(dueSoonDays(B.tasks.arrival.deadlineDays)).toBe(3);
    expect(dueSoonDays(B.tasks.invoice.deadlineDays)).toBe(2);
    expect(dueSoonDays(1)).toBe(1);
    expect(dueSoonDays(0)).toBe(1);
  });

  it('a 5-day quote turns due soon after 3 days, not 2', () => {
    const task = { createdDay: 10, deadline: 15 };
    expect(isDueSoon(task, 12)).toBe(false); // 3 days left
    expect(isDueSoon(task, 13)).toBe(true); // 2 days left
    expect(isDueSoon(task, 15)).toBe(true); // due today
    expect(isDueSoon(task, 16)).toBe(true); // overdue still counts
  });

  it('a 10-day booking turns due soon with 4 days left', () => {
    const task = { createdDay: 0, deadline: 10 };
    expect(isDueSoon(task, 5)).toBe(false);
    expect(isDueSoon(task, 6)).toBe(true);
  });
});
