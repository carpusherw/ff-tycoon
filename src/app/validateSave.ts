import type {
  Agent,
  Customer,
  DayDeliveries,
  DayRevenue,
  Employee,
  EndRef,
  GameState,
  Guidance,
  HiredSlot,
  HiringSession,
  Hold,
  LogEntry,
  Mode,
  Msg,
  NewsCard,
  Office,
  OwnedUpgrade,
  PauseReason,
  Shipment,
  ShipmentStatus,
  Subscription,
  Task,
  TaskKind,
  Voyage,
  YearReport,
  YearStart,
  YearTotals,
} from '../rules/types';
import { B } from '../rules/balance';
import { CATEGORY_OF, PRODUCT_IDS, UPGRADE_IDS, type GoFreightId, type ProductId } from '../rules/catalog';
import { GUIDE_PARTS, TIP_PARTS } from '../rules/guidance';
import {
  EVENT_IDS,
  SHIP_EVENTS,
  type EventCardWords,
  type GateId,
  type MarketEvent,
  type MarketEvents,
  type NewsLine,
  type ScheduledEvent,
  type WatersId,
} from '../rules/marketEvents';
import { upgradesFit } from '../rules/upgrades';
import { CURRENT_SAVE_VERSION } from './migrations';
import {
  arrayOf, bool, candidate, count, dept, isRecord, nullOr, num, oneOf, potential, shape, str, type Guard,
} from './saveGuards';

export { isRecord } from './saveGuards';

/**
 * Hand-written check for a stored save. It rejects anything the rules or UI could trip over (wrong
 * primitive types, unknown enum values, non-finite numbers, a hiring session whose slots don't add up,
 * a record pointing at one that isn't there, two records sharing an id).
 */

const mode = oneOf<Mode>({ easy: true, normal: true, hardcore: true });
const taskKind = oneOf<TaskKind>({
  quote: true, booking: true, arrival: true, invoice: true, charges: true, incident: true,
});
const shipmentStatus = oneOf<ShipmentStatus>({
  quoting: true, lost: true, origin: true, atSea: true, destination: true, done: true,
});
const pauseReason = oneOf<PauseReason>({ yearEnd: true, bankrupt: true, runEnded: true, news: true });

/** One of `ids`. */
const idIn = <T extends string>(ids: readonly T[]) =>
  oneOf<T>(Object.fromEntries(ids.map((id) => [id, true])) as Record<T, true>);
const productId = idIn(PRODUCT_IDS);
const upgradeId = idIn(UPGRADE_IDS);
const goFreightId = oneOf<GoFreightId>({ gofreightFms: true, gofreightRms: true, gofreightAi: true });
const guidePart = idIn(GUIDE_PARTS);
/** A note card's part, or a part in `revealed`: a part of the screen or a tip. */
const notePart = idIn([...GUIDE_PARTS, ...TIP_PARTS]);
const eventId = idIn(EVENT_IDS);
const gateId = oneOf<GateId>({ suez: true, panama: true, redSea: true, malacca: true });
const watersId = oneOf<WatersId>({ aden: true, malacca: true, guinea: true, caribbean: true });

const dayRevenue = shape<DayRevenue>({ day: num, invoices: num, charges: num });
const dayDeliveryFields = shape<DayDeliveries>({ day: num, count: num, sold: num });
/**
 * The day's deliveries are a count, and of them a count from none to all were sold by the company itself. Software is
 * billed on them, so a count no game could reach would make the bill, and the cash, infinite.
 */
const dayDeliveries: Guard = (v) => {
  if (!dayDeliveryFields(v)) return false;
  const d = v as DayDeliveries;
  return count(d.count) && count(d.sold) && d.sold <= d.count;
};

const office = shape<Office>({ id: str, portId: str, regionId: str, rent: num });
const agent = shape<Agent>({ id: str, portId: str, regionId: str, name: str, signedDay: num });
const employee = shape<Employee>({
  id: str, name: str, officeId: str, dept, isOwner: bool, salary: num, hiredDay: num,
  speed: num, capacity: num, winRate: num,
  potential, stars: count, workedDays: count, starDay: nullOr(num), hiredSalary: num, raiseStars: count,
});
const hiredSlot = shape<HiredSlot>({ slot: num, name: str, employeeId: str });
// Required: a session from before hired slots existed is cancelled by `migrateSave` before this check.
const hiringSession = shape<HiringSession>({
  officeId: str, dept, candidates: arrayOf(candidate), hired: arrayOf(hiredSlot), rollSize: num,
});
const customer = shape<Customer>({
  id: str, name: str, officeId: str, status: oneOf({ prospect: true, active: true }),
});

