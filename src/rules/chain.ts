import { B } from './balance';
import { deadlineDaysOf, marginOf, type EffectTable } from './effects';
import { newId } from './ids';
import { addLog } from './log';
import { addRevenue } from './money';
import { chance, randRange } from './rng';
import { winChance } from './sales';
import { DEPT_OF, type Customer, type GameState, type Shipment, type Task, type TaskKind } from './types';
import { departNow, portClosed, type Closure } from './voyage';

/** A new task with its base workload and minimum duration; its deadline window is read through the effects. */
export function createTask(s: GameState, fx: EffectTable, kind: TaskKind, shipment: Shipment, officeId: string): Task {
  const spec = B.tasks[kind];
  const task: Task = {
    id: newId(s, 't'),
    kind,
    officeId,
    dept: DEPT_OF[kind],
    shipmentId: shipment.id,
    workload: randRange(s, spec.workload[0], spec.workload[1]),
    progress: 0,
    minDuration: spec.minDuration,
    createdDay: s.day,
    deadline: s.day + deadlineDaysOf(fx, officeId, kind),
    assigneeId: null,
    late: false,
    what: null,
  };
  s.tasks.push(task);
  return task;
}

/**
 * Who a shipment is for: its customer, or for a handling shipment the agent that sent it. `customers`, when given,
 * is `customersById(s)`.
 */
export function customerName(s: GameState, shipment: Shipment, customers?: ReadonlyMap<string, Customer>): string {
  if (shipment.kind === 'handling') {
    const end = shipment.origin.kind === 'agent' ? shipment.origin : shipment.destination;
    return (end.kind === 'agent' && s.agents.find((a) => a.id === end.agentId)?.name) || '';
  }
  const customer = customers
    ? customers.get(shipment.customerId ?? '')
    : s.customers.find((c) => c.id === shipment.customerId);
  return customer?.name ?? '';
}

/** Bills the customer. Only a sale has one, and its selling office sends the invoice. */
function createInvoice(s: GameState, fx: EffectTable, shipment: Shipment): void {
  const officeId = shipment.kind === 'sale' ? shipment.sellingOfficeId : null;
  if (officeId) createTask(s, fx, 'invoice', shipment, officeId);
}

/** A booking or arrival worked by an office that didn't sell the shipment: that office bills its local charges. */
function billFarOffice(s: GameState, fx: EffectTable, task: Task, shipment: Shipment): void {
  if (task.officeId !== shipment.sellingOfficeId) createTask(s, fx, 'charges', shipment, task.officeId);
}

/** Starts a shipment's origin leg: a booking at an own office, or the agent's handling days. */
export function startOrigin(s: GameState, fx: EffectTable, shipment: Shipment): void {
  shipment.status = 'origin';
  if (shipment.origin.kind === 'office') {
    createTask(s, fx, 'booking', shipment, shipment.origin.officeId);
  } else {
    shipment.agentReadyDay = s.day + B.agents.handlingDays;
  }
}

/**
 * Sails a shipment ready to leave. In a port closed today it waits there instead: still at `'origin'`, with
 * `readyDay` the first day it was ready, and no invoice until it sails.
 */
function depart(s: GameState, fx: EffectTable, shipment: Shipment, closures: readonly Closure[]): void {
  if (portClosed(closures, shipment.fromPortId, s.day)) {
    shipment.readyDay ??= s.day;
    return;
  }
  departNow(s, shipment, closures);
  if (shipment.direction === 'export') createInvoice(s, fx, shipment);
}

function arrive(s: GameState, fx: EffectTable, shipment: Shipment): void {
  shipment.arrived = true;
  shipment.status = 'destination';
  if (shipment.destination.kind === 'office') {
    createTask(s, fx, 'arrival', shipment, shipment.destination.officeId);
  }
  if (shipment.direction === 'import') createInvoice(s, fx, shipment);
  maybeFinish(s, shipment);
}

/** Counts a shipment delivered today in today's entry, and as sold when it is a sale. */
export function recordDelivery(s: GameState, kind: Shipment['kind']): void {
  const sold = kind === 'sale' ? 1 : 0;
  const today = s.stats.delivered.at(-1);
  if (today?.day === s.day) {
    today.count += 1;
    today.sold += sold;
  } else s.stats.delivered.push({ day: s.day, count: 1, sold });
}

/** Shipments delivered after day `since`, up to today. */
export function deliveredSince(s: GameState, since: number): number {
  return s.stats.delivered.reduce((sum, d) => (d.day > since ? sum + d.count : sum), 0);
}

/** The company's own sales delivered after day `since`, up to today: agents' shipments don't count. */
export function soldSince(s: GameState, since: number): number {
  return s.stats.delivered.reduce((sum, d) => (d.day > since ? sum + d.sold : sum), 0);
}

function maybeFinish(s: GameState, shipment: Shipment): void {
  if (shipment.status === 'done') return;
  const paid = shipment.kind === 'handling' || shipment.paid;
  const destinationDone = shipment.destination.kind === 'agent' || shipment.arrivalDone;
  const chargesDone = shipment.localCharges === 0 || shipment.chargesPaid;
  if (shipment.arrived && paid && destinationDone && chargesDone) {
    shipment.status = 'done';
    recordDelivery(s, shipment.kind);
  }
}

