import { t } from '../i18n';
import { B } from './balance';
import type { ProductId } from './catalog';
import { effectsOn, foldEffects, nextDayEffects, workloadOf } from './effects';
import { createGame } from './newGame';
import {
  activeShipments,
  lostChance,
  lostPaperwork,
  noticeOverhead,
  overheadAdd,
  overheadTag,
} from './overhead';
import { stepDay } from './step';
import { ship } from './testShips';
import type { GameState, Task } from './types';
import { progressTasks } from './work';

function newGame(): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  s.customers.push({ id: 'c1', name: 'Acme Toys', officeId: 'o1', status: 'active' });
  return s;
}

/** A second office in Singapore, added by hand so the main random stream isn't touched. */
function secondOffice(s: GameState): void {
  s.offices.push({ id: 'o2', portId: 'SIN', regionId: 'SG', rent: 2000 });
}

function addTask(s: GameState, id: string, over: Partial<Task> = {}): Task {
  const task: Task = { id, kind: 'booking', officeId: 'o1', dept: 'ops', shipmentId: s.shipments[0].id, workload: 2,
    progress: 0, minDuration: 4, createdDay: 0, deadline: 10, assigneeId: null, late: false, what: null, ...over };
  s.tasks.push(task);
  return task;
}

function subscribe(s: GameState, productId: ProductId, startDay: number): void {
  s.subscriptions.push({ productId, startDay, endDay: null, replaces: null });
}

const FMS: ProductId[] = ['legacyFms', 'monolithFms', 'gofreightFms'];

const lostLines = (s: GameState) => s.log.filter((e) => e.msg.key === 'log.paperworkLost');