const endRef: Guard = (v) =>
  isRecord(v) &&
  ((v.kind === 'office' && str(v.officeId)) || (v.kind === 'agent' && str(v.agentId)));

const msgParams: Guard = (v) =>
  v === undefined || (isRecord(v) && Object.values(v).every((p) => str(p) || num(p)));
const msg = shape<Msg>({ key: str, params: msgParams });

/** A point on a course: a port or waypoint id, or a pair of map coordinates. */
const coursePoint: Guard = (v) => str(v) || (Array.isArray(v) && v.length === 2 && v.every(num));
const hold = shape<Hold>({
  since: num, fromKm: num, atKm: num, until: num, place: nullOr(str), eventId: nullOr(str),
});
const voyage = shape<Voyage>({
  path: nullOr(arrayOf(coursePoint)), speed: num, dueDay: num, hold: nullOr(hold), waited: arrayOf(str),
  causes: arrayOf(eventId),
});

const shipment = shape<Shipment>({
  id: str, kind: oneOf({ sale: true, handling: true }), customerId: nullOr(str), sellingOfficeId: nullOr(str),
  direction: oneOf({ export: true, import: true }),
  fromPortId: str, toPortId: str, origin: endRef, destination: endRef, status: shipmentStatus,
  margin: num, agentShare: num, localCharges: num, chargesPaid: bool,
  departDay: nullOr(num), arriveDay: nullOr(num), agentReadyDay: nullOr(num),
  arrived: bool, paid: bool, arrivalDone: bool, voyage: nullOr(voyage), readyDay: nullOr(num),
});

const task = shape<Task>({
  id: str, kind: taskKind, officeId: str, dept, shipmentId: str, workload: num, progress: num,
  minDuration: num, createdDay: num, deadline: num, assigneeId: nullOr(str), late: bool, what: nullOr(msg),
});
const logEntry = shape<LogEntry>({ day: num, tone: oneOf({ good: true, bad: true, info: true }), msg });

const ended = nullOr(
  shape<NonNullable<GameState['ended']>>({ reason: oneOf({ completed: true, bankrupt: true }), day: num }),
);
const stats = shape<GameState['stats']>({
  quotesWon: num, quotesLost: num, delivered: arrayOf(dayDeliveries), revenue: arrayOf(dayRevenue),
});

const yearReport = shape<YearReport>({
  year: num, revenue: num, salaries: num, rent: num, software: num, fees: num, hiring: num, expansion: num,
  upgrades: num, profit: num, cashStart: num, cashEnd: num,
  quotesWon: num, quotesLost: num, shipmentsDelivered: num, staffEnd: num,
  raises: nullOr(
    shape<NonNullable<YearReport['raises']>>({ total: num, topName: str, topOfficeId: str, topAmount: num }),
  ),
});
const yearStart = shape<YearStart>({ cash: num, quotesWon: num, quotesLost: num });
const yearTotals = shape<YearTotals>({
  salaries: num, rent: num, software: num, fees: num, hiring: num, expansion: num, upgrades: num,
});

const subscription = shape<Subscription>({
  productId, startDay: num, endDay: nullOr(num), replaces: nullOr(productId),
});
const ownedUpgrade = shape<OwnedUpgrade>({
  upgradeId, officeId: nullOr(str), level: num, startDay: num, endDay: nullOr(num),
});
const cardParams: Guard = (v) => isRecord(v) && Object.values(v).every(str);
const launchCard = shape<Extract<NewsCard, { kind: 'launch' }>>({
  kind: (v) => v === 'launch', productId: goFreightId,
  form: oneOf({ news: true, agent: true, customer: true, tradeShow: true }), params: cardParams,
});
const awayCard = shape<Extract<NewsCard, { kind: 'away' }>>({
  kind: (v) => v === 'away', productIds: arrayOf(goFreightId),
});
const noteCard = shape<Extract<NewsCard, { kind: 'note' }>>({ kind: (v) => v === 'note', part: notePart });
const eventCard = shape<Extract<NewsCard, { kind: 'event' }>>({
  kind: (v) => v === 'event', event: eventId, head: msg, body: msg, you: msg, tip: bool,
});
const newsCard: Guard = (v) => launchCard(v) || awayCard(v) || noteCard(v) || eventCard(v);
const guidance = shape<Guidance>({ tourPending: bool, revealed: arrayOf(notePart), fresh: arrayOf(guidePart) });