/**
 * A won quote's margin: the request's base margin through the margin effects acting the day it's decided, read
 * together with its win chance. A far end at an agent takes its profit share of that; an own office takes none.
 */
function priceWonQuote(fx: EffectTable, officeId: string, shipment: Shipment): void {
  const far = shipment.direction === 'export' ? shipment.destination : shipment.origin;
  shipment.margin = Math.round(marginOf(fx, officeId, shipment.margin));
  shipment.agentShare = far.kind === 'office' ? 0 : Math.round(shipment.margin * B.agents.profitShare);
}

function completeQuote(s: GameState, fx: EffectTable, task: Task, shipment: Shipment,
  customers: Map<string, Customer>): void {
  const customer = customers.get(shipment.customerId ?? '');
  const assignee = s.employees.find((e) => e.id === task.assigneeId);
  const won = assignee !== undefined && chance(s, winChance(assignee, fx, task.officeId));
  const params = { customer: customer?.name ?? '' };
  if (won) {
    priceWonQuote(fx, task.officeId, shipment);
    if (customer) customer.status = 'active';
    s.stats.quotesWon += 1;
    addLog(s, 'good', { key: 'log.quoteWon', params });
    startOrigin(s, fx, shipment);
  } else {
    loseQuote(s, shipment, customers);
    addLog(s, 'bad', { key: 'log.quoteLost', params });
  }
}

/**
 * Marks a shipment's quote as lost and drops the customer if they were only a prospect. `customers`, when given, is
 * `customersById(s)` and drops them too.
 */
export function loseQuote(s: GameState, shipment: Shipment, customers?: Map<string, Customer>): void {
  shipment.status = 'lost';
  s.stats.quotesLost += 1;
  const id = shipment.customerId;
  if (customers && customers.get(id ?? '')?.status !== 'prospect') return;
  // Ids are unique, and a prospect joined the book when it asked for this quote: searched from the end, it is near.
  for (let i = s.customers.length - 1; i >= 0; i--) {
    if (s.customers[i].id !== id) continue;
    if (s.customers[i].status === 'prospect') {
      s.customers.splice(i, 1);
      customers?.delete(id!);
    }
    return;
  }
}

function completeInvoice(s: GameState, shipment: Shipment, customers: ReadonlyMap<string, Customer>): void {
  const amount = shipment.margin - shipment.agentShare;
  s.cash += amount;
  addRevenue(s, 'invoices', amount);
  shipment.paid = true;
  addLog(s, 'good', { key: 'log.paid', params: { customer: customerName(s, shipment, customers), amount } });
  maybeFinish(s, shipment);
}

function completeCharges(s: GameState, task: Task, shipment: Shipment): void {
  const amount = shipment.localCharges;
  s.cash += amount;
  addRevenue(s, 'charges', amount);
  shipment.chargesPaid = true;
  const city = s.offices.find((o) => o.id === task.officeId)?.portId ?? '';
  addLog(s, 'good', { key: 'log.chargesPaid', params: { city, amount } });
  maybeFinish(s, shipment);
}

/** Each shipment by its id. */
export function shipmentsById(s: GameState): Map<string, Shipment> {
  return new Map(s.shipments.map((sh) => [sh.id, sh]));
}

/** Each customer by its id. */
export function customersById(s: GameState): Map<string, Customer> {
  return new Map(s.customers.map((c) => [c.id, c]));
}

/**
 * Moves a shipment along its chain once one of its tasks is finished. `closures` are today's; `shipments` is
 * `shipmentsById(s)` and `customers` is `customersById(s)`, built once for the day's finished tasks (a lost quote
 * drops its prospect from both the book and `customers`).
 */
export function onTaskCompleted(
  s: GameState,
  fx: EffectTable,
  task: Task,
  closures: readonly Closure[],
  shipments: ReadonlyMap<string, Shipment>,
  customers: Map<string, Customer> = customersById(s),
): void {
  const shipment = shipments.get(task.shipmentId);
  if (!shipment) return;
  switch (task.kind) {
    case 'quote':
      completeQuote(s, fx, task, shipment, customers);
      break;
    case 'booking':
      billFarOffice(s, fx, task, shipment);
      depart(s, fx, shipment, closures);
      break;
    case 'arrival':
      shipment.arrivalDone = true;
      billFarOffice(s, fx, task, shipment);
      maybeFinish(s, shipment);
      break;
    case 'invoice':
      completeInvoice(s, shipment, customers);
      break;
    case 'charges':
      completeCharges(s, task, shipment);
      break;
  }
}

/**
 * Sails ships whose origin agent is ready today, and ships waiting in a port that is open again today; lands ships
 * due today that aren't held. `closures` are today's. The ships at sea are readied for tomorrow by `settleVoyages`,
 * at the end of the day, after the day's bookings have sailed too.
 */
export function advanceShipments(s: GameState, fx: EffectTable, closures: readonly Closure[]): void {
  for (const shipment of s.shipments) {
    if (shipment.agentReadyDay === s.day) depart(s, fx, shipment, closures);
    else if (shipment.status === 'origin' && shipment.readyDay !== null) depart(s, fx, shipment, closures);
    if (shipment.arriveDay === s.day && !shipment.voyage?.hold) arrive(s, fx, shipment);
  }
}
