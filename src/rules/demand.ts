import { B } from './balance';
import { createTask } from './chain';
import { requestRate, type EffectTable } from './effects';
import { newId } from './ids';
import { COMPANY_NAMES } from './names';
import { farEndFor, lanesFor } from './network';
import { chance, pick, randInt, randRange } from './rng';
import type { Customer, EndRef, GameState, Office, Shipment } from './types';
import { quotedTransitDays, type Closure } from './voyage';
import type { PortId } from './world';

/** A quote request from one of an office's customers, to or from one of its lanes picked at random. */
function createRequest(
  s: GameState,
  fx: EffectTable,
  customer: Customer,
  office: Office,
  lanes: string[],
  closures: readonly Closure[],
): void {
  const direction: Shipment['direction'] = chance(s, B.demand.exportShare) ? 'export' : 'import';
  const far = farEndFor(s, pick(s, lanes));
  const officeEnd: EndRef = { kind: 'office', officeId: office.id };
  const isExport = direction === 'export';
  const fromPortId = isExport ? office.portId : far.portId;
  const toPortId = isExport ? far.portId : office.portId;
  // Priced on the voyage a ship leaving today would sail: longer while a closure makes the lane wait or detour.
  const days = quotedTransitDays(s, fromPortId as PortId, toPortId as PortId, closures);
  const jitter = randRange(s, B.margin.jitter[0], B.margin.jitter[1]);
  // The base margin: its effects (discount pricing, the GoFreight combo) apply when the quote is decided.
  const margin = Math.round((B.margin.base + B.margin.perTransitDay * days) * jitter);
  // An own office at the far end takes no profit share; it bills local charges instead.
  const farIsOffice = far.end.kind === 'office';
  const shipment: Shipment = {
    id: newId(s, 'sh'),
    kind: 'sale',
    customerId: customer.id,
    sellingOfficeId: office.id,
    direction,
    fromPortId,
    toPortId,
    origin: isExport ? officeEnd : far.end,
    destination: isExport ? far.end : officeEnd,
    status: 'quoting',
    margin,
    agentShare: farIsOffice ? 0 : Math.round(margin * B.agents.profitShare),
    localCharges: farIsOffice ? randInt(s, B.localCharges[0], B.localCharges[1]) : 0,
    chargesPaid: false,
    departDay: null,
    arriveDay: null,
    agentReadyDay: null,
    arrived: false,
    paid: false,
    arrivalDone: false,
    voyage: null,
    readyDay: null,
  };
  s.shipments.push(shipment);
  createTask(s, fx, 'quote', shipment, office.id);
}

/** An office's new prospects a day on average: M1's rate × √(lanes ÷ referenceLanes). */
export function prospectRate(lanes: number): number {
  return B.demand.newProspectPerDay * Math.sqrt(lanes / B.demand.referenceLanes);
}

/** A whole number of new prospects that averages `rate` a day: the whole part for sure, the rest by chance. */
export function prospectsToday(rng: { rngState: number }, rate: number): number {
  return Math.floor(rate) + (chance(rng, rate % 1) ? 1 : 0);
}

/**
 * Rolls today's quote requests. Each office with lanes may get new prospects, more the more lanes it has, plus
 * repeat business from its active customers, both scaled by the day's effects. An office with no lanes gets nothing.
 * Each is priced against `closures`, today's.
 */
export function generateRequests(s: GameState, fx: EffectTable, closures: readonly Closure[]): void {
  const regulars = s.customers.filter((c) => c.status === 'active');
  const tradingOffices = new Map<string, { office: Office; lanes: string[]; repeat: number }>();
  for (const office of s.offices) {
    const lanes = lanesFor(s, office.id);
    if (lanes.length === 0) continue;
    // A regular's repeat chance depends only on its office: read once, not once per regular.
    const repeat = requestRate(fx, office.id, 'repeatRequests', B.demand.repeatPerCustomerPerDay);
    tradingOffices.set(office.id, { office, lanes, repeat });
    const rate = requestRate(fx, office.id, 'newRequests', prospectRate(lanes.length));
    for (let n = prospectsToday(s, rate); n > 0; n--) {
      const prospect: Customer = {
        id: newId(s, 'c'),
        name: pick(s, COMPANY_NAMES),
        officeId: office.id,
        status: 'prospect',
      };
      s.customers.push(prospect);
      createRequest(s, fx, prospect, office, lanes, closures);
    }
  }
  for (const customer of regulars) {
    const trading = tradingOffices.get(customer.officeId);
    if (!trading) continue;
    if (chance(s, trading.repeat)) createRequest(s, fx, customer, trading.office, trading.lanes, closures);
  }
}