const scheduledEvent = shape<ScheduledEvent>({ event: eventId, day: num });
const marketEventFields = shape<MarketEvent>({
  id: str, event: eventId, announcedDay: num, startDay: num, endDay: num, turnDay: nullOr(num),
  twist: nullOr(shape<NonNullable<MarketEvent['twist']>>({ kind: oneOf({ paused: true, extended: true }), day: num })),
  gate: nullOr(gateId), waters: nullOr(watersId), portIds: arrayOf(str), shipmentIds: arrayOf(str),
  ship: nullOr(str), carrier: nullOr(str), form: (v) => v === 1 || v === 2, late: nullOr(num),
  card: shape<EventCardWords>({ head: msg, body: msg, you: msg }),
});
/** A ship event has its delay; every other event has none. */
const marketEvent: Guard = (v) =>
  marketEventFields(v) && SHIP_EVENTS.includes((v as MarketEvent).event) === ((v as MarketEvent).late !== null);
/** `eventId` may name an event that has left `live`: its last line outlasts it. */
const newsLine = shape<NewsLine>({ day: num, untilDay: num, msg, eventId: nullOr(str) });
const marketEvents = shape<MarketEvents>({
  rngState: num, schedule: arrayOf(scheduledEvent), live: arrayOf(marketEvent), news: arrayOf(newsLine),
  tipShown: bool,
});

const gameState = shape<GameState>({
  version: (v) => v === CURRENT_SAVE_VERSION,
  seed: num, rngState: num, mode, day: num, cash: num, nextId: num,
  offices: arrayOf(office), agents: arrayOf(agent), employees: arrayOf(employee), customers: arrayOf(customer),
  shipments: arrayOf(shipment), tasks: arrayOf(task), hiring: nullOr(hiringSession), log: arrayOf(logEntry),
  pauseReasons: arrayOf(pauseReason), ended, stats,
  // Required: a version-1 save from before year reports existed is rejected, and the player starts fresh.
  yearReports: arrayOf(yearReport), yearStart, yearTotals,
  subscriptions: arrayOf(subscription), upgrades: arrayOf(ownedUpgrade), cards: arrayOf(newsCard),
  overheadNoticed: bool, overheadRampFrom: nullOr(num), guidance: nullOr(guidance), events: nullOr(marketEvents),
});

/**
 * The roll's places add up: exactly one roll's worth of places, each hire in its own whole-numbered place
 * inside the roll (so the candidates still on offer fill the rest), and each hire is a real employee.
 */
function hiringFits(s: GameState): boolean {
  const h = s.hiring;
  if (!h) return true;
  const n = h.rollSize;
  if (h.candidates.length + h.hired.length !== n) return false;
  const places = new Set(h.hired.map((x) => x.slot));
  if (places.size !== h.hired.length) return false;
  if (!h.hired.every((x) => Number.isInteger(x.slot) && x.slot >= 0 && x.slot < n)) return false;
  const employeeIds = new Set(s.employees.map((e) => e.id));
  return h.hired.every((x) => employeeIds.has(x.employeeId));
}

/**
 * The subscriptions fit together: at most one open in each category, and an open GoFreight AI has an open GoFreight
 * FMS or RMS to work through. A subscription is open until its `endDay` is on screen.
 */
function subscriptionsFit(s: GameState): boolean {
  const open = s.subscriptions.filter((sub) => sub.endDay === null || sub.endDay > s.day).map((sub) => sub.productId);
  if (new Set(open.map((id) => CATEGORY_OF[id])).size !== open.length) return false;
  const isOpen = (id: ProductId) => open.includes(id);
  return !isOpen('gofreightAi') || isOpen('gofreightFms') || isOpen('gofreightRms');
}

/**
 * The guidance fits the run: each part listed at most once, a "new" dot only on a part that has appeared, the tour
 * pending only on day 0 before anything appeared, and a note card only for a part that has appeared in a run with
 * guidance on.
 */
function guidanceFits(s: GameState): boolean {
  const g = s.guidance;
  const notes = s.cards.flatMap((c) => (c.kind === 'note' ? [c.part] : []));
  if (!g) return notes.length === 0;
  const revealed = new Set(g.revealed);
  return (
    revealed.size === g.revealed.length &&
    new Set(g.fresh).size === g.fresh.length &&
    g.fresh.every((p) => revealed.has(p)) &&
    (!g.tourPending || (s.day === 0 && g.revealed.length === 0)) &&
    notes.every((p) => revealed.has(p))
  );
}

