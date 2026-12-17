import { B } from './balance';
import type { EventId, GateId, WatersId } from './marketEvents';
import { randInt } from './rng';
import type { GameState, Shipment, Voyage } from './types';
import { coords, GATES, haversineKm, route, seaDistances, transitDays, type PortId } from './world';

/**
 * Voyages (§12): where a ship at sea is, and what closed canals, straits and ports do to it. This module knows
 * closures and queues, not events: the caller says what is shut on the day it asks about.
 *
 * Position is counted back from the destination, in km along the ship's course. An undisturbed ship keeps no record
 * (`voyage` stays null): it sails its usual lane at an even speed from `departDay` to `arriveDay`. A ship that waits
 * or turns gets a `Voyage`, and `arriveDay` stays the truth (while held, the estimate).
 */

export { GATES };

/** The lanes pirates board on, as sea edges (either direction). */
export const WATERS: Record<WatersId, readonly [string, string][]> = {
  aden: [
    ['babElMandeb', 'adenWest'],
    ['adenWest', 'adenEast'],
  ],
  malacca: [
    ['acehNorth', 'malacca'],
    ['malacca', 'malaccaSouth'],
    ['malaccaSouth', 'singaporeStrait'],
  ],
  guinea: [
    ['liberiaOff', 'gulfGuinea'],
    ['gulfGuinea', 'angolaOff'],
  ],
  caribbean: [
    ['panamaE', 'caribbeanSW'],
    ['yucatanChannel', 'caribbeanSW'],
    ['lesserAntilles', 'caribbeanSW'],
    ['caribbeanSW', 'windwardPassage'],
    ['windwardPassage', 'inaguaEast'],
  ],
};

/** Something shut or queuing on the day asked about. `from` and `until` are its first and last day. */
export interface Closure {
  eventId: string;
  event: EventId;
  from: number;
  until: number;
  at: { gate: GateId } | { port: string };
  /** Days each ship queues instead of a full stop, drawn per ship. */
  queue: [number, number] | null;
}

type Point = string | [number, number];

/** A course: its points, and each point's distance to the end along it. */
interface Course {
  points: readonly Point[];
  fromEnd: number[];
  total: number;
}

/** Below this, two positions along a course are the same place. */
const EPS = 1e-6;

const lonLatOf = (p: Point): [number, number] => (typeof p === 'string' ? coords(p) : p);

function courseOf(points: readonly Point[]): Course {
  const fromEnd = new Array<number>(points.length).fill(0);
  for (let i = points.length - 2; i >= 0; i--) {
    fromEnd[i] = fromEnd[i + 1] + haversineKm(lonLatOf(points[i]), lonLatOf(points[i + 1]));
  }
  return { points, fromEnd, total: fromEnd[0] };
}

const usualCourses = new Map<string, Course>();
const pathCourses = new WeakMap<readonly Point[], Course>();

function usualCourse(from: string, to: string): Course {
  const key = `${from}>${to}`;
  let c = usualCourses.get(key);
  if (!c) {
    c = courseOf(route(from as PortId, to as PortId).nodeIds);
    usualCourses.set(key, c);
  }
  return c;
}

function courseFor(sh: Shipment): Course {
  const path = sh.voyage?.path;
  if (!path) return usualCourse(sh.fromPortId, sh.toPortId);
  let c = pathCourses.get(path);
  if (!c) {
    c = courseOf(path);
    pathCourses.set(path, c);
  }
  return c;
}

/** km a day: the record's, or for an undisturbed ship its lane over its days at sea. */
function speedOf(sh: Shipment): number {
  if (sh.voyage) return sh.voyage.speed;
  return courseFor(sh).total / Math.max(1, sh.arriveDay! - sh.departDay!);
}

/** Whole days to sail `km` at `speed`: at least one. */
function daysFor(km: number, speed: number): number {
  return km <= 0 || speed <= 0 ? 1 : Math.max(1, Math.round(km / speed));
}

/**
 * km still to sail on `day`, measured along the ship's course from its destination. On the day a hold is set it is
 * where the ship was (`fromKm`); after that, until the hold's last day, it is where the ship waits (`atKm`). Otherwise
 * it is `(arriveDay − day) × speed`, kept within the course. A ship that hasn't sailed is at its port: the whole lane.
 */
export function kmLeft(sh: Shipment, day: number): number {
  const c = courseFor(sh);
  if (sh.departDay === null || sh.arriveDay === null) return c.total;
  const hold = sh.voyage?.hold;
  if (hold && day >= hold.since && day <= hold.until) return day === hold.since ? hold.fromKm : hold.atKm;
  return Math.min(c.total, Math.max(0, (sh.arriveDay - day) * speedOf(sh)));
}

