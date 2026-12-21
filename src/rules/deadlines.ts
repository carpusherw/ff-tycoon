import { B } from './balance';
import { customerName, customersById, loseQuote, shipmentsById } from './chain';
import { lateFeeOf, type EffectTable } from './effects';
import { addLog } from './log';
import type { GameState, Task } from './types';

/**
 * Applies the penalty for every task past its deadline that hasn't been penalised yet:
 * an expired quote is lost, a late Ops, invoice or local charges task is charged a fee once and stays.
 * Shipments and customers are looked up by id, and expired quotes leave the task list in one pass: a company with
 * thousands of open quotes loses hundreds a day.
 */
export function handleMissedDeadlines(s: GameState, fx: EffectTable): void {
  const missed = s.tasks.filter((t) => t.deadline < s.day && !t.late);
  if (missed.length === 0) return;
  const shipments = shipmentsById(s);
  const customers = customersById(s);
  const expired = new Set(missed.filter((t) => t.kind === 'quote'));
  if (expired.size > 0) s.tasks = s.tasks.filter((t) => !expired.has(t));
  for (const task of missed) {
    const shipment = shipments.get(task.shipmentId);
    const customer = shipment ? customerName(s, shipment, customers) : '';
    if (task.kind === 'quote') {
      if (shipment) loseQuote(s, shipment, customers);
      addLog(s, 'bad', { key: 'log.quoteExpired', params: { customer } });
      continue;
    }
    const fee = lateFeeOf(fx, task);
    s.cash -= fee;
    s.yearTotals.fees += fee;
    task.late = true;
    if (task.kind === 'charges') {
      const city = s.offices.find((o) => o.id === task.officeId)?.portId ?? '';
      addLog(s, 'bad', { key: 'log.chargesLate', params: { city, fee } });
    } else {
      addLog(s, 'bad', { key: task.kind === 'invoice' ? 'log.invoiceLate' : 'log.opsLate', params: { customer, fee } });
    }
  }
}

/** How many days before its deadline a task with a `windowDays`-day deadline turns "due soon": at least 1. */
export function dueSoonDays(windowDays: number): number {
  return Math.max(1, Math.round(windowDays * B.dueSoonShare));
}

/** Whether a task is due soon (or overdue) on `day`, measured against its own deadline window. */
export function isDueSoon(task: Pick<Task, 'createdDay' | 'deadline'>, day: number): boolean {
  return task.deadline - day <= dueSoonDays(task.deadline - task.createdDay);
}
