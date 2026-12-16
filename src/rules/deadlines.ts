import { B } from './balance';
import { customerName, loseQuote } from './chain';
import { lateFeeOf, progressOf, type EffectTable } from './effects';
import { addLog } from './log';
import type { GameState, Task } from './types';

/**
 * Applies the penalty for every task past its deadline that hasn't been penalised yet:
 * an expired quote is lost, a late Ops, invoice or local charges task is charged a fee once and stays.
 * First, a stalled task's deadline moves on by a day (a cyberattack's bookings), so a stall costs it no time.
 */
export function handleMissedDeadlines(s: GameState, fx: EffectTable): void {
  for (const task of s.tasks) {
    if (progressOf(fx, task) === 0) task.deadline += 1;
  }
  const missed = s.tasks.filter((t) => t.deadline < s.day && !t.late);
  for (const task of missed) {
    const shipment = s.shipments.find((sh) => sh.id === task.shipmentId);
    const customer = shipment ? customerName(s, shipment) : '';
    if (task.kind === 'quote') {
      s.tasks = s.tasks.filter((t) => t !== task);
      if (shipment) loseQuote(s, shipment);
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
