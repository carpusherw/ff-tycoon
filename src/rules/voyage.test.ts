import lateGameV4 from '../app/__fixtures__/saves/v4/day-2000-late-game.json?raw';
import { migrateSave } from '../app/migrations';
import { B } from './balance';
import { advanceShipments } from './chain';
import { foldEffects } from './effects';
import type { EventId, GateId } from './marketEvents';
import { createGame } from './newGame';
import { randInt } from './rng';
import { stepDay } from './step';
import { ship } from './testShips';
import type { GameState, Shipment } from './types';
import {
  departNow,
  GATES,
  holdShip,
  inWaters,
  kmLeft,
  lateDays,
  passesGate,
  pointOnCourse,
  quotedTransitDays,
  replan,
  settleVoyages,
  WATERS,
  type Closure,
} from './voyage';
import { coords, haversineKm, PORTS, route, transitDays, type PortId } from './world';

const PORT_IDS = Object.keys(PORTS) as PortId[];

/** A game with the events' stream, which queues draw from. */
function game(): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  s.events = { rngState: 4242, schedule: [], live: [], news: [], tipShown: false };
  return s;
}

let closureNo = 0;
function shut(at: Closure['at'], from: number, until: number, queue: [number, number] | null, event: EventId): Closure {
  return { eventId: `ev${(closureNo += 1)}`, event, from, until, at, queue };
}
const gateShut = (gate: GateId, from: number, until: number, event: EventId = 'stuck') =>
  shut({ gate }, from, until, null, event);
const gateQueue = (gate: GateId, from: number, until: number) =>
  shut({ gate }, from, until, [...B.events.queueDays] as [number, number], 'drought');
const portShut = (port: string, from: number, until: number, event: EventId = 'strike') =>
  shut({ port }, from, until, null, event);
const portQueue = (port: string, from: number, until: number) =>
  shut({ port }, from, until, [...B.events.queueDays] as [number, number], 'congestion');

/** Sails a new ship from `from` to `to` today. */
function sail(s: GameState, from: PortId, to: PortId, closures: readonly Closure[] = []): Shipment {
  const [sh] = ship(s, 1, 'origin', { fromPortId: from, toPortId: to, origin: { kind: 'agent', agentId: 'a1' } });
  departNow(s, sh, closures);
  return sh;
}

/**
 * Plays days the way `stepDay` moves ships: on a closure's first day the ships choose again, then today's
 * arrivals and departures, then the end-of-day settle against tomorrow. A surprise isn't known before its first day.
 */
function play(
  s: GameState,
  toDay: number,
  closures: readonly Closure[],
  surprises: readonly Closure[] = [],
  morning: (day: number) => void = () => {},
): void {
  while (s.day < toDay) {
    s.day += 1;
    morning(s.day);
    const today = known(closures, surprises, s.day, s.day);
    if ([...closures, ...surprises].some((c) => c.from === s.day)) {
      for (const sh of s.shipments) replan(s, sh, today);
    }
    advanceShipments(s, foldEffects(s, s.day), today);
    settleVoyages(s, known(closures, surprises, s.day + 1, s.day));
  }
}

/** What is shut on `day`, as known on day `asOf`. */
function known(closures: readonly Closure[], surprises: readonly Closure[], day: number, asOf: number): Closure[] {
  const on = (c: Closure) => c.from <= day && day <= c.until;
  return [...closures.filter(on), ...surprises.filter((c) => on(c) && c.from <= asOf)];
}

/** km from the end of a course to each of its points, worked out here from the map. */
function fromEnd(points: readonly (string | [number, number])[]): number[] {
  const ll = (p: string | [number, number]) => (typeof p === 'string' ? coords(p) : p);
  const out = new Array<number>(points.length).fill(0);
  for (let i = points.length - 2; i >= 0; i--) out[i] = out[i + 1] + haversineKm(ll(points[i]), ll(points[i + 1]));
  return out;
}

/** Where a gate's entrance and exit lie on a ship's course, in km from the end. */
function gateSpots(sh: Shipment, gate: GateId): { entry: number; exit: number }[] {
  const points = sh.voyage?.path ?? route(sh.fromPortId as PortId, sh.toPortId as PortId).nodeIds;
  const km = fromEnd(points);
  const [a, b] = GATES[gate];
  const spots: { entry: number; exit: number }[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    if ((points[i] === a && points[i + 1] === b) || (points[i] === b && points[i + 1] === a)) {
      spots.push({ entry: km[i], exit: km[i + 1] });
    }
  }
  return spots;
}

/** The first day a ship sailing undisturbed from day `day` is past `km` from the end. */
function dayPast(s: GameState, sh: Shipment, km: number): number {
  let d = s.day;
  while (kmLeft(sh, d) >= km - 1e-6) d++;
  return d;
}

/** A ship's day of sail at its speed: its record's, or its lane over its days at sea. */
function daySail(sh: Shipment): number {
  if (sh.voyage) return sh.voyage.speed;
  const lane = fromEnd(route(sh.fromPortId as PortId, sh.toPortId as PortId).nodeIds)[0];
  return lane / (sh.arriveDay! - sh.departDay!);
}