/** The course's segment at `km` from the end: the one about to be sailed when the ship is exactly on a point. */
function segmentAt(c: Course, km: number): number {
  for (let i = 0; i < c.points.length - 1; i++) if (c.fromEnd[i + 1] < km) return i;
  return Math.max(0, c.points.length - 2);
}

function lerpLonLat(a: [number, number], b: [number, number], f: number): [number, number] {
  let lon2 = b[0];
  // Across the date line, go the short way round.
  if (lon2 - a[0] > 180) lon2 -= 360;
  else if (a[0] - lon2 > 180) lon2 += 360;
  let lon = a[0] + (lon2 - a[0]) * f;
  if (lon > 180) lon -= 360;
  else if (lon <= -180) lon += 360;
  return [lon, a[1] + (b[1] - a[1]) * f];
}

/**
 * The point `kmLeft` km before the end of the ship's course (clamped to the course), and the segment it lies on as
 * its two ends: a node or port id, or null for a point where the ship turned in open sea. On a point exactly, the
 * segment is the one ahead; at the destination, the last one. Straight in lon/lat between points, the short way
 * across the date line, as the map draws a lane.
 */
export function pointOnCourse(
  sh: Shipment,
  kmLeft: number,
): { lonLat: [number, number]; segment: [string | null, string | null] } {
  return pointAt(courseFor(sh), kmLeft);
}

function pointAt(c: Course, kmLeft: number): { lonLat: [number, number]; segment: [string | null, string | null] } {
  const km = Math.min(c.total, Math.max(0, kmLeft));
  const i = segmentAt(c, km);
  const a = c.points[i];
  const b = c.points[i + 1] ?? a;
  const length = c.fromEnd[i] - (c.fromEnd[i + 1] ?? c.fromEnd[i]);
  const f = length > 0 ? (c.fromEnd[i] - km) / length : 0;
  return {
    lonLat: lerpLonLat(lonLatOf(a), lonLatOf(b), f),
    segment: [typeof a === 'string' ? a : null, typeof b === 'string' ? b : null],
  };
}

/** Where a gate lies on a course: km from the end of its entrance (the end reached first) and of its exit. */
interface GateSpot {
  gate: GateId;
  entry: number;
  exit: number;
}

function gatesOn(c: Course): GateSpot[] {
  const spots: GateSpot[] = [];
  for (const gate of Object.keys(GATES) as GateId[]) {
    const [a, b] = GATES[gate];
    for (let i = 0; i < c.points.length - 1; i++) {
      const p = c.points[i];
      const q = c.points[i + 1];
      if ((p === a && q === b) || (p === b && q === a)) spots.push({ gate, entry: c.fromEnd[i], exit: c.fromEnd[i + 1] });
    }
  }
  return spots;
}

const isActive = (c: Closure, day: number) => c.from <= day && day <= c.until;
const gateOf = (c: Closure): GateId | null => ('gate' in c.at ? c.at.gate : null);
const portOf = (c: Closure): string | null => ('port' in c.at ? c.at.port : null);

/** Whether a full closure (not a queue) shuts `portId` on `day`. */
export function portClosed(closures: readonly Closure[], portId: string, day: number): boolean {
  return closures.some((c) => c.queue === null && portOf(c) === portId && isActive(c, day));
}

function ensureVoyage(sh: Shipment): Voyage {
  if (!sh.voyage) {
    sh.voyage = { path: null, speed: speedOf(sh), dueDay: sh.arriveDay!, hold: null, waited: [], causes: [] };
  }
  return sh.voyage;
}

function addCause(v: Voyage, event: EventId): void {
  if (v.causes.at(-1) !== event) v.causes.push(event);
}

function queueDays(s: GameState, range: [number, number]): number {
  if (!s.events) throw new Error('A queue draws from the events stream, and this run has none');
  return randInt(s.events, range[0], range[1]);
}

/**
 * Stops a ship from the end of day `d`: it glides to `atKm` on day d + 1 and stays there through `until`. Its
 * arrival becomes `until` + the days left from there; its speed is set so it sails on from `atKm` without a jump.
 */
