/**
 * The balance check (design §14, Balance): `npm run balance` plays whole games on Normal with events on, for every
 * home port and seed, and judges each target of `balanceTargets.ts` on them. `balance-check.mjs` spreads the runs over
 * several processes and hands the results to `verdicts` and `report` here.
 */
import { B } from '../src/rules/balance';
import { TARGETS, type Target } from '../src/rules/balanceTargets';
import type { GoFreightId, ProductId } from '../src/rules/catalog';
import { deliveredSince } from '../src/rules/chain';
import { companyValue } from '../src/rules/score';
import { pricePerShipment } from '../src/rules/software';
import type { GameState, YearReport } from '../src/rules/types';
import type { HomePortId } from '../src/rules/world';
import { carefulRun, monthlyCosts } from './save-fixtures';
import { PLAYERS, type PlayerId } from './survival-players';

/** The players the check plays unless told otherwise. */
export const BALANCE_PLAYERS: readonly PlayerId[] = ['steady', 'spreadsheets', 'fast'];

export interface BalanceJob { player: PlayerId; port: HomePortId; seed: number }

/**
 * A run at a month end: deliveries in the last 30 days per operator (at least 1), the top bar's figure; cash in months
 * of fixed costs; whether GoFreight FMS and AI both acted that day.
 */
export interface MonthSample { day: number; perOperator: number; cashMonths: number; goFreight: boolean }

export interface BalanceRun extends BalanceJob {
  bankrupt: boolean;
  endDay: number;
  /** Company value (§15) on the last day. */
  value: number;
  months: MonthSample[];
  /** The software bill ÷ revenue of each year in which all three GoFreight products acted every day. */
  suiteBill: number[];
  /** Each year's report with the offices open at its end, for reading a run: no target is measured on it. */
  years: (YearReport & { offices: number })[];
}

const GOFREIGHT: readonly GoFreightId[] = ['gofreightFms', 'gofreightRms', 'gofreightAi'];

/** The last day of the first three years: a bankruptcy up to it is early, after it late. */
const EARLY_END = 3 * B.daysPerYear;

/** The year (from 1) day `day` is in. */
const yearOf = (day: number) => Math.ceil(day / B.daysPerYear);

/** The products whose subscription acts on the day just played: bought before it, and not ended before it. */
function acting(s: GameState): Set<ProductId> {
  return new Set(s.subscriptions
    .filter((sub) => sub.startDay < s.day && (sub.endDay === null || s.day <= sub.endDay))
    .map((sub) => sub.productId));
}

/** The month-end sample of the day just played. */
export function sampleMonth(s: GameState): MonthSample {
  const on = acting(s);
  const operators = s.employees.filter((e) => e.dept === 'ops').length;
  return {
    day: s.day,
    perOperator: deliveredSince(s, s.day - B.daysPerMonth) / Math.max(1, operators),
    cashMonths: s.cash / monthlyCosts(s),
    goFreight: on.has('gofreightFms') && on.has('gofreightAi'),
  };
}

/**
 * Follows a run day by day for `suiteBill`: `see` each day just played, then `shares` gives the software bill ÷
 * revenue of each reported year in which all three GoFreight products acted on every day (and there was revenue).
 * Followed day by day because subscriptions that ended long ago are pruned from the state.
 */
export function suiteYears() {
  const seen = new Set<number>();
  // The years with a day on which some GoFreight product wasn't acting.
  const gaps = new Set<number>();
  return {
    see(s: GameState): void {
      seen.add(yearOf(s.day));
      const on = acting(s);
      if (!GOFREIGHT.every((id) => on.has(id))) gaps.add(yearOf(s.day));
    },
    shares(reports: readonly YearReport[]): number[] {
      return reports.filter((r) => seen.has(r.year) && !gaps.has(r.year) && r.revenue > 0)
        .map((r) => r.software / r.revenue);
    },
  };
}

