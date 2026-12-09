import { B } from './balance';
import { billedSalaryOf, rentOf, salaryOf, salaryWindow, type EffectTable } from './effects';
import { addLog } from './log';
import { billSoftware, softwareMonthlyCost } from './software';
import type { DayRevenue, GameState } from './types';
import { upgradeMonthlyCost } from './upgrades';

/**
 * A month's salaries and rent at the rate `fx` shows (the day's effects at a month end, `nextDayEffects` on screen),
 * the open subscriptions' monthly bill and the acting upgrades' monthly costs. It looks forward: the month end pays
 * salaries for the days each salary effect actually acted (`monthEnd`).
 */
export function fixedMonthlyCosts(s: GameState, fx: EffectTable): { salaries: number; rent: number; software: number;
  upgrades: number; total: number } {
  const salaries = s.employees.reduce((sum, e) => sum + salaryOf(fx, e), 0);
  const rent = s.offices.reduce((sum, o) => sum + rentOf(fx, o), 0);
  const software = softwareMonthlyCost(s);
  const upgrades = upgradeMonthlyCost(s);
  return { salaries, rent, software, upgrades, total: salaries + rent + software + upgrades };
}

/** Books money received today in today's revenue entry: a customer's invoice paid, or local charges. */
export function addRevenue(s: GameState, source: 'invoices' | 'charges', amount: number): void {
  let today: DayRevenue | undefined = s.stats.revenue.at(-1);
  if (today?.day !== s.day) {
    today = { day: s.day, invoices: 0, charges: 0 };
    s.stats.revenue.push(today);
  }
  today[source] += amount;
}

/** Money received after day `since`, up to today: invoices paid, local charges and both together. */
export function revenueSince(s: GameState, since: number): { invoices: number; charges: number; total: number } {
  let invoices = 0;
  let charges = 0;
  for (const r of s.stats.revenue) {
    if (r.day <= since) continue;
    invoices += r.invoices;
    charges += r.charges;
  }
  return { invoices, charges, total: invoices + charges };
}

/** Revenue booked in the 30 days ending today (days `s.day - 29` to `s.day`) against this month's fixed costs. */
export function cashFlowPerMonth(
  s: GameState,
  fx: EffectTable,
): { revenue: number; salaries: number; rent: number; net: number } {
  const revenue = revenueSince(s, s.day - B.daysPerMonth).total;
  const { salaries, rent, total } = fixedMonthlyCosts(s, fx);
  return { revenue, salaries, rent, net: revenue - total };
}

/**
 * Pays salaries for the month's 30 days (`billedSalaryOf`: a policy such as Overtime for the days it acted), rent,
 * the month's software bill (`billSoftware`) and the upgrades' monthly costs. A month that ends with cash below zero
 * bankrupts the company, once.
 */
export function monthEnd(s: GameState, fx: EffectTable): void {
  const { rent, upgrades } = fixedMonthlyCosts(s, fx);
  const window = salaryWindow(s, s.day);
  const salaries = s.employees.reduce((sum, e) => sum + billedSalaryOf(window, e), 0);
  const software = billSoftware(s);
  s.cash -= salaries + rent + software + upgrades;
  s.yearTotals.salaries += salaries;
  s.yearTotals.rent += rent;
  s.yearTotals.software += software;
  s.yearTotals.upgrades += upgrades;
  addLog(s, 'info', { key: 'log.payroll', params: { amount: salaries + rent } });
  if (software > 0) addLog(s, 'info', { key: 'log.softwareBilled', params: { amount: software } });
  if (upgrades > 0) addLog(s, 'info', { key: 'log.upgradesBilled', params: { amount: upgrades } });
  if (s.cash >= 0 || s.ended) return;
  s.ended = { reason: 'bankrupt', day: s.day };
  if (!s.pauseReasons.includes('bankrupt')) s.pauseReasons.push('bankrupt');
  addLog(s, 'bad', { key: 'log.bankrupt' });
}
