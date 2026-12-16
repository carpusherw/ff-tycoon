/**
 * The survival check behind §12's anti-goal: can a run survive its market events? `npm run simulate-events` plays
 * whole runs with events off and on, on the same seeds (events draw from their own random stream, so the two runs of
 * a seed differ only by what the events do), and prints what they did to bankruptcies, company value, the worst year,
 * overlapping downturns and the cards a run brings. `simulate-events.mjs` spreads the runs over several processes and
 * hands the results to `report` here.
 */
import { B } from '../src/rules/balance';
import { eventEffects } from '../src/rules/eventEffects';
import type { EventId } from '../src/rules/marketEvents';
import { companyValue } from '../src/rules/score';
import type { GameState } from '../src/rules/types';
import { HOME_PORTS, type HomePortId } from '../src/rules/world';
import { carefulRun, type PlayerOptions } from './save-fixtures';

/**
 * The players: `careful` is the fixtures' careful player, who lets staff go in a downturn. `steady` also starts with
 * an Ops and an Accounting hire and hires sooner where work is being lost. `steadyKeeps` is `steady` but never lets
 * anyone go.
 */
export const PLAYERS = {
  careful: { opts: {} },
  steady: { opts: { staffUp: true } },
  steadyKeeps: { opts: { staffUp: true, letGo: false }, offAs: 'steady' },
} as const satisfies Record<string, { opts: PlayerOptions; offAs?: string }>;
export type PlayerId = keyof typeof PLAYERS;

export interface Job { player: PlayerId; port: HomePortId; seed: number; events: boolean }

/** An event that acted in the run, as the news list would have shown it. */
export interface SeenEvent { event: EventId; startDay: number; endDay: number; turnDay: number | null }

export interface RunResult extends Job {
  bankrupt: boolean;
  endDay: number;
  /** Company value (§15) on the last day. */
  value: number;
  /** The lowest year's profit; a bankrupt run's last year counts up to its last day, as its change in cash. */
  worstYear: number;
  letGo: number;
  /** Event cards, and every card (launches too): each pauses the clock unless "Pause for big moments" is off. */
  eventCards: number;
  cards: number;
  /** Days with at least one downturn cutting, with two or more, and the longest run of days with two or more. */
  downturnDays: number;
  overlapDays: number;
  longestOverlap: number;
  /** For a bankrupt run: cash and staff at each of the last 13 month ends, and every event of its last year. */
  cashTrail: [number, number, number][];
  lastYear: SeenEvent[];
  /** Downturns cutting on the last day, and the days staff were let go. */
  cuttingAtEnd: EventId[];
  letGoDays: number[];
}

/** The downturns cutting requests or margin on `s.day`: a tariff's slump, a fuel surcharge, a rate war, a crash. */
function cutting(s: GameState): EventId[] {
  const ids = eventEffects(s, s.day)
    .filter(({ effect }) => effect.op === 'mul' && effect.amount < 1 && effect.lever !== 'progress')
    .map(({ event }) => event);
  return [...new Set(ids)];
}

/** Plays one whole run and measures it. */
export function simulate(job: Job): RunResult {
  const seen = new Map<string, SeenEvent>();
  const cashTrail: [number, number, number][] = [];
  const letGoDays: number[] = [];
  let downturnDays = 0;
  let overlapDays = 0;
  let longestOverlap = 0;
  let overlap = 0;
  let eventCards = 0;
  let cards = 0;
  let staff = new Set<string>();
  const s = carefulRun(job.seed, job.port, B.runDays, {
    ...PLAYERS[job.player].opts,
    events: job.events,
    everyDay(g) {
      // The player puts every card away each day, so the cards here are today's.
      cards += g.cards.length;
      eventCards += g.cards.filter((c) => c.kind === 'event').length;
      // Only letting go takes someone off the payroll; the player does it at a month end, after yesterday's look.
      const ids = new Set(g.employees.map((e) => e.id));
      for (const id of staff) if (!ids.has(id)) letGoDays.push(g.day - 1);
      staff = ids;
      for (const ev of g.events?.live ?? []) {
        if (ev.startDay > g.day) continue;
        seen.set(ev.id, { event: ev.event, startDay: ev.startDay, endDay: ev.endDay, turnDay: ev.turnDay });
      }
      const n = cutting(g).length;
      if (n > 0) downturnDays += 1;
      overlap = n > 1 ? overlap + 1 : 0;
      if (n > 1) overlapDays += 1;
      longestOverlap = Math.max(longestOverlap, overlap);
      if (g.day % B.daysPerMonth === 0) {
        cashTrail.push([g.day, Math.round(g.cash), g.employees.length]);
        if (cashTrail.length > 13) cashTrail.shift();
      }
    },
  });
  const bankrupt = s.ended?.reason === 'bankrupt';
  const years = s.yearReports.map((r) => r.profit);
  if (bankrupt && s.day % B.daysPerYear !== 0) years.push(s.cash - s.yearStart.cash);
  return {
    ...job,
    bankrupt,
    endDay: s.day,
    value: companyValue(s).total,
    worstYear: Math.min(...years),
    letGo: letGoDays.length,
    eventCards,
    cards,
    downturnDays,
    overlapDays,
    longestOverlap,
    cashTrail: bankrupt ? cashTrail : [],
    lastYear: bankrupt ? [...seen.values()].filter((e) => e.endDay > s.day - B.daysPerYear) : [],
    cuttingAtEnd: bankrupt ? cutting(s) : [],
    letGoDays,
  };
}

