import { B } from '../src/rules/balance';
import { TARGETS, type Target } from '../src/rules/balanceTargets';
import { nextDayEffects } from '../src/rules/effects';
import { fixedMonthlyCosts } from '../src/rules/money';
import { createGame } from '../src/rules/newGame';
import type { ProductId } from '../src/rules/catalog';
import type { DeptKey, GameState, YearReport } from '../src/rules/types';
// Named with `.js`: `./balance-check` alone would load the runner, `balance-check.mjs`.
import {
  checkFails, sampleMonth, simulateBalance, suiteYears, verdicts, type BalanceRun, type MonthSample,
} from './balance-check.js';

/** A month-end sample on `day`; cash and the GoFreight flag as given, else 5 months and off. */
const month = (day: number, perOperator: number, over: Partial<MonthSample> = {}): MonthSample =>
  ({ day, perOperator, cashMonths: 5, goFreight: false, ...over });

/** A hand-made run of `player` that finished, unless told otherwise. */
const run = (player: BalanceRun['player'], over: Partial<BalanceRun> = {}): BalanceRun =>
  ({ player, port: 'TPE', seed: 1, endDay: B.runDays, bankrupt: false, value: 0, months: [], suiteBill: [], years: [], ...over });

/** One of the targets, with any of its fields changed. */
const target = (id: string, over: Partial<Target> = {}): Target => ({ ...TARGETS.find((t) => t.id === id)!, ...over });

/** The row of one target, judged on `runs`. */
const rowOf = (runs: readonly BalanceRun[], t: Target) => verdicts(runs, [t])[0];

const year = (n: number, day = 30) => (n - 1) * B.daysPerYear + day;