const nearly = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;

describe('voyages', () => {
  it('an undisturbed voyage keeps no record and lands on the same day as before', () => {
    const s = game();
    s.day = 10;
    const sh = sail(s, 'TPE', 'RTM');
    const events = s.events!.rngState;
    const main = s.rngState;
    expect(sh).toMatchObject({ status: 'atSea', departDay: 10, arriveDay: 10 + transitDays('TPE', 'RTM'), voyage: null });
    const total = route('TPE', 'RTM').distanceKm;
    expect(kmLeft(sh, 10)).toBeCloseTo(total, 0);
    let last = kmLeft(sh, 10);
    for (let d = 11; d <= sh.arriveDay!; d++) {
      expect(last - kmLeft(sh, d)).toBeCloseTo(total / transitDays('TPE', 'RTM'), 0);
      last = kmLeft(sh, d);
    }
    expect(kmLeft(sh, sh.arriveDay!)).toBe(0);
    play(s, sh.arriveDay!, []);
    expect(sh).toMatchObject({ status: 'destination', arriveDay: 10 + transitDays('TPE', 'RTM'), voyage: null });
    expect(lateDays(sh)).toBe(0);
    expect(s.events!.rngState).toBe(events);
    expect(s.rngState).toBe(main);
  });

  it('a ship reaching Suez while it is shut waits at the entrance and sails on the first open day', () => {
    const s = game();
    const sh = sail(s, 'SIN', 'RTM');
    const speed = kmLeft(sh, 0) / (sh.arriveDay! - 0);
    const [suez] = gateSpots(sh, 'suez');
    const reach = dayPast(s, sh, suez.entry);
    const closure = gateShut('suez', reach - 3, reach + 4);
    play(s, reach - 2, [closure]);
    expect(sh.voyage).toBeNull();

    // At the end of the day before it would pass the entrance.
    play(s, reach - 1, [closure]);
    expect(sh.voyage!.hold).toMatchObject({ since: reach - 1, atKm: suez.entry, until: reach + 4, place: 'suez' });
    const daysLeft = Math.max(1, Math.round(suez.entry / speed));
    expect(sh.arriveDay).toBe(reach + 4 + daysLeft);
    // It glides up to the entrance, on the Suez approach, and never past it.
    expect(kmLeft(sh, reach - 1)).toBeGreaterThan(suez.entry);
    for (let d = reach; d <= reach + 4; d++) {
      expect(kmLeft(sh, d)).toBe(suez.entry);
      expect(pointOnCourse(sh, kmLeft(sh, d)).lonLat).toEqual(coords('suezSouth'));
    }
    expect(pointOnCourse(sh, kmLeft(sh, reach)).segment).toEqual(['suezSouth', 'suezNorth']);

    play(s, reach + 4, [closure]);
    expect(sh.voyage!.hold).toBeNull();
    expect(kmLeft(sh, reach + 5)).toBeLessThan(suez.entry);
    play(s, reach + 4 + daysLeft, [closure]);
    expect(sh.status).toBe('destination');
    expect(lateDays(sh)).toBe(reach + 4 + daysLeft - sh.voyage!.dueDay);
    expect(sh.voyage!.causes).toEqual(['stuck']);
  });

  it("follows the model's example: shut through day 100, 5 days' sail from port, lands on day 105", () => {
    const s = game();
    const sh = sail(s, 'SIN', 'RTM');
    const [suez] = gateSpots(sh, 'suez');
    // Time the voyage so that the ship is 5 days' sail from Rotterdam at the Suez entrance.
    const speed = suez.entry / 5;
    sh.voyage = { path: null, speed, dueDay: sh.arriveDay!, hold: null, waited: [], causes: [] };
    sh.arriveDay = 98;
    s.day = 90;
    play(s, 100, [gateShut('suez', 80, 100)]);
    expect(kmLeft(sh, 100)).toBe(suez.entry);
    expect(sh.arriveDay).toBe(105);
    play(s, 104, []);
    expect(sh.status).toBe('atSea');
    expect(kmLeft(sh, 101)).toBeCloseTo(suez.entry - speed, 6);
    play(s, 105, []);
    expect(sh.status).toBe('destination');
  });

  it('a closure that ends before the ship gets there costs nothing', () => {
    const s = game();
    const sh = sail(s, 'SIN', 'RTM', [gateShut('suez', 0, 5)]);
    const due = sh.arriveDay;
    play(s, due!, [gateShut('suez', 0, 5)]);
    expect(sh).toMatchObject({ status: 'destination', arriveDay: due, voyage: null });
  });

  it('with the southern Red Sea shut for 200 days, Taipei to Rotterdam goes round the Cape', () => {
    const s = game();
    const conflict = gateShut('redSea', 0, 199, 'conflict');
    const sh = sail(s, 'TPE', 'RTM', [conflict]);
    expect(sh.voyage!.path).toContain('capeAgulhas');
    expect(sh.voyage!.path).not.toContain('babElMandeb');
    // Across the Pacific and through Panama would be 34 days, but this trade never uses Panama (R18).
    expect(sh.voyage!.path).not.toContain('panamaW');
    expect(transitDays('TPE', 'RTM')).toBe(26);
    expect(sh.arriveDay).toBeGreaterThanOrEqual(34);
    expect(sh.arriveDay).toBeLessThanOrEqual(37);
    expect(sh.voyage).toMatchObject({ dueDay: 26, causes: ['conflict'] });
    play(s, sh.arriveDay!, [conflict]);
    expect(sh.status).toBe('destination');
    expect(lateDays(sh)).toBe(sh.arriveDay! - 26);

    const sin = sail(game(), 'SIN', 'RTM', [conflict]);
    expect(sin.voyage!.path).toContain('capeAgulhas');
    expect(sin.arriveDay! - transitDays('SIN', 'RTM')).toBe(32 - 21);
  });

  it('a stuck ship at Suez sends Taipei to Rotterdam round the Cape when that beats the wait', () => {
    // Shut until day 40: the wait would land after day 40, the Cape on day 37.
    const long = sail(game(), 'TPE', 'RTM', [gateShut('suez', 0, 40)]);
    expect(long.voyage!.path).toContain('capeAgulhas');
    expect(long.voyage!.path).not.toContain('panamaW');
    expect(gateSpots(long, 'suez')).toEqual([]);
    expect(long.arriveDay).toBe(37);
    // Shut until day 22: the ship waits at the entrance instead.
    const s = game();
    const stuck = gateShut('suez', 0, 22);
    const short = sail(s, 'TPE', 'RTM', [stuck]);
    expect(short.voyage).toBeNull();
    play(s, 60, [stuck]);
    expect(short.status).toBe('destination');
    expect(short.voyage!.path).toBeNull();
    expect(short.arriveDay).toBeLessThan(37);
    expect(short.arriveDay).toBeGreaterThan(22);
  });

  it('a lane that usually uses Panama finds another way when Panama is closed', () => {
    const s = game();
    const drought = gateShut('panama', 0, 400, 'stuck');
    for (const [a, b] of [['SHA', 'NYC'], ['LAX', 'HOU'], ['RTM', 'ZLO']] as [PortId, PortId][]) {
      expect(gateSpots({ ...sail(s, a, b), voyage: null }, 'panama')).not.toEqual([]);
      const sh = sail(s, a, b, [drought]);
      expect(gateSpots(sh, 'panama')).toEqual([]);
      expect(sh.arriveDay! - s.day).toBeLessThan(80);
    }
  });

  it('every lane still has a course with any one of the four gates closed', () => {
    const s = game();
    for (const gate of Object.keys(GATES) as GateId[]) {
      const closure = gateShut(gate, 0, 999);
      for (const a of PORT_IDS) {
        for (const b of PORT_IDS) {
          if (a === b) continue;
          const sh = sail(s, a, b, [closure]);
          expect(gateSpots(sh, gate), `${a}-${b} with ${gate} closed`).toEqual([]);
          expect(sh.arriveDay! - s.day).toBeLessThan(100);
          const usual = gateSpots({ ...sh, voyage: null }, 'panama').length > 0;
          if (!usual) expect(gateSpots(sh, 'panama')).toEqual([]);
        }
      }
    }
  });

  it('a ship already in the Indian Ocean turns from where it is', () => {
    const s = game();
    const sh = sail(s, 'TPE', 'RTM');
    let d = 0;
    while (pointOnCourse(sh, kmLeft(sh, d)).segment.join() !== 'sriLankaSouth,adenEast') d++;
    play(s, d, []);
    const here = pointOnCourse(sh, kmLeft(sh, d)).lonLat;
    const conflict = gateShut('redSea', d, d + 199, 'conflict');
    replan(s, sh, [conflict]);

    const path = sh.voyage!.path!;
    expect(pointOnCourse(sh, kmLeft(sh, d)).lonLat).toEqual(here);
    const turnedAt = path.findIndex((p) => typeof p !== 'string');
    expect(path[turnedAt]).toEqual(here);
    expect(path.slice(turnedAt)).toContain('capeAgulhas');
    expect(path.slice(turnedAt)).not.toContain('babElMandeb');
    const next = pointOnCourse(sh, kmLeft(sh, d + 1)).lonLat;
    const sailed = kmLeft(sh, d) - kmLeft(sh, d + 1);
    expect(Math.abs(sailed - B.ship.kmPerDay)).toBeLessThan(B.ship.kmPerDay * 0.05);
    expect(haversineKm(here, next)).toBeLessThanOrEqual(sailed + 1e-6);
    expect(sh.arriveDay).toBe(d + Math.max(1, Math.round(kmLeft(sh, d) / B.ship.kmPerDay)));

    play(s, sh.arriveDay!, [conflict]);
    expect(sh.status).toBe('destination');
  });

  it('a ship past the gate, or inside it, carries on', () => {
    const s = game();
    const past = sail(s, 'SIN', 'RTM');
    const inside = sail(s, 'SIN', 'RTM');
    const [suez] = gateSpots(past, 'suez');
    const d = dayPast(s, past, suez.exit);
    // Time the second ship to be halfway along the canal on day d.
    inside.voyage = { path: null, speed: (suez.entry + suez.exit) / 2 / (inside.arriveDay! - d), dueDay: inside.arriveDay!,
      hold: null, waited: [], causes: [] };
    play(s, d - 1, []);
    const stuck = gateShut('suez', d, d + 9);
    play(s, inside.arriveDay!, [], [stuck]);
    expect(kmLeft(inside, d)).toBeLessThan(suez.entry);
    expect(kmLeft(inside, d)).toBeGreaterThan(suez.exit);
    for (const sh of [past, inside]) {
      expect(sh.status).toBe('destination');
      expect(sh.voyage?.hold ?? null).toBeNull();
      expect(sh.voyage?.path ?? null).toBeNull();
      expect(lateDays(sh)).toBe(0);
    }
  });

  it('with Malacca shut, ships take the Sunda Strait, and no ship does otherwise', () => {
    const s = game();
    // Long enough that every lane through the strait would still find it shut.
    const monster = gateShut('malacca', 0, 60, 'monster');
    let sunda = 0;
    const other: string[] = [];
    for (const a of PORT_IDS) {
      for (const b of PORT_IDS) {
        if (a === b) continue;
        const usual = route(a, b).nodeIds;
        expect(usual).not.toContain('sunda');
        const sh = sail(s, a, b, [monster]);
        const passes = gateSpots({ ...sh, voyage: null }, 'malacca').length > 0;
        if (passes) {
          expect(gateSpots(sh, 'malacca')).toEqual([]);
          expect(sh.arriveDay! - transitDays(a, b)).toBeLessThanOrEqual(3);
          if (sh.voyage!.path!.includes('sunda')) sunda += 1;
          else other.push(`${a}-${b}`);
        } else {
          expect(sh.voyage).toBeNull();
        }
      }
    }
    // Every lane through the strait takes Sunda: none of them is allowed through Panama instead (R18).
    expect(other).toEqual([]);
    expect(sunda).toBeGreaterThan(150);
  });

  it('a closed port holds ships offshore, and they land on the first open day', () => {
    const s = game();
    const due = sail(s, 'TPE', 'SIN');
    const later = sail(s, 'SHA', 'SIN');
    const day = due.arriveDay!;
    const strike = portShut('SIN', day - 1, day + 3);
    later.arriveDay = day + 10;
    play(s, day, [strike]);
    expect(due.status).toBe('atSea');
    expect(due.voyage!.hold).toMatchObject({ atKm: B.events.offshoreKm, until: day + 3, place: 'SIN' });
    expect(kmLeft(due, day)).toBe(B.events.offshoreKm);
    play(s, day + 3, [strike]);
    expect(due.status).toBe('atSea');
    play(s, day + 4, [strike]);
    expect(due.status).toBe('destination');
    expect(lateDays(due)).toBe(4);
    expect(due.voyage!.causes).toEqual(['strike']);
    play(s, day + 10, [strike]);
    expect(later).toMatchObject({ status: 'destination', voyage: null });
  });

  it('a ship due on the first day of an announced closure waits; one due on the day of a surprise gets through', () => {
    for (const surprise of [false, true]) {
      const s = game();
      const toPort = sail(s, 'TPE', 'SIN');
      const day = toPort.arriveDay!;
      const strike = portShut('SIN', day, day + 4);
      play(s, day, surprise ? [] : [strike], surprise ? [strike] : []);
      expect(toPort.status).toBe(surprise ? 'destination' : 'atSea');
      if (!surprise) expect(toPort.arriveDay).toBe(day + 5);

      const s2 = game();
      const toCanal = sail(s2, 'SIN', 'RTM');
      const [suez] = gateSpots(toCanal, 'suez');
      const reach = dayPast(s2, toCanal, suez.entry);
      const stuck = gateShut('suez', reach, reach + 7);
      play(s2, reach, surprise ? [] : [stuck], surprise ? [stuck] : []);
      expect(kmLeft(toCanal, reach) < suez.entry - 1e-6).toBe(surprise);
      play(s2, reach + 7, surprise ? [] : [stuck], surprise ? [stuck] : []);
      expect(lateDays(toCanal) > 0).toBe(!surprise);
    }
  });

  it('a queue holds a ship once, for 3 to 6 days', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const s1 = game();
      s1.events!.rngState = 1000 + i;
      const mainStream = s1.rngState;
      const sh = sail(s1, 'SHA', 'NYC');
      expect(route('SHA', 'NYC').nodeIds).toContain('panamaW');
      const drought = gateQueue('panama', 0, 200);
      const holds: number[] = [];
      while (sh.status === 'atSea') {
        play(s1, s1.day + 1, [drought]);
        const hold = sh.voyage?.hold;
        if (hold && hold.since === s1.day) holds.push(hold.until - hold.since);
      }
      expect(holds).toHaveLength(1);
      expect(holds[0]).toBeGreaterThanOrEqual(3);
      expect(holds[0]).toBeLessThanOrEqual(6);
      expect(sh.voyage!.waited).toEqual([drought.eventId]);
      expect(sh.voyage!.path).toBeNull();
      seen.add(holds[0]);
      expect(s1.rngState).toBe(mainStream);
      expect(s1.events!.rngState).not.toBe(1000 + i);
    }
    expect([...seen].sort()).toEqual([3, 4, 5, 6]);

    // Congestion: each ship bound for the port waits once offshore, late by the days it queued.
    const s2 = game();
    const sh = sail(s2, 'TPE', 'SIN');
    const congestion = portQueue('SIN', 0, 100);
    const main2 = s2.rngState;
    play(s2, sh.arriveDay! + 10, [congestion]);
    expect(sh.status).toBe('destination');
    expect(lateDays(sh)).toBeGreaterThanOrEqual(3);
    expect(lateDays(sh)).toBeLessThanOrEqual(6);
    expect(s2.rngState).toBe(main2);
  });

  it('two closures on one course are both respected', () => {
    const s = game();
    const sh = sail(s, 'SIN', 'RTM');
    const [suez] = gateSpots(sh, 'suez');
    const reach = dayPast(s, sh, suez.entry);
    const stuck = gateShut('suez', reach - 2, reach + 5);
    const strike = portShut('RTM', 9000, 9000);
    play(s, reach + 5, [stuck, strike]);
    expect(kmLeft(sh, reach + 5)).toBe(suez.entry);
    // The port strikes from the day the ship, sailing on from Suez, is due there.
    strike.from = sh.arriveDay!;
    strike.until = strike.from + 6;
    play(s, strike.until, [stuck, strike]);
    expect(sh.status).toBe('atSea');
    expect(kmLeft(sh, strike.until)).toBe(B.events.offshoreKm);
    play(s, strike.until + 1, [stuck, strike]);
    expect(sh.status).toBe('destination');
    expect(sh.voyage!.causes).toEqual(['stuck', 'strike']);
  });

  it('a hold that ends into another closure waits again or turns', () => {
    // Again: the canal is stuck a second time the day after the first one clears.
    const s = game();
    const sh = sail(s, 'SIN', 'RTM');
    const [suez] = gateSpots(sh, 'suez');
    const reach = dayPast(s, sh, suez.entry);
    const first = gateShut('suez', reach - 2, reach + 3);
    const second = gateShut('suez', reach + 4, reach + 9);
    play(s, reach + 8, [first, second]);
    expect(kmLeft(sh, reach + 9)).toBe(suez.entry);
    expect(sh.voyage!.hold).toMatchObject({ since: reach + 3, until: reach + 9 });
    play(s, sh.arriveDay!, [first, second]);
    expect(sh.status).toBe('destination');

    // Turns: from Europe the ship waits at Suez, and when it clears, the southern Red Sea has shut for 200 days.
    const s2 = game();
    const west = sail(s2, 'RTM', 'SIN');
    const [canal] = gateSpots(west, 'suez');
    const at = dayPast(s2, west, canal.entry);
    const stuck = gateShut('suez', at - 2, at + 3);
    const conflict = gateShut('redSea', at + 4, at + 203, 'conflict');
    play(s2, at + 2, [stuck, conflict]);
    expect(west.voyage!.path).toBeNull();
    expect(kmLeft(west, at + 2)).toBe(canal.entry);
    // At the end of the hold's last day it chooses again, from the entrance.
    play(s2, at + 3, [stuck, conflict]);
    expect(west.voyage!.path).toContain('capeAgulhas');
    expect(gateSpots(west, 'redSea')).toEqual([]);
    expect(nearly(pointOnCourse(west, kmLeft(west, at + 3)).lonLat, coords('suezNorth'))).toBe(true);
    expect(west.voyage!.causes).toEqual(['stuck', 'conflict']);
    play(s2, west.arriveDay!, [stuck, conflict]);
    expect(west.status).toBe('destination');
  });

  it('holding a ship 7 days makes it exactly 7 days late', () => {
    const s = game();
    const mid = sail(s, 'TPE', 'RTM');
    const dueToday = sail(s, 'TPE', 'SIN');
    const again = sail(s, 'TPE', 'RTM');
    const midDue = mid.arriveDay!;
    const day = dueToday.arriveDay!;
    let before = 0;
    // Holds are set in the morning, before the day's arrivals.
    play(s, midDue + 10, [], [], (d) => {
      if (d === 2) holdShip(s, again, 3, { event: 'accident', eventId: 'x0' });
      if (d === 3) holdShip(s, again, 7, { event: 'pirates', eventId: 'x3' });
      if (d === day) {
        before = kmLeft(mid, d);
        holdShip(s, mid, 7, { event: 'pirates', eventId: 'x1' });
        holdShip(s, dueToday, 7, { event: 'ghost', eventId: 'x2' });
        expect(kmLeft(mid, d)).toBe(before);
        expect(kmLeft(mid, d + 7)).toBe(before);
      }
    });
    expect(mid).toMatchObject({ status: 'destination', arriveDay: midDue + 7 });
    expect(lateDays(mid)).toBe(7);
    expect(mid.voyage!.causes).toEqual(['pirates']);
    expect(dueToday).toMatchObject({ status: 'destination', arriveDay: day + 7 });
    expect(lateDays(dueToday)).toBe(7);
    expect(lateDays(again)).toBe(10);
    expect(again.voyage!.causes).toEqual(['accident', 'pirates']);
  });

  it('a ship held on the day it was due stays at its port until it lands, exactly that many days late', () => {
    const s = game();
    const sh = sail(s, 'TPE', 'SIN');
    const due = sh.arriveDay!;
    play(s, due + 5, [], [], (d) => {
      if (d === due) holdShip(s, sh, 3, { event: 'ghost', eventId: 'g1' });
      if (d >= due && d <= due + 3) {
        expect(kmLeft(sh, d)).toBe(0);
        expect(kmLeft(sh, d + 1)).toBe(0);
      }
      // Where last night's settle left it.
      if (d > due && d <= due + 3) expect(kmLeft(sh, d - 1)).toBe(0);
    });
    expect(sh).toMatchObject({ status: 'destination', arriveDay: due + 3 });
    expect(lateDays(sh)).toBe(3);
  });

  it('a ship held on its due day never turns or waits for a strait it has already sailed', () => {
    // Bombay to Singapore passes Malacca on its last day; Malacca shuts the day after it was due.
    const s = game();
    const sh = sail(s, 'BOM', 'SIN');
    const due = sh.arriveDay!;
    expect(gateSpots(sh, 'malacca')).not.toEqual([]);
    const monster = gateShut('malacca', due + 1, due + 30, 'monster');
    play(s, due + 40, [monster], [], (d) => {
      if (d === due) holdShip(s, sh, 3, { event: 'ghost', eventId: 'g2' });
    });
    expect(sh).toMatchObject({ status: 'destination', arriveDay: due + 3 });
    expect(sh.voyage!.path).toBeNull();
    expect(sh.voyage!.causes).toEqual(['ghost']);
  });

  it('a ship held at its port waits for the port too, if it closes meanwhile', () => {
    const s = game();
    const sh = sail(s, 'TPE', 'SIN');
    const due = sh.arriveDay!;
    const strike = portShut('SIN', due + 2, due + 6);
    play(s, due + 10, [strike], [], (d) => {
      if (d === due) holdShip(s, sh, 3, { event: 'ghost', eventId: 'g3' });
      if (d >= due && sh.status === 'atSea') expect(kmLeft(sh, d)).toBe(0);
    });
    expect(sh).toMatchObject({ status: 'destination', arriveDay: due + 7 });
    expect(sh.voyage!.causes).toEqual(['ghost', 'strike']);
  });

  it('a ship with a fraction of a day left, held, stays put and lands exactly that many days late', () => {
    const s = game();
    const sh = sail(s, 'TPE', 'SIN');
    const due = sh.arriveDay!;
    // 300 km out the day before it is due, sailing them in one day.
    sh.voyage = { path: null, speed: 300, dueDay: due, hold: null, waited: [], causes: [] };
    play(s, due + 6, [], [], (d) => {
      if (d === due - 1) holdShip(s, sh, 4, { event: 'duck', eventId: 'd1' });
      if (d >= due - 1 && d <= due + 3) expect(kmLeft(sh, d)).toBe(300);
      if (d > due - 1 && d <= due + 3) expect(kmLeft(sh, d - 1)).toBe(300);
    });
    expect(sh).toMatchObject({ status: 'destination', arriveDay: due + 4 });
    expect(lateDays(sh)).toBe(4);
  });

  it('quotes on a lane that must detour are priced on the longer voyage; other lanes are not', () => {
    const s = game();
    const conflict = gateShut('redSea', 0, 199, 'conflict');
    expect(quotedTransitDays(s, 'SIN', 'RTM', [conflict])).toBe(32);
    expect(quotedTransitDays(s, 'TPE', 'LAX', [conflict])).toBe(transitDays('TPE', 'LAX'));
    expect(quotedTransitDays(s, 'SIN', 'RTM', [gateShut('suez', 0, 5)])).toBe(21);
    // A stuck canal the ship would reach while shut: waiting beats the Cape, and the quote counts the wait.
    const waiting = quotedTransitDays(s, 'SIN', 'RTM', [gateShut('suez', 0, 22)]);
    expect(waiting).toBeGreaterThan(22);
    expect(waiting).toBeLessThan(32);
    for (const a of PORT_IDS) {
      for (const b of PORT_IDS) if (a !== b) expect(quotedTransitDays(s, a, b, [])).toBe(transitDays(a, b));
    }
  });

  it("a v4 save's ships land on the days they were going to", () => {
    const loaded = migrateSave(JSON.parse(lateGameV4));
    if (!loaded.ok) throw new Error(loaded.reason);
    const withEvents = loaded.state as unknown as GameState;
    expect(withEvents.events).not.toBeNull();
    const without: GameState = { ...structuredClone(withEvents), events: null };
    const due = new Map(withEvents.shipments.filter((sh) => sh.status === 'atSea').map((sh) => [sh.id, sh.arriveDay]));
    expect(due.size).toBeGreaterThan(100);
    const landed = (st: GameState) => {
      const out = new Map<string, number>();
      const last = Math.max(...[...due.values()].map((d) => d!));
      while (st.day < last) {
        stepDay(st);
        // A ship that lands and is paid up on a month end is pruned the same day: gone counts as landed.
        const atSea = new Set(st.shipments.filter((sh) => sh.status === 'atSea').map((sh) => sh.id));
        for (const id of due.keys()) if (!atSea.has(id) && !out.has(id)) out.set(id, st.day);
      }
      return out;
    };
    // A canal blocked and a strike announced the next morning: the save's ships meet real events.
    const hit = structuredClone(withEvents);
    hit.events!.schedule = [{ event: 'stuck', day: hit.day + 1 }, { event: 'strike', day: hit.day + 2 }];
    const a = landed(withEvents);
    const b = landed(without);
    expect(a.size).toBe(due.size);
    for (const [id, day] of due) expect(a.get(id)).toBe(day);
    expect(b).toEqual(a);

    // Every ship the events left alone lands on its day; one they stopped or turned lands later, never earlier.
    const shipsOf = (st: GameState) => new Map(st.shipments.map((sh) => [sh.id, sh]));
    const seen = new Map<string, Shipment>();
    const announced: string[] = [];
    const c = (() => {
      const out = new Map<string, number>();
      const last = Math.max(...[...due.values()].map((d) => d!)) + 60;
      while (hit.day < last) {
        for (const [id, sh] of shipsOf(hit)) if (due.has(id)) seen.set(id, structuredClone(sh));
        stepDay(hit);
        announced.push(...hit.cards.flatMap((card) => (card.kind === 'event' ? [card.event] : [])));
        hit.pauseReasons = [];
        hit.cards = [];
        const atSea = new Set(hit.shipments.filter((sh) => sh.status === 'atSea').map((sh) => sh.id));
        for (const id of due.keys()) if (!atSea.has(id) && !out.has(id)) out.set(id, hit.day);
      }
      return out;
    })();
    expect(announced).toEqual(['stuck', 'strike']);
    expect(c.size).toBe(due.size);
    let late = 0;
    for (const [id, day] of due) {
      const record = seen.get(id)!.voyage;
      if (record === null) expect(c.get(id), id).toBe(day);
      else {
        expect(record.causes.length, id).toBeGreaterThan(0);
        expect(c.get(id)!, id).toBeGreaterThanOrEqual(day!);
        if (c.get(id)! > day!) late += 1;
      }
    }
    expect(late).toBeGreaterThan(0);
    expect(late).toBeLessThan(due.size);
  });

  it('passesGate and inWaters read the ship where it is', () => {
    const s = game();
    const sh = sail(s, 'TPE', 'RTM');
    expect(passesGate(sh, 'suez', 0)).toBe(true);
    expect(passesGate(sh, 'panama', 0)).toBe(false);
    const [suez] = gateSpots(sh, 'suez');
    expect(passesGate(sh, 'suez', dayPast(s, sh, suez.exit))).toBe(false);
    const quoting = ship(s, 1, 'quoting', { fromPortId: 'SHA', toPortId: 'NYC' })[0];
    expect(passesGate(quoting, 'panama', 0)).toBe(true);
    let d = 0;
    while (!inWaters(sh, 'malacca', d) && d < sh.arriveDay!) d++;
    const [p, q] = pointOnCourse(sh, kmLeft(sh, d)).segment;
    expect(WATERS.malacca.some(([a, b]) => (a === p && b === q) || (a === q && b === p))).toBe(true);
    expect(inWaters(sh, 'aden', d)).toBe(false);
  });
});

