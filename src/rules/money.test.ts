import { B } from './balance';
import { recordDelivery } from './chain';
import { foldEffects, nextDayEffects, rentOf, type EffectTable } from './effects';
import { newId } from './ids';
import { addRevenue, cashFlowPerMonth, fixedMonthlyCosts, monthEnd, revenueSince } from './money';
import { createGame } from './newGame';
import { pruneState } from './prune';
import { softwareMonthlyCost, subscribe } from './software';
import { stepDay } from './step';
import type { GameState } from './types';
import { setPolicy } from './upgrades';
import { recordYearReport } from './yearReport';
import { noGrowth } from './testStaff';

/** Today's effects, as the daily loop folds them. */
const fx = (s: GameState): EffectTable => foldEffects(s, s.day);

function gameWithHire(salary: number): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  s.employees.push({
    id: newId(s, 'e'),
    name: 'Test Hire',
    officeId: s.offices[0].id,
    dept: 'ops',
    isOwner: false,
    salary,
    hiredDay: 0,
    speed: 1,
    capacity: 3,
    winRate: 0.4,
    ...noGrowth(salary),
  });
  return s;
}

describe('money', () => {
  it('month end pays salaries and rent', () => {
    const s = gameWithHire(3000);
    s.day = 30;
    const cash = s.cash;
    expect(fixedMonthlyCosts(s, fx(s))).toEqual({ salaries: 3000, rent: 2000, software: 0, upgrades: 0, total: 5000 });

    monthEnd(s, fx(s));
    expect(s.cash).toBe(cash - 5000);
    expect(s.ended).toBeNull();
    expect(s.pauseReasons).toEqual([]);
    expect(s.log[0]).toEqual({ day: 30, tone: 'info', msg: { key: 'log.payroll', params: { amount: 5000 } } });
  });

  it('cash flow per month nets revenue against costs', () => {
    const s = gameWithHire(3000);
    s.day = 60;
    // The window is the 30 days ending today: at day 60, day 31 is inside and day 30 is not.
    s.stats.revenue.push(
      { day: 30, invoices: 9999, charges: 0 },
      { day: 31, invoices: 4000, charges: 1000 },
      { day: 60, invoices: 3000, charges: 0 },
    );
    expect(cashFlowPerMonth(s, fx(s))).toEqual({ revenue: 8000, salaries: 3000, rent: 2000, net: 3000 });
  });

  it('books revenue in one entry per day, invoices and local charges apart', () => {
    const s = gameWithHire(3000);
    s.day = 5;
    addRevenue(s, 'invoices', 1200);
    addRevenue(s, 'charges', 300);
    addRevenue(s, 'invoices', 800);
    s.day = 7;
    addRevenue(s, 'charges', 450);
    expect(s.stats.revenue).toEqual([
      { day: 5, invoices: 2000, charges: 300 },
      { day: 7, invoices: 0, charges: 450 },
    ]);
    expect(revenueSince(s, 4)).toEqual({ invoices: 2000, charges: 750, total: 2750 });
    expect(revenueSince(s, 5)).toEqual({ invoices: 0, charges: 450, total: 450 });
  });

  it('bankrupt when cash ends the month below zero', () => {
    const s = gameWithHire(3000);
    s.day = 30;
    s.cash = 4999;

    monthEnd(s, fx(s));
    expect(s.cash).toBe(-1);
    expect(s.ended).toEqual({ reason: 'bankrupt', day: 30 });
    expect(s.pauseReasons.filter((r) => r === 'bankrupt')).toHaveLength(1);
    expect(s.log[0]).toEqual({ day: 30, tone: 'bad', msg: { key: 'log.bankrupt' } });

    s.day = 60;
    monthEnd(s, fx(s));
    expect(s.ended).toEqual({ reason: 'bankrupt', day: 30 });
    expect(s.pauseReasons.filter((r) => r === 'bankrupt')).toHaveLength(1);
  });

  it('zero cash is not bankrupt', () => {
    const s = gameWithHire(3000);
    s.day = 30;
    s.cash = 5000;

    monthEnd(s, fx(s));
    expect(s.cash).toBe(0);
    expect(s.ended).toBeNull();
    expect(s.pauseReasons).toEqual([]);
  });

  it('overtime raises salaries 10% at the month end and in cash flow', () => {
    const s = gameWithHire(3000);
    s.upgrades.push({ upgradeId: 'overtime', officeId: null, level: 1, startDay: 0, endDay: null });
    expect(B.upgrades.overtime.salaryMul).toBe(1.1);
    s.day = 10;
    // The owner's salary of 0 stays 0.
    expect(cashFlowPerMonth(s, nextDayEffects(s))).toMatchObject({ salaries: 3300, rent: 2000 });

    s.day = 30;
    const cash = s.cash;
    expect(fixedMonthlyCosts(s, fx(s))).toEqual({ salaries: 3300, rent: 2000, software: 0, upgrades: 0, total: 5300 });
    monthEnd(s, fx(s));
    expect(s.cash).toBe(cash - 5300);
    expect(s.yearTotals.salaries).toBe(3300);
  });

  it('overtime switched off the day before month end still pays its surcharge for the days it was on', () => {
    const s = gameWithHire(3000);
    expect(setPolicy(s, 'overtime', true)).toEqual({ ok: true });
    // Switched off on day 29, it acted on days 1 to 29 of the month.
    s.day = 29;
    expect(setPolicy(s, 'overtime', false)).toEqual({ ok: true });
    s.stats.revenue.push({ day: 20, invoices: 9000, charges: 0 });
    // The Money panel on day 29 shows the coming payroll: 29 days that had it, and day 30 without.
    const panel = fixedMonthlyCosts(s, nextDayEffects(s));
    expect(panel.salaries).toBe(3290);
    expect(cashFlowPerMonth(s, nextDayEffects(s))).toEqual({ revenue: 9000, salaries: 3290, rent: 2000,
      net: 9000 - 3290 - 2000 });
    s.day = 30;
    const cash = s.cash;
    monthEnd(s, fx(s));
    // 3000 × (1 + 0.1 × 29 ÷ 30), as the panel said.
    expect(s.yearTotals.salaries).toBe(3290);
    expect(s.cash).toBe(cash - panel.total);
    expect(s.log[0].msg).toEqual({ key: 'log.payroll', params: { amount: 3290 + 2000 } });
    // From the month end on, the panel shows the next month: overtime is off for all of it.
    expect(fixedMonthlyCosts(s, nextDayEffects(s)).salaries).toBe(3000);

    // A save reloaded before the month end still has the record to bill it from.
    const reloaded = gameWithHire(3000);
    expect(setPolicy(reloaded, 'overtime', true)).toEqual({ ok: true });
    reloaded.day = 1;
    expect(setPolicy(reloaded, 'overtime', false)).toEqual({ ok: true });
    reloaded.day = 29;
    pruneState(reloaded);
    reloaded.day = 30;
    monthEnd(reloaded, fx(reloaded));
    expect(reloaded.yearTotals.salaries).toBe(3010);
  });

  it("switched on the day before month end pays one day's surcharge", () => {
    const s = gameWithHire(3000);
    s.day = 29;
    expect(setPolicy(s, 'overtime', true)).toEqual({ ok: true });
    // The Money panel on day 29: one day of it is coming before the month end.
    const panel = fixedMonthlyCosts(s, nextDayEffects(s));
    expect(panel.salaries).toBe(3010);
    expect(cashFlowPerMonth(s, nextDayEffects(s)).net).toBe(-3010 - 2000);
    s.day = 30;
    const cash = s.cash;
    monthEnd(s, fx(s));
    // 3000 × (1 + 0.1 × 1 ÷ 30), as the panel said.
    expect(s.yearTotals.salaries).toBe(3010);
    expect(s.cash).toBe(cash - panel.total);
    expect(fixedMonthlyCosts(s, nextDayEffects(s)).salaries).toBe(3300);
    // The next month it acts every day.
    s.day = 60;
    monthEnd(s, fx(s));
    expect(s.yearTotals.salaries).toBe(3010 + 3300);
  });

  it('profit still equals the change in cash with overtime switched on and off mid-month', () => {
    const s = gameWithHire(3000);
    s.cash += 100000;
    s.stats.revenue.push({ day: 5, invoices: 100000, charges: 0 });
    const switches = new Map([[12, true], [47, false], [75, true], [89, false], [90, true], [91, false], [149, true],
      [200, false]]);
    let shown = 0;
    for (let day = 1; day <= B.daysPerYear; day++) {
      s.day = day;
      if (day % B.daysPerMonth === 0) {
        const paid = s.yearTotals.salaries;
        monthEnd(s, fx(s));
        // Each month end takes what the Money panel showed the day before.
        expect(s.yearTotals.salaries - paid).toBe(shown);
        pruneState(s);
      }
      const on = switches.get(day);
      if (on !== undefined) expect(setPolicy(s, 'overtime', on)).toEqual({ ok: true });
      shown = fixedMonthlyCosts(s, nextDayEffects(s)).salaries;
    }
    recordYearReport(s);
    const [r] = s.yearReports;
    // Acting days: 13-47 (35), 76-89 (14), 91 (1), 150-200 (51); each pays a tenth of a day's salary of 100.
    expect(r.salaries).toBe(12 * 3000 + (35 + 14 + 1 + 51) * 10);
    expect(r.profit).toBe(r.revenue - r.salaries - r.rent - r.software - r.fees - r.hiring - r.expansion - r.upgrades);
    expect(r.profit).toBe(r.cashEnd - r.cashStart);
  });

  it("the software row is the open products' price × the last 30 days' shipments, as softwareMonthlyCost says", () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'easy' });
    expect(subscribe(s, 'gofreightFms')).toEqual({ ok: true });
    expect(subscribe(s, 'gofreightRms')).toEqual({ ok: true });
    s.day = 40;
    for (let i = 0; i < 3; i++) recordDelivery(s, 'sale');
    recordDelivery(s, 'handling');
    s.day = 50;
    const { gofreightFms, gofreightRms } = B.software.products;
    const costs = fixedMonthlyCosts(s, nextDayEffects(s));
    expect(costs.software).toBe(softwareMonthlyCost(s));
    expect(costs.software).toBe(gofreightFms.price * 4 + gofreightRms.price * 3);
    expect(costs.total).toBe(costs.salaries + costs.rent + costs.software + costs.upgrades);
  });

  it("the year's last month end pays the old salaries, the next one the raised ones", () => {
    const s = gameWithHire(3000);
    s.cash = 1_000_000;
    s.yearStart.cash = s.cash;
    const payroll = (day: number) =>
      s.log.find((l) => l.day === day && l.msg.key === 'log.payroll')!.msg.params!.amount;

    while (s.day < B.daysPerYear - 1) stepDay(s);
    const before = fixedMonthlyCosts(s, nextDayEffects(s));
    expect(before.salaries).toBe(3000);
    stepDay(s);
    expect(payroll(B.daysPerYear)).toBe(before.salaries + before.rent);

    // The year's report keeps the salaries it paid, and its profit is still the change in cash.
    const [r] = s.yearReports;
    expect(r.salaries).toBe(12 * 3000);
    expect(r.profit).toBe(r.cashEnd - r.cashStart);
    expect(r.raises).toMatchObject({ total: 60, topAmount: 60 });

    // From the first day of the new year the Money panel shows the new salary.
    const after = fixedMonthlyCosts(s, nextDayEffects(s));
    expect(after.salaries).toBe(3060);
    while (s.day < B.daysPerYear + B.daysPerMonth - 1) stepDay(s);
    const next = fixedMonthlyCosts(s, nextDayEffects(s));
    stepDay(s);
    expect(payroll(B.daysPerYear + B.daysPerMonth)).toBe(3060 + next.rent);
    expect(s.yearTotals.salaries).toBe(3060);
  });

  it("a cheaper building cuts that office's rent by 25%", () => {
    const s = gameWithHire(3000);
    s.offices.push({ id: 'o2', portId: 'SIN', regionId: 'SG', rent: 3000 });
    s.upgrades.push({ upgradeId: 'cheaperBuilding', officeId: 'o2', level: 1, startDay: 0, endDay: null });
    s.day = 30;
    expect(rentOf(fx(s), s.offices[0])).toBe(2000);
    expect(rentOf(fx(s), s.offices[1])).toBe(2250);
    expect(fixedMonthlyCosts(s, fx(s))).toEqual({ salaries: 3000, rent: 4250, software: 0, upgrades: 0, total: 7250 });
    const cash = s.cash;
    monthEnd(s, fx(s));
    expect(s.cash).toBe(cash - 7250);
    expect(s.yearTotals.rent).toBe(4250);
  });
});
