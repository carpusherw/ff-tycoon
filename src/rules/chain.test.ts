import { B } from './balance';
import {
  advanceShipments, createTask, customerName, deliveredSince, onTaskCompleted, recordDelivery, shipmentsById, soldSince,
} from './chain';
import { generateRequests } from './demand';
import { deadlineDaysOf, effectTable, foldEffects, type EffectTable } from './effects';
import { newId } from './ids';
import { openOffice } from './network';
import { createGame } from './newGame';
import type { Agent, Customer, Employee, GameState, Shipment, Task, TaskKind } from './types';
import { setPolicy } from './upgrades';
import type { Closure } from './voyage';
import { transitDays, type PortId } from './world';

/** Today's effects, as the daily loop folds them. */
const fx = (s: GameState): EffectTable => foldEffects(s, s.day);

function setup(): { s: GameState; owner: Employee; agent: Agent } {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  const owner = s.employees.find((e) => e.isOwner)!;
  const agent = s.agents[0];
  return { s, owner, agent };
}

function addCustomer(s: GameState, status: Customer['status']): Customer {
  const customer: Customer = { id: newId(s, 'c'), name: 'Test Co', officeId: 'o1', status };
  s.customers.push(customer);
  return customer;
}

function addShipment(s: GameState, customer: Customer, direction: Shipment['direction'], agent: Agent): Shipment {
  const home = s.offices[0];
  const office = { kind: 'office', officeId: home.id } as const;
  const partner = { kind: 'agent', agentId: agent.id } as const;
  const isExport = direction === 'export';
  const shipment: Shipment = {
    id: newId(s, 'sh'),
    kind: 'sale',
    customerId: customer.id,
    sellingOfficeId: home.id,
    direction,
    fromPortId: isExport ? home.portId : agent.portId,
    toPortId: isExport ? agent.portId : home.portId,
    origin: isExport ? office : partner,
    destination: isExport ? partner : office,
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
  return shipment;
}

/** A sale from the home office to its own office in Los Angeles: no agent share, local charges billed there. */
function addOfficeShipment(s: GameState, customer: Customer, direction: Shipment['direction']): Shipment {
  expect(openOffice(s, 'LAX')).toEqual({ ok: true });
  const [home, lax] = s.offices;
  const homeEnd = { kind: 'office', officeId: home.id } as const;
  const laxEnd = { kind: 'office', officeId: lax.id } as const;
  const isExport = direction === 'export';
  const shipment: Shipment = {
    id: newId(s, 'sh'),
    kind: 'sale',
    customerId: customer.id,
    sellingOfficeId: home.id,
    direction,
    fromPortId: isExport ? home.portId : lax.portId,
    toPortId: isExport ? lax.portId : home.portId,
    origin: isExport ? homeEnd : laxEnd,
    destination: isExport ? laxEnd : homeEnd,
    status: 'quoting',
    margin: 2000,
    agentShare: 0,
    localCharges: 300,
    chargesPaid: false,
    departDay: null,
    arriveDay: null,
    agentReadyDay: null,
    arrived: false,
    paid: false,
    arrivalDone: false, voyage: null, readyDay: null,
  };
  s.shipments.push(shipment);
  return shipment;
}

/** Finishes a task the way the daily loop does: off the board, then into the chain. */
function complete(s: GameState, task: Task, assigneeId: string | null = task.assigneeId): void {
  task.assigneeId = assigneeId;
  s.tasks = s.tasks.filter((t) => t !== task);
  onTaskCompleted(s, fx(s), task, [], shipmentsById(s));
}

function openTask(s: GameState, shipment: Shipment, kind: TaskKind): Task | undefined {
  return s.tasks.find((t) => t.shipmentId === shipment.id && t.kind === kind);
}

/**
 * Works a quote with a fixed roll: rngState 1 draws 0.627 next, so winRate 2 (95%) wins
 * and winRate 0.01 (5%) loses.
 */
function quote(s: GameState, shipment: Shipment, owner: Employee, winRate: number): void {
  owner.winRate = winRate;
  const task = createTask(s, fx(s), 'quote', shipment, shipment.sellingOfficeId!);
  s.rngState = 1;
  complete(s, task, owner.id);
}

/** Works an export's booking, then its invoice: what the invoice paid. */
function invoicePaid(s: GameState, shipment: Shipment, owner: Employee): number {
  complete(s, openTask(s, shipment, 'booking')!, owner.id);
  const cash = s.cash;
  complete(s, openTask(s, shipment, 'invoice')!, owner.id);
  return s.cash - cash;
}

describe('task chain', () => {
  it('export: booking → sails → invoice at departure → done on arrival and payment', () => {
    const { s, owner, agent } = setup();
    const customer = addCustomer(s, 'prospect');
    const shipment = addShipment(s, customer, 'export', agent);

    s.day = 2;
    quote(s, shipment, owner, 2);
    expect(shipment.status).toBe('origin');
    expect(customer.status).toBe('active');
    expect(s.stats.quotesWon).toBe(1);
    const booking = openTask(s, shipment, 'booking')!;
    expect(booking).toMatchObject({ officeId: 'o1', dept: 'ops', createdDay: 2 });

    s.day = 7;
    complete(s, booking);
    expect(shipment.status).toBe('atSea');
    expect(shipment.departDay).toBe(7);
    const days = transitDays(shipment.fromPortId as PortId, shipment.toPortId as PortId);
    expect(shipment.arriveDay).toBe(7 + days);
    const invoice = openTask(s, shipment, 'invoice')!;
    expect(invoice).toMatchObject({ officeId: 'o1', dept: 'accounting', createdDay: 7 });

    s.day = 9;
    const cashBefore = s.cash;
    complete(s, invoice);
    expect(shipment.paid).toBe(true);
    expect(s.cash).toBe(cashBefore + 2000 - 500);
    expect(s.stats.revenue).toEqual([{ day: 9, invoices: 1500, charges: 0 }]);
    expect(s.log[0].msg).toEqual({ key: 'log.paid', params: { customer: 'Test Co', amount: 1500 } });
    expect(shipment.status).toBe('atSea');

    s.day = 6 + days;
    advanceShipments(s, fx(s), []);
    expect(shipment.status).toBe('atSea');

    s.day = 7 + days;
    advanceShipments(s, fx(s), []);
    expect(shipment.arrived).toBe(true);
    expect(shipment.status).toBe('done');
    expect(s.stats.delivered).toEqual([{ day: 7 + days, count: 1, sold: 1 }]);
    expect(s.tasks.filter((t) => t.shipmentId === shipment.id)).toEqual([]);
  });

  it('import: origin agent → sails → arrival and invoice tasks on arrival', () => {
    const { s, owner, agent } = setup();
    const customer = addCustomer(s, 'prospect');
    const shipment = addShipment(s, customer, 'import', agent);

    s.day = 10;
    quote(s, shipment, owner, 2);
    expect(shipment.status).toBe('origin');
    expect(shipment.agentReadyDay).toBe(15);
    expect(s.tasks.filter((t) => t.shipmentId === shipment.id)).toEqual([]);

    s.day = 14;
    advanceShipments(s, fx(s), []);
    expect(shipment.status).toBe('origin');

    s.day = 15;
    advanceShipments(s, fx(s), []);
    expect(shipment.status).toBe('atSea');
    expect(shipment.departDay).toBe(15);
    expect(openTask(s, shipment, 'booking')).toBeUndefined();
    expect(openTask(s, shipment, 'invoice')).toBeUndefined();

    s.day = shipment.arriveDay!;
    advanceShipments(s, fx(s), []);
    expect(shipment.status).toBe('destination');
    const arrival = openTask(s, shipment, 'arrival')!;
    const invoice = openTask(s, shipment, 'invoice')!;
    expect(arrival).toMatchObject({ officeId: 'o1', dept: 'ops', createdDay: s.day });
    expect(invoice).toMatchObject({ officeId: 'o1', dept: 'accounting', createdDay: s.day });

    s.day += 1;
    complete(s, invoice);
    expect(shipment.paid).toBe(true);
    expect(shipment.status).toBe('destination');

    s.day += 3;
    complete(s, arrival);
    expect(shipment.arrivalDone).toBe(true);
    expect(shipment.status).toBe('done');
    expect(s.stats.delivered).toEqual([{ day: s.day, count: 1, sold: 1 }]);
  });

  it('lost quote removes a prospect', () => {
    const { s, owner, agent } = setup();
    const customer = addCustomer(s, 'prospect');
    const shipment = addShipment(s, customer, 'export', agent);

    quote(s, shipment, owner, 0.01);
    expect(shipment.status).toBe('lost');
    expect(s.stats.quotesLost).toBe(1);
    expect(s.customers).not.toContain(customer);
    expect(s.tasks).toEqual([]);
    expect(s.log[0].msg).toEqual({ key: 'log.quoteLost', params: { customer: 'Test Co' } });
  });

  it('switching discount pricing on between request and quote cuts profit and raises win chance together', () => {
    const { s, owner, agent } = setup();
    // The request came in with nothing active: base margin 2000, agent share 500.
    const shipment = addShipment(s, addCustomer(s, 'prospect'), 'export', agent);
    s.day = 1;
    expect(setPolicy(s, 'discountPricing', true)).toEqual({ ok: true });
    const without = structuredClone(s);
    without.upgrades = [];

    // winRate 1 is a 60% chance: the roll of 0.627 loses it, and the policy's +5 points win it.
    s.day = 2;
    quote(s, shipment, owner, 1);
    expect(shipment.status).toBe('origin');
    expect(shipment.margin).toBe(1800);
    expect(shipment.agentShare).toBe(450);
    expect(invoicePaid(s, shipment, owner)).toBe(1800 - 450);

    without.day = 2;
    const plain = without.shipments.find((sh) => sh.id === shipment.id)!;
    quote(without, plain, without.employees.find((e) => e.isOwner)!, 1);
    expect(plain.status).toBe('lost');
  });

  it('switching discount pricing off before the quote keeps the full margin and drops the win bonus', () => {
    const { s, owner, agent } = setup();
    // On while the requests come in on day 1, off (it acts through day 1) before the quotes on day 2.
    expect(setPolicy(s, 'discountPricing', true)).toEqual({ ok: true });
    const lost = addShipment(s, addCustomer(s, 'prospect'), 'export', agent);
    const won = addShipment(s, addCustomer(s, 'prospect'), 'export', agent);
    s.day = 1;
    expect(fx(s).mod('margin', { officeId: 'o1', dept: 'sales' }).mul).toBe(0.9);
    expect(setPolicy(s, 'discountPricing', false)).toEqual({ ok: true });

    s.day = 2;
    quote(s, lost, owner, 1);
    expect(lost.status).toBe('lost');
    quote(s, won, owner, 2);
    expect(won.status).toBe('origin');
    expect(won.margin).toBe(2000);
    expect(won.agentShare).toBe(500);
    expect(invoicePaid(s, won, owner)).toBe(2000 - 500);
  });

  it("the GoFreight combo's margin is read at the quote: on between request and quote, off once a product ends", () => {
    const { s, owner } = setup();
    // Sales to an own office: no agent share, whatever the margin.
    const combo = addOfficeShipment(s, addCustomer(s, 'active'), 'export');
    const after = { ...structuredClone(combo), id: newId(s, 'sh') };
    s.shipments.push(after);
    s.subscriptions.push(
      { productId: 'gofreightFms', startDay: 1, endDay: null, replaces: null },
      { productId: 'gofreightRms', startDay: 1, endDay: null, replaces: null },
    );

    s.day = 2;
    quote(s, combo, owner, 2);
    const withCombo = Math.round(2000 * B.software.combo.marginMul);
    expect(combo.margin).toBe(withCombo);
    expect(combo.agentShare).toBe(0);
    expect(invoicePaid(s, combo, owner)).toBe(withCombo);

    // GoFreight RMS ends on day 2, so from day 3 the combo is gone and the next quote keeps the base margin.
    s.subscriptions[1].endDay = 2;
    s.day = 3;
    quote(s, after, owner, 2);
    expect(after.status).toBe('origin');
    expect(after.margin).toBe(2000);
    expect(after.agentShare).toBe(0);
    expect(invoicePaid(s, after, owner)).toBe(2000);
  });

  it('a quote with no assignee is lost', () => {
    const { s, agent } = setup();
    const customer = addCustomer(s, 'active');
    const shipment = addShipment(s, customer, 'export', agent);

    complete(s, createTask(s, fx(s), 'quote', shipment, 'o1'), null);
    expect(shipment.status).toBe('lost');
    expect(s.customers).toContain(customer);
  });

  it("every created task's deadline leaves room for its minimum duration", () => {
    const { s, owner } = setup();
    owner.winRate = 2;
    const seen: Task[] = [];
    for (let day = 1; day <= 2000 && seen.length < 200; day++) {
      s.day = day;
      generateRequests(s, fx(s), []);
      advanceShipments(s, fx(s), []);
      const created = [...s.tasks];
      seen.push(...created);
      for (const task of created) complete(s, task, owner.id);
    }

    expect(seen.length).toBeGreaterThanOrEqual(200);
    expect(new Set(seen.map((t) => t.kind))).toEqual(new Set(['quote', 'booking', 'arrival', 'invoice']));
    for (const task of seen) expect(task.deadline - task.createdDay).toBeGreaterThanOrEqual(task.minDuration);
  });

  it('rush requests shorten quote and booking deadlines by 1 and 2 days, never below 2', () => {
    const { s, agent } = setup();
    const shipment = addShipment(s, addCustomer(s, 'active'), 'export', agent);
    s.upgrades.push({ upgradeId: 'rushRequests', officeId: null, level: 1, startDay: 0, endDay: null });
    s.day = 1;
    const rush = foldEffects(s, s.day);
    const deadlineOf = (kind: TaskKind) => createTask(s, rush, kind, shipment, 'o1').deadline - s.day;
    expect(deadlineOf('quote')).toBe(4);
    expect(deadlineOf('booking')).toBe(8);
    expect(deadlineOf('arrival')).toBe(B.tasks.arrival.deadlineDays);
    expect(deadlineOf('invoice')).toBe(B.tasks.invoice.deadlineDays);

    // However many cuts pile up, a deadline keeps 2 days.
    const deep = effectTable(rush.day, Array.from({ length: 5 }, () => rush.effects).flat());
    expect(deadlineDaysOf(deep, 'o1', 'quote')).toBe(B.effects.minDeadlineDays);
    expect(deadlineDaysOf(deep, 'o1', 'booking')).toBe(B.effects.minDeadlineDays);
    expect(B.effects.minDeadlineDays).toBe(2);
  });

  it("the shared sales inbox gives quotes one more day, stacks with rush requests' one fewer and keeps the floor", () => {
    const { s, agent } = setup();
    const shipment = addShipment(s, addCustomer(s, 'active'), 'export', agent);
    s.upgrades.push({ upgradeId: 'sharedInbox', officeId: 'o1', level: 1, startDay: 0, endDay: null });
    s.day = 1;
    const deadlineOf = (table: EffectTable, kind: TaskKind) => createTask(s, table, kind, shipment, 'o1').deadline - s.day;
    const inbox = foldEffects(s, s.day);
    expect(deadlineOf(inbox, 'quote')).toBe(B.tasks.quote.deadlineDays + 1);
    expect(deadlineOf(inbox, 'booking')).toBe(B.tasks.booking.deadlineDays);

    // With rush requests on too, the +1 and the −1 cancel out.
    s.upgrades.push({ upgradeId: 'rushRequests', officeId: null, level: 1, startDay: 0, endDay: null });
    const both = foldEffects(s, s.day);
    expect(deadlineOf(both, 'quote')).toBe(B.tasks.quote.deadlineDays);
    expect(deadlineOf(both, 'booking')).toBe(B.tasks.booking.deadlineDays - 2);

    // However many rush cuts pile on top of the inbox, a quote keeps 2 days.
    const rush = both.effects.filter((e) => e.source.kind === 'upgrade' && e.source.upgradeId === 'rushRequests');
    const inboxOnly = both.effects.filter((e) => e.source.kind === 'upgrade' && e.source.upgradeId === 'sharedInbox');
    const deep = effectTable(both.day, [...inboxOnly, ...Array.from({ length: 5 }, () => rush).flat()]);
    expect(deadlineDaysOf(deep, 'o1', 'quote')).toBe(B.effects.minDeadlineDays);
  });

  it('export to an own far office: arrival there, then charges there, done after invoice and charges are paid', () => {
    const { s, owner } = setup();
    s.cash = 100000;
    const customer = addCustomer(s, 'active');
    const shipment = addOfficeShipment(s, customer, 'export');
    const lax = s.offices[1];
    const cashStart = s.cash;

    s.day = 2;
    quote(s, shipment, owner, 2);
    const booking = openTask(s, shipment, 'booking')!;
    expect(booking.officeId).toBe('o1');

    s.day = 7;
    complete(s, booking);
    expect(shipment.status).toBe('atSea');
    expect(openTask(s, shipment, 'charges')).toBeUndefined();
    const invoice = openTask(s, shipment, 'invoice')!;
    expect(invoice.officeId).toBe('o1');

    s.day = shipment.arriveDay!;
    advanceShipments(s, fx(s), []);
    expect(shipment.status).toBe('destination');
    const arrival = openTask(s, shipment, 'arrival')!;
    expect(arrival).toMatchObject({ officeId: lax.id, dept: 'ops' });
    expect(openTask(s, shipment, 'charges')).toBeUndefined();

    s.day += 1;
    complete(s, invoice);
    expect(shipment.paid).toBe(true);
    expect(s.cash).toBe(cashStart + 2000);

    s.day += 2;
    complete(s, arrival);
    expect(shipment.arrivalDone).toBe(true);
    expect(shipment.status).toBe('destination');
    const charges = openTask(s, shipment, 'charges')!;
    expect(charges).toMatchObject({ officeId: lax.id, dept: 'accounting', createdDay: s.day });

    s.day += 1;
    complete(s, charges);
    expect(shipment.chargesPaid).toBe(true);
    expect(shipment.status).toBe('done');
    expect(s.stats.delivered).toEqual([{ day: s.day, count: 1, sold: 1 }]);
    expect(s.cash).toBe(cashStart + 2000 + 300);
    expect(s.stats.revenue).toEqual([
      { day: s.day - 3, invoices: 2000, charges: 0 },
      { day: s.day, invoices: 0, charges: 300 },
    ]);
    expect(s.log[0]).toMatchObject({
      tone: 'good',
      msg: { key: 'log.chargesPaid', params: { city: 'LAX', amount: 300 } },
    });
    expect(s.tasks.filter((t) => t.shipmentId === shipment.id)).toEqual([]);
  });

  it('import from an own far office: booking at the far office creates charges there; the ship sails on booking', () => {
    const { s, owner } = setup();
    s.cash = 100000;
    const customer = addCustomer(s, 'active');
    const shipment = addOfficeShipment(s, customer, 'import');
    const lax = s.offices[1];
    const cashStart = s.cash;

    s.day = 10;
    quote(s, shipment, owner, 2);
    expect(shipment.status).toBe('origin');
    expect(shipment.agentReadyDay).toBeNull();
    const booking = openTask(s, shipment, 'booking')!;
    expect(booking).toMatchObject({ officeId: lax.id, dept: 'ops' });

    s.day = 14;
    complete(s, booking);
    expect(shipment.status).toBe('atSea');
    expect(shipment.departDay).toBe(14);
    const charges = openTask(s, shipment, 'charges')!;
    expect(charges).toMatchObject({ officeId: lax.id, dept: 'accounting', createdDay: 14 });
    expect(openTask(s, shipment, 'invoice')).toBeUndefined();

    s.day = 15;
    complete(s, charges);
    expect(shipment.chargesPaid).toBe(true);
    expect(s.cash).toBe(cashStart + 300);

    s.day = shipment.arriveDay!;
    advanceShipments(s, fx(s), []);
    const arrival = openTask(s, shipment, 'arrival')!;
    const invoice = openTask(s, shipment, 'invoice')!;
    expect(arrival.officeId).toBe('o1');
    expect(invoice.officeId).toBe('o1');
    complete(s, arrival);
    expect(openTask(s, shipment, 'charges')).toBeUndefined();
    expect(shipment.status).toBe('destination');
    complete(s, invoice);
    expect(shipment.status).toBe('done');
    expect(s.cash).toBe(cashStart + 2000 + 300);
  });

  it('a shipment with local charges is not done until they are paid', () => {
    const { s, owner } = setup();
    s.cash = 100000;
    const customer = addCustomer(s, 'active');
    const shipment = addOfficeShipment(s, customer, 'export');
    quote(s, shipment, owner, 2);
    complete(s, openTask(s, shipment, 'booking')!);
    complete(s, openTask(s, shipment, 'invoice')!);
    s.day = shipment.arriveDay!;
    advanceShipments(s, fx(s), []);
    complete(s, openTask(s, shipment, 'arrival')!);
    expect(shipment).toMatchObject({ arrived: true, paid: true, arrivalDone: true, chargesPaid: false });
    expect(shipment.status).toBe('destination');
  });

  it("a handling shipment is named after its agent and is never invoiced", () => {
    const { s, agent } = setup();
    expect(openOffice(s, 'LAX')).toEqual({ ok: true });
    const lax = s.offices[1];
    const shipment: Shipment = {
      id: newId(s, 'sh'),
      kind: 'handling',
      customerId: null,
      sellingOfficeId: null,
      direction: 'import',
      fromPortId: agent.portId,
      toPortId: lax.portId,
      origin: { kind: 'agent', agentId: agent.id },
      destination: { kind: 'office', officeId: lax.id },
      status: 'atSea',
      margin: 0,
      agentShare: 0,
      localCharges: 400,
      chargesPaid: false,
      departDay: 1,
      arriveDay: 5,
      agentReadyDay: null,
      arrived: false,
      paid: false,
      arrivalDone: false, voyage: null, readyDay: null,
    };
    s.shipments.push(shipment);
    expect(customerName(s, shipment)).toBe(agent.name);

    s.day = 5;
    advanceShipments(s, fx(s), []);
    expect(openTask(s, shipment, 'invoice')).toBeUndefined();
    complete(s, openTask(s, shipment, 'arrival')!);
    const charges = openTask(s, shipment, 'charges')!;
    expect(charges.officeId).toBe(lax.id);
    complete(s, charges);
    expect(shipment.status).toBe('done');
  });
});

describe('closed ports', () => {
  it('a ship with everything ready waits in a closed port, with no invoice until it sails', () => {
    const { s, owner, agent } = setup();
    const customer = addCustomer(s, 'active');
    const first = addShipment(s, customer, 'export', agent);
    const second = addShipment(s, customer, 'export', agent);
    const fromAgent = addShipment(s, customer, 'import', agent);
    const strike = (port: string, from: number, until: number): Closure =>
      ({ eventId: `ev-${port}`, event: 'strike', from, until, at: { port }, queue: null });
    const closures = [strike('TPE', 5, 9), strike(agent.portId, 5, 12)];
    const today = () => closures.filter((c) => c.from <= s.day && s.day <= c.until);
    const book = (shipment: Shipment) => {
      const booking = openTask(s, shipment, 'booking')!;
      booking.assigneeId = owner.id;
      s.tasks = s.tasks.filter((t) => t !== booking);
      onTaskCompleted(s, fx(s), booking, today(), shipmentsById(s));
    };

    s.day = 2;
    for (const shipment of [first, second, fromAgent]) quote(s, shipment, owner, 2);
    expect(fromAgent.agentReadyDay).toBe(7);
    s.day = 6;
    book(first);
    s.day = 8;
    book(second);
    for (const shipment of [first, second]) {
      expect(shipment).toMatchObject({ status: 'origin', departDay: null, arriveDay: null });
      expect(openTask(s, shipment, 'invoice')).toBeUndefined();
    }
    expect([first.readyDay, second.readyDay]).toEqual([6, 8]);

    for (s.day = 7; s.day <= 9; s.day++) advanceShipments(s, fx(s), today());
    expect([first.status, second.status, fromAgent.status]).toEqual(['origin', 'origin', 'origin']);
    expect(fromAgent.readyDay).toBe(7);

    // The first open day: both bookings leave together, and their invoices go out now.
    s.day = 10;
    advanceShipments(s, fx(s), today());
    const days = transitDays(first.fromPortId as PortId, first.toPortId as PortId);
    for (const shipment of [first, second]) {
      expect(shipment).toMatchObject({ status: 'atSea', departDay: 10, arriveDay: 10 + days, readyDay: null });
      expect(openTask(s, shipment, 'invoice')).toMatchObject({ createdDay: 10 });
    }
    expect(fromAgent.status).toBe('origin');
    for (s.day = 11; s.day <= 13; s.day++) advanceShipments(s, fx(s), today());
    expect(fromAgent).toMatchObject({ status: 'atSea', departDay: 13, readyDay: null });
  });
});

describe('deliveries', () => {
  it('counts deliveries in one entry per day, and counts only days after `since`', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    s.day = 5;
    recordDelivery(s, 'sale');
    recordDelivery(s, 'sale');
    s.day = 9;
    recordDelivery(s, 'sale');
    expect(s.stats.delivered).toEqual([
      { day: 5, count: 2, sold: 2 },
      { day: 9, count: 1, sold: 1 },
    ]);
    expect(deliveredSince(s, 4)).toBe(3);
    expect(deliveredSince(s, 5)).toBe(1);
    expect(deliveredSince(s, 9)).toBe(0);
  });

  it("a sale counts as delivered and sold; an agent's shipment only as delivered", () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    s.day = 5;
    recordDelivery(s, 'handling');
    expect(s.stats.delivered).toEqual([{ day: 5, count: 1, sold: 0 }]);
    recordDelivery(s, 'sale');
    expect(s.stats.delivered).toEqual([{ day: 5, count: 2, sold: 1 }]);
    s.day = 6;
    recordDelivery(s, 'sale');
    recordDelivery(s, 'handling');
    expect(s.stats.delivered).toEqual([
      { day: 5, count: 2, sold: 1 },
      { day: 6, count: 2, sold: 1 },
    ]);
  });

  it('soldSince adds up the sales delivered after day `since`, up to today', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    s.stats.delivered = [{ day: 3, count: 4, sold: 3 }, { day: 7, count: 2, sold: 0 }, { day: 9, count: 5, sold: 2 }];
    expect(soldSince(s, 2)).toBe(5);
    expect(soldSince(s, 3)).toBe(2);
    expect(soldSince(s, 8)).toBe(2);
    expect(soldSince(s, 9)).toBe(0);
    expect(deliveredSince(s, 2)).toBe(11);
  });
});
