import { B } from '../src/rules/balance';
import { TARGETS, type Target } from '../src/rules/balanceTargets';
// Named with `.js`: `./balance-check` alone would load the runner, `balance-check.mjs`.
import { checkFails, simulateBalance, verdicts, type BalanceRun, type MonthSample } from './balance-check.js';

/** A month-end sample on `day`; cash and the GoFreight flag as given, else 5 months and off. */
const month = (day: number, perOperator: number, over: Partial<MonthSample> = {}): MonthSample =>
  ({ day, perOperator, cashMonths: 5, goFreight: false, ...over });

/** A hand-made run of `player` that finished, unless told otherwise. */
const run = (player: BalanceRun['player'], over: Partial<BalanceRun> = {}): BalanceRun =>
  ({ player, port: 'TPE', seed: 1, endDay: B.runDays, bankrupt: false, value: 0, months: [], suiteBill: [], ...over });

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

  it('samples a real run at every month end it played', () => {
    const r = simulateBalance({ player: 'steady', port: 'TPE', seed: 1 });
    const monthEnds = Math.floor(r.endDay / B.daysPerMonth);
    expect(monthEnds).toBeGreaterThan(0);
    expect(r.months.map((m) => m.day)).toEqual(Array.from({ length: monthEnds }, (_, i) => (i + 1) * B.daysPerMonth));
    for (const m of r.months) {
      expect(Number.isFinite(m.perOperator) && m.perOperator >= 0).toBe(true);
      expect(Number.isFinite(m.cashMonths)).toBe(true);
    }
  }, 60_000);
});