/** Plays one whole run and samples it at every month end; `watch`, if given, sees the state after each day. */
export function simulateBalance(job: BalanceJob, watch?: (s: GameState) => void): BalanceRun {
  const months: MonthSample[] = [];
  const offices = new Map<number, number>();
  const suite = suiteYears();
  const s = carefulRun(job.seed, job.port, B.runDays, {
    ...PLAYERS[job.player].opts,
    events: true,
    everyDay(g) {
      watch?.(g);
      suite.see(g);
      offices.set(yearOf(g.day), g.offices.length);
      if (g.day % B.daysPerMonth === 0) months.push(sampleMonth(g));
    },
  });
  return {
    ...job,
    bankrupt: s.ended?.reason === 'bankrupt',
    endDay: s.day,
    value: companyValue(s).total,
    months,
    suiteBill: suite.shares(s.yearReports),
    years: s.yearReports.map((r) => ({ ...r, offices: offices.get(r.year) ?? s.offices.length })),
  };
}

/** A GoFreight product's price per shipment as the check weighs it against an agent's handling fee; it never rises. */
export const softwarePrice = (id: GoFreightId) => pricePerShipment(id, 1);

/** The middle value of `xs`, or the mean of the two middle ones; NaN when there are none. */
export function median(xs: readonly number[]): number {
  if (xs.length === 0) return NaN;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** How far inside its bounds a value is, in the target's own unit: below 0 is outside. */
function margin(t: Target, v: number): number {
  return Math.min(t.min === null ? Infinity : v - t.min, t.max === null ? Infinity : t.max - v);
}

const passes = (t: Target, v: number) => (t.strict ? margin(t, v) > 0 : margin(t, v) >= 0);

/** A measure: one value over whole games, or one for each year a run reached. */
type Measured = { value: number } | { years: Map<number, number> } | null;

/**
 * Each year of the target's: for each of its player's runs, the median of that year's samples that `pick` reads (null
 * leaves a sample out); then the median over the runs that have one. A year no run reached is left out.
 */
function yearly(runs: readonly BalanceRun[], t: Target, pick: (m: MonthSample) => number | null): Measured {
  const [first, last] = t.years!;
  const mine = runs.filter((r) => r.player === t.player);
  const years = new Map<number, number>();
  for (let y = first; y <= last; y++) {
    const figures = mine.flatMap((r) => {
      const xs = r.months.filter((m) => yearOf(m.day) === y).map(pick).filter((x) => x !== null);
      return xs.length > 0 ? [median(xs)] : [];
    });
    if (figures.length > 0) years.set(y, median(figures));
  }
  return { years };
}

/** The share of the player's runs that went bankrupt early (by day 1080) or late; null with no runs. */
function bankruptShare(runs: readonly BalanceRun[], player: Target['player'], early: boolean): Measured {
  const mine = runs.filter((r) => r.player === player);
  if (mine.length === 0) return null;
  const sunk = mine.filter((r) => r.bankrupt && (r.endDay <= EARLY_END) === early);
  return { value: sunk.length / mine.length };
}

/** A median that is null where there is nothing to take it of. */
const medianOf = (xs: readonly number[]): Measured => (xs.length === 0 ? null : { value: median(xs) });

const valuesOf = (runs: readonly BalanceRun[], player: PlayerId) =>
  runs.filter((r) => r.player === player).map((r) => r.value);

/** How each target is measured, by its id. */
const MEASURES: Record<string, (runs: readonly BalanceRun[], t: Target) => Measured> = {
  opsPlain: (runs, t) => yearly(runs, t, (m) => m.perOperator),
  opsGoFreight: (runs, t) => yearly(runs, t, (m) => (m.goFreight ? m.perOperator : null)),
  cashEarly: (runs, t) => yearly(runs, t, (m) => m.cashMonths),
  cashMiddle: (runs, t) => yearly(runs, t, (m) => m.cashMonths),
  cashEnd: (runs, t) => yearly(runs, t, (m) => m.cashMonths),
  earlyBankrupt: (runs, t) => bankruptShare(runs, t.player, true),
  lateBankrupt: (runs, t) => bankruptShare(runs, t.player, false),
  plainFinishes: (runs, t) => bankruptShare(runs, t.player, false),
  fastLate: (runs, t) => bankruptShare(runs, t.player, false),
  valueLead: (runs) => {
    const [steady, plain] = [valuesOf(runs, 'steady'), valuesOf(runs, 'spreadsheets')];
    return steady.length === 0 || plain.length === 0 ? null : { value: median(steady) - median(plain) };
  },
  suiteBill: (runs, t) => medianOf(runs.filter((r) => r.player === t.player).flatMap((r) => r.suiteBill)),
  agentShipment: () => ({ value: B.handling.fee[0] - softwarePrice('gofreightFms') - softwarePrice('gofreightAi') }),
};

/**
 * A target judged: its value (over several years, its worst year's: the one furthest outside, or nearest an edge),
 * that year, and the verdict. With no data it is `n/a`.
 */
export interface Verdict { target: Target; value: number | null; worstYear: number | null;
  verdict: 'pass' | 'miss' | 'n/a' }

/** Judges every target on the runs. A target over several years passes when every year it has passes. */
export function verdicts(runs: readonly BalanceRun[], targets: readonly Target[] = TARGETS): Verdict[] {
  return targets.map((target) => {
    const measure = MEASURES[target.id];
    if (!measure) throw new Error(`no measure for the target ${target.id}`);
    const m = measure(runs, target);
    if (m === null || ('years' in m && m.years.size === 0)) {
      return { target, value: null, worstYear: null, verdict: 'n/a' };
    }
    if ('value' in m) {
      return { target, value: m.value, worstYear: null, verdict: passes(target, m.value) ? 'pass' : 'miss' };
    }
    const [worstYear, value] = [...m.years].reduce((a, b) => (margin(target, b[1]) < margin(target, a[1]) ? b : a));
    const verdict = [...m.years.values()].every((v) => passes(target, v)) ? 'pass' : 'miss';
    return { target, value, worstYear, verdict };
  });
}

/** Whether the check fails: a `must` that missed or has no data. */
export const checkFails = (rows: readonly Verdict[]) =>
  rows.some((r) => r.target.kind === 'must' && r.verdict !== 'pass');

/** A measured number: a share to three decimals, a count of months or shipments to one, a large one whole. */
function show(n: number): string {
  const sign = n < 0 ? '−' : '';
  const a = Math.abs(n);
  const digits = a >= 100 ? 0 : a >= 1 ? 1 : 3;
  return `${sign}${a.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** A target's bounds as a reader would write them. */
function bounds(t: Target): string {
  const n = (x: number) => `${x < 0 ? '−' : ''}${Number(Math.abs(x).toFixed(4))}`;
  if (t.min !== null && t.max !== null) return `${n(t.min)} … ${n(t.max)}`;
  if (t.min !== null) return `${t.strict ? '>' : '≥'} ${n(t.min)}`;
  if (t.max !== null) return `${t.strict ? '<' : '≤'} ${n(t.max)}`;
  return '–';
}

/** Pads a table's cells to their column's width. */
function table(rows: string[][]): string {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  const line = (r: string[]) => `| ${r.map((c, i) => c.padEnd(widths[i])).join(' | ')} |`;
  return [line(rows[0]), `|${widths.map((w) => '-'.repeat(w + 2)).join('|')}|`, ...rows.slice(1).map(line)].join('\n');
}

/** The report: how many runs each player played, then one row per target. */
export function report(runs: readonly BalanceRun[], rows: readonly Verdict[]): string {
  const players = [...new Set(runs.map((r) => r.player))];
  const counts = players.map((p) => `${p} ${runs.filter((r) => r.player === p).length}`).join(', ');
  const years = ({ years: y }: Target) =>
    (y === null ? '' : y[0] === y[1] ? `, year ${y[0]}` : `, years ${y[0]}–${y[1]}`);
  const lines = [['id', 'player', 'value', 'worst year', 'target', 'kind', 'verdict'], ...rows.map((r) => [
    r.target.id,
    r.target.id === 'valueLead' ? 'steady − spreadsheets' : r.target.player ?? '–',
    r.value === null ? '–' : show(r.value),
    r.worstYear === null ? '–' : String(r.worstYear),
    `${bounds(r.target)}${years(r.target)}`,
    r.target.kind,
    r.verdict,
  ])];
  const failed = checkFails(rows);
  return [`Runs: ${counts || 'none'}`, '', table(lines), '',
    failed ? 'The check fails: a must missed.' : 'Every must passes.'].join('\n');
}
