import { B } from './balance';
import { chance, pick, randInt } from './rng';
import type { Msg } from './types';

/**
 * Market events (§12): the 22 events' ids and the places they act on. What an event's player-facing words say lives
 * in the i18n files under `ev.<id>.*` and `card.<id>`.
 */

/** The 22 events, in the order of §12's tables. */
export const EVENT_IDS = [
  'stuck',
  'drought',
  'conflict',
  'strike',
  'congestion',
  'typhoon',
  'accident',
  'pirates',
  'bankrupt',
  'cyber',
  'peak',
  'ecom',
  'tariff',
  'fuel',
  'rateWar',
  'pandemic',
  'duck',
  'toy',
  'gulls',
  'ghost',
  'monster',
  'cover',
] as const;
export type EventId = (typeof EVENT_IDS)[number];

/** Events that hold one ship, its delay drawn with the event: the only ones with a `late`. */
export const SHIP_EVENTS: readonly EventId[] = ['accident', 'duck', 'ghost', 'pirates'];

/** The fun events, about one in ten of a run's events. */
export const FUN_EVENTS: readonly EventId[] = ['duck', 'toy', 'gulls', 'ghost', 'monster', 'cover'];

/** A canal or strait an event can close or slow: its words are `place.<id>`. */
export type GateId = 'suez' | 'panama' | 'redSea' | 'malacca';

/** Pirates' waters: their words are `place.<id>`. */
export type WatersId = 'aden' | 'malacca' | 'guinea' | 'caribbean';

/** A run's event, drawn when the game starts: what it is and the day it's announced (§12, Approaches). */
export interface ScheduledEvent { event: EventId; day: number }

/** An announced event, from its announcement until it's over. */
export interface MarketEvent {
  id: string;
  event: EventId;
  announcedDay: number;
  /** First and last day it acts. A ship event's last day is its longest hold's. */
  startDay: number;
  endDay: number;
  /** First day of the second half: a tariff's slump, the pandemic's boom. */
  turnDay: number | null;
  /** A tariff paused early (its endDay is that day) or extended on `day`. The UI never shows it ahead. */
  twist: { kind: 'paused' | 'extended'; day: number } | null;
  gate: GateId | null;
  waters: WatersId | null;
  portIds: string[];
  shipmentIds: string[];
  ship: string | null;
  carrier: string | null;
  form: 1 | 2;
  /**
   * How many days late a ship event (`SHIP_EVENTS`) makes its ship, the number its card gives; null for any other
   * event, a bankruptcy too (each of its ships draws its own).
   */
  late: number | null;
  /** Its card's words as announced, kept so the news and the map can open the same card again (§12). */
  card: EventCardWords;
}

/** An event card's headline, what happens, and what it means for the company ("For you"). */
export interface EventCardWords {
  head: Msg;
  body: Msg;
  you: Msg;
}

/**
 * A line in the news ticker, shown from `day` to `untilDay`. `eventId` is the event that wrote it, kept after the event
 * has left `live` (its "over" or "paused" line); null for a GoFreight launch.
 */
export interface NewsLine { day: number; untilDay: number; msg: Msg; eventId: string | null }

/** A run's events: their own random stream, the ones still to come, the ones announced and running, and the news. */
export interface MarketEvents {
  rngState: number;
  schedule: ScheduledEvent[];
  live: MarketEvent[];
  news: NewsLine[];
  /** The first downturn's card has said where to let staff go. */
  tipShown: boolean;
}

const E = B.events;
const REAL_EVENTS = EVENT_IDS.filter((id) => !FUN_EVENTS.includes(id));
const yearOf = (day: number) => Math.ceil(day / B.daysPerYear);

/** `count` days in `[lo, hi]`, rising, at least `gap` apart; fewer when they don't fit. */
function spreadDays(rng: { rngState: number }, count: number, lo: number, hi: number, gap: number): number[] {
  let n = count;
  while (n > 0 && hi - lo < (n - 1) * gap) n--;
  const slack = hi - lo - (n - 1) * gap;
  const offsets = Array.from({ length: n }, () => randInt(rng, 0, slack)).sort((a, b) => a - b);
  return offsets.map((o, i) => lo + o + i * gap);
}

/**
 * The run's events and the stream they draw from afterwards, which is seeded from the run's seed, so drawing them
 * changes no other random result. It draws the days first (1–3 from `firstDay` to the end of year 1, then 3–5 a
 * year, at least `minGap` apart, also across year ends, none in the last `quietEnd` days), then each day's event: a
 * fun one with `funShare`, else a real one, uniform among those allowed. Not allowed: one used within
 * `sameEventGap` days; a second pandemic, or one outside `pandemicYears`; pirates, who may wait `waitDays` for a
 * ship, unless the next announcement is `minGap + waitDays` away and their wait ends before the last `quietEnd`
 * days. Downturns may overlap. It always draws the whole run, then drops the events before `from`, so an older save
 * gets the schedule a new game with its seed would have.
 */
export function drawSchedule(seed: number, from = 0): { rngState: number; schedule: ScheduledEvent[] } {
  const rng = { rngState: (seed ^ 0x3a7e1c55) | 0 };
  const lastDay = B.runDays - E.quietEnd;
  const years = B.runDays / B.daysPerYear;

  const days: number[] = [];
  for (let year = 1; year <= years; year++) {
    const [min, max] = year === 1 ? E.firstHalfYear : E.perYear;
    const count = randInt(rng, min, max);
    const start = year === 1 ? E.firstDay : (year - 1) * B.daysPerYear + 1;
    const lo = days.length > 0 ? Math.max(start, days[days.length - 1] + E.minGap) : start;
    days.push(...spreadDays(rng, count, lo, Math.min(year * B.daysPerYear, lastDay), E.minGap));
  }

  const lastSeen = new Map<EventId, number>();
  const schedule: ScheduledEvent[] = [];
  days.forEach((day, i) => {
    // The run's quiet end counts as one more announcement: pirates' wait never reaches into it.
    const next = days[i + 1] ?? lastDay + E.minGap;
    const allowed = (id: EventId) => {
      const seen = lastSeen.get(id);
      if (seen !== undefined && day - seen < E.sameEventGap) return false;
      if (id === 'pandemic') {
        const year = yearOf(day);
        if (lastSeen.has('pandemic') || year < E.pandemicYears[0] || year > E.pandemicYears[1]) return false;
      }
      return id !== 'pirates' || next - day >= E.minGap + E.pirates.waitDays;
    };
    const fun = FUN_EVENTS.filter(allowed);
    const real = REAL_EVENTS.filter(allowed);
    const pool = chance(rng, E.funShare) ? (fun.length > 0 ? fun : real) : real.length > 0 ? real : fun;
    if (pool.length === 0) return;
    const event = pick(rng, pool);
    lastSeen.set(event, day);
    schedule.push({ event, day });
  });

  return { rngState: rng.rngState, schedule: schedule.filter((e) => e.day >= from) };
}