describe('growing without an FMS', () => {
  const { free, full } = B.overhead;
  /** The fewest active shipments whose overhead is noticeable. */
  const noticeableAt = Math.ceil(free + (B.overhead.noticeable * (full - free)) / B.overhead.fullAdd);
  const { base, perShipment, max } = B.overhead.lost;

  it('overhead is 0 up to 60 active shipments, +30% at 240 and at most +50%', () => {
    expect(B.overhead).toMatchObject({ free: 60, full: 240, fullAdd: 0.3, maxAdd: 0.5, noticeable: 0.05 });
    const s = newGame();
    s.day = 5;
    ship(s, free);
    expect(activeShipments(s, 'o1')).toBe(free);
    expect(overheadAdd(s, 'o1', 6)).toBe(0);
    ship(s, 1);
    expect(overheadAdd(s, 'o1', 6)).toBeCloseTo(0.3 / (full - free), 12);
    ship(s, full - free - 1);
    expect(activeShipments(s, 'o1')).toBe(full);
    expect(overheadAdd(s, 'o1', 6)).toBeCloseTo(0.3, 12);
    ship(s, 2 * full);
    expect(overheadAdd(s, 'o1', 6)).toBe(0.5);
  });

  it('only won shipments not yet done count: quote-stage requests, done and lost ones never do', () => {
    const s = newGame();
    secondOffice(s);
    ship(s, 30, 'quoting');
    ship(s, 30, 'done');
    ship(s, 30, 'lost');
    expect(activeShipments(s, 'o1')).toBe(0);
    expect(overheadAdd(s, 'o1', 1)).toBe(0);
    ship(s, 1, 'origin');
    ship(s, 1, 'atSea');
    ship(s, 1, 'destination');
    expect(activeShipments(s, 'o1')).toBe(3);
    // An office counts the shipments it sold and the ones it works an end of, never someone else's.
    expect(activeShipments(s, 'o2')).toBe(0);
    ship(s, 1, 'atSea', { destination: { kind: 'office', officeId: 'o2' } });
    ship(s, 1, 'atSea', { sellingOfficeId: 'o2', origin: { kind: 'agent', agentId: 'a1' } });
    ship(s, 1, 'atSea', { kind: 'handling', customerId: null, sellingOfficeId: null,
      origin: { kind: 'agent', agentId: 'a1' }, destination: { kind: 'office', officeId: 'o2' } });
    expect(activeShipments(s, 'o2')).toBe(3);
    expect(activeShipments(s, 'o1')).toBe(4);
  });

  it('every task in the office needs more work, and an FMS removes it the next day, open tasks included', () => {
    for (const productId of FMS) {
      const s = newGame();
      secondOffice(s);
      s.day = 20;
      ship(s, full);
      const booking = addTask(s, 't1', { workload: 2, assigneeId: s.employees[0].id, progress: 0.5 });
      const quote = addTask(s, 't2', { kind: 'quote', dept: 'sales', workload: 1 });
      const invoice = addTask(s, 't3', { kind: 'invoice', dept: 'accounting', workload: 1.5 });
      const elsewhere = addTask(s, 't4', { officeId: 'o2', workload: 2 });
      const sh = () => s.shipments[0];

      const today = foldEffects(s, s.day);
      expect(workloadOf(today, booking, sh())).toBeCloseTo(2.6, 12);
      expect(workloadOf(today, quote, sh())).toBeCloseTo(1.3, 12);
      expect(workloadOf(today, invoice, sh())).toBeCloseTo(1.95, 12);
      expect(workloadOf(today, elsewhere, sh())).toBe(2);
      expect(effectsOn(today, 'workload', { officeId: 'o1', dept: 'ops', kind: 'booking' })
        .map((e) => e.source.kind)).toEqual(['overhead']);
      expect(overheadTag(today, 'o1')).toBeCloseTo(0.3, 12);
      expect(overheadTag(today, 'o2')).toBeNull();

      // An RMS changes nothing.
      subscribe(s, 'rateBinderRms', s.day - 1);
      expect(workloadOf(foldEffects(s, s.day), booking, sh())).toBeCloseTo(2.6, 12);

      // Bought today, it acts from the next played day, on the tasks already open too.
      subscribe(s, productId, s.day);
      expect(workloadOf(foldEffects(s, s.day), booking, sh())).toBeCloseTo(2.6, 12);
      const next = nextDayEffects(s);
      expect(overheadAdd(s, 'o1', s.day + 1)).toBe(0);
      expect(overheadTag(next, 'o1')).toBeNull();
      // What's left is the product's own effect: GoFreight FMS cuts the work of Ops tasks.
      const own = (task: Task) =>
        productId === 'gofreightFms' && task.dept === 'ops' ? B.software.products.gofreightFms.opsWorkloadMul : 1;
      for (const task of [booking, quote, invoice, elsewhere]) {
        expect(workloadOf(next, task, sh())).toBeCloseTo(task.workload * own(task), 12);
      }
      expect(booking.progress).toBe(0.5);
    }
  });

  it('progress is never lost when overhead rises', () => {
    const s = newGame();
    const owner = s.employees[0];
    owner.dept = 'ops';
    owner.speed = 1;
    s.day = 10;
    ship(s, free);
    const task = addTask(s, 't1', { workload: 2, minDuration: 1, progress: 1.9, assigneeId: owner.id });
    // Overhead jumps from 0 to +50%: the 1.9 done stays done, and the task now needs 3 in all.
    ship(s, 2 * full);
    const fx = foldEffects(s, s.day);
    expect(workloadOf(fx, task, s.shipments[0])).toBe(3);
    expect(progressTasks(s, fx)).toEqual([]);
    expect(task.progress).toBeCloseTo(2.9, 12);
    expect(task.assigneeId).toBe(owner.id);
    expect(progressTasks(s, fx).map((t) => t.id)).toEqual(['t1']);
  });

  it("lost paperwork resets one task's progress and keeps its deadline; it never happens below noticeable or with an FMS", () => {
    expect(B.overhead.lost).toEqual({ base: 0.02, perShipment: 0.0005, max: 0.15 });
    const s = newGame();
    secondOffice(s);
    s.day = 30;
    ship(s, noticeableAt - 1);
    const lost = addTask(s, 't1', { kind: 'invoice', dept: 'accounting', progress: 0.5, deadline: 33,
      assigneeId: s.employees[0].id });
    const fresh = addTask(s, 't2', { progress: 0, deadline: 35 });
    const elsewhere = addTask(s, 't3', { officeId: 'o2', progress: 1, deadline: 36 });

    // One active shipment short of noticeable: no roll at all, so no random number is drawn.
    const before = s.rngState;
    for (let i = 0; i < 200; i++) lostPaperwork(s, foldEffects(s, s.day));
    expect(s.rngState).toBe(before);
    expect(lost.progress).toBe(0.5);
    expect(lostLines(s)).toEqual([]);

    // With an FMS acting, a busy office loses nothing either.
    ship(s, full - (noticeableAt - 1));
    subscribe(s, 'legacyFms', s.day - 1);
    for (let i = 0; i < 200; i++) lostPaperwork(s, foldEffects(s, s.day));
    expect(s.rngState).toBe(before);
    expect(lostLines(s)).toEqual([]);

    // Without one, a full office loses a task now and then: only one with progress, in that office.
    s.subscriptions = [];
    expect(lostChance(s, 'o1', s.day)).toBeCloseTo(base + perShipment * (full - noticeableAt), 12);
    let calls = 0;
    while (lostLines(s).length === 0 && calls < 1000) {
      lostPaperwork(s, foldEffects(s, s.day));
      calls += 1;
    }
    expect(s.rngState).not.toBe(before);
    expect(lostLines(s)).toEqual([
      { day: 30, tone: 'bad', msg: { key: 'log.paperworkLost', params: { task: 'invoice', customer: 'Acme Toys' } } },
    ]);
    expect(lost).toMatchObject({ progress: 0, assigneeId: null, deadline: 33, late: false });
    expect(s.tasks).toEqual([lost, fresh, elsewhere]);
    expect(fresh).toMatchObject({ progress: 0, deadline: 35 });
    expect(elsewhere).toMatchObject({ progress: 1, deadline: 36 });
  });

  it('a played day can lose paperwork', () => {
    const s = newGame();
    const owner = s.employees[0];
    owner.dept = 'ops';
    s.day = 50;
    ship(s, full);
    // Too big to finish, so it always has progress to lose.
    const task = addTask(s, 't1', { workload: 1e6, minDuration: 1, deadline: 1e6 });
    let days = 0;
    while (lostLines(s).length === 0 && days < 1000) {
      stepDay(s);
      s.pauseReasons = [];
      days += 1;
    }
    expect(days).toBeGreaterThan(1);
    expect(lostLines(s)).toEqual([{ day: s.day, tone: 'bad',
      msg: { key: 'log.paperworkLost', params: { task: 'booking', customer: 'Acme Toys' } } }]);
    // Lost after today's work, then back in the queue and handed out again.
    expect(task).toMatchObject({ progress: 0, deadline: 1e6, assigneeId: owner.id });
  });

  it('the lost chance rises with volume and is capped', () => {
    const s = newGame();
    s.day = 1;
    ship(s, noticeableAt + 1);
    expect(lostChance(s, 'o1', 1)).toBeCloseTo(base + perShipment, 12);
    ship(s, 54);
    expect(lostChance(s, 'o1', 1)).toBeCloseTo(base + perShipment * 55, 12);
    ship(s, 2 * full);
    expect(lostChance(s, 'o1', 1)).toBe(max);
  });

  it('the first noticeable day logs once and names an FMS, never GoFreight', () => {
    const s = newGame();
    s.day = 50;
    ship(s, noticeableAt - 1);
    stepDay(s);
    expect(s.overheadNoticed).toBe(false);
    expect(s.log.filter((e) => e.msg.key === 'log.overheadNoticed')).toEqual([]);

    ship(s, 2);
    stepDay(s);
    stepDay(s);
    ship(s, 60);
    stepDay(s);
    expect(s.overheadNoticed).toBe(true);
    // Just over noticeable: +5.2%, shown as 5%.
    expect(s.log.filter((e) => e.msg.key === 'log.overheadNoticed')).toEqual([
      { day: 52, tone: 'bad', msg: { key: 'log.overheadNoticed', params: { city: 'TPE', pct: 5 } } },
    ]);

    const en = t('en', 'log.overheadNoticed', { city: 'Taipei', pct: 5 });
    expect(en).toBe('Taipei is outgrowing its spreadsheets: spreadsheet overhead makes every task there 5% more work. An FMS would fix it.');
    for (const lang of ['en', 'zh-Hant', 'zh-Hans'] as const) {
      const text = t(lang, 'log.overheadNoticed', { city: 'Taipei', pct: 5 });
      expect(text).toContain('FMS');
      expect(text).not.toMatch(/GoFreight|Kludgeport|Gravalith|Mothbinder/);
    }
  });

  it('noticing needs the overhead itself: with an FMS a busy office logs nothing', () => {
    const s = newGame();
    s.day = 50;
    ship(s, 120);
    subscribe(s, 'gofreightFms', 49);
    noticeOverhead(s, foldEffects(s, 51));
    expect(s.overheadNoticed).toBe(false);
    expect(s.log.filter((e) => e.msg.key === 'log.overheadNoticed')).toEqual([]);
  });

  it('a carried-over save ramps overhead and lost chance in over 90 days', () => {
    expect(B.overhead.rampDays).toBe(90);
    const s = newGame();
    s.overheadRampFrom = 40;
    ship(s, full);
    const fullChance = base + perShipment * (full - noticeableAt);
    expect(overheadAdd(s, 'o1', 40)).toBe(0);
    expect(lostChance(s, 'o1', 40)).toBe(0);
    expect(overheadAdd(s, 'o1', 85)).toBeCloseTo(0.15, 12);
    expect(lostChance(s, 'o1', 85)).toBeCloseTo(fullChance / 2, 12);
    expect(overheadAdd(s, 'o1', 130)).toBeCloseTo(0.3, 12);
    expect(lostChance(s, 'o1', 130)).toBeCloseTo(fullChance, 12);
    expect(overheadAdd(s, 'o1', 400)).toBeCloseTo(0.3, 12);
    // The tag follows the ramp: a full office is only +1.7% on day 45, not yet noticeable.
    expect(overheadTag(foldEffects(s, 45), 'o1')).toBeNull();
    expect(overheadTag(foldEffects(s, 85), 'o1')).toBeCloseTo(0.15, 12);
  });

  it('a new game has no ramp', () => {
    const s = newGame();
    expect(s.overheadRampFrom).toBeNull();
    ship(s, full);
    expect(overheadAdd(s, 'o1', 1)).toBeCloseTo(0.3, 12);
    expect(lostChance(s, 'o1', 1)).toBeCloseTo(base + perShipment * (full - noticeableAt), 12);
  });
});