function setHold(sh: Shipment, d: number, atKm: number, until: number, place: string, closure: Closure): void {
  const fromKm = kmLeft(sh, d);
  const v = ensureVoyage(sh);
  const days = daysFor(atKm, v.speed);
  // A ship waiting at 0 km gets speed 0, so it stays at its port until it lands.
  v.speed = atKm / days;
  v.hold = { since: d, fromKm, atKm, until, place, eventId: closure.eventId };
  sh.arriveDay = until + days;
  addCause(v, closure.event);
}

/**
 * Stops an event's ship where it is for `days` days, which makes it exactly that many days late. A ship due today is
 * held at its port: it stays at 0 km, never chooses a course again, and if the port closes meanwhile it waits for
 * the port as any ship due there does. A ship already held is held that much longer. Meant for the morning, before
 * the day's arrivals.
 */
export function holdShip(s: GameState, sh: Shipment, days: number, why: { event: EventId; eventId: string }): void {
  if (sh.status !== 'atSea' || sh.arriveDay === null || days <= 0) return;
  const v = ensureVoyage(sh);
  addCause(v, why.event);
  if (v.hold) {
    v.hold.until += days;
    sh.arriveDay += days;
    return;
  }
  const at = kmLeft(sh, s.day);
  const left = daysFor(at, v.speed);
  const arrive = sh.arriveDay + days;
  // Due today (0 km left), the speed becomes 0: it stays at its port, past every gate, until it lands.
  v.speed = at / left;
  v.hold = { since: s.day, fromKm: at, atKm: at, until: arrive - left, place: null, eventId: why.eventId };
  sh.arriveDay = arrive;
}

/** A course that turns from where the ship is: its points, the ship's place among them, and the km left. */
interface Turn {
  points: Point[];
  at: number;
  km: number;
}

/**
 * The shortest way from where the ship is to its destination avoiding `avoid` (the closed gates, and Panama for a
 * lane that doesn't use it): back to the last point or on.
 */
function bestTurn(sh: Shipment, c: Course, k: number, avoid: readonly GateId[]): Turn | null {
  const to = sh.toPortId as PortId;
  const dist = seaDistances(to, avoid);
  const i = segmentAt(c, k);
  const atPoint = Math.abs(c.fromEnd[i] - k) < EPS;
  const shut = new Set(avoid.map((g) => GATES[g].join('>')));
  const segmentShut = (p: Point, q: Point) =>
    typeof p === 'string' && typeof q === 'string' && (shut.has(`${p}>${q}`) || shut.has(`${q}>${p}`));

  let best: { node: string; km: number; ahead: boolean } | null = null;
  const consider = (node: Point | undefined, sail: number, ahead: boolean) => {
    if (typeof node !== 'string') return;
    const rest = dist.km.get(node);
    if (rest === undefined) return;
    if (!best || sail + rest < best.km) best = { node, km: sail + rest, ahead };
  };
  consider(c.points[i], c.fromEnd[i] - k, false);
  if (!segmentShut(c.points[i], c.points[i + 1])) consider(c.points[i + 1], k - c.fromEnd[i + 1], true);
  if (!best) return null;
  const chosen: { node: string; km: number; ahead: boolean } = best;

  const points: Point[] = c.points.slice(0, i + 1);
  if (!atPoint) points.push(pointAt(c, k).lonLat);
  const at = points.length - 1;
  if (!atPoint || chosen.ahead) points.push(chosen.node);
  let n = chosen.node;
  while (n !== to) {
    n = dist.next.get(n)!;
    points.push(n);
  }
  return { points, at, km: chosen.km };
}

/**
 * The arrival if the ship keeps its course, waiting at each closed gate it reaches while the gate is shut: it
 * reaches a gate on the first day whose sail would take it past the entrance, waits there through the closure's last
 * day, then sails on from the entrance, as `settleVoyages` would hold it.
 */
function keepArrival(sh: Shipment, ahead: readonly GateSpot[], closed: readonly Closure[], day: number): number {
  let arrive = sh.arriveDay!;
  let speed = speedOf(sh);
  for (const spot of [...ahead].sort((a, b) => b.entry - a.entry)) {
    for (;;) {
      const reach = Math.max(day + 1, arrive - Math.ceil(spot.entry / speed - EPS) + 1);
      const shut = closed.find((cl) => gateOf(cl) === spot.gate && isActive(cl, reach));
      if (!shut) break;
      const days = daysFor(spot.entry, speed);
      if (spot.entry > 0) speed = spot.entry / days;
      arrive = shut.until + days;
    }
  }
  return arrive;
}