describe('voyages under random closures', () => {
  /** One run: ships on random lanes leaving on random days, closures of every kind, and the checks of each day. */
  const seenTotals = { turned: 0, gateHolds: 0, portHolds: 0, queued: 0, waitedInPort: 0, shipHolds: 0, heldDueDay: 0 };

  function run(seed: number): string {
    const rng = { rngState: seed };
    closureNo = 0;
    const s = game();
    s.events!.rngState = seed * 7 + 1;
    const gates = Object.keys(GATES) as GateId[];
    const closures: Closure[] = [];
    const surprises: Closure[] = [];
    for (let i = 0; i < 10; i++) {
      const from = randInt(rng, 1, 90);
      const until = from + randInt(rng, 1, 60);
      const queue = randInt(rng, 0, 3) === 0;
      const atGate = randInt(rng, 0, 1) === 0;
      const at: Closure['at'] = atGate ? { gate: gates[randInt(rng, 0, 3)] } : { port: PORT_IDS[randInt(rng, 0, 22)] };
      const c = shut(at, from, until, queue ? [3, 6] : null, atGate ? 'stuck' : 'strike');
      (randInt(rng, 0, 2) === 0 ? surprises : closures).push(c);
    }
    const all = [...closures, ...surprises];
    const ships: Shipment[] = [];
    for (let i = 0; i < 50; i++) {
      const a = PORT_IDS[randInt(rng, 0, 22)];
      let b = PORT_IDS[randInt(rng, 0, 22)];
      if (b === a) b = a === 'TPE' ? 'RTM' : 'TPE';
      ships.push(...ship(s, 1, 'origin', { fromPortId: a, toPortId: b, direction: 'import',
        origin: { kind: 'agent', agentId: 'a1' }, agentReadyDay: randInt(rng, 1, 100) }));
    }
    const shutGate = (gate: GateId, day: number) =>
      known(closures, surprises, day, day - 1).some((c) => c.queue === null && 'gate' in c.at && c.at.gate === gate);
    const shutPort = (port: string, day: number, asOf: number) =>
      known(closures, surprises, day, asOf).some((c) => c.queue === null && 'port' in c.at && c.at.port === port);

    let before = new Map<string, Shipment>();
    while (ships.some((sh) => sh.status !== 'destination') && s.day < 1000) {
      const wasOrigin = new Set(ships.filter((sh) => sh.status === 'origin').map((sh) => sh.id));
      // Some mornings an event holds a ship at sea, half the time one due that very day.
      play(s, s.day + 1, closures, surprises, (day) => {
        // Until day 200, so the last ships aren't held forever.
        if (day > 200 || randInt(rng, 0, 2) !== 0) return;
        const atSea = ships.filter((sh) => sh.status === 'atSea');
        const due = atSea.filter((sh) => sh.arriveDay === day);
        const pool = due.length > 0 && randInt(rng, 0, 1) === 0 ? due : atSea;
        if (pool.length === 0) return;
        const held = pool[randInt(rng, 0, pool.length - 1)];
        if (held.arriveDay === day) seenTotals.heldDueDay += 1;
        seenTotals.shipHolds += 1;
        holdShip(s, held, randInt(rng, 1, 14), { event: 'ghost', eventId: `held${day}` });
      });
      const d = s.day;
      for (const sh of ships) {
        if (wasOrigin.has(sh.id) && sh.status === 'atSea') expect(shutPort(sh.fromPortId, d, d)).toBe(false);
        if (sh.readyDay === d) seenTotals.waitedInPort += 1;
        const newHold = sh.voyage?.hold;
        if (newHold && newHold.since === d) {
          if ((GATES as Record<string, unknown>)[newHold.place!]) seenTotals.gateHolds += 1;
          else seenTotals.portHolds += 1;
        }
        const prev = before.get(sh.id);
        if (!prev) continue;
        // The sail of day d, on the course the ship had at the end of day d - 1.
        const k0 = kmLeft(prev, d - 1);
        const k1 = kmLeft(prev, d);
        const hold = prev.voyage?.hold;
        if (hold && hold.since === d - 1) {
          // Gliding up to where it waits: never back, and within a day's sail.
          expect(k1).toBeLessThanOrEqual(k0 + 1e-6);
          expect(k0 - k1).toBeLessThanOrEqual(B.ship.kmPerDay * 1.5);
        } else if (hold && d <= hold.until) {
          expect(k1).toBe(k0);
        } else {
          expect(k0 - k1).toBeCloseTo(Math.min(k0, daySail(prev)), 6);
        }
        for (const gate of gates) {
          if (!shutGate(gate, d)) continue;
          for (const spot of gateSpots(prev, gate)) {
            expect(k0 >= spot.entry - 1e-6 && k1 < spot.entry - 1e-6, `${sh.id} crossed ${gate} on day ${d}`).toBe(false);
          }
        }
        if (sh.status === 'atSea') {
          // Choosing again or stopping never moves the ship.
          expect(nearly(pointOnCourse(sh, kmLeft(sh, d)).lonLat, pointOnCourse(prev, k1).lonLat)).toBe(true);
        } else {
          expect(k1).toBe(0);
          expect(shutPort(sh.toPortId, d, d - 1), `${sh.id} landed in a closed port on day ${d}`).toBe(false);
        }
      }
      before = new Map(ships.filter((sh) => sh.status === 'atSea').map((sh) => [sh.id, structuredClone(sh)]));
    }
    expect(ships.every((sh) => sh.status === 'destination')).toBe(true);
    seenTotals.turned += ships.filter((sh) => sh.voyage?.path).length;
    seenTotals.queued += ships.reduce((n, sh) => n + (sh.voyage?.waited.length ?? 0), 0);
    expect(all.length).toBe(10);
    return JSON.stringify(ships.map(({ id: _id, ...rest }) => rest));
  }

  // 21 runs: under 1 s alone, but once 5.2 s, over the 5 s default, under a full parallel suite.
  it('no ship crosses a closed entrance, jumps or goes back, every ship arrives, and a seed plays the same', { timeout: 20_000 }, () => {
    for (let seed = 1; seed <= 20; seed++) run(seed);
    // The runs did put ships through every case.
    for (const n of Object.values(seenTotals)) expect(n).toBeGreaterThan(5);
    expect(run(5)).toBe(run(5));
  });
});
