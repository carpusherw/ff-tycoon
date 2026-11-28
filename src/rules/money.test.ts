import { B } from './balance';
import { foldEffects, nextDayEffects, rentOf, type EffectTable } from './effects';
import { newId } from './ids';
import { addRevenue, cashFlowPerMonth, fixedMonthlyCosts, monthEnd, revenueSince } from './money';
import { createGame } from './newGame';
import type { GameState } from './types';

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
    s.day = 10;
    s.upgrades.push({ upgradeId: 'overtime', officeId: null, level: 1, startDay: 10, endDay: null });
    expect(B.upgrades.overtime.salaryMul).toBe(1.1);
    // The owner's salary of 0 stays 0.
    expect(cashFlowPerMonth(s, nextDayEffects(s))).toMatchObject({ salaries: 3300, rent: 2000 });

    s.day = 30;
    const cash = s.cash;
    expect(fixedMonthlyCosts(s, fx(s))).toEqual({ salaries: 3300, rent: 2000, software: 0, upgrades: 0, total: 5300 });
    monthEnd(s, fx(s));
    expect(s.cash).toBe(cash - 5300);
    expect(s.yearTotals.salaries).toBe(3300);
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