/** What a ship at sea would do on `day`: keep its course (arriving `arrive`) or turn (`turn`, arriving `arrive`). */
function plan(
  sh: Shipment,
  closures: readonly Closure[],
  day: number,
): { arrive: number; turn: Turn | null; days: number; cause: EventId | null } {
  const keep = { arrive: sh.arriveDay!, turn: null, days: 0, cause: null };
  const closed = closures.filter((cl) => cl.queue === null && gateOf(cl) !== null && cl.until > day);
  if (closed.length === 0) return keep;
  const c = courseFor(sh);
  const k = kmLeft(sh, day);
  const spots = gatesOn(c);
  // A ship inside a gate's own segment carries on through it.
  const inside = new Set(spots.filter((g) => g.exit < k && k < g.entry - EPS).map((g) => g.gate));
  const shut = [...new Set(closed.map((cl) => gateOf(cl)!))].filter((g) => !inside.has(g));
  const ahead = spots.filter((g) => shut.includes(g.gate) && k >= g.entry - EPS);
  if (ahead.length === 0) return keep;
  const waitArrive = keepArrival(sh, ahead, closed, day);
  // A detour never goes through Panama unless the usual lane does: ships on other trades are too big for it.
  const usesPanama = gatesOn(usualCourse(sh.fromPortId, sh.toPortId)).some((g) => g.gate === 'panama');
  const avoid: GateId[] = usesPanama || shut.includes('panama') ? shut : [...shut, 'panama'];
  const turn = bestTurn(sh, c, k, avoid);
  if (!turn) return { ...keep, arrive: waitArrive };
  const days = daysFor(turn.km, B.ship.kmPerDay);
  // The earlier arrival wins; a tie keeps the course.
  if (day + days >= waitArrive) return { ...keep, arrive: waitArrive };
  const first = [...ahead].sort((a, b) => b.entry - a.entry)[0];
  return { arrive: day + days, turn, days, cause: closed.find((cl) => gateOf(cl) === first.gate)!.event };
}

/** Lets a ship at sea, not held, choose on `day` between its course and the shortest one round closed gates. */
function choose(sh: Shipment, closures: readonly Closure[], day: number): boolean {
  if (sh.status !== 'atSea' || sh.arriveDay === null || sh.voyage?.hold) return false;
  const p = plan(sh, closures, day);
  if (!p.turn) return false;
  const v = ensureVoyage(sh);
  v.path = p.turn.points;
  // Measured along the new course from the ship's place, so it sails on without a jump.
  v.speed = courseFor(sh).fromEnd[p.turn.at] / p.days;
  sh.arriveDay = day + p.days;
  addCause(v, p.cause!);
  return true;
}

/**
 * Sails a ship from its port today (the caller has checked the port is open): it gets its usual arrival, then
 * chooses its course against today's closures. Nothing is recorded unless it turns. A course chosen round closed
 * gates never goes through Panama unless the ship's usual lane does.
 */
export function departNow(s: GameState, sh: Shipment, closures: readonly Closure[]): void {
  sh.status = 'atSea';
  sh.departDay = s.day;
  sh.arriveDay = s.day + transitDays(sh.fromPortId as PortId, sh.toPortId as PortId);
  sh.readyDay = null;
  choose(sh, closures, s.day);
}

/**
 * Lets a ship at sea choose its course again today, against today's closures (for when a closure starts). A held
 * ship waits: it chooses when its hold ends. A ship inside a closed gate, or past it, carries on.
 */
export function replan(s: GameState, sh: Shipment, closures: readonly Closure[]): void {
  choose(sh, closures, s.day);
}

/**
 * Checks a ship's sail on day d + 1 against that day's closures, at the end of day d: a closed gate's entrance it
 * would pass (nearest first), then its port if it is due there. A full closure lets it choose first; if it keeps its
 * course it waits at the entrance through the closure's last day. A queue holds it once per event. A port holds it
 * `offshoreKm` out, or where it is if nearer.
 */
