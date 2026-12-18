import { B } from './balance';
import { foldEffects, speedOf, type EffectTable } from './effects';
import { createGame } from './newGame';
import type { Employee, GameState, Task } from './types';
import { assignTasks, progressTasks, unassignAll } from './work';

function setup(capacity: number): { s: GameState; owner: Employee } {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  const owner = s.employees.find((e) => e.isOwner)!;
  owner.dept = 'ops';
  owner.speed = 2;
  owner.capacity = capacity;
  return { s, owner };
}

function addTask(s: GameState, id: string, over: Partial<Task> = {}): Task {
  const task: Task = {
    id,
    kind: 'booking',
    officeId: 'o1',
    dept: 'ops',
    shipmentId: 'sh1',
    workload: 2,
    progress: 0,
    minDuration: 4,
    createdDay: 0,
    deadline: 10,
    assigneeId: null,
    late: false, what: null,
    ...over,
  };
  s.tasks.push(task);
  return task;
}

function runDays(s: GameState, n: number, fx: EffectTable = foldEffects(s, s.day + 1)): Task[] {
  const done: Task[] = [];
  for (let i = 0; i < n; i++) {
    assignTasks(s, fx);
    done.push(...progressTasks(s, fx));
  }
  return done;
}

describe('work engine', () => {
  it("a task can't beat its minimum duration", () => {
    const { s } = setup(3);
    const task = addTask(s, 't1');

    expect(runDays(s, 1)).toEqual([]);
    expect(task.progress).toBe(0.5);

    expect(runDays(s, 2)).toEqual([]);
    expect(s.tasks).toContain(task);

    const done = runDays(s, 1);
    expect(done.map((t) => t.id)).toEqual(['t1']);
    expect(s.tasks).toEqual([]);
  });

  it('the lowest capacity leaves speed unused', () => {
    const capacity = B.effects.minCapacity;
    const { s, owner } = setup(capacity);
    const fx = foldEffects(s, s.day + 1);
    const working = Array.from({ length: capacity }, (_, i) => addTask(s, `t${i}`, { workload: 1 }));
    const queued = addTask(s, 'queued', { workload: 1, deadline: 20 });
    // Each task gains at most workload / minimum duration = 1 / 4 a day, so the full slots use capacity × 1/4.
    expect(capacity / 4).toBeLessThan(speedOf(fx, owner));

    expect(runDays(s, 1, fx)).toEqual([]);
    for (const task of working) expect(task.progress).toBeCloseTo(1 / 4);
    expect(queued.assigneeId).toBeNull();
    expect(queued.progress).toBe(0);
  });

  it('capacity 4 uses the whole day', () => {
    const { s } = setup(4);
    for (const id of ['t1', 't2', 't3', 't4']) addTask(s, id);

    const done = runDays(s, 4);
    expect(done.length).toBe(4);
    expect(s.tasks).toEqual([]);
  });

  it('earliest deadline is assigned first', () => {
    const capacity = B.effects.minCapacity;
    const { s, owner } = setup(capacity);
    const late = addTask(s, 't1', { deadline: 9 });
    const early = Array.from({ length: capacity }, (_, i) => addTask(s, `t${i + 2}`, { deadline: 5 }));

    assignTasks(s, foldEffects(s, 1));
    expect(early.every((t) => t.assigneeId === owner.id)).toBe(true);
    expect(late.assigneeId).toBeNull();
  });

  it('nobody in the department means the task waits', () => {
    const { s } = setup(3);
    const task = addTask(s, 't1', { kind: 'invoice', dept: 'accounting' });

    runDays(s, 3);
    expect(task.assigneeId).toBeNull();
    expect(task.progress).toBe(0);
    expect(s.tasks).toContain(task);
  });

  it('unassignAll frees only that employee', () => {
    const { s, owner } = setup(3);
    const mine = addTask(s, 't1', { assigneeId: owner.id });
    const other = addTask(s, 't2', { assigneeId: 'e99' });

    unassignAll(s, owner.id);
    expect(mine.assigneeId).toBeNull();
    expect(other.assigneeId).toBe('e99');
  });

  it('an FMS lets an operator open more bookings', () => {
    const { s, owner } = setup(2);
    const add = B.software.products.gofreightFms.capacityAdd;
    for (let i = 1; i <= 2 + add + 1; i++) addTask(s, `t${i}`);
    assignTasks(s, foldEffects(s, 1));
    expect(s.tasks.filter((t) => t.assigneeId === owner.id)).toHaveLength(2);

    s.subscriptions.push({ productId: 'gofreightFms', startDay: 0, endDay: null, replaces: null });
    assignTasks(s, foldEffects(s, 1));
    expect(add).toBe(6);
    expect(s.tasks.filter((t) => t.assigneeId === owner.id)).toHaveLength(2 + add);
  });

  it('with capacity cut below what someone holds, nothing is dropped or unassigned', () => {
    const { s, owner } = setup(3);
    const held = ['t1', 't2', 't3'].map((id) => addTask(s, id, { assigneeId: owner.id }));
    const queued = addTask(s, 't4');
    // The open-plan office takes open tasks off everyone, down to the lowest capacity: the owner holds more.
    s.upgrades.push({ upgradeId: 'openPlan', officeId: 'o1', level: 1, startDay: 0, endDay: null });

    expect(runDays(s, 1, foldEffects(s, 1))).toEqual([]);
    expect(s.tasks).toEqual([...held, queued]);
    expect(held.every((t) => t.assigneeId === owner.id && t.progress > 0)).toBe(true);
    expect(queued.assigneeId).toBeNull();
  });

  it('workload falling below progress finishes the task that day', () => {
    const { s, owner } = setup(3);
    owner.dept = 'accounting';
    owner.speed = 0;
    const invoice = addTask(s, 't1', { kind: 'invoice', dept: 'accounting', workload: 1, progress: 0.9,
      minDuration: 1, assigneeId: owner.id });
    expect(runDays(s, 1)).toEqual([]);

    // GoFreight FMS and RMS together cut an invoice's workload under the 0.9 already done.
    expect(B.software.combo.invoiceWorkloadMul).toBeLessThan(0.9);
    s.subscriptions.push({ productId: 'gofreightFms', startDay: 0, endDay: null, replaces: null });
    s.subscriptions.push({ productId: 'gofreightRms', startDay: 0, endDay: null, replaces: null });
    expect(runDays(s, 1, foldEffects(s, 30))).toEqual([invoice]);
    expect(invoice.progress).toBe(0.9);
    expect(invoice.workload).toBe(1);
    expect(s.tasks).toEqual([]);
  });

  it('on an outage day no Ops task progresses in any office', () => {
    const { s, owner } = setup(3);
    s.offices.push({ id: 'o2', portId: 'SIN', regionId: 'SG', rent: 2000 });
    const far: Employee = { ...owner, id: 'e90', isOwner: false, officeId: 'o2', speed: 1 };
    const seller: Employee = { ...owner, id: 'e91', isOwner: false, dept: 'sales', speed: 1 };
    s.employees.push(far, seller);
    const booking = addTask(s, 't1', { assigneeId: owner.id });
    const farBooking = addTask(s, 't2', { officeId: 'o2', assigneeId: far.id });
    const quote = addTask(s, 't3', { kind: 'quote', dept: 'sales', minDuration: 1, workload: 2, assigneeId: seller.id });

    const fx = foldEffects(s, 1, { outage: true });
    expect(progressTasks(s, fx)).toEqual([]);
    expect(booking.progress).toBe(0);
    expect(farBooking.progress).toBe(0);
    expect(quote.progress).toBe(1);
  });

  it('quote templates: a quote absorbs 80% of the work and finishes a day sooner', () => {
    const run = (templates: boolean) => {
      const { s, owner } = setup(3);
      owner.dept = 'sales';
      owner.speed = 0.8;
      if (templates) s.upgrades.push({ upgradeId: 'quoteTemplates', officeId: 'o1', level: 1, startDay: 0, endDay: null });
      const quote = addTask(s, 't1', { kind: 'quote', dept: 'sales', workload: 2, minDuration: 1 });
      const fx = foldEffects(s, 1);
      const doneOn: number[] = [];
      const progress: number[] = [];
      for (let day = 1; day <= 5 && doneOn.length === 0; day++) {
        if (runDays(s, 1, fx).length > 0) doneOn.push(day);
        progress.push(quote.progress);
      }
      return { doneOn: doneOn[0], progress, workload: quote.workload };
    };
    // Without: 0.8 a day against 2 of work, done on day 3.
    const plain = run(false);
    expect(plain.doneOn).toBe(3);
    // With templates the quote needs 2 × 0.8 = 1.6: 0.8 a day, done on day 2. The stored base stays 2.
    expect(B.upgrades.quoteTemplates.quoteWorkloadMul).toBe(0.8);
    const quick = run(true);
    expect(quick.doneOn).toBe(2);
    expect(quick.progress[0]).toBeCloseTo(0.8, 10);
    expect(quick.progress[1]).toBeCloseTo(1.6, 10);
    expect(quick.workload).toBe(2);
  });

  it('AI shortens the minimum duration of tasks already open', () => {
    const { s, owner } = setup(3);
    owner.dept = 'accounting';
    // An invoice, whose work GoFreight FMS alone doesn't cut: 2 of work over at least 4 days.
    const invoice = addTask(s, 't1', { kind: 'invoice', dept: 'accounting', assigneeId: owner.id });
    runDays(s, 1);
    expect(invoice.progress).toBe(0.5);

    s.subscriptions.push({ productId: 'gofreightFms', startDay: 0, endDay: null, replaces: null });
    s.subscriptions.push({ productId: 'gofreightAi', startDay: 0, endDay: null, replaces: null });
    // Day 30 is past both cut-overs. The minimum duration drops from 4 days to 4 × minDurationMul, so a day absorbs
    // that much more of the work.
    runDays(s, 1, foldEffects(s, 30));
    const days = 4 * B.software.products.gofreightAi.minDurationMul;
    // The day's share, 2 / days, stays under the 1.5 of work left, so the invoice is still open.
    expect(days).toBeGreaterThan(2 / 1.5);
    expect(invoice.progress).toBeCloseTo(0.5 + 2 / days, 10);
    expect(invoice.minDuration).toBe(4);
  });

  it("during a cyberattack bookings don't move, keep their slots, and their people work on other tasks", () => {
    const { s, owner } = setup(4);
    s.events = { rngState: 1, schedule: [], news: [], tipShown: false, live: [{ id: 'ev1', event: 'cyber',
      announcedDay: 1, startDay: 1, endDay: 6, turnDay: null, twist: null, gate: null, waters: null, portIds: [],
      shipmentIds: [], ship: null, carrier: 'Blue Gull Lines', form: 1, late: null,
      card: { head: { key: 'ev.cyber.name' }, body: { key: 'ev.cyber.name' }, you: { key: 'ev.cyber.name' } } }] };
    const held = ['b1', 'b2'].map((id) => addTask(s, id, { assigneeId: owner.id }));
    const arrival = addTask(s, 'a1', { kind: 'arrival', workload: 4, minDuration: 1, deadline: 20,
      assigneeId: owner.id });
    // A booking made during the attack, and an arrival due after it, both queued.
    const fresh = addTask(s, 'b3', { createdDay: 1, deadline: 11 });
    const queued = addTask(s, 'a2', { kind: 'arrival', deadline: 21 });

    expect(runDays(s, 1, foldEffects(s, 1))).toEqual([]);
    expect([...held, fresh].map((t) => [t.assigneeId, t.progress])).toEqual([
      [owner.id, 0],
      [owner.id, 0],
      [owner.id, 0],
    ]);
    // The owner's whole day (speed 2) went to the arrival; the stalled bookings still fill three of four slots.
    expect(arrival.progress).toBe(2);
    expect(queued.assigneeId).toBeNull();
    // Each stalled booking's window moved on by the day it lost; the arrivals' didn't.
    expect([...held, fresh].map((t) => [t.createdDay, t.deadline])).toEqual([[1, 11], [1, 11], [2, 12]]);
    expect([arrival.deadline, queued.deadline]).toEqual([20, 21]);

    // The day after the attack the bookings move again, first by their deadlines.
    runDays(s, 1, foldEffects(s, 7));
    expect(held.map((t) => t.progress)).toEqual([0.5, 0.5]);
    expect(fresh.progress).toBe(0.5);
    expect(arrival.progress).toBe(2.5);
  });
});