/**
 * The schedule's days rise and are still to come. Pirates may wait up to `waitDays` for one of the player's ships in
 * their waters, so a pirates entry stays while it waits; its day is when the wait began.
 */
function scheduleFits(s: GameState): boolean {
  const schedule = s.events?.schedule ?? [];
  const waitFrom = s.day - B.events.pirates.waitDays;
  return schedule.every(
    (e, i) => (i === 0 || e.day > schedule[i - 1].day) && e.day > (e.event === 'pirates' ? waitFrom : s.day),
  );
}

/**
 * Each shipment's event fields fit its status: a ship is held only at sea and waits in a closed port only at its
 * origin. A task has a headline exactly when it's an incident.
 */
function voyagesFit(s: GameState): boolean {
  return (
    s.shipments.every(
      (sh) => (!sh.voyage?.hold || sh.status === 'atSea') && (sh.readyDay === null || sh.status === 'origin'),
    ) && s.tasks.every((t) => (t.what !== null) === (t.kind === 'incident'))
  );
}

/**
 * No one has earned more stars than they can, and the stars counted at the last year end are no more than they hold
 * (the year-end raise pays for the difference).
 */
function starsFit(s: GameState): boolean {
  return s.employees.every((e) => e.stars <= e.potential && e.raiseStars <= e.stars);
}

/** The ids of `records`, or null when two of them share one. */
function idsOf(records: readonly { id: string }[]): Set<string> | null {
  const ids = new Set(records.map((r) => r.id));
  return ids.size === records.length ? ids : null;
}

/**
 * Every link between records points at one that's there: the rules look records up by these ids and would
 * otherwise act on nothing (a task whose shipment is gone can never finish). Pruning only drops records
 * nothing under way points at, so a real save always passes.
 */
function linksHold(s: GameState): boolean {
  const offices = idsOf(s.offices);
  const agents = idsOf(s.agents);
  const employees = idsOf(s.employees);
  const customers = idsOf(s.customers);
  const shipments = idsOf(s.shipments);
  if (!offices || !agents || !employees || !customers || !shipments || !idsOf(s.tasks)) return false;
  const live = s.events?.live ?? [];
  if (!idsOf(live) || !live.every((e) => e.shipmentIds.every((id) => shipments.has(id)))) return false;
  // A lost quote drops its prospect at once and the shipment at the next month end, so a finished shipment's
  // customer can be gone; nothing reads it any more.
  const finished = (sh: Shipment) => sh.status === 'done' || sh.status === 'lost';
  const endHolds = (end: EndRef) => (end.kind === 'office' ? offices.has(end.officeId) : agents.has(end.agentId));
  // An agent's handling shipment has no customer and no selling office; a sale has both.
  const soldHolds = (sh: Shipment) =>
    sh.kind === 'handling'
      ? sh.customerId === null && sh.sellingOfficeId === null
      : sh.customerId !== null &&
        sh.sellingOfficeId !== null &&
        (finished(sh) || customers.has(sh.customerId)) &&
        offices.has(sh.sellingOfficeId);
  return (
    s.employees.every((e) => offices.has(e.officeId)) &&
    s.customers.every((c) => offices.has(c.officeId)) &&
    s.shipments.every((sh) => soldHolds(sh) && endHolds(sh.origin) && endHolds(sh.destination)) &&
    s.tasks.every(
      (t) =>
        shipments.has(t.shipmentId) && offices.has(t.officeId) && (t.assigneeId === null || employees.has(t.assigneeId)),
    ) &&
    (s.hiring === null || offices.has(s.hiring.officeId)) &&
    s.upgrades.every((u) => u.officeId === null || offices.has(u.officeId)) &&
    upgradesFit(s) &&
    subscriptionsFit(s) &&
    guidanceFits(s) &&
    scheduleFits(s) &&
    voyagesFit(s) &&
    // The news pause waits for the player to look at a card.
    (!s.pauseReasons.includes('news') || s.cards.length > 0)
  );
}

/** Whether `v` is a save in the current format; `migrateSave` brings older ones up to it first. */
export function isValidSave(v: unknown): v is GameState {
  return gameState(v) && hiringFits(v as GameState) && starsFit(v as GameState) && linksHold(v as GameState);
}