describe('the balance check', () => {
  it("takes a run's figure for a year as the median of its samples, and the year's as the median over runs", () => {
    const runs = [
      run('spreadsheets', { months: [month(30, 10), month(60, 30), month(90, 20), month(year(2), 90)] }),
      run('spreadsheets', { months: [month(30, 40)] }),
      run('steady', { months: [month(30, 1000)] }),
    ];
    // The first run's year 1 is 20 (its year-2 sample is left out), the second's 40; the steady run isn't counted.
    expect(rowOf(runs, target('opsPlain', { years: [1, 1] }))).toMatchObject({ value: 30, worstYear: 1,
      verdict: 'pass' });
  });

  it('skips a year no run reached, and has nothing to say when no year was reached', () => {
    const runs = [run('steady', { bankrupt: true, endDay: 300, months: [month(30, 0, { cashMonths: 5 })] })];
    expect(rowOf(runs, target('cashEarly'))).toMatchObject({ value: 5, worstYear: 1, verdict: 'pass' });
    expect(rowOf(runs, target('cashMiddle'))).toMatchObject({ value: null, worstYear: null, verdict: 'n/a' });
  });

  it('reports the worst year of a target over several years, and misses when one year is outside', () => {
    const cash = (...byYear: number[]) =>
      [run('steady', { months: byYear.map((c, i) => month(year(i + 1), 0, { cashMonths: c })) })];
    const t = target('cashEarly', { years: [1, 3], min: 3, max: 9 });
    expect(rowOf(cash(5, 2, 8), t)).toMatchObject({ value: 2, worstYear: 2, verdict: 'miss' });
    // All inside: the worst is the one nearest an edge.
    expect(rowOf(cash(5, 8.5, 4), t)).toMatchObject({ value: 8.5, worstYear: 2, verdict: 'pass' });
  });

  it('counts only the months with GoFreight FMS and AI both acting for opsGoFreight, and misses with none', () => {
    const t = target('opsGoFreight', { years: [7, 7] });
    const both = { goFreight: true };
    const runs = [run('steady', { months: [month(year(7, 30), 200), month(year(7, 60), 120, both),
      month(year(7, 90), 100, both)] })];
    expect(rowOf(runs, t)).toMatchObject({ value: 110, worstYear: 7, verdict: 'pass' });

    const none = [run('steady', { months: [month(year(7), 200)] })];
    const row = rowOf(none, t);
    expect(row).toMatchObject({ value: null, verdict: 'n/a' });
    expect(checkFails([row])).toBe(true);
  });

  it('counts a run that ends on day 1080 as an early bankruptcy and one on day 1110 as a late one', () => {
    const runs = [
      run('steady', { bankrupt: true, endDay: 1080 }),
      run('steady', { bankrupt: true, endDay: 1110 }),
      run('steady'),
      run('steady'),
      run('spreadsheets', { bankrupt: true, endDay: 1500 }),
    ];
    expect(rowOf(runs, target('earlyBankrupt')).value).toBe(0.25);
    expect(rowOf(runs, target('lateBankrupt')).value).toBe(0.25);
    expect(rowOf(runs, target('plainFinishes')).value).toBe(1);
  });

  it("passes valueLead only when steady's median company value is higher than spreadsheets'", () => {
    const steady = [10, 30, 20].map((value) => run('steady', { value }));
    const t = target('valueLead');
    const equal = rowOf([...steady, ...[15, 25].map((value) => run('spreadsheets', { value }))], t);
    expect(equal).toMatchObject({ value: 0, verdict: 'miss' });
    const lower = rowOf([...steady, ...[5, 15].map((value) => run('spreadsheets', { value }))], t);
    expect(lower).toMatchObject({ value: 10, verdict: 'pass' });
    expect(rowOf(steady, t).verdict).toBe('n/a');
  });

  it("takes suiteBill as the median of every steady run's qualifying years", () => {
    const runs = [run('steady', { suiteBill: [0.01, 0.03] }), run('steady', { suiteBill: [0.02] }),
      run('spreadsheets', { suiteBill: [0.9] })];
    expect(rowOf(runs, target('suiteBill'))).toMatchObject({ value: 0.02, verdict: 'pass' });
  });

  it('reads agentShipment from the balance numbers: the lowest handling fee less the FMS and AI prices', () => {
    const { gofreightFms, gofreightAi } = B.software.products;
    expect(rowOf([], target('agentShipment')).value).toBe(B.handling.fee[0] - gofreightFms.price - gofreightAi.price);
  });

  it("fails the check on a missed must, but not on a missed aim or a report", () => {
    const runs = [run('steady', { months: [month(year(5), 0, { cashMonths: 40 })] })];
    const missed = (kind: Target['kind']) => verdicts(runs, [target('cashMiddle', { kind })]);
    expect(missed('aim')[0].verdict).toBe('miss');
    expect(checkFails(missed('aim'))).toBe(false);
    expect(checkFails(missed('report'))).toBe(false);
    expect(checkFails(missed('must'))).toBe(true);
  });

  it('plays a real run on Normal with events on, and samples it at every month end it played', () => {
    const games = new Set<string>();
    const r = simulateBalance({ player: 'steady', port: 'TPE', seed: 1 }, (g) => {
      games.add(`${g.mode} ${g.events === null ? 'events off' : 'events on'}`);
    });
    expect([...games]).toEqual(['normal events on']);
    const monthEnds = Math.floor(r.endDay / B.daysPerMonth);
    expect(monthEnds).toBeGreaterThan(0);
    expect(r.months.map((m) => m.day)).toEqual(Array.from({ length: monthEnds }, (_, i) => (i + 1) * B.daysPerMonth));
    for (const m of r.months) {
      expect(Number.isFinite(m.perOperator) && m.perOperator >= 0).toBe(true);
      expect(Number.isFinite(m.cashMonths)).toBe(true);
    }
    // This run buys the whole GoFreight suite, so it has GoFreight months and suite years.
    expect(r.months.some((m) => m.goFreight)).toBe(true);
    expect(r.suiteBill.length).toBeGreaterThan(0);
  }, 60_000);
});

/** A new Normal game on day `day`. */
function gameOn(day: number): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  s.day = day;
  return s;
}

/** Adds an employee to the home office's `dept`, paid `salary`. */
function addEmployee(s: GameState, dept: DeptKey, salary = 3000): void {
  s.employees.push({ ...s.employees[0], id: `e${s.employees.length + 100}`, dept, isOwner: false, salary });
}

/** A subscription to `productId`, bought on `startDay` and ended on `endDay` (null: still on). */
const sub = (productId: ProductId, startDay: number, endDay: number | null = null) =>
  ({ productId, startDay, endDay, replaces: null });

