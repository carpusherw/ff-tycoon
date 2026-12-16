import { B } from './balance';
import { createTask } from './chain';
import { dueSoonDays, handleMissedDeadlines, isDueSoon } from './deadlines';
import { foldEffects, type EffectTable } from './effects';
import { newId } from './ids';
import { openOffice } from './network';
import { createGame } from './newGame';
import type { Customer, GameState, Shipment } from './types';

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

  it('a late booking costs 600 once', () => {
    const { s, customer, shipment } = setup();
    customer.status = 'active';
    shipment.status = 'origin';
    const task = createTask(s, fx(s), 'booking', shipment, shipment.sellingOfficeId!);
    const cash = s.cash;

    s.day = task.deadline + 1;
    handleMissedDeadlines(s, fx(s));
    expect(s.cash).toBe(cash - 600);
    expect(B.penalties.opsMissFee).toBe(600);
    expect(task.late).toBe(true);
    expect(s.tasks).toContain(task);
    expect(s.log[0].msg).toEqual({ key: 'log.opsLate', params: { customer: 'Test Co', fee: 600 } });

    s.day += 1;
    handleMissedDeadlines(s, fx(s));
    expect(s.cash).toBe(cash - 600);
    expect(s.log.filter((e) => e.msg.key === 'log.opsLate')).toHaveLength(1);
  });

  it('a late invoice costs 150 and the task stays', () => {
    const { s, customer, shipment } = setup();
    customer.status = 'active';
    shipment.status = 'atSea';
    const task = createTask(s, fx(s), 'invoice', shipment, shipment.sellingOfficeId!);
    const cash = s.cash;

    s.day = task.deadline + 1;
    handleMissedDeadlines(s, fx(s));
    expect(s.cash).toBe(cash - 150);
    expect(task.late).toBe(true);
    expect(s.tasks).toContain(task);
    expect(shipment.status).toBe('atSea');
    expect(s.customers).toContain(customer);
    expect(s.log[0].msg).toEqual({ key: 'log.invoiceLate', params: { customer: 'Test Co', fee: 150 } });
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
    expect(s.log[0].msg).toEqual({ key: 'log.chargesLate', params: { city: 'LAX', fee: 150 } });

    s.day += 1;
    handleMissedDeadlines(s, fx(s));
    expect(s.cash).toBe(cash - B.penalties.invoiceLateFee);
    expect(s.log.filter((e) => e.msg.key === 'log.chargesLate')).toHaveLength(1);
  });
});

describe('late fees under effects', () => {
  it('the wall calendar makes a late booking cost 400 in that office only', () => {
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
    expect(s.cash).toBe(cash - 400 - B.penalties.opsMissFee);
    expect(s.yearTotals.fees).toBe(400 + B.penalties.opsMissFee);
    const fees = s.log.filter((e) => e.msg.key === 'log.opsLate').map((e) => e.msg.params?.fee);
    expect(fees.sort()).toEqual([400, B.penalties.opsMissFee]);
  });

  it('reminder letters make a late invoice cost 100', () => {
    const { s, customer, shipment } = setup();
    customer.status = 'active';
    shipment.status = 'atSea';
    s.upgrades.push({ upgradeId: 'reminderLetters', officeId: 'o1', level: 1, startDay: 0, endDay: null });
    const task = createTask(s, fx(s), 'invoice', shipment, 'o1');
    const cash = s.cash;

    s.day = task.deadline + 1;
    handleMissedDeadlines(s, fx(s));
    expect(s.cash).toBe(cash - 100);
    expect(s.log[0].msg).toEqual({ key: 'log.invoiceLate', params: { customer: 'Test Co', fee: 100 } });
  });
});

describe('deadlines during a cyberattack', () => {
  it('a booking due in 3 days is still due in 3 days when a 6-day attack ends', () => {
    const { s, customer, shipment } = setup();
    customer.status = 'active';
    shipment.status = 'origin';
    const booking = createTask(s, fx(s), 'booking', shipment, 'o1');
    const arrival = createTask(s, fx(s), 'arrival', shipment, 'o1');
    s.day = booking.deadline - 3;
    const start = s.day + 1;
    s.events = { rngState: 1, schedule: [], news: [], tipShown: false, live: [{ id: 'ev1', event: 'cyber',
      announcedDay: start, startDay: start, endDay: start + 5, turnDay: null, twist: null, gate: null, waters: null,
      portIds: [], shipmentIds: [], ship: null, carrier: 'Blue Gull Lines', form: 1 }] };
    const arrivalDeadline = arrival.deadline;

    let made = booking;
    for (let day = start; day <= start + 5; day++) {
      s.day = day;
      // A booking made during the attack moves on with the others from its first day.
      if (day === start + 2) made = createTask(s, fx(s), 'booking', shipment, 'o1');
      handleMissedDeadlines(s, fx(s));
      expect(booking.deadline - s.day).toBe(3);
    }
    expect(booking.late).toBe(false);
    expect(arrival.deadline).toBe(arrivalDeadline);
    expect(made.deadline - made.createdDay).toBe(B.tasks.booking.deadlineDays + 4);

    // After it, the days count down again, and a miss costs as before.
    s.day = booking.deadline;
    handleMissedDeadlines(s, fx(s));
    expect(booking.late).toBe(false);
    const cash = s.cash;
    s.day += 1;
    handleMissedDeadlines(s, fx(s));
    expect(booking.late).toBe(true);
    expect(s.cash).toBe(cash - B.penalties.opsMissFee);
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