function checkTomorrow(s: GameState, sh: Shipment, closures: readonly Closure[], d: number): void {
  const tomorrow = closures.filter((cl) => isActive(cl, d + 1));
  if (tomorrow.length === 0) return;
  for (let tries = 0; tries < 4; tries++) {
    const k0 = kmLeft(sh, d);
    const k1 = kmLeft(sh, d + 1);
    const crossed = gatesOn(courseFor(sh))
      .filter((g) => k0 >= g.entry - EPS && k1 < g.entry - EPS)
      .sort((a, b) => b.entry - a.entry);
    let turned = false;
    for (const spot of crossed) {
      const here = tomorrow.filter((cl) => gateOf(cl) === spot.gate);
      const full = here.filter((cl) => cl.queue === null).sort((a, b) => b.until - a.until)[0];
      if (full) {
        if (choose(sh, closures, d)) {
          turned = true;
          break;
        }
        setHold(sh, d, spot.entry, full.until, spot.gate, full);
        return;
      }
      const queue = here.find((cl) => !sh.voyage?.waited.includes(cl.eventId));
      if (queue) {
        setHold(sh, d, spot.entry, d + queueDays(s, queue.queue!), spot.gate, queue);
        sh.voyage!.waited.push(queue.eventId);
        return;
      }
    }
    if (turned) continue;
    if (sh.arriveDay !== d + 1) return;
    const port = tomorrow.filter((cl) => portOf(cl) === sh.toPortId);
    const at = Math.min(B.events.offshoreKm, k0);
    const full = port.filter((cl) => cl.queue === null).sort((a, b) => b.until - a.until)[0];
    if (full) {
      setHold(sh, d, at, full.until, sh.toPortId, full);
      return;
    }
    const queue = port.find((cl) => !sh.voyage?.waited.includes(cl.eventId));
    if (queue) {
      setHold(sh, d, at, d + queueDays(s, queue.queue!), sh.toPortId, queue);
      sh.voyage!.waited.push(queue.eventId);
    }
    return;
  }
}

/**
 * At the end of day d, after the day's arrivals and departures, readies every ship at sea for day d + 1 against
 * `closures`, the closures of day d + 1: a hold whose last day is d ends (the ship chooses its course again), and a
 * ship whose next sail meets a closed gate or a closed port waits or turns. With no closures and no holds it changes
 * nothing and draws nothing. Queue lengths are drawn from `s.events.rngState`.
 */
export function settleVoyages(s: GameState, closures: readonly Closure[]): void {
  const d = s.day;
  for (const sh of s.shipments) {
    if (sh.status !== 'atSea' || sh.arriveDay === null) continue;
    const hold = sh.voyage?.hold;
    if (hold) {
      if (hold.until > d) continue;
      sh.voyage!.hold = null;
      choose(sh, closures, d);
    }
    checkTomorrow(s, sh, closures, d);
  }
}

/**
 * Whether the gate lies ahead of the ship, or under it, on `day`. A ship at sea is judged on its own course and
 * place; one still quoting or at its origin on its usual lane; a landed one never.
 */
export function passesGate(sh: Shipment, gate: GateId, day: number): boolean {
  if (sh.status === 'quoting' || sh.status === 'origin') return laneCrosses(sh.fromPortId, sh.toPortId, gate);
  if (sh.status !== 'atSea') return false;
  const k = kmLeft(sh, day);
  return gatesOn(courseFor(sh)).some((g) => g.gate === gate && k > g.exit + EPS);
}

/** Whether the usual lane from one port to another crosses `gate`. */
export function laneCrosses(fromPortId: string, toPortId: string, gate: GateId): boolean {
  return gatesOn(usualCourse(fromPortId, toPortId)).some((g) => g.gate === gate);
}

/** Whether a ship at sea is on one of the waters' lanes on `day` (held there counts). A ship that turned in open
 * sea is not on a lane until it reaches the next node. */
export function inWaters(sh: Shipment, waters: WatersId, day: number): boolean {
  if (sh.status !== 'atSea') return false;
  const [a, b] = pointOnCourse(sh, kmLeft(sh, day)).segment;
  return WATERS[waters].some(([p, q]) => (a === p && b === q) || (a === q && b === p));
}

/** Days late: `arriveDay − voyage.dueDay`, 0 without a voyage. */
export function lateDays(sh: Shipment): number {
  if (!sh.voyage || sh.arriveDay === null) return 0;
  return Math.max(0, sh.arriveDay - sh.voyage.dueDay);
}

/**
 * The days a ship leaving `from` today would take to `to`, against today's closures: the usual transit days, or
 * longer when it would wait at a fully closed gate or sail round it. Queues are not priced (each ship draws its own
 * length), nor are port closures. With no closures it is `transitDays`.
 */
export function quotedTransitDays(s: GameState, from: PortId, to: PortId, closures: readonly Closure[]): number {
  const days = transitDays(from, to);
  if (closures.length === 0) return days;
  const probe = {
    fromPortId: from,
    toPortId: to,
    status: 'atSea',
    departDay: s.day,
    arriveDay: s.day + days,
    voyage: null,
  } as unknown as Shipment;
  return plan(probe, closures, s.day).arrive - s.day;
}