describe('a month-end sample', () => {
  it('counts the deliveries of the last 30 days only, per Operations employee', () => {
    const s = gameOn(300);
    // Day 270 is 30 days ago, so it belongs to the month before.
    s.stats.delivered = [{ day: 240, count: 50, sold: 50 }, { day: 270, count: 100, sold: 100 },
      { day: 271, count: 3, sold: 3 }, { day: 300, count: 5, sold: 5 }];
    addEmployee(s, 'ops');
    addEmployee(s, 'ops');
    addEmployee(s, 'accounting');
    addEmployee(s, 'sales');
    expect(sampleMonth(s)).toMatchObject({ day: 300, perOperator: 4 });
  });

  it('divides by 1 when Operations has nobody', () => {
    const s = gameOn(300);
    s.stats.delivered = [{ day: 280, count: 6, sold: 6 }];
    addEmployee(s, 'accounting');
    expect(sampleMonth(s).perOperator).toBe(6);
  });

  it("measures cash in months of the Money panel's fixed costs: salaries, rent, software and upgrades", () => {
    const s = gameOn(300);
    s.cash = 123_456;
    addEmployee(s, 'ops', 4000);
    s.subscriptions.push(sub('gofreightFms', 100));
    s.upgrades.push({ upgradeId: 'website', officeId: s.offices[0].id, level: 1, startDay: 100, endDay: null });
    // Software is priced per shipment: a month with deliveries has a bill.
    s.stats.delivered.push({ day: 290, count: 3, sold: 2 });
    const costs = fixedMonthlyCosts(s, nextDayEffects(s));
    // Each part is in the total, so leaving one out would change the figure.
    for (const part of [costs.salaries, costs.rent, costs.software, costs.upgrades]) expect(part).toBeGreaterThan(0);
    expect(sampleMonth(s).cashMonths).toBe(s.cash / costs.total);
  });

  it('flags GoFreight only on a day both GoFreight FMS and AI acted', () => {
    const flag = (...subs: ReturnType<typeof sub>[]) => {
      const s = gameOn(300);
      s.subscriptions = subs;
      return sampleMonth(s).goFreight;
    };
    expect(flag(sub('gofreightFms', 100), sub('gofreightAi', 299))).toBe(true);
    expect(flag(sub('gofreightFms', 100), sub('gofreightAi', 100, 300))).toBe(true);
    // Bought today, it acts from tomorrow; ended yesterday, it no longer acts.
    expect(flag(sub('gofreightFms', 100), sub('gofreightAi', 300))).toBe(false);
    expect(flag(sub('gofreightFms', 100), sub('gofreightAi', 100, 299))).toBe(false);
    expect(flag(sub('gofreightFms', 100), sub('gofreightRms', 100))).toBe(false);
    expect(flag(sub('gofreightAi', 100), sub('gofreightRms', 100), sub('legacyFms', 100))).toBe(false);
  });
});

describe("suiteBill's years", () => {
  /** A year's report with only its revenue and software bill filled in. */
  const report = (year: number, revenue: number, software: number): YearReport => ({ year, revenue, software,
    salaries: 0, rent: 0, fees: 0, hiring: 0, expansion: 0, upgrades: 0, profit: 0, cashStart: 0, cashEnd: 0,
    quotesWon: 0, quotesLost: 0, shipmentsDelivered: 0, staffEnd: 0, raises: null });

  it('counts a year only when all three GoFreight products acted on every day of it', () => {
    const s = gameOn(0);
    s.subscriptions = [
      sub('gofreightFms', 0),
      // Year 2: AI ends on day 400 and its replacement, bought that day too late to act, starts on day 401.
      sub('gofreightAi', 0, 400), sub('gofreightAi', 401),
      // Year 3: RMS stops acting after day 1000.
      sub('gofreightRms', 0, 1000),
    ];
    const years = suiteYears();
    for (let day = 1; day <= 4 * B.daysPerYear; day++) {
      s.day = day;
      years.see(s);
    }
    const reports = [report(1, 1000, 50), report(2, 1000, 60), report(3, 1000, 70), report(4, 1000, 80)];
    // Year 4 has every day but RMS on none of them.
    expect(years.shares(reports)).toEqual([0.05]);
  });

  it("leaves out a year it didn't follow and a year with no revenue", () => {
    const s = gameOn(0);
    s.subscriptions = [sub('gofreightFms', 0), sub('gofreightAi', 0), sub('gofreightRms', 0)];
    const years = suiteYears();
    for (let day = 1; day <= 2 * B.daysPerYear; day++) {
      s.day = day;
      years.see(s);
    }
    expect(years.shares([report(1, 0, 50), report(2, 1000, 60), report(3, 1000, 70)])).toEqual([0.06]);
  });
});
