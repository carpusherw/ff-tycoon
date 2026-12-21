import { B } from './balance';
import { foldEffects, nextDayEffects } from './effects';
import { applyRaises } from './growth';
import { newId } from './ids';
import { canLetGo, letGo, letGoCost } from './letGo';
import { monthEnd } from './money';
import { createGame } from './newGame';
import { startHiring } from './staff';
import { stepDay } from './step';
import type { DeptKey, Employee, GameState, Task, TaskKind } from './types';
import { noGrowth } from './testStaff';
import { recordYearReport } from './yearReport';

function newGame(): GameState {
  return createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
}

function hire(s: GameState, dept: DeptKey, name: string, salary: number): Employee {
  const e: Employee = { id: newId(s, 'e'), name, officeId: 'o1', dept, isOwner: false, salary, hiredDay: 0,
    speed: 1, capacity: 3, winRate: 0.3, ...noGrowth(salary) };
  s.employees.push(e);
  return e;
}

/** A shipment at its origin and one task on it, held by `assigneeId`. */
function addTask(s: GameState, kind: TaskKind, dept: DeptKey, assigneeId: string | null, over: Partial<Task> = {}): Task {
  const shipmentId = newId(s, 's');
  s.shipments.push({
    id: shipmentId, kind: 'sale', customerId: 'c1', sellingOfficeId: 'o1', direction: 'export',
    fromPortId: 'TPE', toPortId: 'LAX', origin: { kind: 'office', officeId: 'o1' },
    destination: { kind: 'agent', agentId: s.agents[0].id }, status: 'origin', margin: 1000, agentShare: 250,
    localCharges: 0, chargesPaid: false, departDay: null, arriveDay: null, agentReadyDay: null, arrived: false,
    paid: false, arrivalDone: false, voyage: null, readyDay: null,
  });
  const task: Task = { id: newId(s, 't'), kind, officeId: 'o1', dept, shipmentId, workload: 4, progress: 0,
    minDuration: 1, createdDay: s.day, deadline: s.day + 60, assigneeId, late: false, what: null, ...over };
  s.tasks.push(task);
  return task;
}

const owner = (s: GameState) => s.employees.find((e) => e.isOwner)!;

