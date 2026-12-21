import type { MsgKey } from '../i18n/en';
import type { GoFreightId, ProductId, UpgradeId } from './catalog';
import type { GuidePart, NotePart } from './guidance';
import type { EventId, MarketEvents } from './marketEvents';
export type Mode = 'easy' | 'normal' | 'hardcore';
export type DeptKey = 'sales' | 'ops' | 'accounting';
export const DEPTS: readonly DeptKey[] = ['sales', 'ops', 'accounting'];
/** An `'incident'` is the extra Operations work a market event brings to a ship's selling office (§12). */
export type TaskKind = 'quote' | 'booking' | 'arrival' | 'invoice' | 'charges' | 'incident';
/** The department that works each kind of task. */
export const DEPT_OF: Record<TaskKind, DeptKey> = {
  quote: 'sales',
  booking: 'ops',
  arrival: 'ops',
  invoice: 'accounting',
  charges: 'accounting',
  incident: 'ops',
};
export type ShipmentStatus = 'quoting' | 'lost' | 'origin' | 'atSea' | 'destination' | 'done';
export type EndRef = { kind: 'office'; officeId: string } | { kind: 'agent'; agentId: string };
export type Msg = { key: MsgKey; params?: Record<string, string | number> };
export type Result = { ok: true } | { ok: false; reason: MsgKey };
export interface Stats3 { speed: number; capacity: number; winRate: number }
/**
 * A person on the staff. `potential` is how many stars they can earn (0 for the owner, who never grows, else 1–5) and
 * `stars` how many they have; `workedDays` counts the days they had a task on their desk, `starDay` is the day they
 * last earned a star (null before the first), `hiredSalary` what they were hired at, and `raiseStars` the stars they
 * held at the last year end.
 */
export interface Employee extends Stats3 { id: string; name: string; officeId: string; dept: DeptKey;
  isOwner: boolean; salary: number; hiredDay: number; potential: number; stars: number; workedDays: number;
  starDay: number | null; hiredSalary: number; raiseStars: number }
/** A candidate of a roll: `potential` is how many stars they could earn, 1–5. */
export interface Candidate extends Stats3 { candidateId: string; name: string; salary: number; potential: number }
/** A candidate of the roll already hired: `slot` is their place in the roll as it was rolled. */
export interface HiredSlot { slot: number; name: string; employeeId: string }
/**
 * `candidates` are the ones still on offer, in roll order; `hired` remembers where the others stood. `rollSize` is
 * how many candidates a roll had when this one was rolled (the recruiter changes it).
 */
export interface HiringSession { officeId: string; dept: DeptKey; candidates: Candidate[]; hired: HiredSlot[];
  rollSize: number }
export interface Office { id: string; portId: string; regionId: string; rent: number }
export interface Agent { id: string; portId: string; regionId: string; name: string; signedDay: number }
export interface Customer { id: string; name: string; officeId: string; status: 'prospect' | 'active' }
/** Where and why a ship at sea stops: for a closure, a queue or an event that holds the ship itself. */
export interface Hold {
  /** Set at the end of this day. */
  since: number;
  fromKm: number;
  atKm: number;
  /** The last day held. */
  until: number;
  place: string | null;
  eventId: string | null;
}
/** A ship's voyage as sailed. */
export interface Voyage {
  /** The whole course as sailed; null is the usual lane. A ship that turned has the point it turned at. */
  path: (string | [number, number])[] | null;
  speed: number;
  /** The day it would have arrived. */
  dueDay: number;
  hold: Hold | null;
  /** Queues already waited in. */
  waited: string[];
  /** What made it late. */
  causes: EventId[];
}
/**
 * A `'sale'` is sold by one of the player's offices to its customer; a `'handling'` shipment is an agent's, worked by
 * a player office for its local charges. `customerId` and `sellingOfficeId` are null exactly for a handling shipment.
 * `localCharges` is what the charges task bills (0 when there is none). `margin` and `agentShare` are the request's base
 * until its quote is won, then what the invoice bills: the margin effects apply when the quote is decided.
 */
export interface Shipment { id: string; kind: 'sale' | 'handling'; customerId: string | null;
  sellingOfficeId: string | null; direction: 'export' | 'import';
  fromPortId: string; toPortId: string; origin: EndRef; destination: EndRef; status: ShipmentStatus;
  margin: number; agentShare: number; localCharges: number; chargesPaid: boolean;
  departDay: number | null; arriveDay: number | null;
  agentReadyDay: number | null; arrived: boolean; paid: boolean; arrivalDone: boolean;
  /** Null before it sails, and for a ship at sea in a save from before market events. */ voyage: Voyage | null;
  /** Ready to sail, but its port is closed: the first day it was ready. Only at `'origin'`. */ readyDay: number | null }
export interface Task { id: string; kind: TaskKind; officeId: string; dept: DeptKey; shipmentId: string;
  workload: number; progress: number; minDuration: number; createdDay: number; deadline: number;
  assigneeId: string | null; late: boolean;
  /** An incident's headline; null for every other kind. */ what: Msg | null }
