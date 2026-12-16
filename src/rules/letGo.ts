import { salaryOf, type EffectTable } from './effects';
import { addLog } from './log';
import type { Employee, GameState, Result } from './types';
import { unassignAll } from './work';

/** What letting someone go costs: one month of their salary as the stats card shows it, policies included. */
export function letGoCost(fx: EffectTable, e: Employee): number {
  return salaryOf(fx, e);
}

/**
 * Anyone but the owner can be let go, even with too little cash. Not while a hiring session is open, as its hired
 * slots point at the people it hired.
 */
export function canLetGo(s: GameState, employeeId: string): Result {
  const e = s.employees.find((x) => x.id === employeeId);
  if (!e || e.isOwner || s.hiring) return { ok: false, reason: 'error.cantLetGo' };
  return { ok: true };
}

/**
 * Lets an employee go (§8): pays `letGoCost`, counted as salaries in the year's figures, even below zero cash; their
 * open tasks go back to the queue with the progress made. From then on the month end no longer bills them.
 */
export function letGo(s: GameState, fx: EffectTable, employeeId: string): Result {
  const check = canLetGo(s, employeeId);
  if (!check.ok) return check;
  const e = s.employees.find((x) => x.id === employeeId)!;
  const cost = letGoCost(fx, e);
  s.cash -= cost;
  s.yearTotals.salaries += cost;
  unassignAll(s, e.id);
  s.employees = s.employees.filter((x) => x !== e);
  addLog(s, 'info', { key: 'log.letGo', params: { name: e.name, amount: cost } });
  return { ok: true };
}