describe('letting an employee go', () => {
  it("it costs one month's salary, counted as salaries in the year's figures", () => {
    const s = newGame();
    const nora = hire(s, 'sales', 'Nora Quill', 3200);
    s.day = 12;
    const cash = s.cash;
    expect(letGoCost(nextDayEffects(s), nora)).toBe(3200);

    expect(letGo(s, nextDayEffects(s), nora.id)).toEqual({ ok: true });
    expect(s.cash).toBe(cash - 3200);
    expect(s.yearTotals.salaries).toBe(3200);
    expect(s.employees).not.toContain(nora);
    expect(s.log[0]).toEqual({ day: 12, tone: 'info', msg: { key: 'log.letGo', params: { name: 'Nora Quill', amount: 3200 } } });
  });

  it('after a raise it costs a month of the raised salary', () => {
    const s = newGame();
    const nora = hire(s, 'sales', 'Nora Quill', 3200);
    s.day = B.daysPerYear;
    recordYearReport(s);
    applyRaises(s);
    s.day += 1;
    expect(letGoCost(nextDayEffects(s), nora)).toBe(3264);
    const cash = s.cash;
    expect(letGo(s, nextDayEffects(s), nora.id)).toEqual({ ok: true });
    expect(s.cash).toBe(cash - 3264);
  });

  it('the cost is the salary as the card shows it, policies included', () => {
    const s = newGame();
    const nora = hire(s, 'sales', 'Nora Quill', 3000);
    s.upgrades.push({ upgradeId: 'overtime', officeId: null, level: 1, startDay: 0, endDay: null });
    s.day = 5;
    const cash = s.cash;
    expect(letGoCost(nextDayEffects(s), nora)).toBe(3300);
    letGo(s, nextDayEffects(s), nora.id);
    expect(s.cash).toBe(cash - 3300);
    expect(s.yearTotals.salaries).toBe(3300);
  });

  it('their tasks go back to the queue with the progress made', () => {
    const s = newGame();
    const orrin = hire(s, 'ops', 'Orrin Vale', 2600);
    const bram = hire(s, 'ops', 'Bram Oakes', 2400);
    const a = addTask(s, 'booking', 'ops', orrin.id, { progress: 1.5 });
    const b = addTask(s, 'arrival', 'ops', orrin.id, { progress: 0.25 });
    const other = addTask(s, 'booking', 'ops', bram.id, { progress: 2 });

    letGo(s, nextDayEffects(s), orrin.id);
    expect([a.assigneeId, b.assigneeId]).toEqual([null, null]);
    expect([a.progress, b.progress]).toEqual([1.5, 0.25]);
    expect(s.tasks).toEqual(expect.arrayContaining([a, b, other]));
    expect(other.assigneeId).toBe(bram.id);
  });

  it("the owner can't be let go", () => {
    const s = newGame();
    const cash = s.cash;
    expect(canLetGo(s, owner(s).id)).toEqual({ ok: false, reason: 'error.cantLetGo' });
    expect(letGo(s, nextDayEffects(s), owner(s).id)).toEqual({ ok: false, reason: 'error.cantLetGo' });
    expect(s.employees).toContain(owner(s));
    expect(s.cash).toBe(cash);
    expect(s.log).toEqual([]);
  });

  it('nobody unknown, and nobody while a hiring session is open', () => {
    const s = newGame();
    const nora = hire(s, 'sales', 'Nora Quill', 3200);
    expect(canLetGo(s, 'e999')).toEqual({ ok: false, reason: 'error.cantLetGo' });
    expect(canLetGo(s, nora.id)).toEqual({ ok: true });

    startHiring(s, nextDayEffects(s), 'o1', 'ops');
    const cash = s.cash;
    expect(letGo(s, nextDayEffects(s), nora.id)).toEqual({ ok: false, reason: 'error.cantLetGo' });
    expect(s.employees).toContain(nora);
    expect(s.cash).toBe(cash);
  });

  it('it works with no cash, taking it below zero', () => {
    const s = newGame();
    const nora = hire(s, 'sales', 'Nora Quill', 3200);
    s.cash = 0;
    expect(letGo(s, nextDayEffects(s), nora.id)).toEqual({ ok: true });
    expect(s.cash).toBe(-3200);
    // Only a month end bankrupts.
    expect(s.ended).toBeNull();
  });

  it('the next month end bills only who is left', () => {
    const s = newGame();
    const nora = hire(s, 'sales', 'Nora Quill', 3200);
    hire(s, 'ops', 'Orrin Vale', 2600);
    s.day = 17;
    letGo(s, nextDayEffects(s), nora.id);

    s.day = 30;
    const cash = s.cash;
    monthEnd(s, foldEffects(s, s.day));
    // Orrin's salary and the rent; Nora's month was paid when she left.
    expect(s.cash).toBe(cash - 2600 - 2000);
    expect(s.yearTotals.salaries).toBe(3200 + 2600);
  });

  it('the only person in a department can go, and their stalled booking and incident task wait in the queue', () => {
    const s = newGame();
    const orrin = hire(s, 'ops', 'Orrin Vale', 2600);
    const booking = addTask(s, 'booking', 'ops', orrin.id, { progress: 2.5 });
    const incident = addTask(s, 'incident', 'ops', orrin.id, {
      progress: 1,
      what: { key: 'ev.stuck.name' },
    });
    const what = incident.what;

    expect(letGo(s, nextDayEffects(s), orrin.id)).toEqual({ ok: true });
    expect(s.employees.filter((e) => e.dept === 'ops')).toEqual([]);

    // Days go by with nobody in Operations: both wait, as they were, for the next hire.
    for (let i = 0; i < 5; i++) stepDay(s);
    expect(s.tasks).toEqual(expect.arrayContaining([booking, incident]));
    expect(booking).toMatchObject({ assigneeId: null, progress: 2.5 });
    expect(incident).toMatchObject({ assigneeId: null, progress: 1, what });

    const next = hire(s, 'ops', 'Bram Oakes', 2400);
    stepDay(s);
    expect([booking.assigneeId, incident.assigneeId]).toEqual([next.id, next.id]);
  });
});