/**
 * Money received on one day: what customers paid on their invoices, and the local charges billed by the player's
 * far-end offices. One entry per day with any, in day order.
 */
export interface DayRevenue { day: number; invoices: number; charges: number }
/** Shipments delivered on one day. One entry per day with any, in day order. */
/** The shipments delivered on `day`; `sold` of them are the company's own sales, the rest agents' shipments. */
export interface DayDeliveries { day: number; count: number; sold: number }
/** `'news'` is held while `cards` isn't empty. */
export type PauseReason = 'yearEnd' | 'bankrupt' | 'runEnded' | 'news';
export interface LogEntry { day: number; tone: 'good' | 'bad' | 'info'; msg: Msg }
/** One finished year's figures, covering days `(year - 1) * 360 + 1` to `year * 360`. */
export interface YearReport { year: number; revenue: number; salaries: number; rent: number;
  /** Subscriptions. */ software: number; fees: number;
  /** Job ads and re-rolls. */ hiring: number; /** Agent signings and office openings. */ expansion: number;
  /** Upgrade prices and monthly costs, migration and early-exit fees. */ upgrades: number;
  profit: number; cashStart: number; cashEnd: number; quotesWon: number; quotesLost: number;
  shipmentsDelivered: number; staffEnd: number;
  /**
   * The raises that start with the new year: their monthly total and the biggest one, by whom and at which office.
   * Null when no raise was given.
   */
  raises: { total: number; topName: string; topOfficeId: string; topAmount: number } | null }
/** Figures at the start of the current year, so its report can count only that year. */
export interface YearStart { cash: number; quotesWon: number; quotesLost: number }
/** Costs paid so far in the current year. */
export interface YearTotals { salaries: number; rent: number; software: number; fees: number; hiring: number;
  expansion: number; upgrades: number }
/**
 * A software subscription. Bought or ended while day N is on screen, `startDay` / `endDay` is N; it acts on played
 * day `x` when `startDay < x && (endDay === null || x <= endDay)`. Renewal off sets `endDay` to the next anniversary
 * (`startDay + 360k`) and renewal on clears it again. `replaces` is the product it replaced, else null.
 */
export interface Subscription { productId: ProductId; startDay: number; endDay: number | null;
  replaces: ProductId | null }
/**
 * One purchase of an upgrade: a track's next level is a new record. `officeId` is null for company-wide and
 * hiring-dialog items. A policy's `endDay` is set when it's switched off; a timed item's end comes from the catalog,
 * so its `endDay` stays null.
 */
export interface OwnedUpgrade { upgradeId: UpgradeId; officeId: string | null; level: number; startDay: number;
  endDay: number | null }
/**
 * A card waiting for the player: a GoFreight launch, what launched while an older save was away, the note for a
 * part of the screen that has just appeared, or a market event, with the words it was made with.
 */
export type NewsCard =
  | { kind: 'launch'; productId: GoFreightId; form: 'news' | 'agent' | 'customer' | 'tradeShow';
      params: Record<string, string> }
  | { kind: 'away'; productIds: GoFreightId[] }
  | { kind: 'note'; part: NotePart }
  | { kind: 'event'; event: EventId; head: Msg; body: Msg; you: Msg;
      /** It adds the line saying where to let staff go. */ tip: boolean };
/**
 * First-time guidance for a run with the tutorial on. `revealed` lists the parts that have appeared, and the tips
 * shown, in the order they came; `fresh` the parts still carrying the "new" dot (a tip never has one).
 */
export interface Guidance { tourPending: boolean; revealed: NotePart[]; fresh: GuidePart[] }
export interface GameState { version: 7; seed: number; rngState: number; mode: Mode; day: number; cash: number;
  nextId: number; offices: Office[]; agents: Agent[]; employees: Employee[]; customers: Customer[];
  shipments: Shipment[]; tasks: Task[]; hiring: HiringSession | null; log: LogEntry[];
  pauseReasons: PauseReason[]; ended: null | { reason: 'completed' | 'bankrupt'; day: number };
  stats: { quotesWon: number; quotesLost: number; delivered: DayDeliveries[]; revenue: DayRevenue[] };
  yearReports: YearReport[]; yearStart: YearStart; yearTotals: YearTotals;
  subscriptions: Subscription[]; upgrades: OwnedUpgrade[]; cards: NewsCard[];
  /** Whether the first-time spreadsheet overhead log line has fired. */ overheadNoticed: boolean;
  /** The day spreadsheet overhead starts ramping in for a save carried over from M2; null for a new game. */
  overheadRampFrom: number | null;
  /** Null with the tutorial off or for a save from before guidance: every part shows, with no notes. */
  guidance: Guidance | null;
  /** Null for a run without market events (every test run unless asked). */
  events: MarketEvents | null }
