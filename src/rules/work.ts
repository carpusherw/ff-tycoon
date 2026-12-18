import { capacityOf, minDurationOf, progressOf, speedOf, workloadOf, type EffectTable } from './effects';
import { DEPTS, type Employee, type GameState, type Task } from './types';

const DONE_EPSILON = 1e-9;

/** The order the engine hands out and works tasks in: earliest deadline, then oldest, then id. */
export function byUrgency(a: Task, b: Task): number {
  if (a.deadline !== b.deadline) return a.deadline - b.deadline;
  if (a.createdDay !== b.createdDay) return a.createdDay - b.createdDay;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function openCounts(s: GameState): Map<string, number> {
  const counts = new Map<string, number>();
  for (const t of s.tasks) {
    if (t.assigneeId !== null) counts.set(t.assigneeId, (counts.get(t.assigneeId) ?? 0) + 1);
  }
  return counts;
}

/**
 * Gives queued tasks to the department staff member with the most free capacity slots. Someone holding more than
 * their capacity (cut by an effect) keeps every task and just gets no more.
 */
export function assignTasks(s: GameState, fx: EffectTable): void {
  const open = openCounts(s);
  for (const office of s.offices) {
    for (const dept of DEPTS) {
      const staff = s.employees.filter((e) => e.officeId === office.id && e.dept === dept);
      if (staff.length === 0) continue;
      const queue = s.tasks
        .filter((t) => t.assigneeId === null && t.officeId === office.id && t.dept === dept)
        .sort(byUrgency);
      const capacity = new Map(staff.map((e) => [e.id, capacityOf(fx, e)]));
      for (const task of queue) {
        let best: Employee | null = null;
        let bestFree = 0;
        for (const e of staff) {
          const free = capacity.get(e.id)! - (open.get(e.id) ?? 0);
          if (free > bestFree) {
            best = e;
            bestFree = free;
          }
        }
        if (best === null) break;
        task.assigneeId = best.id;
        open.set(best.id, (open.get(best.id) ?? 0) + 1);
      }
    }
  }
}

/**
 * Spends each employee's speed on their open tasks for one day; returns and removes finished tasks. A task's
 * workload and minimum duration are read through the day's effects, so a task whose workload fell below its
 * progress finishes today. A stalled task (progress × 0, a cyberattack's bookings), assigned or queued, keeps its
 * person's slot but takes none of their day and doesn't finish; it loses the day, so its whole window (`createdDay`
 * and `deadline`) moves on by one, keeping its days left and its due-soon mark. A task made after the day's work lost
 * nothing that day and doesn't move.
 */
export function progressTasks(s: GameState, fx: EffectTable): Task[] {
  const shipments = new Map(s.shipments.map((sh) => [sh.id, sh]));
  const workload = new Map(s.tasks.map((t) => [t, workloadOf(fx, t, shipments.get(t.shipmentId))]));
  const pace = new Map(s.tasks.map((t) => [t, progressOf(fx, t)]));
  // Each employee's open tasks, in the order of `s.tasks`.
  const held = new Map<string, Task[]>();
  for (const t of s.tasks) {
    if (t.assigneeId === null) continue;
    const list = held.get(t.assigneeId);
    if (list) list.push(t);
    else held.set(t.assigneeId, [t]);
  }
  for (const e of s.employees) {
    let budget = speedOf(fx, e);
    const mine = (held.get(e.id) ?? []).sort(byUrgency);
    for (const task of mine) {
      if (budget <= 0) break;
      const p = pace.get(task)!;
      if (p === 0) continue;
      const w = workload.get(task)!;
      // The day spent on it; the task gains `p` times that, never past its minimum duration's share or its end.
      const spent = Math.max(0, Math.min(budget, w / minDurationOf(fx, task) / p, (w - task.progress) / p));
      task.progress += spent * p;
      budget -= spent;
    }
  }
  for (const [task, p] of pace) {
    if (p === 0) {
      task.createdDay += 1;
      task.deadline += 1;
    }
  }
  const finished = (t: Task) => pace.get(t)! > 0 && t.progress >= workload.get(t)! - DONE_EPSILON;
  const done = s.tasks.filter(finished);
  s.tasks = s.tasks.filter((t) => !finished(t));
  return done;
}

/** Puts every task held by the employee back in the queue. */
export function unassignAll(s: GameState, employeeId: string): void {
  for (const t of s.tasks) {
    if (t.assigneeId === employeeId) t.assigneeId = null;
  }
}