/**
 * The player whose events-off runs stand for `player`'s: one that differs only in how it lets staff go, which it
 * does only in a downturn, plays them exactly alike.
 */
function offAs(player: PlayerId): PlayerId {
  const entry = PLAYERS[player];
  return 'offAs' in entry ? entry.offAs : player;
}

/**
 * Every run of a check: each player, home port and seed, with events off and on (or only on, when the events-off
 * runs come from an earlier check: changing `B.events` doesn't change them).
 */
export function jobsFor(seeds: number, players: readonly PlayerId[] = Object.keys(PLAYERS) as PlayerId[],
  onlyOn = false): Job[] {
  const jobs: Job[] = [];
  for (const player of players) {
    for (const port of HOME_PORTS) {
      for (let seed = 1; seed <= seeds; seed++) {
        for (const events of [false, true]) {
          if ((onlyOn || offAs(player) !== player) && !events) continue;
          jobs.push({ player, port, seed, events });
        }
      }
    }
  }
  return jobs;
}

const pct = (n: number, of: number) => (of === 0 ? '–' : `${((100 * n) / of).toFixed(1)}%`);
const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.round(Math.abs(n)).toLocaleString('en-US')}`;

/** The value at the `q` quantile (0–1) of `xs`, by the nearest rank. */
function quantile(xs: readonly number[], q: number): number {
  if (xs.length === 0) return NaN;
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}
const median = (xs: readonly number[]) => quantile(xs, 0.5);

/** Pads a table's cells to their column's width. */
function table(rows: string[][]): string {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  const line = (r: string[]) => `| ${r.map((c, i) => c.padEnd(widths[i])).join(' | ')} |`;
  return [line(rows[0]), `|${widths.map((w) => '-'.repeat(w + 2)).join('|')}|`, ...rows.slice(1).map(line)].join('\n');
}

/** The off and on runs of one seed, for a player, a group of home ports. */
interface Pair { off: RunResult; on: RunResult }

function pairs(results: readonly RunResult[], player: PlayerId, ports: readonly HomePortId[]): Pair[] {
  const offPlayer = offAs(player);
  const key = (r: Job) => `${r.port} ${r.seed}`;
  const off = new Map(results.filter((r) => r.player === offPlayer && !r.events).map((r) => [key(r), r]));
  return results
    .filter((r) => r.player === player && r.events && ports.includes(r.port) && off.has(key(r)))
    .map((on) => ({ off: off.get(key(on))!, on }));
}

/** The bar (§12): no more bankruptcies with events on than off, plus 1 point. */
export function passesBar(ps: readonly Pair[]): boolean {
  const off = ps.filter((p) => p.off.bankrupt).length;
  const on = ps.filter((p) => p.on.bankrupt).length;
  return (100 * (on - off)) / ps.length <= 1;
}

const DOWNTURNS: readonly EventId[] = ['tariff', 'fuel', 'rateWar', 'pandemic'];

/** The bankruptcy table: for each player and home port, how many runs ended bankrupt with events off and on. */
function bankruptTable(results: readonly RunResult[], players: readonly PlayerId[], groups: Group[]): string {
  const rows = [['player', 'home', 'runs', 'bankrupt off', 'bankrupt on', 'on − off', 'only on', 'only off', 'bar']];
  for (const player of players) {
    for (const [name, ports] of groups) {
      const ps = pairs(results, player, ports);
      if (ps.length === 0) continue;
      const off = ps.filter((p) => p.off.bankrupt).length;
      const on = ps.filter((p) => p.on.bankrupt).length;
      const onlyOn = ps.filter((p) => p.on.bankrupt && !p.off.bankrupt).length;
      const onlyOff = ps.filter((p) => p.off.bankrupt && !p.on.bankrupt).length;
      rows.push([player, name, String(ps.length), `${off} (${pct(off, ps.length)})`, `${on} (${pct(on, ps.length)})`,
        `${((100 * (on - off)) / ps.length).toFixed(1)} pts`, String(onlyOn), String(onlyOff),
        passesBar(ps) ? 'pass' : 'FAIL']);
    }
  }
  return table(rows);
}

/** Final company value and the worst year, median and lowest tenth, events off and on. */
function valueTable(results: readonly RunResult[], players: readonly PlayerId[], groups: Group[]): string {
  const rows = [['player', 'home', 'value median off', 'on', 'change', 'value low tenth off', 'on', 'change',
    'worst year median off', 'on', 'worst year low tenth off', 'on']];
  const change = (a: number, b: number) => `${((100 * (b - a)) / Math.abs(a)).toFixed(1)}%`;
  for (const player of players) {
    for (const [name, ports] of groups) {
      const ps = pairs(results, player, ports);
      if (ps.length === 0) continue;
      const of = (on: boolean, k: 'value' | 'worstYear') => ps.map((p) => (on ? p.on : p.off)[k]);
      const [v0, v1, w0, w1] = [of(false, 'value'), of(true, 'value'), of(false, 'worstYear'), of(true, 'worstYear')];
      const [m0, m1, t0, t1] = [median(v0), median(v1), quantile(v0, 0.1), quantile(v1, 0.1)];
      rows.push([player, name, money(m0), money(m1), change(m0, m1), money(t0), money(t1), change(t0, t1),
        money(median(w0)), money(median(w1)), money(quantile(w0, 0.1)), money(quantile(w1, 0.1))]);
    }
  }
  return table(rows);
}

/** With events on: overlapping downturns, the cards a run brings and the staff let go. */
function lifeTable(results: readonly RunResult[], players: readonly PlayerId[], groups: Group[]): string {
  const rows = [['player', 'home', 'runs with 2+ downturns at once', 'days with 2+: median', 'p90', 'max',
    'longest stretch: median', 'max', 'days in a downturn: median', 'event cards: median', 'min', 'max',
    'all cards: median', 'let go: median', 'max']];
  for (const player of players) {
    for (const [name, ports] of groups) {
      const on = results.filter((r) => r.player === player && r.events && ports.includes(r.port));
      if (on.length === 0) continue;
      const f = (k: 'downturnDays' | 'eventCards' | 'cards' | 'letGo') => on.map((r) => r[k]);
      const overlapped = on.filter((r) => r.overlapDays > 0);
      const od = overlapped.map((r) => r.overlapDays);
      const ls = overlapped.map((r) => r.longestOverlap);
      rows.push([player, name, `${overlapped.length} (${pct(overlapped.length, on.length)})`,
        String(median(od) || 0), String(quantile(od, 0.9) || 0), String(Math.max(0, ...od)),
        String(median(ls) || 0), String(Math.max(0, ...ls)), String(median(f('downturnDays'))),
        String(median(f('eventCards'))), String(Math.min(...f('eventCards'))), String(Math.max(...f('eventCards'))),
        String(median(f('cards'))), String(median(f('letGo'))), String(Math.max(...f('letGo')))]);
    }
  }
  return table(rows);
}

/** One bankruptcy that happened only with events on: when, what was cutting, its last year of events and cash. */
function onlyOnLines({ off, on }: Pair): string[] {
  const events = on.lastYear.map((e) => `${e.event} ${e.startDay}–${e.endDay}` +
    (e.turnDay !== null ? ` (turns ${e.turnDay})` : ''));
  const trail = on.cashTrail.map(([d, c, n]) => `${d} ${money(c)} ${n}`);
  return [
    `- ${on.port} seed ${on.seed}: bankrupt on day ${on.endDay} (events off: completed, value ${money(off.value)}).`,
    `  - Downturns cutting that day: ${on.cuttingAtEnd.join(', ') || 'none'}. ` +
      `Let go on: ${on.letGoDays.join(', ') || 'nobody'}.`,
    `  - Events of its last year: ${events.join('; ') || 'none'}`,
    `  - Month ends (day, cash, staff): ${trail.join(' · ')}`,
  ];
}

type Group = [string, readonly HomePortId[]];

/** The report: the tables, then every bankruptcy that happened only with events on. */
export function report(results: readonly RunResult[]): string {
  const players = (Object.keys(PLAYERS) as PlayerId[]).filter((p) => results.some((r) => r.player === p));
  const groups: Group[] = [...HOME_PORTS.map((p): Group => [p, [p]]), ['all', HOME_PORTS]];
  const out = [
    '## Bankruptcies, events off and on (same seeds)', '', bankruptTable(results, players, groups), '',
    '## Final company value and the worst year (all runs, bankrupt ones included)', '',
    valueTable(results, players, groups), '',
    '## With events on: overlapping downturns, cards and letting go', '',
    'Overlap days and stretches are over the runs that had any overlap; a bankrupt run stops counting there.', '',
    lifeTable(results, players, groups), '',
    '## Bankruptcies only with events on', '',
  ];
  for (const player of players) {
    const only = pairs(results, player, HOME_PORTS).filter((p) => p.on.bankrupt && !p.off.bankrupt);
    // Which downturns had been cutting in the half-year before each of them.
    const behind = new Map<string, number>();
    for (const { on } of only) {
      const recent = new Set(on.lastYear.filter((e) => DOWNTURNS.includes(e.event) && e.endDay >= on.endDay - 180)
        .map((e) => e.event));
      const tag = recent.size === 0 ? 'no downturn' : [...recent].sort().join(' + ');
      behind.set(tag, (behind.get(tag) ?? 0) + 1);
    }
    const tally = [...behind].sort(([, a], [, b]) => b - a).map(([tag, n]) => `${tag}: ${n}`).join('; ');
    out.push(`### ${player}: ${only.length}`, '', `Downturns in the half-year before: ${tally || 'none'}`, '');
    for (const pair of only) out.push(...onlyOnLines(pair));
    out.push('');
  }
  return out.join('\n');
}
